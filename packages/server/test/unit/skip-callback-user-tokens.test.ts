import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Request, Response } from 'express';
import { GraphQLObjectType, GraphQLSchema, GraphQLString, graphql } from 'graphql';
import type { EntityInfo, UserInfo } from '@memberjunction/core';
import {
    SKIP_CALLBACK_KEY_HEADER,
    SKIP_CALLBACK_READ_SCOPE,
    SKIP_CALLBACK_SESSION_PREFIX,
    SKIP_CALLBACK_TOKEN_ISSUER,
} from '@askskip/types';
import { EvaluateCallerEntityAccess } from '../../src/caller-entity-access.js';
import { RunWithSkipCallbackContext } from '../../src/skip-callback-context.js';
import { SkipCallbackAuthProvider, SKIP_CALLBACK_PLACEHOLDER_JWKS_URI } from '../../src/skip-callback-auth-provider.js';
import { CreateSkipCallbackPreAuthMiddleware } from '../../src/skip-callback-gate.js';
import {
    DecodeUnverifiedJwt,
    EnsureSkipCallbackSigningKeyRing,
    MintSkipAdminToken,
    MintSkipCallbackUserToken,
    ResetSkipCallbackSigningKeyRingForTests,
    RotateSkipCallbackSigningKey,
    SetRegisteredSkipApiKeyID,
    VerifyEs256JwtSignature,
} from '../../src/skip-callback-tokens.js';
import { CreateSkipCatalogEnforcementSchemaTransformer } from '../../src/sql-catalog-guard.js';

const TEST_API_KEY_ID = '11111111-2222-4333-8444-555555555555';

const mockApiKeyEngine = {
    ValidateAPIKey: vi.fn(),
    Authorize: vi.fn(),
};

vi.mock('@memberjunction/api-keys', () => ({
    GetAPIKeyEngine: () => mockApiKeyEngine,
}));

vi.mock('@memberjunction/sqlserver-dataprovider', () => ({
    UserCache: {
        Instance: {
            GetSystemUser: () => ({ ID: 'SYS-1', Email: 'sys@mj.local' } as unknown as UserInfo),
            Users: [
                { ID: '0199FC9E-1468-57FC-8A4E-EF1131DA76EB', Email: 'skip-service@skip.internal', IsActive: true },
                { ID: 'USER-1', Email: 'alice@acme.org', IsActive: true },
            ],
        },
    },
}));

function makeUser(id = 'USER-1', email = 'alice@acme.org'): UserInfo {
    return { ID: id, Email: email, Name: 'Alice' } as unknown as UserInfo;
}

