/**
 * Per-install P-256 ES256 signing key ring, user callback JWT minting (`askskip-callback`),
 * and `/admin/v1` assertion minting (`askskip-admin`).
 *
 * Uses Node's built-in `node:crypto` with IEEE-P1363 ECDSA encoding so ES256 JWTs verify
 * identically under `jsonwebtoken` (RFC 7518) with zero extra runtime dependencies.
 */
import {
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
import {
    SKIP_ADMIN_TOKEN_ISSUER,
    SKIP_CALLBACK_READ_SCOPE,
    SKIP_CALLBACK_SESSION_PREFIX,
    SKIP_CALLBACK_TOKEN_ISSUER,
    type SkipAdminActingUser,
    type SkipAdminTokenClaims,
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
    publicKeyPem: string;
    publicJwk: SkipPublicJwk;
    expiresAt: string;
}

export interface StoredSigningKeyRing {
    installId: string;
    activeKey: StoredSigningKeyEntry;
    previousKey?: StoredPreviousKeyEntry;
}

export interface DecodedUnverifiedJwt {
    header: { alg?: string; typ?: string; kid?: string };
    payload: Record<string, unknown>;
}

let inMemoryRing: StoredSigningKeyRing | null = null;
let signingKeyDeliveryConfirmed = false;
let initPromise: Promise<StoredSigningKeyRing> | null = null;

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

/** Loads or creates the per-install P-256 signing key ring in `MJ: Credentials` (falling back to in-memory if encryption is unconfigured in unit tests). */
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
                    signingKeyDeliveryConfirmed = true;
                    return parsed;
                }
            }
            const created: StoredSigningKeyRing = {
                installId: randomUUID().toUpperCase(),
                activeKey: GenerateP256SigningKeyEntry(),
            };
            const payload = JSON.stringify(created);
            if (existing) {
                await CredentialEngine.Instance.updateCredential(existing.ID, { apiKey: payload }, systemUser);
            } else {
                await CredentialEngine.Instance.storeCredential(
                    API_KEY_CREDENTIAL_TYPE,
                    SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
                    { apiKey: payload },
                    {
                        description:
                            'Per-install P-256 ES256 signing keypair and installId used to sign short-lived user callback and Skip Admin tokens.',
                    },
                    systemUser,
                );
            }
            inMemoryRing = created;
            signingKeyDeliveryConfirmed = false;
            LogStatus(`[skip-client] Initialized P-256 callback signing key ring (installId=${created.installId}, kid=${created.activeKey.kid}).`);
            return created;
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[skip-client] Could not persist "${SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME}" in CredentialEngine (${msg}); using ephemeral in-process key ring.`);
        }
    }

    const ephemeral: StoredSigningKeyRing = {
        installId: randomUUID().toUpperCase(),
        activeKey: GenerateP256SigningKeyEntry(),
    };
    inMemoryRing = ephemeral;
    signingKeyDeliveryConfirmed = false;
    return ephemeral;
}

/** Rotates the active P-256 key and retains the previous public key for `overlapSeconds` (default 1 token lifetime). */
export async function RotateSkipCallbackSigningKey(
    systemUser?: UserInfo,
    overlapSeconds?: number,
): Promise<StoredSigningKeyRing> {
    const current = await EnsureSkipCallbackSigningKeyRing(systemUser);
    const lifetime = overlapSeconds ?? configuredCallbackTokenLifetime();
    const expiresAt = new Date(Date.now() + lifetime * 1000).toISOString();
    const rotated: StoredSigningKeyRing = {
        installId: current.installId,
        activeKey: GenerateP256SigningKeyEntry(),
        previousKey: {
            kid: current.activeKey.kid,
            publicKeyPem: current.activeKey.publicKeyPem,
            publicJwk: { ...current.activeKey.publicJwk, expiresAt },
            expiresAt,
        },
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
            await CredentialEngine.Instance.updateCredential(
                existing.ID,
                { apiKey: JSON.stringify(rotated) },
                systemUser,
            );
        }
    }
    return rotated;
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

export function GetCurrentInstallId(): string | null {
    return inMemoryRing?.installId ?? null;
}

/** Public key ring payload to send to Skip Brain (`callingServerSigningPublicKey` / `signingPublicKey`). */
export function BuildPublicSigningKeyPayload(ring: StoredSigningKeyRing, nowMs = Date.now()): SkipSigningPublicKey {
    const keys: SkipPublicJwk[] = [ring.activeKey.publicJwk];
    if (ring.previousKey) {
        const expMs = Date.parse(ring.previousKey.expiresAt);
        if (!Number.isNaN(expMs) && expMs > nowMs) {
            keys.push(ring.previousKey.publicJwk);
        }
    }
    return { installId: ring.installId, keys };
}

/** Returns the public key ring only when newly generated/rotated and not yet confirmed delivered to Skip Brain. */
export async function GetUnconfirmedSigningPublicKey(systemUser?: UserInfo): Promise<SkipSigningPublicKey | undefined> {
    const ring = await EnsureSkipCallbackSigningKeyRing(systemUser);
    if (signingKeyDeliveryConfirmed) return undefined;
    return BuildPublicSigningKeyPayload(ring);
}

/** Always returns the current public key ring (used on initial `/admin/v1` bootstrap/retry). */
export async function GetActiveSigningPublicKey(systemUser?: UserInfo): Promise<SkipSigningPublicKey> {
    const ring = await EnsureSkipCallbackSigningKeyRing(systemUser);
    return BuildPublicSigningKeyPayload(ring);
}

export function ConfirmSigningPublicKeyDelivered(): void {
    signingKeyDeliveryConfirmed = true;
}

export function MarkSigningPublicKeyUnconfirmed(): void {
    signingKeyDeliveryConfirmed = false;
}

/** Test helper: resets in-memory key ring state between unit tests. */
export function ResetSkipCallbackSigningKeyRingForTests(ring: StoredSigningKeyRing | null = null): void {
    inMemoryRing = ring;
    signingKeyDeliveryConfirmed = false;
    initPromise = null;
}

/** Mints an ES256 `askskip-callback` JWT for `contextUser`. */
export async function MintSkipCallbackUserToken(options: {
    contextUser: UserInfo;
    requestId?: string;
    lifetimeSeconds?: number;
    nowSeconds?: number;
    systemUser?: UserInfo;
}): Promise<string> {
    const ring = await EnsureSkipCallbackSigningKeyRing(options.systemUser);
    const reqId = options.requestId ?? randomUUID();
    const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? configuredCallbackTokenLifetime();
    const claims: SkipCallbackTokenClaims = {
        iss: SKIP_CALLBACK_TOKEN_ISSUER,
        aud: ring.installId,
        sub: options.contextUser.ID,
        email: options.contextUser.Email,
        sessionId: `${SKIP_CALLBACK_SESSION_PREFIX}${reqId}`,
        jti: reqId,
        scope: SKIP_CALLBACK_READ_SCOPE,
        iat,
        exp: iat + lifetime,
    };
    return signEs256Jwt(claims as unknown as Record<string, unknown>, ring.activeKey);
}

/** Mints a short-lived (5-minute) ES256 `askskip-admin` JWT for `/admin/v1` requests (`x-skip-admin-token`). */
export async function MintSkipAdminToken(options: {
    actingUser?: SkipAdminActingUser;
    lifetimeSeconds?: number;
    nowSeconds?: number;
    systemUser?: UserInfo;
}): Promise<string> {
    const ring = await EnsureSkipCallbackSigningKeyRing(options.systemUser);
    const iat = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    const lifetime = options.lifetimeSeconds ?? 300;
    const claims: SkipAdminTokenClaims = {
        iss: SKIP_ADMIN_TOKEN_ISSUER,
        aud: ring.installId,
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

function signEs256Jwt(payload: Record<string, unknown>, key: StoredSigningKeyEntry): string {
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
            typeof parsed?.installId === 'string' &&
            parsed.installId.length > 0 &&
            typeof parsed.activeKey?.kid === 'string' &&
            typeof parsed.activeKey?.privateKeyPem === 'string' &&
            typeof parsed.activeKey?.publicKeyPem === 'string' &&
            parsed.activeKey?.publicJwk
        ) {
            return parsed as StoredSigningKeyRing;
        }
    } catch {
        return null;
    }
    return null;
}
