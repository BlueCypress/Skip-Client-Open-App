/**
 * P-256 ES256 signing key ring, callback registration proof minting (`askskip-callback-register`),
 * user callback JWT minting (`askskip-callback`), and `/admin/v1` assertion minting (`askskip-admin`).
 *
 * No `installId` exists (`3.1`, `3.10`): both `askskip-callback` user tokens and `askskip-admin`
 * assertions bind `aud` to the registered Skip API key ID (`apiKeyID`, returned by
 * `POST /callback/v1/register`).
 */
import {
    createHash,
    createPrivateKey,
    createPublicKey,
    createSign,
    createVerify,
    generateKeyPairSync,
    randomUUID,
    type JsonWebKey as NodeJsonWebKey,
} from 'node:crypto';
import { LogError, LogStatus, type UserInfo } from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import { getSkipConfig } from '@askskip/core';
import { HasSkipAdministratorRole } from '@askskip/core-entities/skip-admin';
import {
    SKIP_ADMIN_TOKEN_ISSUER,
    SKIP_CALLBACK_READ_SCOPE,
    SKIP_CALLBACK_REGISTER_TOKEN_ISSUER,
    SKIP_CALLBACK_SESSION_PREFIX,
    SKIP_CALLBACK_TOKEN_ISSUER,
    type SkipAdminActingUser,
    type SkipAdminTokenClaims,
    type SkipCallbackRegistrationProofClaims,
    type SkipCallbackTokenClaims,
    type SkipPublicJwk,
    type SkipSigningPublicKey,
} from '@askskip/types';

const API_KEY_CREDENTIAL_TYPE = 'API Key';
const DEFAULT_CALLBACK_TOKEN_LIFETIME_SECONDS = 3600;
const SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME = 'Skip Callback Signing Keys';

function configuredCallbackTokenLifetime(): number {
    const cfg = typeof getSkipConfig === 'function' ? getSkipConfig() : undefined;
    return cfg?.callbackTokenLifetimeSeconds ?? DEFAULT_CALLBACK_TOKEN_LIFETIME_SECONDS;
}

export interface StoredSigningKeyEntry {
    kid: string;
    privateKeyPem: string;
    publicKeyPem: string;
    publicJwk: SkipPublicJwk;
    createdAt: string;
}

export interface StoredPreviousKeyEntry {
    kid: string;
    /** Retained during overlap so `POST /callback/v1/register` rotation requests are signed by the currently pinned key (`3.1`, `3.2`). */
    privateKeyPem?: string;
    publicKeyPem: string;
    publicJwk: SkipPublicJwk;
    expiresAt: string;
}

export interface StoredSigningKeyRing {
    activeKey: StoredSigningKeyEntry;
    previousKey?: StoredPreviousKeyEntry;
    /** Maps Skip API key SHA-256 fingerprint (first 16 hex chars) -> registered Skip `apiKeyID` (`3.10`). */
    registeredApiKeyIDs?: Record<string, string>;
}

export interface DecodedUnverifiedJwt {
    header: { alg?: string; typ?: string; kid?: string };
    payload: Record<string, unknown>;
}

let inMemoryRing: StoredSigningKeyRing | null = null;
let currentRegisteredApiKeyID: string | null = null;
let signingKeyDeliveryConfirmed = false;
let initPromise: Promise<StoredSigningKeyRing> | null = null;

/** Computes a short non-secret fingerprint for a raw Skip API key to index per-key registrations. */
export function FingerprintSkipApiKey(rawSkipApiKey: string): string {
    return createHash('sha256').update(rawSkipApiKey.trim()).digest('hex').slice(0, 16);
}

/** Generates a fresh P-256 ES256 key entry. */
export function GenerateP256SigningKeyEntry(now = new Date()): StoredSigningKeyEntry {
    const kid = `skip-p256-${randomUUID()}`;
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const rawJwk = publicKey.export({ format: 'jwk' }) as NodeJsonWebKey;
    if (!rawJwk.x || !rawJwk.y) {
        throw new Error('Failed to export P-256 public JWK coordinates.');
    }
    const publicJwk: SkipPublicJwk = {
        kty: 'EC',
        crv: 'P-256',
        x: rawJwk.x,
        y: rawJwk.y,
        kid,
        alg: 'ES256',
        use: 'sig',
    };
    return { kid, privateKeyPem, publicKeyPem, publicJwk, createdAt: now.toISOString() };
}

