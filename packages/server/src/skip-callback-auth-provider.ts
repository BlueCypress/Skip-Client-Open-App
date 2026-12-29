/**
 * `SkipCallbackAuthProvider` (`@RegisterClass(BaseAuthProvider, 'skip-callback')`):
 * Verifies per-request ES256 user callback JWTs (`iss: 'askskip-callback'`) minted by this
 * client MJAPI instance using its local P-256 public key ring.
 */
import { AuthProviderFactory, BaseAuthProvider } from '@memberjunction/auth-providers';
import {
    CompositeKey,
    LogError,
    LogStatus,
    type AuthProviderConfig,
    type AuthUserInfo,
    type IMetadataProvider,
    type UserInfo,
} from '@memberjunction/core';
import type { MJAuthenticationProviderEntity } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { SKIP_CALLBACK_TOKEN_ISSUER } from '@askskip/types';
import {
    EnsureSkipCallbackSigningKeyRing,
    GetSkipCallbackPublicKeyPem,
} from './skip-callback-tokens.js';

const SKIP_CALLBACK_AUTH_PROVIDER_ID = 'A5FEBB36-2D1E-4456-A8A2-E1FE95DD2A48';

export const SKIP_CALLBACK_DRIVER_CLASS = 'skip-callback';
export const SKIP_CALLBACK_PROVIDER_NAME = 'Skip Callback';
export const SKIP_CALLBACK_PLACEHOLDER_JWKS_URI = 'https://callback.askskip.invalid/.well-known/jwks.json';

interface JwtHeaderLike {
    alg?: string;
    kid?: string;
}

type SigningKeyCallbackLike = (err: Error | null, signingKey?: string) => void;

@RegisterClass(BaseAuthProvider, SKIP_CALLBACK_DRIVER_CLASS)
export class SkipCallbackAuthProvider extends BaseAuthProvider {
    constructor(config: AuthProviderConfig) {
        // BaseAuthProvider constructor runs `this.jwksUri.startsWith('https')` unconditionally on MJ 6.2.2 (`H1`).
        super({
            ...config,
            jwksUri: config.jwksUri || SKIP_CALLBACK_PLACEHOLDER_JWKS_URI,
        });
    }

    override validateConfig(): boolean {
        return Boolean(this.name && this.issuer && this.audience);
    }

    override getSigningKey(header: JwtHeaderLike, callback: SigningKeyCallbackLike): void {
        if (header.alg && header.alg !== 'ES256') {
            callback(new Error(`SkipCallbackAuthProvider only accepts ES256 tokens; received alg="${header.alg}".`));
            return;
        }
        const pem = GetSkipCallbackPublicKeyPem(header.kid);
        if (!pem) {
            callback(new Error(`Unknown or expired Skip callback signing key kid="${header.kid ?? ''}".`));
            return;
        }
        callback(null, pem);
    }

    override extractUserInfo(payload: Record<string, unknown>): AuthUserInfo {
        const email = typeof payload['email'] === 'string' ? payload['email'].trim() : undefined;
        // Omit firstName/lastName so `autoCreateNewUsers` on MJ 6.2.2 never creates phantom users from callback JWTs.
        return { email };
    }
}

/**
 * Ensures the P-256 signing key ring is initialized, syncs `Audience = installId` onto the seeded
 * `MJ: Authentication Providers` row so future startups validate `aud` automatically, and registers
 * the live `SkipCallbackAuthProvider` instance in `AuthProviderFactory` immediately (`H1`).
 */
export async function EnsureSkipCallbackAuthProviderRegistered(
    provider: IMetadataProvider,
    systemUser: UserInfo,
): Promise<void> {
    const ring = await EnsureSkipCallbackSigningKeyRing(systemUser);

    const instance = new SkipCallbackAuthProvider({
        name: SKIP_CALLBACK_PROVIDER_NAME,
        type: SKIP_CALLBACK_DRIVER_CLASS,
        issuer: SKIP_CALLBACK_TOKEN_ISSUER,
        audience: ring.installId,
        jwksUri: SKIP_CALLBACK_PLACEHOLDER_JWKS_URI,
    });
    AuthProviderFactory.Instance.Register(instance);

    try {
        const hasEntity = provider.Entities?.some(e => e.Name === 'MJ: Authentication Providers');
        if (!hasEntity) return;

        const entity = await provider.GetEntityObject<MJAuthenticationProviderEntity>(
            'MJ: Authentication Providers',
            systemUser,
        );
        const loaded = await entity.InnerLoad(CompositeKey.FromID(SKIP_CALLBACK_AUTH_PROVIDER_ID));
        if (!loaded) {
            entity.NewRecord();
            entity.ID = SKIP_CALLBACK_AUTH_PROVIDER_ID;
            entity.Name = SKIP_CALLBACK_PROVIDER_NAME;
            entity.Description = 'Verifies per-request ES256 user callback JWTs minted by the Skip Client Open App.';
            entity.DriverClass = SKIP_CALLBACK_DRIVER_CLASS;
            entity.Issuer = SKIP_CALLBACK_TOKEN_ISSUER;
            entity.Audience = ring.installId;
            entity.JWKSUri = SKIP_CALLBACK_PLACEHOLDER_JWKS_URI;
            entity.Status = 'Active';
            entity.IsDefault = false;
            entity.ClientVisible = false;
            entity.Sequence = 999;
            await entity.Save();
            LogStatus(`[skip-client] Created "Skip Callback" Authentication Provider row (Audience=${ring.installId}).`);
            return;
        }

        if (
            entity.Audience !== ring.installId ||
            entity.ClientVisible !== false ||
            entity.DriverClass !== SKIP_CALLBACK_DRIVER_CLASS ||
            !entity.JWKSUri
        ) {
            entity.Audience = ring.installId;
            entity.ClientVisible = false;
            entity.DriverClass = SKIP_CALLBACK_DRIVER_CLASS;
            entity.Issuer = SKIP_CALLBACK_TOKEN_ISSUER;
            entity.JWKSUri = entity.JWKSUri || SKIP_CALLBACK_PLACEHOLDER_JWKS_URI;
            await entity.Save();
            LogStatus(`[skip-client] Updated "Skip Callback" Authentication Provider Audience=${ring.installId}.`);
        }
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Could not update "Skip Callback" Authentication Provider row: ${msg}`);
    }
}
