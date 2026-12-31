/**
 * `SkipCallbackAuthProvider` (`@RegisterClass(BaseAuthProvider, 'skip-callback')`):
 * Verifies per-request ES256 user callback JWTs (`iss: 'askskip-callback'`, `aud: apiKeyID`)
 * minted by this client MJAPI instance using its local P-256 public key ring (`3.10`).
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
    GetRegisteredSkipApiKeyID,
    GetSkipCallbackPublicKeyPem,
    SetRegisteredSkipApiKeyID,
} from './skip-callback-tokens.js';

const SKIP_CALLBACK_AUTH_PROVIDER_ID = 'A5FEBB36-2D1E-4456-A8A2-E1FE95DD2A48';
const UNREGISTERED_CALLBACK_AUDIENCE = 'unregistered-skip-callback-audience';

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
 * Ensures the P-256 signing key ring is initialized and registers `SkipCallbackAuthProvider`
 * in `AuthProviderFactory`. If a previously persisted `Audience` (`apiKeyID`) exists on the
 * `MJ: Authentication Providers` row, restores it into memory (`3.10`).
 */
export async function EnsureSkipCallbackAuthProviderRegistered(
    provider: IMetadataProvider,
    systemUser: UserInfo,
): Promise<void> {
    await EnsureSkipCallbackSigningKeyRing(systemUser);
    let audience = GetRegisteredSkipApiKeyID() ?? '';

    try {
        const hasEntity = provider.Entities?.some(e => e.Name === 'MJ: Authentication Providers');
        if (hasEntity) {
            const entity = await provider.GetEntityObject<MJAuthenticationProviderEntity>(
                'MJ: Authentication Providers',
                systemUser,
            );
            const loaded = await entity.InnerLoad(CompositeKey.FromID(SKIP_CALLBACK_AUTH_PROVIDER_ID));
            if (loaded && entity.Audience && entity.Audience !== UNREGISTERED_CALLBACK_AUDIENCE && !audience) {
                audience = entity.Audience.trim();
                SetRegisteredSkipApiKeyID(audience);
            }
        }
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Could not read "Skip Callback" Authentication Provider row: ${msg}`);
    }

    await SyncSkipCallbackAuthProviderAudience(audience || UNREGISTERED_CALLBACK_AUDIENCE, provider, systemUser);
}

/**
 * Updates `SkipCallbackAuthProvider`'s `Audience` (`apiKeyID`) both in `AuthProviderFactory`
 * and on the `MJ: Authentication Providers` database row (`3.10`).
 */
export async function SyncSkipCallbackAuthProviderAudience(
    audience: string,
    provider?: IMetadataProvider,
    systemUser?: UserInfo,
): Promise<void> {
    const effectiveAud = audience.trim() || UNREGISTERED_CALLBACK_AUDIENCE;
    const instance = new SkipCallbackAuthProvider({
        name: SKIP_CALLBACK_PROVIDER_NAME,
        type: SKIP_CALLBACK_DRIVER_CLASS,
        issuer: SKIP_CALLBACK_TOKEN_ISSUER,
        audience: effectiveAud,
        jwksUri: SKIP_CALLBACK_PLACEHOLDER_JWKS_URI,
    });
    AuthProviderFactory.Instance.Register(instance);

    if (!provider || !systemUser) return;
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
            entity.Audience = effectiveAud;
            entity.JWKSUri = SKIP_CALLBACK_PLACEHOLDER_JWKS_URI;
            entity.Status = 'Active';
            entity.IsDefault = false;
            entity.ClientVisible = false;
            entity.Sequence = 999;
            await entity.Save();
            LogStatus(`[skip-client] Created "Skip Callback" Authentication Provider row (Audience=${effectiveAud}).`);
            return;
        }

        if (
            entity.Audience !== effectiveAud ||
            entity.ClientVisible !== false ||
            entity.DriverClass !== SKIP_CALLBACK_DRIVER_CLASS ||
            !entity.JWKSUri
        ) {
            entity.Audience = effectiveAud;
            entity.ClientVisible = false;
            entity.DriverClass = SKIP_CALLBACK_DRIVER_CLASS;
            entity.Issuer = SKIP_CALLBACK_TOKEN_ISSUER;
            entity.JWKSUri = entity.JWKSUri || SKIP_CALLBACK_PLACEHOLDER_JWKS_URI;
            await entity.Save();
            LogStatus(`[skip-client] Updated "Skip Callback" Authentication Provider Audience=${effectiveAud}.`);
        }
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Could not update "Skip Callback" Authentication Provider row: ${msg}`);
    }
}