/** Loads or creates the P-256 signing key ring in `MJ: Credentials` (falling back to in-memory if encryption is unconfigured in unit tests). */
export async function EnsureSkipCallbackSigningKeyRing(systemUser?: UserInfo): Promise<StoredSigningKeyRing> {
    if (inMemoryRing) return inMemoryRing;
    if (initPromise) return initPromise;
    initPromise = loadOrCreateKeyRing(systemUser).finally(() => {
        initPromise = null;
    });
    return initPromise;
}

async function loadOrCreateKeyRing(systemUser?: UserInfo): Promise<StoredSigningKeyRing> {
    if (systemUser && process.env.MJ_BASE_ENCRYPTION_KEY) {
        try {
            await CredentialEngine.Instance.Config(false, systemUser);
            const existing = CredentialEngine.Instance.getCredentialByName(
                API_KEY_CREDENTIAL_TYPE,
                SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
            );
            if (existing) {
                const loaded = await CredentialEngine.Instance.getCredential<{ apiKey: string }>(
                    SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
                    { contextUser: systemUser, subsystem: 'SkipClient' },
                );
                const parsed = parseStoredRing(loaded?.values?.apiKey);
                if (parsed) {
                    inMemoryRing = parsed;
                    hydrateActiveApiKeyIDFromRing(parsed);
                    signingKeyDeliveryConfirmed = Boolean(currentRegisteredApiKeyID);
                    return parsed;
                }
            }
            const created: StoredSigningKeyRing = {
                activeKey: GenerateP256SigningKeyEntry(),
                registeredApiKeyIDs: {},
            };
            await persistKeyRingInCredentialStore(created, existing?.ID, systemUser);
            inMemoryRing = created;
            signingKeyDeliveryConfirmed = false;
            LogStatus(`[skip-client] Initialized P-256 callback signing key ring (kid=${created.activeKey.kid}).`);
            return created;
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[skip-client] Could not persist "${SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME}" in CredentialEngine (${msg}); using ephemeral in-process key ring.`);
        }
    }

    const ephemeral: StoredSigningKeyRing = {
        activeKey: GenerateP256SigningKeyEntry(),
        registeredApiKeyIDs: {},
    };
    inMemoryRing = ephemeral;
    signingKeyDeliveryConfirmed = false;
    return ephemeral;
}

async function persistKeyRingInCredentialStore(
    ring: StoredSigningKeyRing,
    existingCredentialID: string | undefined,
    systemUser: UserInfo,
): Promise<void> {
    const payload = JSON.stringify(ring);
    if (existingCredentialID) {
        await CredentialEngine.Instance.updateCredential(existingCredentialID, { apiKey: payload }, systemUser);
        return;
    }
    await CredentialEngine.Instance.storeCredential(
        API_KEY_CREDENTIAL_TYPE,
        SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
        { apiKey: payload },
        {
            description:
                'P-256 ES256 signing keypair used to sign short-lived user callback, callback registration, and Skip Admin tokens.',
        },
        systemUser,
    );
}

function hydrateActiveApiKeyIDFromRing(ring: StoredSigningKeyRing): void {
    if (currentRegisteredApiKeyID) return;
    const configuredKey = typeof getSkipConfig === 'function' ? getSkipConfig()?.apiKey?.trim() : undefined;
    if (configuredKey && ring.registeredApiKeyIDs) {
        const match = ring.registeredApiKeyIDs[FingerprintSkipApiKey(configuredKey)];
        if (match) {
            currentRegisteredApiKeyID = match;
            return;
        }
    }
    const entries = Object.values(ring.registeredApiKeyIDs ?? {});
    if (entries.length === 1) {
        currentRegisteredApiKeyID = entries[0];
    }
}

/** Rotates the active P-256 key and retains the previous keypair for `overlapSeconds` (default 1 token lifetime). */
export async function RotateSkipCallbackSigningKey(
    systemUser?: UserInfo,
    overlapSeconds?: number,
): Promise<StoredSigningKeyRing> {
    const current = await EnsureSkipCallbackSigningKeyRing(systemUser);
    const lifetime = overlapSeconds ?? configuredCallbackTokenLifetime();
    const expiresAt = new Date(Date.now() + lifetime * 1000).toISOString();
    const rotated: StoredSigningKeyRing = {
        activeKey: GenerateP256SigningKeyEntry(),
        previousKey: {
            kid: current.activeKey.kid,
            privateKeyPem: current.activeKey.privateKeyPem,
            publicKeyPem: current.activeKey.publicKeyPem,
            publicJwk: { ...current.activeKey.publicJwk, expiresAt },
            expiresAt,
        },
        registeredApiKeyIDs: { ...(current.registeredApiKeyIDs ?? {}) },
    };
    inMemoryRing = rotated;
    signingKeyDeliveryConfirmed = false;

    if (systemUser && process.env.MJ_BASE_ENCRYPTION_KEY) {
        await CredentialEngine.Instance.Config(false, systemUser);
        const existing = CredentialEngine.Instance.getCredentialByName(
            API_KEY_CREDENTIAL_TYPE,
            SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
        );
        if (existing) {
            await persistKeyRingInCredentialStore(rotated, existing.ID, systemUser);
        }
    }
    return rotated;
}

/** Records the canonical Skip `apiKeyID` returned by `POST /callback/v1/register` (`3.10`). */
export function SetRegisteredSkipApiKeyID(apiKeyID: string, rawSkipApiKey?: string): void {
    const trimmed = apiKeyID.trim();
    if (!trimmed) return;
    currentRegisteredApiKeyID = trimmed;
    if (inMemoryRing) {
        const map = { ...(inMemoryRing.registeredApiKeyIDs ?? {}) };
        if (rawSkipApiKey?.trim()) {
            map[FingerprintSkipApiKey(rawSkipApiKey)] = trimmed;
        }
        inMemoryRing = { ...inMemoryRing, registeredApiKeyIDs: map };
    }
}

/** Persists the updated `registeredApiKeyIDs` mapping into `MJ: Credentials` when encryption is active. */
export async function PersistRegisteredSkipApiKeyID(
    apiKeyID: string,
    rawSkipApiKey: string,
    systemUser?: UserInfo,
): Promise<void> {
    await EnsureSkipCallbackSigningKeyRing(systemUser);
    SetRegisteredSkipApiKeyID(apiKeyID, rawSkipApiKey);
    if (inMemoryRing && systemUser && process.env.MJ_BASE_ENCRYPTION_KEY) {
        try {
            await CredentialEngine.Instance.Config(false, systemUser);
            const existing = CredentialEngine.Instance.getCredentialByName(
                API_KEY_CREDENTIAL_TYPE,
                SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
            );
            if (existing) {
                await persistKeyRingInCredentialStore(inMemoryRing, existing.ID, systemUser);
            }
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[skip-client] Could not persist registered apiKeyID in "${SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME}": ${msg}`);
        }
    }
}

