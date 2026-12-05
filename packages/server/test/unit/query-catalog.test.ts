/**
 * @fileoverview The query catalog's exposed set and the on-demand lookups behind GetSkipCatalogItems and
 * GetSkipQueryCategoryTree: a query fetched on demand must be the same catalog item the catalog would carry.
 */
import { describe, it, expect, vi } from 'vitest';
import { IsExposedQueryCategory } from '@askskip/types';
import { BuildCatalog } from '@askskip/types/catalog';

vi.mock('@askskip/core', () => ({ getDbType: () => 'sqlserver' }));
vi.mock('@memberjunction/global', () => ({ UUIDsEqual: (a: string, b: string) => a?.toLowerCase() === b?.toLowerCase() }));

import {
    BuildExposedQueries,
    BuildExposedQueriesByCategoryIDs,
    CategoriesUnderPath,
    ExpandExposedCategoryIDs,
    FindCatalogItems,
    InvalidateExposedQueryCategoriesCache,
    QueryCategoryPath,
    ResolveExposedQueries,
} from '../../src/query-catalog.js';
import type { UserInfo } from '@memberjunction/core';

function query(ID: string, Name: string, CategoryID: string, Status = 'Approved') {
    return { ID, Name, CategoryID, Status, Description: `${Name} description`, IsApproved: Status === 'Approved', GetPlatformSQL: () => `SELECT '${Name}'` };
}

const qe = {
    Categories: [
        { ID: 'C-GT', Name: 'Golden-Queries', ParentID: null },
        { ID: 'C-GT-SALES', Name: 'Sales', ParentID: 'C-GT' },
        { ID: 'C-MJ', Name: 'MJ', ParentID: null },
        { ID: 'C-LISTS', Name: 'Lists', ParentID: 'C-MJ' },
        { ID: 'C-SKIP', Name: 'Skip', ParentID: null },
        { ID: 'C-SKIP-FIN', Name: 'Finance', ParentID: 'C-SKIP' },
        { ID: 'C-OTHER', Name: 'Reports', ParentID: null },
    ],
    Queries: [
        query('Q-GT', 'Revenue', 'C-GT-SALES'),
        query('Q-LIST', 'List Members', 'C-LISTS'),
        query('Q-SKIP', 'Monthly Revenue', 'C-SKIP-FIN', 'Pending'),
        query('Q-SKIP-OK', 'Old Revenue', 'C-SKIP', 'Approved'),
        query('Q-OTHER', 'Board Report', 'C-OTHER'),
    ],
    QueryEntities: [],
    GetQueryFields: () => [],
    GetQueryParameters: () => [],
} as never;

describe('exposed query categories', () => {
    it('matches a root and anything under it, case-insensitively, and nothing that merely shares a prefix', () => {
        expect(IsExposedQueryCategory('Golden-Queries/Sales')).toBe(true);
        expect(IsExposedQueryCategory('golden-queries')).toBe(true);
        expect(IsExposedQueryCategory('MJ/Lists')).toBe(true);
        expect(IsExposedQueryCategory('MJ/ListsArchive')).toBe(false);
        expect(IsExposedQueryCategory('Skip/Finance')).toBe(false);
        expect(IsExposedQueryCategory('')).toBe(false);
    });

    it('builds the catalog from Approved queries in the exposed roots only', () => {
        expect(BuildExposedQueries(qe, ['Golden-Queries', 'MJ/Lists', 'MJ/Tags']).map((q) => q.ID)).toEqual(['Q-GT', 'Q-LIST']);
        expect(QueryCategoryPath(qe, 'C-SKIP-FIN')).toBe('Skip/Finance');
    });
});

describe('FindCatalogItems', () => {
    it('finds queries in any status by ID or by name and path, as the same item the catalog would carry', () => {
        const { Items, NotFound } = FindCatalogItems(qe, [
            { ID: 'q-skip' },
            { Name: 'revenue', CategoryPath: 'golden-queries/sales' },
        ]);
        expect(NotFound).toEqual([]);
        expect(Items.map((i) => i.id)).toEqual(['Q-SKIP', 'Q-GT']);

        const fromCatalog = BuildCatalog(BuildExposedQueries(qe, ['Golden-Queries']), (q) => q.ID).Items.get('q-gt');
        expect(Items[1]).toEqual(fromCatalog);
    });

    it('reports what it cannot find, needs a name with a path, and returns a query requested twice once', () => {
        const { Items, NotFound } = FindCatalogItems(qe, [
            { ID: 'missing' },
            { Name: 'Revenue', CategoryPath: 'Skip' },
            { Name: 'Revenue' },
            { ID: 'Q-GT' },
            { Name: 'Revenue', CategoryPath: 'Golden-Queries/Sales' },
        ]);
        expect(Items.map((i) => i.id)).toEqual(['Q-GT']);
        expect(NotFound).toEqual([{ ID: 'missing' }, { Name: 'Revenue', CategoryPath: 'Skip' }, { Name: 'Revenue' }]);
    });
});