describe('SkipCallbackTokens & SkipCallbackAuthProvider', () => {
    beforeEach(() => {
        ResetSkipCallbackSigningKeyRingForTests(null);
        mockApiKeyEngine.ValidateAPIKey.mockReset();
        mockApiKeyEngine.Authorize.mockReset();
    });

    it('mints ES256 callback and admin JWTs with expected claims and verifies signatures via PEM and JWK', async () => {
        const ring = await EnsureSkipCallbackSigningKeyRing();
        SetRegisteredSkipApiKeyID(TEST_API_KEY_ID);
        const token = await MintSkipCallbackUserToken({
            contextUser: makeUser('USER-1', 'alice@acme.org'),
            requestId: 'req-42',
            lifetimeSeconds: 3600,
            nowSeconds: 1_700_000_000,
        });

        const verifiedPem = VerifyEs256JwtSignature(token, ring.activeKey.publicKeyPem);
        const verifiedJwk = VerifyEs256JwtSignature(token, ring.activeKey.publicJwk);
        expect(verifiedPem).not.toBeNull();
        expect(verifiedJwk).not.toBeNull();
        expect(verifiedPem?.header).toEqual({ alg: 'ES256', typ: 'JWT', kid: ring.activeKey.kid });
        expect(verifiedPem?.payload).toMatchObject({
            iss: SKIP_CALLBACK_TOKEN_ISSUER,
            aud: TEST_API_KEY_ID,
            sub: 'USER-1',
            email: 'alice@acme.org',
            isSkipAdministrator: false,
            sessionId: `${SKIP_CALLBACK_SESSION_PREFIX}req-42`,
            jti: 'req-42',
            scope: SKIP_CALLBACK_READ_SCOPE,
            iat: 1_700_000_000,
            exp: 1_700_003_600,
        });

        const adminToken = await MintSkipAdminToken({
            actingUser: { email: 'admin@acme.org', mjUserID: 'ADMIN-1' },
            nowSeconds: 1_700_000_000,
        });
        const verifiedAdmin = VerifyEs256JwtSignature(adminToken, ring.activeKey.publicJwk);
        expect(verifiedAdmin?.payload).toMatchObject({
            iss: 'askskip-admin',
            aud: TEST_API_KEY_ID,
            sub: 'ADMIN-1',
            email: 'admin@acme.org',
            isSkipAdministrator: true,
        });
    });

    it('accepts rotated previous key during overlap window and rejects unknown kid, HMAC alg, and missing JWKSUri crash', async () => {
        const initial = await EnsureSkipCallbackSigningKeyRing();
        SetRegisteredSkipApiKeyID(TEST_API_KEY_ID);
        const oldToken = await MintSkipCallbackUserToken({ contextUser: makeUser() });
        const rotated = await RotateSkipCallbackSigningKey(undefined, 3600);
        expect(rotated.activeKey.kid).not.toBe(initial.activeKey.kid);

        // Constructor succeeds even when `jwksUri` is omitted on MJ 6.2.2 (`H1`).
        const provider = new SkipCallbackAuthProvider({
            name: 'Skip Callback',
            type: 'skip-callback',
            issuer: SKIP_CALLBACK_TOKEN_ISSUER,
            audience: TEST_API_KEY_ID,
        });
        expect(provider.jwksUri).toBe(SKIP_CALLBACK_PLACEHOLDER_JWKS_URI);
        expect(provider.validateConfig()).toBe(true);

        // Old kid still resolves during overlap
        const oldDecoded = DecodeUnverifiedJwt(oldToken)!;
        const resolvedPem = await new Promise<string | undefined>((resolve, reject) => {
            provider.getSigningKey(oldDecoded.header, (err, key) => (err ? reject(err) : resolve(key)));
        });
        expect(resolvedPem).toBe(initial.activeKey.publicKeyPem);

        // Unknown kid rejected
        await expect(
            new Promise<string | undefined>((resolve, reject) => {
                provider.getSigningKey({ alg: 'ES256', kid: 'unknown-kid' }, (err, key) => (err ? reject(err) : resolve(key)));
            }),
        ).rejects.toThrow(/Unknown or expired/);

        // HMAC alg rejected
        await expect(
            new Promise<string | undefined>((resolve, reject) => {
                provider.getSigningKey({ alg: 'HS256', kid: rotated.activeKey.kid }, (err, key) => (err ? reject(err) : resolve(key)));
            }),
        ).rejects.toThrow(/only accepts ES256/);

        // extractUserInfo omits firstName/lastName so autoCreateNewUsers never triggers
        expect(provider.extractUserInfo({ email: 'alice@acme.org', given_name: 'Alice', family_name: 'Smith' })).toEqual({
            email: 'alice@acme.org',
        });
    });
});

