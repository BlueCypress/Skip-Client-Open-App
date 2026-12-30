import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AppContext } from '@memberjunction/server';

const mockQueryEngineConfig = vi.fn(async () => undefined);

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return { ...actual, LogError: vi.fn() };
});
vi.mock('@memberjunction/core-entities', () => ({
    QueryEngine: {
        Instance: {
            Config: (...args: unknown[]) => mockQueryEngineConfig(...args),
            Categories: [],
            Queries: [],
            QueryEntities: [],
            GetQueryFields: () => [],
            GetQueryParameters: () => [],
        },
    },
}));
vi.mock('@memberjunction/server', () => ({
    AppContext: class {},
    ResolverBase: class {
        protected async CheckAPIKeyScopeAuthorization() {
            return true;
        }
    },
}));

import { AssertSafeSkipURL, ClampTestQueryMaxRows, RefuseUnlessSkipCallerOrAdmin } from '../../src/skip-caller-guard.js';
import { GetSkipCatalogItemsResolver } from '../../src/resolvers/GetSkipCatalogItemsResolver.js';
import { GetSkipQueryCategoryTreeResolver } from '../../src/resolvers/GetSkipQueryCategoryTreeResolver.js';

const ordinaryUserCtx = {
    userPayload: {
        userRecord: { ID: 'u-1', Email: 'user@example.com', UserRoles: [{ Role: 'UI' }] },
    },
} as unknown as AppContext;

const serviceUserWithoutKeyCtx = {
    userPayload: {
        userRecord: { ID: 'svc-1', Email: 'skip-service@skip.internal', UserRoles: [{ Role: 'Skip Service' }] },
    },
} as unknown as AppContext;

const serviceKeyCtx = {
    userPayload: {
        apiKeyId: 'key-1',
        userRecord: { ID: 'svc-1', Email: 'skip-service@skip.internal', UserRoles: [{ Role: 'Skip Service' }] },
    },
} as unknown as AppContext;

const skipAdminCtx = {
    userPayload: {
        userRecord: { ID: 'adm-1', Email: 'admin@example.com', UserRoles: [{ Role: 'Skip Administrator' }] },
    },
} as unknown as AppContext;

describe('skip-caller-guard & catalog resolvers (2.1-2.2)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('RefuseUnlessSkipCallerOrAdmin refuses ordinary users and keyless service sessions, allows service key and Skip Administrator', () => {
        expect(() => RefuseUnlessSkipCallerOrAdmin(ordinaryUserCtx, 'TestOp')).toThrow(/Skip service account or Skip Administrators/);
        expect(() => RefuseUnlessSkipCallerOrAdmin(serviceUserWithoutKeyCtx, 'TestOp')).toThrow(/Skip service account or Skip Administrators/);
        expect(() => RefuseUnlessSkipCallerOrAdmin(serviceKeyCtx, 'TestOp')).not.toThrow();
        expect(() => RefuseUnlessSkipCallerOrAdmin(skipAdminCtx, 'TestOp')).not.toThrow();
    });

    it('ClampTestQueryMaxRows clamps to 1..1000 and defaults omitted or <= 0 to 100', () => {
        expect(ClampTestQueryMaxRows(undefined)).toBe(100);
        expect(ClampTestQueryMaxRows(null)).toBe(100);
        expect(ClampTestQueryMaxRows(0)).toBe(100);
        expect(ClampTestQueryMaxRows(-10)).toBe(100);
        expect(ClampTestQueryMaxRows(25)).toBe(25);
        expect(ClampTestQueryMaxRows(1000)).toBe(1000);
        expect(ClampTestQueryMaxRows(5000)).toBe(1000);
    });

    it('GetSkipCatalogItems refuses ordinary users and allows Skip service key callers', async () => {
        const resolver = new GetSkipCatalogItemsResolver();
        const refused = await resolver.GetSkipCatalogItems({ Requests: [{ ID: 'q-1' }] }, ordinaryUserCtx);
        expect(refused.Success).toBe(false);
        expect(refused.ErrorMessage).toContain('Skip service account or Skip Administrators');
        expect(mockQueryEngineConfig).not.toHaveBeenCalled();

        const allowed = await resolver.GetSkipCatalogItems({ Requests: [] }, serviceKeyCtx);
        expect(allowed.Success).toBe(true);
    });

    it('GetSkipQueryCategoryTree refuses ordinary users and allows Skip Administrators', async () => {
        const resolver = new GetSkipQueryCategoryTreeResolver();
        const refused = await resolver.GetSkipQueryCategoryTree({ RootPath: 'Skip' }, ordinaryUserCtx);
        expect(refused.Success).toBe(false);
        expect(refused.ErrorMessage).toContain('Skip service account or Skip Administrators');
        expect(mockQueryEngineConfig).not.toHaveBeenCalled();

        const allowed = await resolver.GetSkipQueryCategoryTree({ RootPath: 'Skip' }, skipAdminCtx);
        expect(allowed.Success).toBe(true);
    });

    it('AssertSafeSkipURL allows https and loopback http, refuses non-loopback http', () => {
        expect(() => AssertSafeSkipURL('https://skip.askskip.ai/chat')).not.toThrow();
        expect(() => AssertSafeSkipURL('http://localhost:8000/chat')).not.toThrow();
        expect(() => AssertSafeSkipURL('http://127.0.0.1:8000/chat')).not.toThrow();
        expect(() => AssertSafeSkipURL('http://[::1]:8000/chat')).not.toThrow();
        expect(() => AssertSafeSkipURL('http://skip.askskip.ai/chat')).toThrow(/non-HTTPS/i);
        expect(() => AssertSafeSkipURL('http://10.0.0.5:8000/chat')).toThrow(/non-HTTPS/i);
    });
});
