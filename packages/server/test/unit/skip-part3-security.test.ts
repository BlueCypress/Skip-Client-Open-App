import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { Request, Response } from 'express';
import type { EntityInfo, UserInfo } from '@memberjunction/core';
import type { AppContext } from '@memberjunction/server';
import {
    SKIP_CALLBACK_KEY_HEADER,
    SKIP_CALLBACK_READ_SCOPE,
    SKIP_CALLBACK_REGISTER_TOKEN_ISSUER,
    SKIP_CALLBACK_SESSION_PREFIX,
    SKIP_CALLBACK_TOKEN_ISSUER,
    SKIP_REGISTRATION_PROOF_HEADER,
} from '@askskip/types';
import {
    BuildPublicSigningKeyPayload,
    DecodeUnverifiedJwt,
    EnsureSkipCallbackSigningKeyRing,
    MintSkipAdminToken,
    MintSkipCallbackUserToken,
    ResetSkipCallbackSigningKeyRingForTests,
    RotateSkipCallbackSigningKey,
    VerifyEs256JwtSignature,
} from '../../src/skip-callback-tokens.js';
import * as callbackTokensModule from '../../src/skip-callback-tokens.js';
import { CreateSkipCallbackPreAuthMiddleware } from '../../src/skip-callback-gate.js';
import { RunWithSkipCallbackContext } from '../../src/skip-callback-context.js';
import { RefuseUnlessSkipCallerOrAdmin } from '../../src/skip-caller-guard.js';
import { ProfileEntityFieldsResolver } from '../../src/resolvers/ProfileEntityFieldsResolver.js';

const { SERVICE_USER_ID, REGULAR_USER_ID, ADMIN_USER_ID, SKIP_API_KEY_ID, OTHER_API_KEY_ID } = vi.hoisted(() => ({
    SERVICE_USER_ID: '0199FC9E-1468-57FC-8A4E-EF1131DA76EB',
    REGULAR_USER_ID: '22222222-2222-4222-8222-222222222222',
    ADMIN_USER_ID: '33333333-3333-4333-8333-333333333333',
    SKIP_API_KEY_ID: 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
    OTHER_API_KEY_ID: '99999999-9999-4999-8999-999999999999',
}));

const mockValidateApiKey = vi.fn();
const mockAuthorize = vi.fn();

vi.mock('@memberjunction/api-keys', () => ({
    GetAPIKeyEngine: () => ({
        ValidateAPIKey: (...args: unknown[]) => mockValidateApiKey(...args),
        Authorize: (...args: unknown[]) => mockAuthorize(...args),
    }),
}));

vi.mock('@memberjunction/sqlserver-dataprovider', () => ({
    UserCache: {
        Instance: {
            GetSystemUser: () => ({ ID: 'SYS-1', Email: 'system@local', UserRoles: [] } as unknown as UserInfo),
            Users: [
                { ID: SERVICE_USER_ID, Email: 'skip-service@skip.internal', IsActive: true, UserRoles: [] },
                { ID: REGULAR_USER_ID, Email: 'analyst@acme.org', IsActive: true, UserRoles: [] },
            ],
        },
    },
}));

vi.mock('../../src/skip-settings.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../src/skip-settings.js')>();
    return {
        ...actual,
        LoadSkipClientSettings: vi.fn(async () => ({
            DataSharingLevel: 'schema_profiles_and_sample_rows',
            AllowUploadedFileReads: true,
        })),
    };
});

vi.mock('../../src/entity-catalog-rules.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../src/entity-catalog-rules.js')>();
    return {
        ...actual,
        LoadEntityCatalogRules: vi.fn(async () => actual.EMPTY_ENTITY_CATALOG_RULES),
        IsEntityAllowedInSkipCatalog: vi.fn(async (entity: { Name: string }) => entity.Name !== 'ExcludedSecret'),
        GetFieldsExcludedFromSkipCatalog: vi.fn(async () => new Set<string>()),
    };
});

