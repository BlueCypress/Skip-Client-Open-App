/**
 * @fileoverview `SkipAdmin.GetExposedQueryCategoryResolution` on the server: who may call it, and that it answers
 * from the config list, the override rows and the same resolution the catalog uses.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { IMetadataProvider } from '@memberjunction/core';

const mocks = vi.hoisted(() => ({
    entityByName: vi.fn(),
    exposedQueryCategories: undefined as string[] | undefined,
    loadOverrides: vi.fn(),
    queryEngineConfig: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@memberjunction/core')>()),
    Metadata: class {
        EntityByName(name: string) {
            return mocks.entityByName(name);
        }
    },
}));

vi.mock('@memberjunction/core-entities', () => ({
    QueryEngine: {
        Instance: {
            Config: mocks.queryEngineConfig,
            Categories: [
                { ID: 'C-GT', Name: 'Golden-Queries', ParentID: null },
                { ID: 'C-REPORTS', Name: 'Reports', ParentID: null },
                { ID: 'C-FIN', Name: 'Finance', ParentID: 'C-REPORTS' },
            ],
            Queries: [],
        },
    },
}));

vi.mock('@askskip/core', () => ({
    getSkipConfig: () => ({ exposedQueryCategories: mocks.exposedQueryCategories }),
    getDbType: () => 'sqlserver',
}));

vi.mock('../../src/skip-service-user.js', () => ({ GetSkipServiceUser: vi.fn() }));

vi.mock('../../src/query-catalog.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../src/query-catalog.js')>()),
    LoadExposedQueryCategoryOverrides: mocks.loadOverrides,
}));

import { BaseRemotableOperation, UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY, SKIP_ADMINISTRATOR_ROLE_ID } from '@askskip/core-entities';
import { GetExposedQueryCategoryResolutionOperationServer } from '../../src/operations/GetExposedQueryCategoryResolutionOperationServer.js';

const ADMIN = new UserInfo(undefined, {
    ID: 'u-admin',
    Email: 'admin@example.org',
    UserRoles: [{ RoleID: SKIP_ADMINISTRATOR_ROLE_ID, Role: 'Skip Administrator' }],
});
const NON_ADMIN = new UserInfo(undefined, { ID: 'u-dev', Email: 'dev@example.org', UserRoles: [{ RoleID: 'r-dev', Role: 'Developer' }] });
const PROVIDER = {} as IMetadataProvider;

function execute(user: UserInfo = ADMIN) {
    return new GetExposedQueryCategoryResolutionOperationServer().ExecuteServer({}, { provider: PROVIDER, user, emitProgress: () => undefined });
}

/** The caller's permissions on `Skip Client: Exposed Query Categories`. */
function grantRead(canRead: boolean): void {
    mocks.entityByName.mockReturnValue({ GetUserPermisions: () => ({ CanRead: canRead }) });
}

describe('SkipAdmin.GetExposedQueryCategoryResolution (server)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.exposedQueryCategories = undefined;
        mocks.loadOverrides.mockResolvedValue([]);
        grantRead(true);
    });

    it('is the class MJ dispatches for the operation key', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseRemotableOperation, GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY);
        expect(registration?.SubClass).toBe(GetExposedQueryCategoryResolutionOperationServer);
    });

    it('refuses a caller who cannot read the override entity, without loading anything', async () => {
        grantRead(false);
        const denied = await execute();
        expect(denied.Success).toBe(false);
        expect(denied.Output).toBeUndefined();

        mocks.entityByName.mockReturnValue(undefined);
        expect((await execute()).Success).toBe(false);
        expect(mocks.loadOverrides).not.toHaveBeenCalled();
    });

    it('refuses a caller without the Skip Administrator role, without loading anything', async () => {
        const denied = await execute(NON_ADMIN);
        expect(denied.Success).toBe(false);
        expect(denied.Output).toBeUndefined();
        expect(mocks.loadOverrides).not.toHaveBeenCalled();
    });

    it('resolves every category from the defaults when no config list or rows exist', async () => {
        const result = await execute();
        expect(result.Success).toBe(true);
        expect(mocks.queryEngineConfig).toHaveBeenCalledWith(false, ADMIN);
        expect(result.Output?.Categories.map((c) => [c.CategoryPath, c.EffectiveExposed, c.Source])).toEqual([
            ['Golden-Queries', true, 'default'],
            ['Reports', false, 'none'],
            ['Reports/Finance', false, 'none'],
        ]);
        expect(result.Output?.UnmatchedConfiguredCategories).toEqual([]);
    });

    it('reports config entries that name no existing category', async () => {
        mocks.exposedQueryCategories = ['reports/finance/', 'Reprots', 'Golden-Queries/Missing'];

        const result = await execute();
        expect(result.Output?.UnmatchedConfiguredCategories).toEqual(['Reprots', 'Golden-Queries/Missing']);
    });

    it('applies override rows on top of the config list and says which decided', async () => {
        mocks.exposedQueryCategories = ['Reports'];
        mocks.loadOverrides.mockResolvedValue([{ ID: 'row-1', QueryCategoryID: 'C-FIN', IsExposed: false }]);

        const result = await execute();
        expect(result.Output?.Categories.map((c) => [c.CategoryPath, c.EffectiveExposed, c.Source, c.OverrideRowID])).toEqual([
            ['Golden-Queries', false, 'none', null],
            ['Reports', true, 'config', null],
            ['Reports/Finance', false, 'row', 'row-1'],
        ]);
    });
});
