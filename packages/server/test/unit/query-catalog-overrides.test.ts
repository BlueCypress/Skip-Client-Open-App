/**
 * @fileoverview Per-category exposure overrides (#68): how rows in `skip_client.ExposedQueryCategory` combine with the
 * config or default set, and how the rows are loaded, cached and invalidated.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { UserInfo } from '@memberjunction/core';
import type { QueryEngine } from '@memberjunction/core-entities';

const mockRunView = vi.fn();
const mockEntityByName = vi.fn();
const mockLogError = vi.fn();
const mockGetSkipServiceUser = vi.fn();

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        LogError: (...args: unknown[]) => mockLogError(...args),
        Metadata: class {
            EntityByName(name: string) {
                return mockEntityByName(name);
            }
        },
        RunView: class {
            RunView = mockRunView;
        },
    };
});

vi.mock('../../src/skip-service-user.js', () => ({
    SKIP_SERVICE_EMAIL: 'skip-service@skip.internal',
    GetSkipServiceUser: () => mockGetSkipServiceUser(),
}));

const ENTITY_NAME = 'Skip Client: Exposed Query Categories';

/** The module under test, re-imported for every test so each starts with an empty cache. */
let catalog: typeof import('../../src/query-catalog.js');

const FAKE_SERVICE_USER = { ID: 'svc-1', Email: 'skip-service@skip.internal' } as unknown as UserInfo;

function makeQueryEngine(): QueryEngine {
    const categories = [
        { ID: 'cat-golden', Name: 'Golden-Queries', ParentID: null },
        { ID: 'cat-golden-sales', Name: 'Sales', ParentID: 'cat-golden' },
        { ID: 'cat-reports', Name: 'Reports', ParentID: null },
        { ID: 'cat-reports-fin', Name: 'Finance', ParentID: 'cat-reports' },
        { ID: 'cat-reports-fin-q1', Name: 'Q1', ParentID: 'cat-reports-fin' },
        { ID: 'cat-reports-hr', Name: 'HR', ParentID: 'cat-reports' },
    ];
    const queries = [
        {
            ID: 'q-golden-sales',
            Name: 'Revenue',
            CategoryID: 'cat-golden-sales',
            Category: 'Sales',
            Status: 'Approved',
            Reusable: true,
            IsApproved: true,
            GetPlatformSQL: () => 'SELECT 1',
        },
        {
            ID: 'q-fin-q1',
            Name: 'Q1 PnL',
            CategoryID: 'cat-reports-fin-q1',
            Category: 'Q1',
            Status: 'Approved',
            Reusable: true,
            IsApproved: true,
            GetPlatformSQL: () => 'SELECT 2',
        },
        {
            ID: 'q-hr',
            Name: 'Headcount',
            CategoryID: 'cat-reports-hr',
            Category: 'HR',
            Status: 'Approved',
            Reusable: true,
            IsApproved: true,
            GetPlatformSQL: () => 'SELECT 3',
        },
        {
            ID: 'q-pending',
            Name: 'Draft Query',
            CategoryID: 'cat-reports-fin',
            Category: 'Finance',
            Status: 'Pending',
            Reusable: true,
            IsApproved: false,
            GetPlatformSQL: () => 'SELECT 4',
        },
    ];
    return {
        Categories: categories,
        Queries: queries,
        QueryEntities: [],
        GetQueryFields: () => [],
        GetQueryParameters: () => [],
    } as unknown as QueryEngine;
}