describe('CreateSkipCallbackPreAuthMiddleware & GraphQL root-field gate (`C3`, `H4`)', () => {
    beforeEach(async () => {
        ResetSkipCallbackSigningKeyRingForTests(null);
        await EnsureSkipCallbackSigningKeyRing();
        SetRegisteredSkipApiKeyID(TEST_API_KEY_ID);
        mockApiKeyEngine.ValidateAPIKey.mockResolvedValue({
            IsValid: true,
            APIKeyHash: 'hash-1',
            APIKeyId: 'key-1',
            User: { ID: '0199FC9E-1468-57FC-8A4E-EF1131DA76EB', Email: 'skip-service@skip.internal' },
        });
        mockApiKeyEngine.Authorize.mockResolvedValue({ Allowed: true, Reason: 'granted' });
    });

    function mockRes() {
        const res = {
            statusCode: 200,
            body: undefined as unknown,
            status(code: number) {
                this.statusCode = code;
                return this;
            },
            json(payload: unknown) {
                this.body = payload;
                return this;
            },
        };
        return res as unknown as Response & { statusCode: number; body: unknown };
    }

    it('rejects missing x-skip-callback-key, expired tokens, non-POST/REST routes, and X-API-Key coexistence', async () => {
        const mw = CreateSkipCallbackPreAuthMiddleware();
        const validToken = await MintSkipCallbackUserToken({ contextUser: makeUser() });

        // 1. Token without x-skip-callback-key -> 401
        const resNoKey = mockRes();
        const nextNoKey = vi.fn();
        await mw(
            { method: 'POST', path: '/graphql', headers: { authorization: `Bearer ${validToken}` } } as unknown as Request,
            resNoKey,
            nextNoKey,
        );
        expect(resNoKey.statusCode).toBe(401);
        expect(nextNoKey).not.toHaveBeenCalled();

        // 2. REST endpoint with callback token -> 403
        const resRest = mockRes();
        await mw(
            {
                method: 'GET',
                path: '/api/v1/Users',
                headers: { authorization: `Bearer ${validToken}`, [SKIP_CALLBACK_KEY_HEADER]: 'mj_sk_valid' },
            } as unknown as Request,
            resRest,
            vi.fn(),
        );
        expect(resRest.statusCode).toBe(403);

        // 3. Expired token -> 401 BEFORE AuthCache (`H4`)
        const expiredToken = await MintSkipCallbackUserToken({
            contextUser: makeUser(),
            nowSeconds: Math.floor(Date.now() / 1000) - 7200,
            lifetimeSeconds: 60,
        });
        const resExpired = mockRes();
        await mw(
            {
                method: 'POST',
                path: '/graphql',
                headers: { authorization: `Bearer ${expiredToken}`, [SKIP_CALLBACK_KEY_HEADER]: 'mj_sk_valid' },
            } as unknown as Request,
            resExpired,
            vi.fn(),
        );
        expect(resExpired.statusCode).toBe(401);

        // 4. Both Authorization Bearer and X-API-Key -> 401 (`H2`)
        const resBoth = mockRes();
        await mw(
            {
                method: 'POST',
                path: '/graphql',
                headers: {
                    authorization: `Bearer ${validToken}`,
                    'x-api-key': 'mj_sk_valid',
                    [SKIP_CALLBACK_KEY_HEADER]: 'mj_sk_valid',
                },
            } as unknown as Request,
            resBoth,
            vi.fn(),
        );
        expect(resBoth.statusCode).toBe(401);

        // 5. Valid POST /graphql with valid token + x-skip-callback-key -> calls next() inside callback context
        //    and stamps x-session-id from the verified JWT sessionId claim so MJServer sets userPayload.sessionId.
        const resOk = mockRes();
        const reqOk = {
            method: 'POST',
            path: '/graphql',
            headers: { authorization: `Bearer ${validToken}`, [SKIP_CALLBACK_KEY_HEADER]: 'mj_sk_valid' } as Record<string, string>,
        } as unknown as Request;
        const nextOk = vi.fn();
        await mw(
            reqOk,
            resOk,
            nextOk,
        );
        expect(nextOk).toHaveBeenCalledTimes(1);
        expect(String(reqOk.headers['x-session-id'] ?? '')).toMatch(/^askskip-callback:/);
    });

    it('enforces root-field allowlist even when operationName lies or fragments are used, and blocks WebSocket callbacks', async () => {
        const schema = new GraphQLSchema({
            query: new GraphQLObjectType({
                name: 'Query',
                fields: {
                    RunDynamicView: { type: GraphQLString, resolve: () => 'ok-view' },
                    AllUsers: { type: GraphQLString, resolve: () => 'secret-users' },
                },
            }),
            mutation: new GraphQLObjectType({
                name: 'Mutation',
                fields: {
                    DeleteUser: { type: GraphQLString, resolve: () => 'deleted' },
                    SearchKnowledge: { type: GraphQLString, resolve: () => 'searched' },
                },
            }),
        });
        CreateSkipCatalogEnforcementSchemaTransformer()(schema);

        const wsContext = {
            userPayload: {
                sessionId: `${SKIP_CALLBACK_SESSION_PREFIX}req-ws`,
                userRecord: makeUser('USER-1', 'alice@acme.org'),
            },
        };

        // WebSocket (`graphql-ws`) has sessionId from AuthCache but NO HTTP RunWithSkipCallbackContext -> blocked!
        const wsResult = await graphql({
            schema,
            source: 'query RunDynamicView { RunDynamicView }',
            contextValue: wsContext,
        });
        expect(wsResult.errors?.[0]?.message).toContain('only over authenticated HTTP POST');

        // Inside valid HTTP callback context:
        await RunWithSkipCallbackContext(
            {
                IsSkipCallback: true,
                AuthMode: 'user-token',
                ExpectedSub: 'USER-1',
                ExpectedEmail: 'alice@acme.org',
                APIKeyHash: 'hash-1',
                APIKeyID: 'key-1',
                GrantedScopes: new Set(['view:run', 'query:test', 'query:run']),
            },
            async () => {
                // Allowed field succeeds
                const allowed = await graphql({
                    schema,
                    source: 'query { RunDynamicView }',
                    contextValue: wsContext,
                });
                expect(allowed.errors).toBeUndefined();
                expect(allowed.data).toEqual({ RunDynamicView: 'ok-view' });

                // Lying operationName + inline fragment selecting disallowed Query field -> blocked!
                const lyingQuery = await graphql({
                    schema,
                    source: 'query RunDynamicView { ... on Query { aliasField: AllUsers } }',
                    operationName: 'RunDynamicView',
                    contextValue: wsContext,
                });
                expect(lyingQuery.errors?.[0]?.message).toContain('not permitted on a Skip user-token callback');

                // Disallowed mutation -> blocked!
                const badMutation = await graphql({
                    schema,
                    source: 'mutation RunDynamicView { DeleteUser }',
                    operationName: 'RunDynamicView',
                    contextValue: wsContext,
                });
                expect(badMutation.errors?.[0]?.message).toContain('Mutation field "DeleteUser" is not permitted');
            },
        );
    });
});

