/**
 * Skip Admin — Queries page domain logic (#68).
 *
 * Powers the Queries tab in `@askskip/ng-client/admin`:
 *  - Consumes the per-category exposure resolution the `SkipAdmin.GetExposedQueryCategoryResolution`
 *    Remote Operation returns (`@askskip/core-entities`; the server computes it with the function the
 *    catalog uses, so the page matches what Skip receives), with 3-state overrides (`inherit` /
 *    `expose` / `hide`), source attribution (`default` / `config` / `row` / `inherited-row`),
 *    and reporting of unmatched `skip.config.cjs` entries.
 *  - `Skip/*` review queue with breakage warnings on delete, SQL edit, and rename, plus a hard
 *    block on moving `Skip/*` queries (directing admins to promote-as-copy instead).
 *  - Promote-as-copy target choices (never a `Skip/*` category, never the source's own category);
 *    the copy itself is made on the server by `SkipAdmin.PromoteSkipQuery`.
 *  - Per-query `UserCanRun` and split `CanEdit` vs. `CanApprove` capabilities.
 */
import {
    IsSkipGeneratedCategoryPath,
    type SkipQueryCategoryExposureResolution,
    type SkipQueryCategoryExposureSource,
    type SkipQueryCategoryOverrideState,
} from '@askskip/core-entities';
import type { TabConfig } from '@memberjunction/ng-ui-components';
import { ReconcilePendingEdits, type PendingEditAccessors } from '../skip-admin.helpers.js';

export const QUERIES_ENTITY_NAME = 'MJ: Queries';

/** The page's sections, in tab order. */
export const QUERIES_SECTIONS = ['categories', 'exposed', 'review'] as const;
export type QueriesSection = (typeof QUERIES_SECTIONS)[number];

/** What the Queries section tabs show. */
export interface QueriesSectionTabsInput {
    readonly CategoryCount: number;
    readonly ExposedQueryCount: number;
    readonly ReviewQueryCount: number;
}

export const SKIP_QUERY_DELETE_WARNING =
    'Deleting a query in Skip/* may break existing Skip components, which find their queries by name and category path.';

export const SKIP_QUERY_SQL_EDIT_WARNING =
    'Editing the SQL of a query in Skip/* may break existing Skip components that depend on its columns or parameters.';

export const SKIP_QUERY_RENAME_WARNING =
    'Renaming a query in Skip/* may break existing Skip components, which locate their queries by name and category path.';

export const SKIP_QUERY_MOVE_BLOCKED_REASON =
    'Moving a query out of Skip/* is blocked because existing Skip components locate it by category path. Use Promote (copy) instead.';

export const APPROVED_EDIT_REVERTS_TO_PENDING_NOTICE =
    'Editing an Approved query on MJ 6.3+ will return its status to Pending until it is re-approved.';

/** Minimal query projection compatible with `MJQueryEntity` / `QueryInfo`. */
export interface QuerySummaryRecord {
    readonly ID: string;
    readonly Name: string;
    readonly CategoryID?: string | null;
    readonly CategoryPath?: string | null;
    readonly SQL?: string | null;
    readonly SQLDialectID?: string | null;
    readonly Status?: string | null;
    readonly Reusable?: boolean;
    /** Per-query execution permission (`QueryInfo.UserCanRun(user)`). */
    readonly UserCanRun?: boolean;
}

export interface QueryEntityPermissions {
    readonly CanCreate: boolean;
    readonly CanRead: boolean;
    readonly CanUpdate: boolean;
    readonly CanDelete: boolean;
}

export interface ActionCapability {
    readonly Allowed: boolean;
    readonly DisabledReason: string | null;
}

export interface QueryPageCapabilities {
    readonly CanBrowse: ActionCapability;
    readonly CanEdit: ActionCapability;
    readonly CanApprove: ActionCapability;
    readonly CanPromote: ActionCapability;
    readonly CanDelete: ActionCapability;
}

export interface SkipAdminQueryRow {
    readonly Query: QuerySummaryRecord;
    readonly CategoryPath: string;
    readonly ExposureSource: SkipQueryCategoryExposureSource;
    readonly IsExposed: boolean;
    readonly IsSkipGenerated: boolean;
    /** Skip composes only from exposed, Approved, and Reusable queries (#757). */
    readonly IsComposable: boolean;
    /** Per-query run permission (`QueryInfo.UserCanRun`). */
    readonly CanRun: boolean;
}

export interface SkipAdminQueryCatalogView {
    readonly ExposedQueries: readonly SkipAdminQueryRow[];
    readonly SkipReviewQueries: readonly SkipAdminQueryRow[];
    readonly UnmatchedConfiguredCategories: readonly string[];
}

export interface ExposedCategoryOverrideDiff {
    readonly ToCreate: ReadonlyArray<{ readonly QueryCategoryID: string; readonly IsExposed: boolean }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly QueryCategoryID: string; readonly IsExposed: boolean }>;
    readonly ToDelete: readonly string[];
}