describe('query-catalog per-category overrides (#68)', () => {
    beforeEach(async () => {
        vi.resetModules();
        vi.clearAllMocks();
        catalog = await import('../../src/query-catalog.js');
        mockEntityByName.mockReturnValue({ Name: ENTITY_NAME });
        mockGetSkipServiceUser.mockReturnValue(FAKE_SERVICE_USER);
    });

    it('keeps base defaults untouched when no override rows exist', () => {
        const qe = makeQueryEngine();
        const result = catalog.BuildExposedQueriesWithOverrides(qe, [], ['Golden-Queries']);
        expect(result.map((q) => q.ID)).toEqual(['q-golden-sales']);
    });

    it('adds exposed categories without dropping defaults and lets nearest ancestor win', () => {
        const qe = makeQueryEngine();
        // Expose Reports (includes Finance/Q1 and HR), hide Reports/HR, and hide Golden-Queries/Sales
        const effective = catalog.ResolveEffectiveExposedCategoryIDs(
            qe,
            [
                { QueryCategoryID: 'cat-reports', IsExposed: true },
                { QueryCategoryID: 'cat-reports-hr', IsExposed: false },
                { QueryCategoryID: 'cat-golden-sales', IsExposed: false },
            ],
            ['Golden-Queries'],
        );

        expect(effective.has('cat-golden')).toBe(true);
        expect(effective.has('cat-golden-sales')).toBe(false);
        expect(effective.has('cat-reports')).toBe(true);
        expect(effective.has('cat-reports-fin')).toBe(true);
        expect(effective.has('cat-reports-fin-q1')).toBe(true);
        expect(effective.has('cat-reports-hr')).toBe(false);

        const queries = catalog.BuildExposedQueriesWithOverrides(
            qe,
            [
                { QueryCategoryID: 'cat-reports', IsExposed: true },
                { QueryCategoryID: 'cat-reports-hr', IsExposed: false },
            ],
            ['Golden-Queries'],
        );
        // Keeps Golden-Queries/Sales AND adds Reports/Finance/Q1; excludes HR and Pending queries
        expect(queries.map((q) => q.ID)).toEqual(['q-golden-sales', 'q-fin-q1']);
    });

    it('reads via GetSkipServiceUser, deduplicates concurrent loads, and retains last known good on error', async () => {
        let resolveFirst!: (val: unknown) => void;
        mockRunView.mockImplementationOnce(
            () => new Promise((resolve) => { resolveFirst = resolve; }),
        );

        const p1 = catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        const p2 = catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        expect(mockRunView).toHaveBeenCalledTimes(1);

        resolveFirst({
            Success: true,
            Results: [{ QueryCategoryID: 'cat-reports-fin', IsExposed: 1 }],
        });
        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1).toEqual([{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }]);
        expect(r2).toEqual(r1);

        // Invalidate cache, then simulate RunView failure -> logs error and keeps last known good
        catalog.InvalidateExposedQueryCategoriesCache();
        mockRunView.mockResolvedValueOnce({ Success: false, ErrorMessage: 'DB timeout' });

        const afterError = await catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        expect(afterError).toEqual([{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }]);
        expect(mockLogError).toHaveBeenCalledTimes(1);
    });

    it('ResolveExposedQueries combines configRoots/defaultRoots with DB overrides', async () => {
        const qe = makeQueryEngine();
        mockRunView.mockResolvedValueOnce({
            Success: true,
            Results: [{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }],
        });

        const resolved = await catalog.ResolveExposedQueries(qe, undefined, ['Golden-Queries'], { CacheTtlMs: 0 });
        expect(resolved.map((q) => q.ID)).toEqual(['q-golden-sales', 'q-fin-q1']);
    });

    it('reports what decided each category: its own row, an ancestor row, config or defaults, or nothing', () => {
        const qe = makeQueryEngine();
        const resolved = catalog.ResolveExposedQueryCategories(
            qe,
            [
                { ID: 'row-reports', QueryCategoryID: 'CAT-REPORTS', IsExposed: true },
                { ID: 'row-hr', QueryCategoryID: 'cat-reports-hr', IsExposed: false },
            ],
            ['Golden-Queries'],
            'config',
        );

        expect(resolved.map((c) => c.CategoryPath)).toEqual([
            'Golden-Queries', 'Golden-Queries/Sales', 'Reports', 'Reports/Finance', 'Reports/Finance/Q1', 'Reports/HR',
        ]);
        const byPath = new Map(resolved.map((c) => [c.CategoryPath, c]));
        expect(byPath.get('Golden-Queries/Sales')).toEqual({
            CategoryID: 'cat-golden-sales', CategoryPath: 'Golden-Queries/Sales', EffectiveExposed: true, InheritedExposed: true,
            Source: 'config', OverrideState: 'inherit', OverrideRowID: null,
        });
        expect(byPath.get('Reports')).toMatchObject({
            EffectiveExposed: true, InheritedExposed: false, Source: 'row', OverrideState: 'expose', OverrideRowID: 'row-reports',
        });
        expect(byPath.get('Reports/Finance/Q1')).toMatchObject({
            EffectiveExposed: true, InheritedExposed: true, Source: 'inherited-row', OverrideState: 'inherit', OverrideRowID: null,
        });
        expect(byPath.get('Reports/HR')).toMatchObject({
            EffectiveExposed: false, InheritedExposed: true, Source: 'row', OverrideState: 'hide', OverrideRowID: 'row-hr',
        });

        const untouched = catalog.ResolveExposedQueryCategories(qe, [], ['Golden-Queries'], 'default');
        expect(untouched.find((c) => c.CategoryPath === 'Golden-Queries')).toMatchObject({ EffectiveExposed: true, Source: 'default' });
        expect(untouched.find((c) => c.CategoryPath === 'Reports')).toMatchObject({ EffectiveExposed: false, Source: 'none' });
    });

    it('does not keep or share a read that an invalidation overtook', async () => {
        let resolveStale!: (val: unknown) => void;
        mockRunView.mockImplementationOnce(() => new Promise((resolve) => { resolveStale = resolve; }));
        const stale = catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });

        // An admin saves while that read is in flight: the next request must read again, not join it.
        catalog.InvalidateExposedQueryCategoriesCache();
        mockRunView.mockResolvedValueOnce({ Success: true, Results: [{ ID: 'r2', QueryCategoryID: 'cat-reports', IsExposed: true }] });
        const fresh = await catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        expect(mockRunView).toHaveBeenCalledTimes(2);
        expect(fresh).toEqual([{ ID: 'r2', QueryCategoryID: 'cat-reports', IsExposed: true }]);

        resolveStale({ Success: true, Results: [] });
        await stale;
        expect(await catalog.LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 })).toEqual(fresh);
        expect(mockRunView).toHaveBeenCalledTimes(2);
    });
});
