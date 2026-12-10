import { describe, it, expect } from 'vitest';
import {
    BuildPromotedQueryPayload,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetSkipQueryMutationGuard,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    SKIP_QUERY_RENAME_WARNING,
    type CategoryExposureResolution,
    type QuerySummaryRecord,
} from '../../src/public-api.js';

const RESOLUTIONS: CategoryExposureResolution[] = [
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
    it('computes 3-state override diffs without freezing defaults and deletes rows on inherit/reset', () => {
        const desired = new Map<string, 'inherit' | 'expose' | 'hide'>([
            ['cat-golden', 'hide'],       // differs from InheritedExposed=true -> create IsExposed=false
            ['cat-reports-fin', 'expose'], // differs from InheritedExposed=false -> create IsExposed=true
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

    it('promotes by copying all entity fields + permissions + QuerySQLs + parameter samples, defaulting to Pending', () => {
        const source: QuerySummaryRecord = {
            ID: 'q-src',
            Name: 'Active Members',
            CategoryID: 'cat-skip-gen',
            SQL: 'SELECT * FROM vwMembers',
            SQLDialectID: 'dialect-tsql',
            Status: 'Approved',
            Reusable: false,
            Fields: {
                ID: 'q-src',
                Name: 'Active Members',
                Description: 'Desc',
                TechnicalDescription: 'Tech',
                UsesTemplate: true,
                ApprovedByUserID: 'u-approver',
                __mj_CreatedAt: '2026-01-01',
            },
            Permissions: [{ RoleID: 'r-exec' }],
            QuerySQLs: [{ SQLDialectID: 'dialect-pg', SQL: 'SELECT * FROM "vwMembers"' }],
            Parameters: [{ Name: 'StartDate', SampleValue: '2026-01-01' }],
        };

        // Without CanApprove, Status must be Pending even if Approved is requested
        const pendingCopy = BuildPromotedQueryPayload(source, 'cat-golden', { Status: 'Approved', CanApprove: false });
        expect(pendingCopy.Fields.Status).toBe('Pending');
        expect(pendingCopy.Fields.Reusable).toBe(false);
        expect(pendingCopy.Fields.SQLDialectID).toBe('dialect-tsql');
        expect(pendingCopy.Fields.ID).toBeUndefined();
        expect(pendingCopy.Fields.ApprovedByUserID).toBeUndefined();
        expect(pendingCopy.Permissions).toEqual([{ RoleID: 'r-exec' }]);
        expect(pendingCopy.QuerySQLs).toEqual([{ SQLDialectID: 'dialect-pg', SQL: 'SELECT * FROM "vwMembers"' }]);
        expect(pendingCopy.Parameters).toEqual([{ Name: 'StartDate', SampleValue: '2026-01-01' }]);

        // Rejects missing SQL, empty name, and target category name collision
        expect(() => BuildPromotedQueryPayload({ ...source, SQL: '   ' }, 'cat-golden')).toThrow(/SQL is missing/);
        expect(() => BuildPromotedQueryPayload(source, 'cat-golden', { Name: '   ' })).toThrow(/non-empty/);
        expect(() =>
            BuildPromotedQueryPayload(source, 'cat-golden', { ExistingNamesInTargetCategory: ['active members'] }),
        ).toThrow(/already exists/);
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