describe('EvaluateCallerEntityAccess (`H3`)', () => {
    it('classifies unreadable, RLS-filtered, and FLS-restricted entities for the calling user', () => {
        const entities = [
            {
                ID: 'E-READABLE',
                Name: 'Chapters',
                GetUserPermisions: () => ({ CanRead: true }),
                GetEffectiveRowFilterWhereClause: () => '',
                Fields: [{ Name: 'ID', GetUserPermisions: () => ({ CanRead: true }) }],
            },
            {
                ID: 'E-DENIED',
                Name: 'Salaries',
                GetUserPermisions: () => ({ CanRead: false }),
            },
            {
                ID: 'E-RLS',
                Name: 'Donations',
                GetUserPermisions: () => ({ CanRead: true }),
                GetEffectiveRowFilterWhereClause: () => "ChapterID = 'East'",
                Fields: [],
            },
            {
                ID: 'E-FLS',
                Name: 'Members',
                GetUserPermisions: () => ({ CanRead: true }),
                GetEffectiveRowFilterWhereClause: () => null,
                Fields: [{ Name: 'SSN', GetUserPermisions: () => ({ CanRead: false }) }],
            },
        ] as unknown as EntityInfo[];

        const access = EvaluateCallerEntityAccess(entities, makeUser());
        expect(access).toEqual({
            unreadableEntityIDs: ['E-DENIED'],
            rlsFilteredEntityIDs: ['E-RLS'],
            flsRestrictedEntityIDs: ['E-FLS'],
        });
    });
});