vi.mock('../../src/resolvers/entity-profile/entityProfileService.js', () => ({
    EntityProfileService: {
        GetProfile: vi.fn(async (entity: { Name: string }) => ({
            EntityName: entity.Name,
            RowCount: 42,
            Columns: [],
        })),
    },
}));

describe('Part 3 Security Hardening (@askskip/server items 3.1–3.10)', () => {
    beforeEach(() => {
        ResetSkipCallbackSigningKeyRingForTests();
        mockValidateApiKey.mockReset();
        mockAuthorize.mockReset();
    });

    it('3.1 & 3.10: public signing key payload omits installId, and callback/admin JWTs bind aud to registered apiKeyID', async () => {
        const ring = await EnsureSkipCallbackSigningKeyRing();
        const pub = BuildPublicSigningKeyPayload(ring);
        expect('installId' in (pub as unknown as Record<string, unknown>)).toBe(false);
        expect(pub.keys).toHaveLength(1);

        // Record the registered Skip APIKeyID via the token module's audience setter
        const setRegisteredApiKeyID = (callbackTokensModule as unknown as {
            SetRegisteredSkipApiKeyID?: (apiKeyID: string) => void;
        }).SetRegisteredSkipApiKeyID;
        expect(typeof setRegisteredApiKeyID).toBe('function');
        setRegisteredApiKeyID!(SKIP_API_KEY_ID);

        const regularUser = {
            ID: REGULAR_USER_ID,
            Email: 'analyst@acme.org',
            UserRoles: [{ Role: 'UI' }],
        } as unknown as UserInfo;
        const adminUser = {
            ID: ADMIN_USER_ID,
            Email: 'admin@acme.org',
            UserRoles: [{ Role: 'Skip Administrator' }],
        } as unknown as UserInfo;

        const userJwt = await MintSkipCallbackUserToken({ contextUser: regularUser, requestId: 'REQ-1' });
        const adminUserJwt = await MintSkipCallbackUserToken({ contextUser: adminUser, requestId: 'REQ-2' });
        const adminAssertion = await MintSkipAdminToken({
            actingUser: { email: 'admin@acme.org', mjUserID: ADMIN_USER_ID },
        });

        const verifiedUser = VerifyEs256JwtSignature(userJwt, pub.keys[0]);
        const verifiedAdminUser = VerifyEs256JwtSignature(adminUserJwt, pub.keys[0]);
        const verifiedAssertion = VerifyEs256JwtSignature(adminAssertion, pub.keys[0]);

        expect(verifiedUser?.payload['iss']).toBe(SKIP_CALLBACK_TOKEN_ISSUER);
        expect(verifiedUser?.payload['aud']).toBe(SKIP_API_KEY_ID);
        expect(verifiedUser?.payload['isSkipAdministrator']).toBe(false);

        expect(verifiedAdminUser?.payload['aud']).toBe(SKIP_API_KEY_ID);
        expect(verifiedAdminUser?.payload['isSkipAdministrator']).toBe(true);

        expect(verifiedAssertion?.payload['aud']).toBe(SKIP_API_KEY_ID);
    });

    it('3.1 & 3.2: MintCallbackRegistrationProof signs bodySha256 with the currently pinned key during key rotation', async () => {
        const ring1 = await EnsureSkipCallbackSigningKeyRing();
        const oldPubJwk = ring1.activeKey.publicJwk;

        const setRegisteredApiKeyID = (callbackTokensModule as unknown as {
            SetRegisteredSkipApiKeyID?: (apiKeyID: string) => void;
        }).SetRegisteredSkipApiKeyID;
        expect(typeof setRegisteredApiKeyID).toBe('function');
        setRegisteredApiKeyID!(SKIP_API_KEY_ID);

        // Rotate signing key: new active key is generated, previous private key must sign rotation proof!
        const rotated = await RotateSkipCallbackSigningKey();
        expect(rotated.activeKey.kid).not.toBe(oldPubJwk.kid);

        const mintProof = (callbackTokensModule as unknown as {
            MintSkipCallbackRegistrationProof?: (opts: {
                callingServerURL: string;
                callingServerAPIKey?: string;
                signingPublicKey: { keys: Array<{ kid: string }> };
                apiKeyID?: string;
                signWithPreviousKey?: boolean;
            }) => Promise<string>;
        }).MintSkipCallbackRegistrationProof;
        expect(typeof mintProof).toBe('function');

        const pubPayload = BuildPublicSigningKeyPayload(rotated);
        const rotationProof = await mintProof!({
            callingServerURL: 'https://mjapi.acme.org/graphql',
            signingPublicKey: pubPayload,
            apiKeyID: SKIP_API_KEY_ID,
            signWithPreviousKey: true,
        });

        // Must verify under the OLD (currently pinned) public key, NOT only the new unpinned key!
        const verifiedByPinnedOldKey = VerifyEs256JwtSignature(rotationProof, oldPubJwk);
        expect(verifiedByPinnedOldKey).not.toBeNull();
        expect(verifiedByPinnedOldKey?.header.kid).toBe(oldPubJwk.kid);
        expect(verifiedByPinnedOldKey?.payload['iss']).toBe(SKIP_CALLBACK_REGISTER_TOKEN_ISSUER);
        expect(verifiedByPinnedOldKey?.payload['aud']).toBe(SKIP_API_KEY_ID);
        expect(typeof verifiedByPinnedOldKey?.payload['bodySha256']).toBe('string');
    });

    it('3.10: pre-auth callback gate rejects user tokens minted for a different Skip apiKeyID (aud mismatch)', async () => {
        await EnsureSkipCallbackSigningKeyRing();
        const setRegisteredApiKeyID = (callbackTokensModule as unknown as {
            SetRegisteredSkipApiKeyID?: (apiKeyID: string) => void;
        }).SetRegisteredSkipApiKeyID;
        expect(typeof setRegisteredApiKeyID).toBe('function');

        // Mint token for OTHER_API_KEY_ID, then register SKIP_API_KEY_ID on this host
        setRegisteredApiKeyID!(OTHER_API_KEY_ID);
        const wrongAudToken = await MintSkipCallbackUserToken({
            contextUser: { ID: REGULAR_USER_ID, Email: 'analyst@acme.org', UserRoles: [] } as unknown as UserInfo,
            requestId: 'REQ-WRONG-AUD',
        });
        expect(DecodeUnverifiedJwt(wrongAudToken)?.payload['aud']).toBe(OTHER_API_KEY_ID);

        setRegisteredApiKeyID!(SKIP_API_KEY_ID);
        const gate = CreateSkipCallbackPreAuthMiddleware();

        let statusCode = 200;
        let body: unknown;
        const res = {
            status(code: number) {
                statusCode = code;
                return this;
            },
            json(payload: unknown) {
                body = payload;
                return this;
            },
        } as unknown as Response;
        const next = vi.fn();

        await gate(
            {
                method: 'POST',
                path: '/graphql',
                headers: {
                    authorization: `Bearer ${wrongAudToken}`,
                    [SKIP_CALLBACK_KEY_HEADER]: 'VALID-CB-KEY',
                },
            } as unknown as Request,
            res,
            next,
        );

        expect(statusCode).toBe(401);
        expect(JSON.stringify(body)).toMatch(/audience/i);
        expect(next).not.toHaveBeenCalled();
    });

    it('3.7: RefuseUnlessSkipCallerOrAdmin accepts verified user-token callbacks only when allowUserTokenCallback is true', () => {
        const regularUser = {
            ID: REGULAR_USER_ID,
            Email: 'analyst@acme.org',
            UserRoles: [{ Role: 'UI' }],
        } as unknown as UserInfo;

        const userCallbackAppCtx = {
            userPayload: {
                userRecord: regularUser,
                email: 'analyst@acme.org',
                sessionId: `${SKIP_CALLBACK_SESSION_PREFIX}req-123`,
            },
        } as unknown as AppContext;

        // Without RunWithSkipCallbackContext -> always refused even with allowUserTokenCallback: true
        expect(() =>
            (RefuseUnlessSkipCallerOrAdmin as unknown as (
                ctx: AppContext,
                op: string,
                opts?: { allowUserTokenCallback?: boolean },
            ) => void)(userCallbackAppCtx, 'TestAndProfileQuerySQL', { allowUserTokenCallback: true }),
        ).toThrow();

        // Inside a verified user-token callback context:
        RunWithSkipCallbackContext(
            {
                IsSkipCallback: true,
                AuthMode: 'user-token',
                ExpectedSub: REGULAR_USER_ID,
                ExpectedEmail: 'analyst@acme.org',
                APIKeyHash: 'HASH-1',
                APIKeyID: SKIP_API_KEY_ID,
                GrantedScopes: new Set(['query:test', SKIP_CALLBACK_READ_SCOPE]),
            },
            () => {
                // Allowed for user-mode SQL test resolvers (`allowUserTokenCallback: true`)
                expect(() =>
                    (RefuseUnlessSkipCallerOrAdmin as unknown as (
                        ctx: AppContext,
                        op: string,
                        opts?: { allowUserTokenCallback?: boolean },
                    ) => void)(userCallbackAppCtx, 'TestAndProfileQuerySQL', { allowUserTokenCallback: true }),
                ).not.toThrow();

                // STILL REFUSED for service-only resolvers (`ProfileEntityFields`, `GetSkipCatalogItems`, `GetSkipQueryCategoryTree`)
                expect(() => RefuseUnlessSkipCallerOrAdmin(userCallbackAppCtx, 'ProfileEntityFields')).toThrow(
                    /restricted to the Skip service account or Skip Administrators/,
                );
                expect(() => RefuseUnlessSkipCallerOrAdmin(userCallbackAppCtx, 'GetSkipCatalogItems')).toThrow(
                    /restricted to the Skip service account or Skip Administrators/,
                );
                expect(() => RefuseUnlessSkipCallerOrAdmin(userCallbackAppCtx, 'GetSkipQueryCategoryTree')).toThrow(
                    /restricted to the Skip service account or Skip Administrators/,
                );
            },
        );
    });

    it('3.8: migrations remove UI role from Skip Service Account, and ProfileEntityFields works for Skip Service without UI role', async () => {
        const mssqlPath = resolve(
            import.meta.dirname,
            '../../../../migrations/V202612290100__skip_callback_auth_provider_and_admin_nav.sql',
        );
        const pgPath = resolve(
            import.meta.dirname,
            '../../../../migrations-pg/V202612290100__skip_callback_auth_provider_and_admin_nav.pg.sql',
        );
        const mssql = readFileSync(mssqlPath, 'utf8');
        const pg = readFileSync(pgPath, 'utf8');

        expect(mssql).toMatch(/DELETE\s+FROM\s+\[\$\{mjSchema\}\]\.\[UserRole\]/i);
        expect(mssql).toContain('0199FC9E-1468-57FC-8A4E-EF1131DA76EB');
        expect(pg).toMatch(/DELETE\s+FROM\s+"\$\{mjSchema\}"\."UserRole"/i);
        expect(pg).toContain('0199FC9E-1468-57FC-8A4E-EF1131DA76EB');

        // Verify ProfileEntityFieldsResolver succeeds when Skip Service Account has CanRead === false on domain entities
        const domainEntity = {
            Name: 'Members',
            SchemaName: 'AssociationDemo',
            BaseTable: 'Member',
            BaseView: 'vwMembers',
            VirtualEntity: false,
            GetUserPermisions: () => ({ CanRead: false }),
        } as unknown as EntityInfo;

        const mdSpy = vi
            .spyOn((await import('@memberjunction/core')).Metadata.prototype, 'EntityByName')
            .mockImplementation((name: string) =>
                name === 'Members'
                    ? domainEntity
                    : ({
                          ...domainEntity,
                          Name: 'ExcludedSecret',
                      } as unknown as EntityInfo),
            );

        try {
            const resolver = new ProfileEntityFieldsResolver();
            vi.spyOn(
                resolver as unknown as { CheckAPIKeyScopeAuthorization: () => Promise<void> },
                'CheckAPIKeyScopeAuthorization',
            ).mockResolvedValue(undefined);

            const serviceContext = {
                providers: [{ provider: { PlatformKey: 'sqlserver' }, type: 'Read-Only' }],
                userPayload: {
                    apiKeyId: 'CB-KEY-1',
                    apiKeyHash: 'CB-HASH-1',
                    email: 'skip-service@skip.internal',
                    userRecord: {
                        ID: SERVICE_USER_ID,
                        Email: 'skip-service@skip.internal',
                        UserRoles: [{ Role: 'Skip Service' }],
                    } as unknown as UserInfo,
                },
            } as unknown as AppContext;

            const allowedRes = await resolver.ProfileEntityFields({ EntityName: 'Members' }, serviceContext);
            expect(allowedRes.Success).toBe(true);

            // Excluded entity is still refused even for Skip Service Account
            const excludedRes = await resolver.ProfileEntityFields({ EntityName: 'ExcludedSecret' }, serviceContext);
            expect(excludedRes.Success).toBe(false);
            expect(excludedRes.UnavailableReason).toBe('not-authorized');
        } finally {
            mdSpy.mockRestore();
        }
    });

    it('3.6: /eval/run with evalUserEmail refuses non-Skip Administrators (403) and refuses impersonating Skip Service Account', async () => {
        const express = (await import('express')).default;
        const http = await import('node:http');
        const skipCore = await import('@askskip/core');
        const { SkipMiddleware } = await import('../../src/skip-middleware.js');

        const cfgSpy = vi.spyOn(skipCore, 'getSkipConfig').mockReturnValue({
            enableEval: true,
        } as ReturnType<typeof skipCore.getSkipConfig>);

        let currentUser: Partial<UserInfo> = {
            ID: REGULAR_USER_ID,
            Email: 'analyst@acme.org',
            UserRoles: [{ Role: 'UI' }] as unknown as UserInfo['UserRoles'],
        };

        const middleware = new SkipMiddleware();
        const handlers = middleware.GetPostAuthMiddleware();
        const app = express();
        app.use((req, _res, next) => {
            (req as unknown as Record<string, unknown>)['mjUser'] = currentUser;
            next();
        });
        app.use(handlers[0]);

        const server = http.createServer(app);
        await new Promise<void>((resolveServer) => server.listen(0, '127.0.0.1', resolveServer));
        try {
            const port = (server.address() as { port: number }).port;
            const nonAdminRes = await fetch(`http://127.0.0.1:${port}/eval/run`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    agentName: 'Skip: Data Expert',
                    agentPayload: {},
                    optimalOutput: {},
                    scoring: {},
                    evalUserEmail: 'admin@acme.org',
                }),
            });
            expect(nonAdminRes.status).toBe(403);

            currentUser = {
                ID: ADMIN_USER_ID,
                Email: 'admin@acme.org',
                UserRoles: [{ Role: 'Skip Administrator' }] as unknown as UserInfo['UserRoles'],
            };
            const serviceImpersonateRes = await fetch(`http://127.0.0.1:${port}/eval/run`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    agentName: 'Skip: Data Expert',
                    agentPayload: {},
                    optimalOutput: {},
                    scoring: {},
                    evalUserEmail: 'skip-service@skip.internal',
                }),
            });
            expect(serviceImpersonateRes.status).toBe(403);
        } finally {
            server.close();
            cfgSpy.mockRestore();
        }
    });

    it('3.2 & 3.3: SkipSDK.buildSkipRequest forwards callingServerAccessToken and callerEntityAccess while omitting legacy callback body fields', async () => {
        const ring = await EnsureSkipCallbackSigningKeyRing();
        const registrationMod = await import('../../src/skip-callback-registration.js');
        const knowledgePermMod = await import('../../src/knowledge-permissions.js');
        const { SkipSDK } = await import('../../src/skip-sdk.js');

        const regSpy = vi
            .spyOn(registrationMod, 'EnsureSkipCallbackRegistered')
            .mockResolvedValue(SKIP_API_KEY_ID);
        const canonSpy = vi
            .spyOn(knowledgePermMod, 'BuildClientCanonSnapshot')
            .mockResolvedValue(undefined);

        try {
            const sdk = new SkipSDK({
                apiUrl: 'https://skip.acme.org',
                apiKey: 'skip-unit-test-key',
            });
            const sdkInternal = sdk as unknown as {
                resolveCallbackServerURL: () => Promise<string>;
                buildEntities: () => EntityInfo[];
                buildArtifacts: () => Promise<never[]>;
                buildSkipRequest: (opts: Record<string, unknown>) => Promise<Record<string, unknown>>;
            };

            vi.spyOn(sdkInternal, 'resolveCallbackServerURL').mockResolvedValue('https://mjapi.acme.org/graphql');
            vi.spyOn(sdkInternal, 'buildArtifacts').mockResolvedValue([]);
            vi.spyOn(sdkInternal, 'buildEntities').mockReturnValue([
                {
                    ID: 'ENT-1',
                    Name: 'AssociationDemo: Chapters',
                    Fields: [{ Name: 'ID' }, { Name: 'Name' }],
                    GetUserPermisions: () => ({ CanRead: true }),
                } as unknown as EntityInfo,
            ]);

            const regularUser = {
                ID: REGULAR_USER_ID,
                Email: 'analyst@acme.org',
                UserRoles: [{ Role: 'UI' }],
            } as unknown as UserInfo;

            const req = await sdkInternal.buildSkipRequest({
                messages: [{ role: 'user', content: 'List chapters' }],
                conversationId: '11111111-2222-4333-8444-555555555555',
                contextUser: regularUser,
                dataSource: {},
                includeEntities: true,
                includeQueries: false,
                includeNotes: false,
                includeCallbackAuth: true,
            });

            expect(typeof req['callingServerAccessToken']).toBe('string');
            const verified = VerifyEs256JwtSignature(
                req['callingServerAccessToken'] as string,
                ring.activeKey.publicJwk,
            );
            expect(verified).not.toBeNull();
            expect(verified?.payload['iss']).toBe(SKIP_CALLBACK_TOKEN_ISSUER);
            expect(verified?.payload['aud']).toBe(SKIP_API_KEY_ID);
            expect(verified?.payload['sub']).toBe(REGULAR_USER_ID);
            expect(verified?.payload['email']).toBe('analyst@acme.org');
            expect(verified?.payload['isSkipAdministrator']).toBe(false);

            expect(req['callerEntityAccess']).toBeDefined();
            expect('callingServerURL' in req).toBe(false);
            expect('callingServerAPIKey' in req).toBe(false);
            expect('callingServerSigningPublicKey' in req).toBe(false);

            // 3.8: internal registration & Canon metadata reads must use MJ's system user, not Skip Service Account (which lacks UI role)
            expect(regSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    systemUser: expect.objectContaining({ ID: 'SYS-1' }),
                }),
            );
            expect(canonSpy).toHaveBeenCalledWith(undefined, expect.objectContaining({ ID: 'SYS-1' }));
        } finally {
            regSpy.mockRestore();
            canonSpy.mockRestore();
        }
    });
});