/** Returns the registered Skip `apiKeyID` for `rawSkipApiKey` (or the active registered `apiKeyID`). */
export function GetRegisteredSkipApiKeyID(rawSkipApiKey?: string): string | null {
    if (rawSkipApiKey?.trim() && inMemoryRing?.registeredApiKeyIDs) {
        const byFp = inMemoryRing.registeredApiKeyIDs[FingerprintSkipApiKey(rawSkipApiKey)];
        if (byFp) return byFp;
    }
    return currentRegisteredApiKeyID;
}

/** Returns the PEM public key for `kid` if it matches the active key or a non-expired `previousKey`. */
export function GetSkipCallbackPublicKeyPem(kid: string | undefined, nowMs = Date.now()): string | null {
    const ring = inMemoryRing;
    if (!ring || !kid) return null;
    if (ring.activeKey.kid === kid) return ring.activeKey.publicKeyPem;
    if (ring.previousKey && ring.previousKey.kid === kid) {
        const expMs = Date.parse(ring.previousKey.expiresAt);
        if (!Number.isNaN(expMs) && expMs > nowMs) {
            return ring.previousKey.publicKeyPem;
        }
    }
    return null;
}

/** Public key ring payload to register with Skip Brain (`signingPublicKey`, with no `installId`). */
export function BuildPublicSigningKeyPayload(ring: StoredSigningKeyRing, nowMs = Date.now()): SkipSigningPublicKey {
    const keys: SkipPublicJwk[] = [ring.activeKey.publicJwk];
    if (ring.previousKey) {
        const expMs = Date.parse(ring.previousKey.expiresAt);
        if (!Number.isNaN(expMs) && expMs > nowMs) {
            keys.push(ring.previousKey.publicJwk);
        }
    }
    return { keys };
}

