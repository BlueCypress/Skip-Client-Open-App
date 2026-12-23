import { describe, it, expect } from 'vitest';
import {
    BuildQueriesSectionTabs,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetPromoteTargetCategories,
    GetSkipQueryMutationGuard,
    ReconcileCategoryOverridesAfterReload,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    SKIP_QUERY_RENAME_WARNING,
    type QuerySummaryRecord,
} from '../../src/public-api.js';
import type { SkipQueryCategoryExposureResolution } from '@askskip/core-entities';

const RESOLUTIONS: SkipQueryCategoryExposureResolution[] = [
    {
        CategoryID: 'cat-golden',
        CategoryPath: 'Golden-Queries',
        EffectiveExposed: true,
        InheritedExposed: true,
        Source: 'default',
        OverrideState: 'inherit',
        OverrideRowID: null,
    },
    {
        CategoryID: 'cat-reports-fin',
        CategoryPath: 'Reports/Finance',
        EffectiveExposed: false,
        InheritedExposed: false,
        Source: 'none',
        OverrideState: 'inherit',
        OverrideRowID: null,
    },
    {
        CategoryID: 'cat-reports-hr',
        CategoryPath: 'Reports/HR',
        EffectiveExposed: true,
        InheritedExposed: false,
        Source: 'row',
        OverrideState: 'expose',
        OverrideRowID: 'row-hr',
    },
    {
        CategoryID: 'cat-skip-gen',
        CategoryPath: 'Skip/Membership',
        EffectiveExposed: false,
        InheritedExposed: false,
        Source: 'none',
        OverrideState: 'inherit',
        OverrideRowID: null,
    },
];

