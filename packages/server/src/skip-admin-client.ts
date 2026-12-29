/**
 * HTTP client for calling Skip Brain `/admin/v1/*` organization administration endpoints
 * from `@askskip/server` Remote Operations and membership lifecycle hooks.
 *
 * Every request carries:
 *  - `X-API-Key`: the organization's single Skip API key (`resolveSkipApiKey`)
 *  - `x-skip-admin-token`: a short-lived ES256 JWT signed by this install's P-256 private key (`C4` / Q2 Option A)
 *  - `x-skip-signing-public-key` (base64url JSON): sent on initial bootstrap/rotation or when Skip API
 *    responds `428` (`missing_signing_key`), pinning this install's P-256 public key ring in Skip Brain.
 */
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import type { UserInfo } from '@memberjunction/core';
import { DEFAULT_SKIP_BASE_URL, getSkipConfig, resolveSkipApiKey } from '@askskip/core';
import {
    SKIP_ADMIN_TOKEN_HEADER,
    SkipErrorCode,
    type SkipAdminAIConfigurationResponse,
    type SkipAdminActingUser,
    type SkipAdminCreateAPIKeyRequest,
    type SkipAdminCreateAPIKeyResponse,
    type SkipAdminDeactivateMemberResponse,
    type SkipAdminDeleteCredentialRequest,
    type SkipAdminListAPIKeysResponse,
    type SkipAdminListCredentialsResponse,
    type SkipAdminListMembersResponse,
    type SkipAdminReconcileRequest,
    type SkipAdminReconcileResponse,
    type SkipAdminRevokeAPIKeyRequest,
    type SkipAdminRevokeAPIKeyResponse,
    type SkipAdminSetAdministratorResponse,
    type SkipAdminUpdateAIConfigurationRequest,
    type SkipAdminUpsertCredentialRequest,
    type SkipAdminVendorCredentialStatus,
} from '@askskip/types';
import {
    ConfirmSigningPublicKeyDelivered,
    GetActiveSigningPublicKey,
    GetUnconfirmedSigningPublicKey,
    MarkSigningPublicKeyUnconfirmed,
    MintSkipAdminToken,
} from './skip-callback-tokens.js';

export const SKIP_SIGNING_PUBLIC_KEY_HEADER = 'x-skip-signing-public-key';

export class SkipAdminAPIError extends Error {
    public readonly StatusCode: number;
    public readonly Code?: string;

    constructor(message: string, statusCode: number, code?: string) {
        super(message);
        this.name = 'SkipAdminAPIError';
        this.StatusCode = statusCode;
        this.Code = code;
    }
}

export interface SkipAdminRequestOptions {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
    actingUser?: SkipAdminActingUser;
    apiKeyOverride?: string;
    systemUser?: UserInfo;
}

export async function CallSkipAdminAPI<TResponse>(options: SkipAdminRequestOptions): Promise<TResponse> {
    const sysUser = options.systemUser ?? UserCache.Instance.GetSystemUser();
    const apiKey = options.apiKeyOverride ?? await resolveConfiguredApiKey(sysUser);
    if (!apiKey) {
        throw new SkipAdminAPIError(
            'Skip API key is not configured on this MemberJunction server. Configure "Skip API Key" in MJ Credentials or ASK_SKIP_API_KEY.',
            401,
            SkipErrorCode.invalid_api_key,
        );
    }

    const unconfirmedKey = await GetUnconfirmedSigningPublicKey(sysUser);
    try {
        const res = await sendOnce<TResponse>(options, apiKey, sysUser, unconfirmedKey !== undefined);
        if (unconfirmedKey) {
            ConfirmSigningPublicKeyDelivered();
        }
        return res;
    } catch (error: unknown) {
        if (error instanceof SkipAdminAPIError && (error.StatusCode === 428 || error.Code === SkipErrorCode.missing_signing_key)) {
            MarkSigningPublicKeyUnconfirmed();
            const retried = await sendOnce<TResponse>(options, apiKey, sysUser, true);
            ConfirmSigningPublicKeyDelivered();
            return retried;
        }
        throw error;
    }
}