/** Canonical SHA-256 digest over a `POST /callback/v1/register` payload (`3.1`, `3.2`). */
export function ComputeCallbackRegistrationBodySha256(input: {
    callingServerURL: string;
    callingServerAPIKey?: string;
    signingPublicKey: { keys: ReadonlyArray<{ kid: string }> };
}): string {
    const canonical = JSON.stringify({
        callingServerURL: input.callingServerURL.trim(),
        callingServerAPIKey: input.callingServerAPIKey ?? '',
        kids: input.signingPublicKey.keys.map(k => k.kid),
    });
    return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Mints the short-lived ES256 `x-skip-registration-proof` header for `POST /callback/v1/register`.
 * When `signWithPreviousKey` is true (key rotation), signs with `ring.previousKey` so Skip Brain can
 * verify the rotation against the currently pinned public key (`3.1`, `3.2`).
 */
export async function MintSkipCallbackRegistrationProof(options: {
    callingServerURL: string;
    callingServerAPIKey?: string;
    signingPublicKey: { keys: ReadonlyArray<{ kid: string }> };
    apiKeyID?: string;
    signWithPreviousKey?: boolean;
    lifetimeSeconds?: number;
    nowSeconds?: number;
    systemUser?: UserInfo;
}): Promise<string> {
    const ring = await EnsureSkipCallbackSigningKeyRing(options.systemUser);
    const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? 300;
    const signerKey = resolveRegistrationSignerKey(ring, options.signWithPreviousKey === true);
    const claims: SkipCallbackRegistrationProofClaims = {
        iss: SKIP_CALLBACK_REGISTER_TOKEN_ISSUER,
        sub: 'callback-register',
        ...(options.apiKeyID ? { aud: options.apiKeyID } : {}),
        bodySha256: ComputeCallbackRegistrationBodySha256(options),
        iat,
        exp: iat + lifetime,
        jti: randomUUID(),
    };
    return signEs256Jwt(claims as unknown as Record<string, unknown>, signerKey);
}

function resolveRegistrationSignerKey(
    ring: StoredSigningKeyRing,
    signWithPreviousKey: boolean,
): Pick<StoredSigningKeyEntry, 'kid' | 'privateKeyPem'> {
    if (signWithPreviousKey) {
        if (!ring.previousKey?.privateKeyPem) {
            throw new Error('Cannot sign rotation proof with previous key: no previous private key is retained.');
        }
        return { kid: ring.previousKey.kid, privateKeyPem: ring.previousKey.privateKeyPem };
    }
    return ring.activeKey;
}

export async function GetUnconfirmedSigningPublicKey(systemUser?: UserInfo): Promise<SkipSigningPublicKey | undefined> {
    const ring = await EnsureSkipCallbackSigningKeyRing(systemUser);
    if (signingKeyDeliveryConfirmed) return undefined;
    return BuildPublicSigningKeyPayload(ring);
}

export async function GetActiveSigningPublicKey(systemUser?: UserInfo): Promise<SkipSigningPublicKey> {
    const ring = await EnsureSkipCallbackSigningKeyRing(systemUser);
    return BuildPublicSigningKeyPayload(ring);
}

export function IsSigningPublicKeyConfirmed(): boolean {
    return signingKeyDeliveryConfirmed;
}

export function ConfirmSigningPublicKeyDelivered(): void {
    signingKeyDeliveryConfirmed = true;
}

export function MarkSigningPublicKeyUnconfirmed(): void {
    signingKeyDeliveryConfirmed = false;
}

/** Test helper: resets in-memory key ring and registered `apiKeyID` state between unit tests. */
export function ResetSkipCallbackSigningKeyRingForTests(ring: StoredSigningKeyRing | null = null): void {
    inMemoryRing = ring;
    currentRegisteredApiKeyID = null;
    signingKeyDeliveryConfirmed = false;
    initPromise = null;
}

/** Mints an ES256 `askskip-callback` JWT for `contextUser` (`aud = apiKeyID`, signed `isSkipAdministrator`). */
export async function MintSkipCallbackUserToken(options: {
    contextUser: UserInfo;
    apiKeyID?: string;
    requestId?: string;
    lifetimeSeconds?: number;
    nowSeconds?: number;
    systemUser?: UserInfo;
}): Promise<string> {
    const ring = await EnsureSkipCallbackSigningKeyRing(options.systemUser);
    const aud = (options.apiKeyID ?? currentRegisteredApiKeyID ?? '').trim();
    if (!aud) {
        throw new Error('Cannot mint Skip callback user token before callback registration assigns apiKeyID.');
    }
    const reqId = options.requestId ?? randomUUID();
    const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? configuredCallbackTokenLifetime();
    const claims: SkipCallbackTokenClaims = {
        iss: SKIP_CALLBACK_TOKEN_ISSUER,
        aud,
        sub: options.contextUser.ID,
        email: options.contextUser.Email,
        isSkipAdministrator: HasSkipAdministratorRole(options.contextUser),
        sessionId: `${SKIP_CALLBACK_SESSION_PREFIX}${reqId}`,
        jti: reqId,
        scope: SKIP_CALLBACK_READ_SCOPE,
        iat,
        exp: iat + lifetime,
    };
    return signEs256Jwt(claims as unknown as Record<string, unknown>, ring.activeKey);
}

/** Mints a short-lived (5-minute) ES256 `askskip-admin` JWT for `/admin/v1` requests (`aud = apiKeyID`). */
export async function MintSkipAdminToken(options: {
    actingUser?: SkipAdminActingUser;
    apiKeyID?: string;
    lifetimeSeconds?: number;
    nowSeconds?: number;
    systemUser?: UserInfo;
}): Promise<string> {
    const ring = await EnsureSkipCallbackSigningKeyRing(options.systemUser);
    const aud = (options.apiKeyID ?? currentRegisteredApiKeyID ?? '').trim();
    if (!aud) {
        throw new Error('Cannot mint Skip admin assertion before callback registration assigns apiKeyID.');
    }
    const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? 300;
    const claims: SkipAdminTokenClaims = {
        iss: SKIP_ADMIN_TOKEN_ISSUER,
        aud,
        sub: options.actingUser?.mjUserID ?? 'system-hook',
        ...(options.actingUser?.email ? { email: options.actingUser.email } : {}),
        isSkipAdministrator: true,
        iat,
        exp: iat + lifetime,
        jti: randomUUID(),
    };
    return signEs256Jwt(claims as unknown as Record<string, unknown>, ring.activeKey);
}

/** Fast unverified JWT decode for pre-auth issuer routing (`null` if malformed). */
export function DecodeUnverifiedJwt(token: string): DecodedUnverifiedJwt | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
        const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as unknown;
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown;
        if (!header || typeof header !== 'object' || Array.isArray(header)) return null;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
        return {
            header: header as DecodedUnverifiedJwt['header'],
            payload: payload as Record<string, unknown>,
        };
    } catch {
        return null;
    }
}