describe('Skip Admin Queries page domain logic (#68)', () => {
    it('writes a row for each explicit choice, deletes the row on inherit, and leaves untouched categories alone', () => {
        const desired = new Map<string, 'inherit' | 'expose' | 'hide'>([
            ['CAT-GOLDEN', 'hide'],        // no row yet -> create IsExposed=false (ID case does not matter)
            ['cat-reports-fin', 'expose'], // no row yet -> create IsExposed=true
            ['cat-reports-hr', 'inherit'], // reset existing row -> delete row-hr
        ]);
        const diff = ComputeExposedCategoryOverrideDiff(RESOLUTIONS, desired);
        expect(diff.ToCreate).toEqual([
            { QueryCategoryID: 'cat-golden', IsExposed: false },
            { QueryCategoryID: 'cat-reports-fin', IsExposed: true },
        ]);
        expect(diff.ToUpdate).toEqual([]);
        expect(diff.ToDelete).toEqual(['row-hr']);
    });

    it('keeps an explicit choice as a row even when it matches what the category inherits today', () => {
        // Reports is being exposed in the same save, so Reports/Finance must get its own hide row to stay hidden,
        // though it reads as "not exposed" before the save. The same goes for hiding what is already hidden.
        const parent: SkipQueryCategoryExposureResolution = {
            CategoryID: 'cat-reports',
            CategoryPath: 'Reports',
            EffectiveExposed: false,
            InheritedExposed: false,
            Source: 'none',
            OverrideState: 'inherit',
            OverrideRowID: null,
        };
        const diff = ComputeExposedCategoryOverrideDiff(
            [parent, ...RESOLUTIONS],
            new Map<string, 'inherit' | 'expose' | 'hide'>([
                ['cat-reports', 'expose'],
                ['cat-reports-fin', 'hide'],
                ['cat-reports-hr', 'hide'], // has an expose row -> update it
                ['cat-skip-gen', 'inherit'], // already inheriting -> nothing
            ]),
        );
        expect(diff.ToCreate).toEqual([
            { QueryCategoryID: 'cat-reports', IsExposed: true },
            { QueryCategoryID: 'cat-reports-fin', IsExposed: false },
        ]);
        expect(diff.ToUpdate).toEqual([{ ID: 'row-hr', QueryCategoryID: 'cat-reports-hr', IsExposed: false }]);
        expect(diff.ToDelete).toEqual([]);
    });

    it('requires exposure for IsComposable (#757) and surfaces per-query UserCanRun + unmatched config categories', () => {
        const queries: QuerySummaryRecord[] = [
            { ID: 'q1', Name: 'Rev', CategoryID: 'cat-golden', Status: 'Approved', Reusable: true, UserCanRun: true },
            { ID: 'q2', Name: 'Unexposed', CategoryID: 'cat-reports-fin', Status: 'Approved', Reusable: true, UserCanRun: false },
            { ID: 'q3', Name: 'SkipGen', CategoryID: 'cat-skip-gen', Status: 'Approved', Reusable: true, UserCanRun: true },
        ];
        const view = BuildSkipAdminQueryCatalogView(queries, RESOLUTIONS, ['Missing/Category']);

        expect(view.ExposedQueries.map((r) => r.Query.ID)).toEqual(['q1']);
        expect(view.ExposedQueries[0].IsComposable).toBe(true);
        expect(view.ExposedQueries[0].ExposureSource).toBe('default');
        expect(view.ExposedQueries[0].CanRun).toBe(true);
        // Unexposed Skip/* query is in SkipReviewQueries with IsComposable=false
        expect(view.SkipReviewQueries[0].Query.ID).toBe('q3');
        expect(view.SkipReviewQueries[0].IsComposable).toBe(false);
        expect(view.UnmatchedConfiguredCategories).toEqual(['Missing/Category']);
    });

    it('offers promote targets outside Skip/* and never the source query\'s own category', () => {
        const withSkipRoot: SkipQueryCategoryExposureResolution[] = [
            ...RESOLUTIONS,
            { ...RESOLUTIONS[0], CategoryID: 'cat-skip-root', CategoryPath: 'Skip' },
            { ...RESOLUTIONS[0], CategoryID: 'cat-skipper', CategoryPath: 'Skipper/Reports' },
        ];

        const fromSkip = GetPromoteTargetCategories(withSkipRoot, 'cat-skip-gen').map((c) => c.CategoryID);
        expect(fromSkip).toEqual(['cat-golden', 'cat-reports-fin', 'cat-reports-hr', 'cat-skipper']);

        // A query already in a curated category can't be "promoted" into that same category.
        const fromGolden = GetPromoteTargetCategories(withSkipRoot, 'CAT-GOLDEN').map((c) => c.CategoryID);
        expect(fromGolden).not.toContain('cat-golden');
    });

    it('keeps unsaved category override edits across a reload and takes server state elsewhere', () => {
        const desired = new Map([
            ['cat-reports-fin', 'expose' as const],
            ['cat-reports-hr', 'expose' as const],
        ]);
        const reloaded = RESOLUTIONS.map((r) =>
            r.CategoryID === 'cat-reports-hr' ? { ...r, OverrideState: 'hide' as const, EffectiveExposed: false } : r,
        );

        const next = ReconcileCategoryOverridesAfterReload(RESOLUTIONS, desired, reloaded);
        expect(next.get('cat-reports-fin')).toBe('expose'); // unsaved edit kept
        expect(next.get('cat-reports-hr')).toBe('hide'); // untouched: takes the fresh server state
        expect(next.get('cat-golden')).toBe('inherit');
    });

    it('warns on delete/edit-sql/rename and blocks move for Skip/* queries', () => {
        expect(GetSkipQueryMutationGuard('Golden-Queries/Sales', 'move')).toBeNull();
        expect(GetSkipQueryMutationGuard('Skip/Membership', 'rename')).toEqual({
            Blocked: false,
            Message: SKIP_QUERY_RENAME_WARNING,
        });
        expect(GetSkipQueryMutationGuard('Skip/Membership', 'move')).toEqual({
            Blocked: true,
            Message: SKIP_QUERY_MOVE_BLOCKED_REASON,
        });
    });

    it('splits CanEdit from CanApprove on page capabilities', () => {
        const caps = CheckQueryPageCapabilities({ CanRead: true, CanCreate: true, CanUpdate: true, CanDelete: false }, false);
        expect(caps.CanEdit.Allowed).toBe(true);
        expect(caps.CanApprove.Allowed).toBe(false);
        expect(caps.CanDelete.Allowed).toBe(false);
    });
});

describe('Skip Admin Queries section tabs', () => {
    it('labels each section with its row count', () => {
        expect(BuildQueriesSectionTabs({ CategoryCount: 3, ExposedQueryCount: 12, ReviewQueryCount: 0 })).toEqual([
            { key: 'categories', label: 'Category Exposure', badge: 3 },
            { key: 'exposed', label: 'Exposed Queries', badge: 12 },
            { key: 'review', label: 'Skip/* Review Queue', badge: 0 },
        ]);
    });
});