/**
 * Checks page-level capabilities on `MJ: Queries` (splitting `CanEdit` from `CanApprove`).
 * Run permission is per-query (`QueryInfo.UserCanRun`) and lives on each `SkipAdminQueryRow`.
 */
export function CheckQueryPageCapabilities(
    queryPerms: QueryEntityPermissions | null | undefined,
    canApproveQueries: boolean,
): QueryPageCapabilities {
    const p: QueryEntityPermissions = queryPerms ?? { CanCreate: false, CanRead: false, CanUpdate: false, CanDelete: false };
    return {
        CanBrowse: p.CanRead
            ? { Allowed: true, DisabledReason: null }
            : {
                  Allowed: false,
                  DisabledReason:
                      `Viewing queries is disabled: missing Read permission on "${QUERIES_ENTITY_NAME}". ` +
                      `The Skip Administrator role only grants access to skip_client tables (such as Category Exposure); pair it with an MJ role that grants Read on "${QUERIES_ENTITY_NAME}" (such as UI or Developer).`,
              },
        CanEdit: p.CanUpdate
            ? { Allowed: true, DisabledReason: null }
            : {
                  Allowed: false,
                  DisabledReason:
                      `Editing queries is disabled: missing Update permission on "${QUERIES_ENTITY_NAME}". ` +
                      `Assign an MJ role with Update permission on "${QUERIES_ENTITY_NAME}" (such as Developer).`,
              },
        CanApprove: canApproveQueries
            ? { Allowed: true, DisabledReason: null }
            : {
                  Allowed: false,
                  DisabledReason:
                      'Approving queries is disabled: requires Update permission on "MJ: Queries" and an MJ Owner account.',
              },
        CanPromote: p.CanCreate
            ? { Allowed: true, DisabledReason: null }
            : {
                  Allowed: false,
                  DisabledReason:
                      `Promoting (copying) queries is disabled: missing Create permission on "${QUERIES_ENTITY_NAME}". ` +
                      `The Skip Administrator role only grants access to skip_client tables; assign an MJ role with Create permissions on "${QUERIES_ENTITY_NAME}", "MJ: Query Permissions", and "MJ: Query SQLs" (such as Developer).`,
              },
        CanDelete: p.CanDelete
            ? { Allowed: true, DisabledReason: null }
            : {
                  Allowed: false,
                  DisabledReason:
                      `Deleting queries is disabled: missing Delete permission on "${QUERIES_ENTITY_NAME}". ` +
                      `The Skip Administrator role only grants access to skip_client tables; assign an MJ role with Delete permission on "${QUERIES_ENTITY_NAME}" (such as Developer).`,
              },
    };
}

/**
 * Returns breakage warnings/blocks for mutating a `Skip/*` query:
 * - `delete`, `edit-sql`, `rename`: warns about component breakage
 * - `move`: blocked (must use promote-as-copy instead)
 */
export function GetSkipQueryMutationGuard(
    categoryPath: string | null | undefined,
    action: 'delete' | 'edit-sql' | 'rename' | 'move',
): { readonly Blocked: boolean; readonly Message: string } | null {
    if (!IsSkipGeneratedCategoryPath(categoryPath)) return null;
    if (action === 'move') return { Blocked: true, Message: SKIP_QUERY_MOVE_BLOCKED_REASON };
    if (action === 'delete') return { Blocked: false, Message: SKIP_QUERY_DELETE_WARNING };
    if (action === 'rename') return { Blocked: false, Message: SKIP_QUERY_RENAME_WARNING };
    return { Blocked: false, Message: SKIP_QUERY_SQL_EDIT_WARNING };
}

/**
 * Builds the Queries page catalog view from server-resolved category exposures.
 * `IsComposable` strictly requires `IsExposed && Status === 'Approved' && Reusable === true` (#757).
 */
export function BuildSkipAdminQueryCatalogView(
    queries: readonly QuerySummaryRecord[],
    resolutions: readonly SkipQueryCategoryExposureResolution[],
    unmatchedConfiguredCategories: readonly string[] = [],
): SkipAdminQueryCatalogView {
    const byCatId = new Map(resolutions.map((r) => [r.CategoryID.toLowerCase(), r]));
    const exposedQueries: SkipAdminQueryRow[] = [];
    const skipReviewQueries: SkipAdminQueryRow[] = [];

    for (const query of queries) {
        const res = query.CategoryID ? byCatId.get(query.CategoryID.toLowerCase()) : undefined;
        const resolvedPath = res?.CategoryPath ?? query.CategoryPath ?? '';
        const isExposed = res?.EffectiveExposed === true;
        const isSkipGenerated = IsSkipGeneratedCategoryPath(resolvedPath);
        const isComposable =
            isExposed &&
            (query.Status ?? '').trim().toLowerCase() === 'approved' &&
            query.Reusable === true;

        const row: SkipAdminQueryRow = {
            Query: query,
            CategoryPath: resolvedPath,
            ExposureSource: res?.Source ?? 'none',
            IsExposed: isExposed,
            IsSkipGenerated: isSkipGenerated,
            IsComposable: isComposable,
            CanRun: query.UserCanRun === true,
        };
        if (isExposed) exposedQueries.push(row);
        if (isSkipGenerated) skipReviewQueries.push(row);
    }

    const cmp = (a: SkipAdminQueryRow, b: SkipAdminQueryRow) =>
        a.CategoryPath.localeCompare(b.CategoryPath) || a.Query.Name.localeCompare(b.Query.Name);
    exposedQueries.sort(cmp);
    skipReviewQueries.sort(cmp);

    return { ExposedQueries: exposedQueries, SkipReviewQueries: skipReviewQueries, UnmatchedConfiguredCategories: unmatchedConfiguredCategories };
}