describe('CategoriesUnderPath', () => {
    it('lists every category at or under the path with its direct query count in any status, empty ones included', () => {
        expect(CategoriesUnderPath(qe, 'Skip')).toEqual([
            { CategoryPath: 'Skip', QueryCount: 1 },
            { CategoryPath: 'Skip/Finance', QueryCount: 1 },
        ]);
        expect(CategoriesUnderPath(qe, 'Reports')).toEqual([{ CategoryPath: 'Reports', QueryCount: 1 }]);
        expect(CategoriesUnderPath(qe, 'MJ')).toEqual([{ CategoryPath: 'MJ', QueryCount: 0 }, { CategoryPath: 'MJ/Lists', QueryCount: 1 }]);
    });
});

describe('ExposedQueryCategory table & precedence (#68)', () => {
    const fakeSystemUser = { ID: 'sys-1', Email: 'system@mj.local' } as unknown as UserInfo;

    it('expands exposed category IDs to include all descendants and survives category renames', () => {
        const expanded = ExpandExposedCategoryIDs(qe, ['C-GT', 'C-OTHER']);
        expect(expanded.has('c-gt')).toBe(true);
        expect(expanded.has('c-gt-sales')).toBe(true);
        expect(expanded.has('c-other')).toBe(true);
        expect(expanded.has('c-skip')).toBe(false);

        const queries = BuildExposedQueriesByCategoryIDs(qe, ['C-GT', 'C-OTHER']);
        expect(queries.map((q) => q.ID)).toEqual(['Q-GT', 'Q-OTHER']);

        // Renaming C-OTHER ("Reports" -> "Executive Reports") keeps it exposed because lookup is by ID
        const renamedQe = {
            ...qe,
            Categories: qe.Categories.map((c) => (c.ID === 'C-OTHER' ? { ...c, Name: 'Executive Reports' } : c)),
        } as unknown as Parameters<typeof BuildExposedQueriesByCategoryIDs>[0];
        const afterRename = BuildExposedQueriesByCategoryIDs(renamedQe, ['C-OTHER']);
        expect(afterRename.map((q) => q.ID)).toEqual(['Q-OTHER']);
        expect(afterRename[0].CategoryPath).toBe('Executive Reports');
    });

    it('follows precedence: DB rows > skip.config.cjs > built-in defaults, and refreshes on cache invalidation', async () => {
        InvalidateExposedQueryCategoriesCache();

        // 1. DB rows take precedence over configRoots and defaults
        let dbRows: Array<{ QueryCategoryID?: string | null }> = [{ QueryCategoryID: 'C-OTHER' }];
        const loader = vi.fn(async () => dbRows);
        const fromDb = await ResolveExposedQueries(qe, fakeSystemUser, ['Golden-Queries'], ['MJ/Lists'], {
            RunViewFn: loader,
            CacheTtlMs: 60_000,
        });
        expect(fromDb.map((q) => q.ID)).toEqual(['Q-OTHER']);
        expect(loader).toHaveBeenCalledTimes(1);

        // Cache invalidation picks up updated DB rows without restart
        dbRows = [{ QueryCategoryID: 'C-MJ' }];
        InvalidateExposedQueryCategoriesCache();
        const afterUpdate = await ResolveExposedQueries(qe, fakeSystemUser, ['Golden-Queries'], ['MJ/Lists'], {
            RunViewFn: loader,
            CacheTtlMs: 60_000,
        });
        expect(afterUpdate.map((q) => q.ID)).toEqual(['Q-LIST']);
        expect(loader).toHaveBeenCalledTimes(2);

        // 2. Empty DB rows fall back to skip.config.cjs
        dbRows = [];
        InvalidateExposedQueryCategoriesCache();
        const fromConfig = await ResolveExposedQueries(qe, fakeSystemUser, ['Golden-Queries'], ['MJ/Lists'], {
            RunViewFn: loader,
            CacheTtlMs: 0,
        });
        expect(fromConfig.map((q) => q.ID)).toEqual(['Q-GT']);

        // 3. No DB rows and no configRoots fall back to built-in defaults
        const fromDefaults = await ResolveExposedQueries(qe, fakeSystemUser, undefined, ['MJ/Lists'], {
            RunViewFn: loader,
            CacheTtlMs: 0,
        });
        expect(fromDefaults.map((q) => q.ID)).toEqual(['Q-LIST']);
    });
});
