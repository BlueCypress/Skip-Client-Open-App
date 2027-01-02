/**
 * Pre-auth HTTP middleware gate for `askskip-callback` user JWTs (`callback-user-tokens.md` §3.3.4).
 *
 * Runs BEFORE MemberJunction's `CreateUnifiedAuthMiddleware` (and therefore BEFORE `AuthCache`!).
 * Non-Skip requests pass through immediately. Any request carrying a Bearer token with
 * `iss === 'askskip-callback'` must:
 *  1. Be an HTTP `POST` to the configured GraphQL endpoint (blocks REST `/api/v1/*`, `/oauth/*`,
 *     `/magic-link/*`, `/realtime/*`, `/mcp`, `/a2a`, and `GET /graphql` — `C3`).
 *  2. Not also carry `X-API-Key` (which would suppress MJ's Bearer path and run as Skip Service — `H2`).
 *  3. Carry an unrevoked/unexpired `kid`, matching `aud`, `scope === 'skip:callback:read'`,
 *     `sessionId` prefixed with `'askskip-callback:'`, and `exp > now` (defeating `AuthCache`'s
 *     60-minute TTL extension of expired or rotated tokens — `H4`).
 *  4. Carry a valid `x-skip-callback-key` belonging to the `Skip Service Account` (`C3`).
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { GetAPIKeyEngine } from '@memberjunction/api-keys';
import { UUIDsEqual } from '@memberjunction/global';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import { getSkipConfig } from '@askskip/core';
import {
    SKIP_CALLBACK_KEY_HEADER,
    SKIP_CALLBACK_READ_SCOPE,
    SKIP_CALLBACK_SESSION_PREFIX,
    SKIP_CALLBACK_TOKEN_ISSUER,
} from '@askskip/types';
import { RunWithSkipCallbackContext } from './skip-callback-context.js';
import {
    DecodeUnverifiedJwt,
    GetRegisteredSkipApiKeyID,
    GetSkipCallbackPublicKeyPem,
} from './skip-callback-tokens.js';
import { FindSkipServiceUser } from './skip-service-user.js';

const CALLBACK_CHECKED_SCOPES = ['query:test', 'query:profile', 'agent:artifact_read', 'view:run', 'query:run'] as const;

export function CreateSkipCallbackPreAuthMiddleware(): RequestHandler {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        const bearer = extractBearerToken(req);
        if (!bearer) {
            next();
            return;
        }

        const decoded = DecodeUnverifiedJwt(bearer);
        if (!decoded || decoded.payload['iss'] !== SKIP_CALLBACK_TOKEN_ISSUER) {
            next();
            return;
        }

        if (req.headers['x-api-key']) {
            res.status(401).json({
                error: 'Invalid callback authentication',
                message: 'Skip user-token callbacks must use x-skip-callback-key, not X-API-Key.',
            });
            return;
        }

        const graphqlPath = normalizeGraphqlPath(getSkipConfig().graphqlRootPath);
        const reqPath = normalizeRequestPath(req.path);
        const isGraphqlEndpoint = reqPath === graphqlPath || reqPath === '/graphql';
        if (req.method !== 'POST' || !isGraphqlEndpoint) {
            res.status(403).json({
                error: 'Forbidden',
                message: 'Skip callback user tokens are only valid for HTTP POST requests to the GraphQL endpoint.',
            });
            return;
        }

        const claimError = validateCallbackTokenClaims(decoded);
        if (claimError) {
            res.status(401).json({ error: 'Invalid callback token', message: claimError });
            return;
        }

        const rawCallbackKey = readHeaderString(req, SKIP_CALLBACK_KEY_HEADER);
        if (!rawCallbackKey) {
            res.status(401).json({
                error: 'Callback key required',
                message: `Skip user-token callbacks require the ${SKIP_CALLBACK_KEY_HEADER} header.`,
            });
            return;
        }

        const systemUser = UserCache.Instance.GetSystemUser();
        const serviceUser = FindSkipServiceUser();
        if (!systemUser || !serviceUser) {
            res.status(503).json({
                error: 'Skip callback unavailable',
                message: 'Skip Service Account or system user cache is not initialized yet.',
            });
            return;
        }

        const keyEngine = GetAPIKeyEngine();
        const keyResult = await keyEngine.ValidateAPIKey(
            {
                RawKey: rawCallbackKey,
                ApplicationName: 'MJAPI',
                Endpoint: graphqlPath,
                Method: 'POST',
                Operation: 'SkipUserTokenCallback',
                StatusCode: 200,
                IPAddress: req.ip,
                UserAgent: readHeaderString(req, 'user-agent') ?? undefined,
            },
            systemUser,
        );

        if (!keyResult.IsValid || !keyResult.APIKeyHash || !UUIDsEqual(keyResult.User?.ID, serviceUser.ID)) {
            res.status(401).json({
                error: 'Invalid callback key',
                message: 'The supplied x-skip-callback-key is invalid, expired, or does not belong to the Skip Service Account.',
            });
            return;
        }

        const grantedScopes = await resolveGrantedCallbackScopes(keyResult.APIKeyHash, systemUser);
        // Stamp x-session-id from the verified JWT sessionId claim so MJServer's
        // CreateUnifiedAuthMiddleware populates userPayload.sessionId with the
        // `askskip-callback:` prefix required by IsVerifiedSkipUserCallbackCaller.
        req.headers['x-session-id'] = String(decoded.payload['sessionId']);
        RunWithSkipCallbackContext(
            {
                IsSkipCallback: true,
                AuthMode: 'user-token',
                ExpectedSub: String(decoded.payload['sub']),
                ExpectedEmail: String(decoded.payload['email']),
                APIKeyHash: keyResult.APIKeyHash,
                APIKeyID: (keyResult as { APIKeyId?: string }).APIKeyId ?? '',
                GrantedScopes: grantedScopes,
            },
            () => next(),
        );
    };
}

function validateCallbackTokenClaims(decoded: {
    header: { alg?: string; kid?: string };
    payload: Record<string, unknown>;
}): string | null {
    if (decoded.header.alg !== 'ES256') {
        return `Unsupported callback token algorithm "${decoded.header.alg ?? ''}"; ES256 is required.`;
    }
    if (!GetSkipCallbackPublicKeyPem(decoded.header.kid)) {
        return 'Callback token signing key (kid) is unknown or expired.';
    }
    const expectedAud = GetRegisteredSkipApiKeyID();
    const tokenAud = typeof decoded.payload['aud'] === 'string' ? decoded.payload['aud'].trim() : '';
    if (!expectedAud || !tokenAud || !UUIDsEqual(tokenAud, expectedAud)) {
        return 'Callback token audience does not match the registered Skip API key ID.';
    }
    if (decoded.payload['scope'] !== SKIP_CALLBACK_READ_SCOPE) {
        return `Callback token scope must be "${SKIP_CALLBACK_READ_SCOPE}".`;
    }
    const sessionId = decoded.payload['sessionId'];
    if (typeof sessionId !== 'string' || !sessionId.startsWith(SKIP_CALLBACK_SESSION_PREFIX)) {
        return 'Callback token is missing required callback sessionId.';
    }
    const sub = decoded.payload['sub'];
    const email = decoded.payload['email'];
    if (typeof sub !== 'string' || !sub.trim() || typeof email !== 'string' || !email.trim()) {
        return 'Callback token is missing required user identity claims (sub/email).';
    }
    const exp = decoded.payload['exp'];
    if (typeof exp !== 'number' || !Number.isFinite(exp) || exp * 1000 <= Date.now()) {
        return 'Callback token has expired.';
    }
    return null;
}

async function resolveGrantedCallbackScopes(apiKeyHash: string, systemUser: NonNullable<ReturnType<typeof UserCache.Instance.GetSystemUser>>): Promise<Set<string>> {
    const engine = GetAPIKeyEngine();
    const granted = new Set<string>();
    for (const scopePath of CALLBACK_CHECKED_SCOPES) {
        try {
            const auth = await engine.Authorize(apiKeyHash, 'MJAPI', scopePath, '*', systemUser);
            if (auth.Allowed) {
                granted.add(scopePath);
            }
        } catch {
            // Leave scope ungranted on authorization evaluation error (fail closed).
        }
    }
    return granted;
}

function extractBearerToken(req: Request): string | null {
    const header = readHeaderString(req, 'authorization');
    if (!header) return null;
    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    return match ? match[1] : null;
}

function readHeaderString(req: Request, name: string): string | null {
    const raw = req.headers[name.toLowerCase()];
    if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim();
    return null;
}

function normalizeGraphqlPath(configured: string | undefined): string {
    const raw = (configured || process.env.GRAPHQL_ROOT_PATH || '/graphql').trim();
    const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
    return withLeading.length > 1 ? withLeading.replace(/\/+$/, '') : withLeading;
}

function normalizeRequestPath(reqPath: string): string {
    const clean = (reqPath || '/').trim();
    return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}