/**
 * Computes the create/update/delete operations on `Skip Client: Exposed Query Categories` for 3-state per-category
 * overrides (`inherit` / `expose` / `hide`).
 *
 * `expose` and `hide` always leave the category with its own row, even when the row matches what the category
 * inherits today: what it inherits can change (in this same save when a parent changes too, or later through
 * `skip.config.cjs`), and the admin's explicit choice has to hold. `inherit` deletes the row. Categories the admin
 * did not touch are left alone, so the defaults and the config list are never written into the table.
 */
export function ComputeExposedCategoryOverrideDiff(
    resolutions: readonly SkipQueryCategoryExposureResolution[],
    desiredOverrides: ReadonlyMap<string, SkipQueryCategoryOverrideState>,
): ExposedCategoryOverrideDiff {
    const desiredByID = new Map([...desiredOverrides].map(([id, state]) => [id.trim().toLowerCase(), state]));
    const toCreate: Array<{ QueryCategoryID: string; IsExposed: boolean }> = [];
    const toUpdate: Array<{ ID: string; QueryCategoryID: string; IsExposed: boolean }> = [];
    const toDelete: string[] = [];

    for (const res of resolutions) {
        const desired = desiredByID.get(res.CategoryID.trim().toLowerCase());
        if (!desired || desired === res.OverrideState) continue;

        if (desired === 'inherit') {
            if (res.OverrideRowID) toDelete.push(res.OverrideRowID);
        } else if (res.OverrideRowID) {
            toUpdate.push({ ID: res.OverrideRowID, QueryCategoryID: res.CategoryID, IsExposed: desired === 'expose' });
        } else {
            toCreate.push({ QueryCategoryID: res.CategoryID, IsExposed: desired === 'expose' });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate, ToDelete: toDelete };
}

/**
 * Categories a Skip query can be promoted into: never a Skip-generated category (`Skip` or `Skip/*`, where
 * Skip owns and may overwrite queries) and never the source's own category. The server applies the same rule
 * in `SkipAdmin.PromoteSkipQuery`; this keeps the picker from offering a choice the server would reject.
 */
export function GetPromoteTargetCategories(
    resolutions: readonly SkipQueryCategoryExposureResolution[],
    sourceCategoryID: string | null | undefined,
): SkipQueryCategoryExposureResolution[] {
    const sourceID = (sourceCategoryID ?? '').trim().toLowerCase();
    return resolutions.filter(
        (c) => !IsSkipGeneratedCategoryPath(c.CategoryPath) && c.CategoryID.trim().toLowerCase() !== sourceID,
    );
}

const CATEGORY_OVERRIDE_ACCESSORS: PendingEditAccessors<SkipQueryCategoryExposureResolution, SkipQueryCategoryOverrideState> = {
    Key: (c) => c.CategoryID.toLowerCase(),
    ServerState: (c) => c.OverrideState,
};

/**
 * Rebuilds the desired category overrides (keyed by lowercase `CategoryID`) after a reload, keeping the admin's
 * unsaved edits; categories without an edit take their fresh server `OverrideState`.
 */
export function ReconcileCategoryOverridesAfterReload(
    previousResolutions: readonly SkipQueryCategoryExposureResolution[],
    previousDesired: ReadonlyMap<string, SkipQueryCategoryOverrideState>,
    nextResolutions: readonly SkipQueryCategoryExposureResolution[],
): Map<string, SkipQueryCategoryOverrideState> {
    return ReconcilePendingEdits(previousResolutions, previousDesired, nextResolutions, CATEGORY_OVERRIDE_ACCESSORS);
}

/** The Queries section tabs, each with its row count as the badge. */
export function BuildQueriesSectionTabs(input: QueriesSectionTabsInput): TabConfig[] {
    return [
        { key: 'categories', label: 'Category Exposure', badge: input.CategoryCount },
        { key: 'exposed', label: 'Exposed Queries', badge: input.ExposedQueryCount },
        { key: 'review', label: 'Skip/* Review Queue', badge: input.ReviewQueryCount },
    ];
}
