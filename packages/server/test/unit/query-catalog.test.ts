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

import {
    BuildExposedQueriesWithOverrides,
    InvalidateExposedQueryCategoriesCache,
    LoadExposedQueryCategoryOverrides,
    ResetExposedQueryCategoriesStateForTests,
    ResolveEffectiveExposedCategoryIDs,
    ResolveExposedQueries,
    SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
} from '../../src/query-catalog.js';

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
    beforeEach(() => {
        ResetExposedQueryCategoriesStateForTests();
        vi.clearAllMocks();
        mockEntityByName.mockReturnValue({ Name: SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME });
        mockGetSkipServiceUser.mockReturnValue(FAKE_SERVICE_USER);
    });

    it('keeps base defaults untouched when no override rows exist', () => {
        const qe = makeQueryEngine();
        const result = BuildExposedQueriesWithOverrides(qe, [], ['Golden-Queries']);
        expect(result.map((q) => q.ID)).toEqual(['q-golden-sales']);
    });

    it('adds exposed categories without dropping defaults and lets nearest ancestor win', () => {
        const qe = makeQueryEngine();
        // Expose Reports (includes Finance/Q1 and HR), hide Reports/HR, and hide Golden-Queries/Sales
        const effective = ResolveEffectiveExposedCategoryIDs(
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

        const queries = BuildExposedQueriesWithOverrides(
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

        const p1 = LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        const p2 = LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        expect(mockRunView).toHaveBeenCalledTimes(1);

        resolveFirst({
            Success: true,
            Results: [{ QueryCategoryID: 'cat-reports-fin', IsExposed: 1 }],
        });
        const [r1, r2] = await Promise.all([p1, p2]);
        expect(r1).toEqual([{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }]);
        expect(r2).toEqual(r1);

        // Invalidate cache, then simulate RunView failure -> logs error and keeps last known good
        InvalidateExposedQueryCategoriesCache();
        mockRunView.mockResolvedValueOnce({ Success: false, ErrorMessage: 'DB timeout' });

        const afterError = await LoadExposedQueryCategoryOverrides({ CacheTtlMs: 60_000 });
        expect(afterError).toEqual([{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }]);
        expect(mockLogError).toHaveBeenCalledTimes(1);
    });

    it('ResolveExposedQueries combines configRoots/defaultRoots with DB overrides', async () => {
        const qe = makeQueryEngine();
        mockRunView.mockResolvedValueOnce({
            Success: true,
            Results: [{ QueryCategoryID: 'cat-reports-fin', IsExposed: true }],
        });

        const resolved = await ResolveExposedQueries(qe, undefined, ['Golden-Queries'], { CacheTtlMs: 0 });
        expect(resolved.map((q) => q.ID)).toEqual(['q-golden-sales', 'q-fin-q1']);
    });
});