/** Cryptographically verifies an ES256 JWT against a PEM public key or `SkipPublicJwk`. */
export function VerifyEs256JwtSignature(token: string, key: string | SkipPublicJwk): DecodedUnverifiedJwt | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const decoded = DecodeUnverifiedJwt(token);
    if (!decoded || decoded.header.alg !== 'ES256') return null;
    try {
        const pubKey = typeof key === 'string'
            ? createPublicKey(key)
            : createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: key.x, y: key.y }, format: 'jwk' });
        const verifier = createVerify('SHA256');
        verifier.update(`${parts[0]}.${parts[1]}`);
        verifier.end();
        const sig = Buffer.from(parts[2], 'base64url');
        if (!verifier.verify({ key: pubKey, dsaEncoding: 'ieee-p1363' }, sig)) {
            return null;
        }
        return decoded;
    } catch {
        return null;
    }
}

function signEs256Jwt(
    payload: Record<string, unknown>,
    key: Pick<StoredSigningKeyEntry, 'kid' | 'privateKeyPem'>,
): string {
    const headerSegment = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: key.kid })).toString('base64url');
    const payloadSegment = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signingInput = `${headerSegment}.${payloadSegment}`;
    const privKey = createPrivateKey(key.privateKeyPem);
    const signer = createSign('SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign({ key: privKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${signingInput}.${signature}`;
}

function parseStoredRing(raw: string | undefined): StoredSigningKeyRing | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<StoredSigningKeyRing>;
        if (
            typeof parsed?.activeKey?.kid === 'string' &&
            typeof parsed.activeKey?.privateKeyPem === 'string' &&
            typeof parsed.activeKey?.publicKeyPem === 'string' &&
            parsed.activeKey?.publicJwk
        ) {
            return {
                activeKey: parsed.activeKey,
                ...(parsed.previousKey ? { previousKey: parsed.previousKey } : {}),
                registeredApiKeyIDs:
                    parsed.registeredApiKeyIDs && typeof parsed.registeredApiKeyIDs === 'object'
                        ? parsed.registeredApiKeyIDs
                        : {},
            };
        }
    } catch {
        return null;
    }
    return null;
}