async function sendOnce<TResponse>(
    options: SkipAdminRequestOptions,
    apiKey: string,
    sysUser: UserInfo | undefined,
    includePublicKeyHeader: boolean,
): Promise<TResponse> {
    const baseUrl = (getSkipConfig().skipURL || DEFAULT_SKIP_BASE_URL).replace(/\/+$/, '');
    const normalizedPath = options.path.startsWith('/') ? options.path : `/${options.path}`;
    const url = `${baseUrl}/admin/v1${normalizedPath}`;

    const adminToken = await MintSkipAdminToken({
        actingUser: options.actingUser,
        systemUser: sysUser,
    });

    const headers: Record<string, string> = {
        'X-API-Key': apiKey,
        [SKIP_ADMIN_TOKEN_HEADER]: adminToken,
        Accept: 'application/json',
    };
    if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }
    if (includePublicKeyHeader) {
        const pub = await GetActiveSigningPublicKey(sysUser);
        headers[SKIP_SIGNING_PUBLIC_KEY_HEADER] = Buffer.from(JSON.stringify(pub), 'utf8').toString('base64url');
    }

    const response = await fetch(url, {
        method: options.method,
        headers,
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(30_000),
    });

    const rawText = await response.text();
    const parsed = parseJsonSafe(rawText);

    if (!response.ok) {
        const code = typeof parsed?.['code'] === 'string'
            ? parsed['code']
            : typeof parsed?.['error'] === 'string'
                ? parsed['error']
                : undefined;
        if (response.status === 409 && code !== 'self_revoke_forbidden') {
            const msg = typeof parsed?.['message'] === 'string' && parsed['message'].trim()
                ? parsed['message']
                : 'This was changed elsewhere. Reload to see the latest.';
            throw new SkipAdminAPIError(msg, 409, code);
        }
        const message = typeof parsed?.['message'] === 'string' && parsed['message'].trim()
            ? parsed['message']
            : typeof parsed?.['error'] === 'string' && parsed['error'].trim()
                ? parsed['error']
                : `Skip Admin API returned HTTP ${response.status}${rawText ? `: ${rawText.slice(0, 200)}` : ''}`;
        throw new SkipAdminAPIError(message, response.status, code);
    }

    return (parsed ?? ({} as Record<string, unknown>)) as TResponse;
}

async function resolveConfiguredApiKey(sysUser: UserInfo | undefined): Promise<string | undefined> {
    const config = getSkipConfig();
    if (config.apiKey?.trim()) return config.apiKey.trim();
    if (sysUser) {
        return resolveSkipApiKey(sysUser);
    }
    return undefined;
}

function parseJsonSafe(raw: string): Record<string, unknown> | null {
    if (!raw.trim()) return null;
    try {
        const val = JSON.parse(raw) as unknown;
        return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
    } catch {
        return null;
    }
}

// ── Typed Endpoint Wrappers ──────────────────────────────────────────────────

export function AdminSetMemberAdministrator(
    email: string,
    isSkipAdministrator: boolean,
    systemUser?: UserInfo,
): Promise<SkipAdminSetAdministratorResponse> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: `/members/${encodeURIComponent(email)}/administrator`,
        body: { isSkipAdministrator },
        systemUser,
    });
}

export function AdminDeactivateMember(
    email: string,
    systemUser?: UserInfo,
): Promise<SkipAdminDeactivateMemberResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/members/deactivate',
        body: { email },
        systemUser,
    });
}

export function AdminReconcileAdministrators(
    body: SkipAdminReconcileRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminReconcileResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/members/administrators/reconcile',
        body,
        systemUser,
    });
}

export function AdminListMembers(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminListMembersResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/members',
        actingUser,
        systemUser,
    });
}

export function AdminGetAIConfiguration(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminAIConfigurationResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/ai-configuration',
        actingUser,
        systemUser,
    });
}

export function AdminUpdateAIConfiguration(
    body: SkipAdminUpdateAIConfigurationRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminAIConfigurationResponse> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: '/ai-configuration',
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminListCredentials(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
): Promise<SkipAdminListCredentialsResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/credentials',
        actingUser,
        systemUser,
    });
}

export function AdminUpsertCredential(
    vendorName: string,
    body: SkipAdminUpsertCredentialRequest,
    systemUser?: UserInfo,
): Promise<{ vendor: SkipAdminVendorCredentialStatus }> {
    return CallSkipAdminAPI({
        method: 'PUT',
        path: `/credentials/${encodeURIComponent(vendorName)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminDeleteCredential(
    vendorName: string,
    body: SkipAdminDeleteCredentialRequest,
    systemUser?: UserInfo,
): Promise<{ deleted: boolean }> {
    return CallSkipAdminAPI({
        method: 'DELETE',
        path: `/credentials/${encodeURIComponent(vendorName)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminListAPIKeys(
    actingUser: SkipAdminActingUser,
    systemUser?: UserInfo,
    apiKeyOverride?: string,
): Promise<SkipAdminListAPIKeysResponse> {
    return CallSkipAdminAPI({
        method: 'GET',
        path: '/api-keys',
        actingUser,
        systemUser,
        apiKeyOverride,
    });
}

export function AdminCreateAPIKey(
    body: SkipAdminCreateAPIKeyRequest,
    systemUser?: UserInfo,
): Promise<SkipAdminCreateAPIKeyResponse> {
    return CallSkipAdminAPI({
        method: 'POST',
        path: '/api-keys',
        body,
        actingUser: body.actingUser,
        systemUser,
    });
}

export function AdminRevokeAPIKey(
    apiKeyID: string,
    body: SkipAdminRevokeAPIKeyRequest,
    systemUser?: UserInfo,
    apiKeyOverride?: string,
): Promise<SkipAdminRevokeAPIKeyResponse> {
    return CallSkipAdminAPI({
        method: 'DELETE',
        path: `/api-keys/${encodeURIComponent(apiKeyID)}`,
        body,
        actingUser: body.actingUser,
        systemUser,
        apiKeyOverride,
    });
}
