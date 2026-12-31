/**
 * Explicit callback credential & P-256 signing key registration client (`POST /callback/v1/register`,
 * Part 3 items `3.1`, `3.2`, `3.10`).
 *
 * Keys callback credentials in Skip Brain by `(OrganizationID, APIKeyID)` without sending
 * `callingServerURL`, `callingServerAPIKey`, or `callingServerSigningPublicKey` in `/chat` bodies.
 */
import { LogError, LogStatus, Metadata, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import { buildSkipCallbackURL, DEFAULT_SKIP_BASE_URL, getSkipConfig, resolveSkipApiKey } from '@askskip/core';
import {
    SKIP_REGISTRATION_PROOF_HEADER,
    SkipErrorCode,
    type SkipCallbackRegistrationRequest,
    type SkipCallbackRegistrationResponse,
} from '@askskip/types';
import {
    confirmCallbackKeyDelivered,
    discardUnconfirmedCallbackKey,
    getSkipCallbackKey,
    resetCallbackKeyProvisioning,
} from './skip-callback-key-provisioner.js';
import {
    ConfirmSigningPublicKeyDelivered,
    EnsureSkipCallbackSigningKeyRing,
    FingerprintSkipApiKey,
    GetActiveSigningPublicKey,
    GetRegisteredSkipApiKeyID,
    MintSkipCallbackRegistrationProof,
    PersistRegisteredSkipApiKeyID,
} from './skip-callback-tokens.js';
import { AssertSafeSkipURL } from './skip-url-guard.js';

interface ConfirmedRegistrationState {
    apiKeyID: string;
    callbackUrl: string;
    activeKid: string;
}

const confirmedByKeyFp = new Map<string, ConfirmedRegistrationState>();
const inFlightByKeyFp = new Map<string, Promise<string>>();

export interface EnsureSkipCallbackRegisteredOptions {
    skipURL?: string;
    apiKey?: string;
    callingServerURL?: string;
    systemUser?: UserInfo;
    provider?: IMetadataProvider;
    forceReprovisionCallbackKey?: boolean;
    forceRefresh?: boolean;
    signWithPreviousKey?: boolean;
}

/** Test seam: clears cached registration state between unit tests. */
export function ResetSkipCallbackRegistrationForTests(): void {
    confirmedByKeyFp.clear();
    inFlightByKeyFp.clear();
}

/**
 * Registers `(callingServerURL, callingServerAPIKey, signingPublicKey)` with Skip Brain's
 * `POST /callback/v1/register` endpoint for the active Skip API key and returns `apiKeyID` (`3.10`).
 */
export async function EnsureSkipCallbackRegistered(
    options: EnsureSkipCallbackRegisteredOptions = {},
): Promise<string> {
    const sysUser = options.systemUser ?? safeGetSystemUser();
    const baseUrl = (options.skipURL ?? getSkipConfig().skipURL ?? DEFAULT_SKIP_BASE_URL).replace(/\/+$/, '');
    AssertSafeSkipURL(baseUrl);

    const skipApiKey = options.apiKey?.trim() || await resolveConfiguredSkipApiKey(sysUser);
    if (!skipApiKey) {
        throw new Error('Skip API key is not configured; cannot register callback credentials.');
    }

    const callbackUrl = (options.callingServerURL ?? await resolveDefaultCallbackUrl()).trim();
    const ring = await EnsureSkipCallbackSigningKeyRing(sysUser);
    const keyFp = FingerprintSkipApiKey(skipApiKey);
    const confirmed = confirmedByKeyFp.get(keyFp);
    if (
        confirmed &&
        !options.forceReprovisionCallbackKey &&
        !options.forceRefresh &&
        !options.signWithPreviousKey &&
        confirmed.callbackUrl === callbackUrl &&
        confirmed.activeKid === ring.activeKey.kid
    ) {
        return confirmed.apiKeyID;
    }

    const existingPromise = inFlightByKeyFp.get(keyFp);
    if (existingPromise) return existingPromise;

    const task = performRegistration({
        baseUrl,
        skipApiKey,
        keyFp,
        callbackUrl,
        sysUser,
        provider: options.provider ?? safeGetProvider(),
        forceReprovisionCallbackKey: options.forceReprovisionCallbackKey === true,
        signWithPreviousKey: options.signWithPreviousKey === true,
    }).finally(() => {
        inFlightByKeyFp.delete(keyFp);
    });
    inFlightByKeyFp.set(keyFp, task);
    return task;
}

async function performRegistration(params: {
    baseUrl: string;
    skipApiKey: string;
    keyFp: string;
    callbackUrl: string;
    sysUser: UserInfo | undefined;
    provider: IMetadataProvider | undefined;
    forceReprovisionCallbackKey: boolean;
    signWithPreviousKey: boolean;
}): Promise<string> {
    if (params.forceReprovisionCallbackKey) {
        await resetCallbackKeyProvisioning();
    }

    const firstAttempt = await sendRegistrationAttempt(params, false);
    if ('ApiKeyID' in firstAttempt) {
        return firstAttempt.ApiKeyID;
    }

    // Self-heal when a new Skip API key (`APIKeyID`) has no stored callback key in Skip Brain yet
    // while this MJAPI had an older hashed callback key row in its DB (`reprovision_and_retry`).
    if (firstAttempt.NeedsCallbackKeyReprovision && !params.forceReprovisionCallbackKey) {
        LogStatus('[skip-client] Skip requested fresh callback key during registration; re-provisioning and retrying once.');
        await resetCallbackKeyProvisioning();
        const retryAttempt = await sendRegistrationAttempt(params, true);
        if ('ApiKeyID' in retryAttempt) {
            return retryAttempt.ApiKeyID;
        }
        throw new Error(retryAttempt.ErrorMessage);
    }

    throw new Error(firstAttempt.ErrorMessage);
}

async function sendRegistrationAttempt(
    params: {
        baseUrl: string;
        skipApiKey: string;
        keyFp: string;
        callbackUrl: string;
        sysUser: UserInfo | undefined;
        provider: IMetadataProvider | undefined;
        signWithPreviousKey: boolean;
    },
    isRetry: boolean,
): Promise<{ ApiKeyID: string } | { NeedsCallbackKeyReprovision: boolean; ErrorMessage: string }> {
    const rawCallbackKey = await getSkipCallbackKey();
    const signingPublicKey = await GetActiveSigningPublicKey(params.sysUser);
    const knownApiKeyID = GetRegisteredSkipApiKeyID(params.skipApiKey) ?? undefined;

    const body: SkipCallbackRegistrationRequest = {
        callingServerURL: params.callbackUrl,
        ...(rawCallbackKey ? { callingServerAPIKey: rawCallbackKey } : {}),
        signingPublicKey,
    };
    const proof = await MintSkipCallbackRegistrationProof({
        callingServerURL: body.callingServerURL,
        callingServerAPIKey: body.callingServerAPIKey,
        signingPublicKey: body.signingPublicKey,
        apiKeyID: knownApiKeyID,
        signWithPreviousKey: params.signWithPreviousKey,
        systemUser: params.sysUser,
    });

    let response: Response;
    try {
        response = await fetch(`${params.baseUrl}/callback/v1/register`, {
            method: 'POST',
            headers: {
                'X-API-Key': params.skipApiKey,
                [SKIP_REGISTRATION_PROOF_HEADER]: proof,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15_000),
        });
    } catch (error: unknown) {
        if (rawCallbackKey) {
            await discardUnconfirmedCallbackKey();
        }
        const msg = error instanceof Error ? error.message : String(error);
        return { NeedsCallbackKeyReprovision: false, ErrorMessage: `Callback registration request failed: ${msg}` };
    }

    const rawText = await response.text();
    const parsed = parseJsonObject(rawText);
    if (!response.ok) {
        const code = typeof parsed?.['code'] === 'string' ? parsed['code'] : undefined;
        const message = typeof parsed?.['message'] === 'string'
            ? parsed['message']
            : `Callback registration failed with HTTP ${response.status}`;
        if (rawCallbackKey) {
            await discardUnconfirmedCallbackKey();
        }
        return {
            NeedsCallbackKeyReprovision: !isRetry && !rawCallbackKey && code === SkipErrorCode.invalid_callback_key,
            ErrorMessage: message,
        };
    }

    const reg = parsed as unknown as Partial<SkipCallbackRegistrationResponse> | null;
    const apiKeyID = typeof reg?.apiKeyID === 'string' ? reg.apiKeyID.trim() : '';
    if (!apiKeyID) {
        return { NeedsCallbackKeyReprovision: false, ErrorMessage: 'Callback registration response omitted apiKeyID.' };
    }

    confirmCallbackKeyDelivered();
    ConfirmSigningPublicKeyDelivered();
    await PersistRegisteredSkipApiKeyID(apiKeyID, params.skipApiKey, params.sysUser);
    const { SyncSkipCallbackAuthProviderAudience } = await import('./skip-callback-auth-provider.js');
    await SyncSkipCallbackAuthProviderAudience(apiKeyID, params.provider, params.sysUser);

    confirmedByKeyFp.set(params.keyFp, {
        apiKeyID,
        callbackUrl: params.callbackUrl,
        activeKid: signingPublicKey.keys[0]?.kid ?? '',
    });
    return { ApiKeyID: apiKeyID };
}

async function resolveConfiguredSkipApiKey(sysUser: UserInfo | undefined): Promise<string | undefined> {
    const cfg = getSkipConfig();
    if (cfg.apiKey?.trim()) return cfg.apiKey.trim();
    if (sysUser && typeof resolveSkipApiKey === 'function') {
        return resolveSkipApiKey(sysUser);
    }
    return undefined;
}

async function resolveDefaultCallbackUrl(): Promise<string> {
    const cfg = getSkipConfig();
    if (typeof buildSkipCallbackURL === 'function') {
        try {
            const srv = await import('@memberjunction/server');
            return buildSkipCallbackURL(srv.configInfo);
        } catch {
            return buildSkipCallbackURL(cfg);
        }
    }
    const root = (cfg.graphqlRootPath || '/').startsWith('/') ? (cfg.graphqlRootPath || '/') : `/${cfg.graphqlRootPath}`;
    return `${cfg.baseUrl || 'http://localhost'}:${cfg.graphqlPort || 4000}${root}`;
}

function safeGetSystemUser(): UserInfo | undefined {
    try {
        return UserCache.Instance?.GetSystemUser?.();
    } catch {
        return undefined;
    }
}

function safeGetProvider(): IMetadataProvider | undefined {
    try {
        return Metadata.Provider;
    } catch {
        return undefined;
    }
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
    if (!raw.trim()) return null;
    try {
        const val = JSON.parse(raw) as unknown;
        return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}
