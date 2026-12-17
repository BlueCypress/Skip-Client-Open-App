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
 *  - Promote-as-copy builder preserving entity fields (including `SQLDialectID` and `Reusable`),
 *    `QueryPermissions`, and `QuerySQLs` (leaving `QueryParameters` to MJ's server-side SQL
 *    extraction so it never collides on `(QueryID, Name)`), defaulting to `Pending` unless the
 *    user can approve, and rejecting empty SQL or name collisions.
 *  - Per-query `UserCanRun` and split `CanEdit` vs. `CanApprove` capabilities.
 */
import type {
    SkipQueryCategoryExposureResolution,
    SkipQueryCategoryExposureSource,
    SkipQueryCategoryOverrideState,
} from '@askskip/core-entities';

export const QUERIES_ENTITY_NAME = 'MJ: Queries';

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

export interface QueryPermissionCopy {
    readonly RoleID: string;
}

export interface QuerySQLCopy {
    readonly SQLDialectID: string;
    readonly SQL: string;
}

export interface QueryParameterSampleCopy {
    readonly Name: string;
    readonly DefaultValue?: string | null;
    readonly SampleValue?: string | null;
    readonly Description?: string | null;
    readonly Type?: string | null;
    readonly IsRequired?: boolean;
}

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
    /** Full entity field map (e.g., from `entity.GetAll()`) used for faithful promote-as-copy. */
    readonly Fields?: Readonly<Record<string, unknown>>;
    readonly Permissions?: readonly QueryPermissionCopy[];
    readonly QuerySQLs?: readonly QuerySQLCopy[];
    readonly Parameters?: readonly QueryParameterSampleCopy[];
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

export interface PromotedQueryPayload {
    readonly OriginalQueryID: string;
    readonly TargetCategoryID: string;
    readonly Fields: Readonly<Record<string, unknown>>;
    readonly Permissions: readonly QueryPermissionCopy[];
    readonly QuerySQLs: readonly QuerySQLCopy[];
}

export interface PromoteQueryOptions {
    readonly Name?: string;
    readonly Status?: 'Approved' | 'Pending';
    readonly CanApprove?: boolean;
    readonly ExistingNamesInTargetCategory?: readonly string[];
}

export interface ExposedCategoryOverrideDiff {
    readonly ToCreate: ReadonlyArray<{ readonly QueryCategoryID: string; readonly IsExposed: boolean }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly QueryCategoryID: string; readonly IsExposed: boolean }>;
    readonly ToDelete: readonly string[];
}

const EXCLUDED_PROMOTE_FIELDS = new Set([
    'ID',
    '__mj_CreatedAt',
    '__mj_UpdatedAt',
    'ApprovedByUserID',
    'ApprovedAt',
    'Status',
    'CategoryID',
    'Name',
    'EmbeddingVector',
    'EmbeddingModelID',
    'ExtractedEntities',
    'ExtractedFields',
    'ExtractedParameters',
    // Display names the view adds for the source row's foreign keys.
    'Category',
    'EmbeddingModel',
    'SQLDialect',
    'ExternalDataSource',
]);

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

/** Returns true when a category path is `Skip` or `Skip/*` (case-insensitive). */
export function IsSkipGeneratedCategoryPath(categoryPath: string | null | undefined): boolean {
    if (!categoryPath) return false;
    const normalized = categoryPath.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
    return normalized === 'skip' || normalized.startsWith('skip/');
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
 * Builds a promote-as-copy payload:
 * - Copies all fields from `sourceQuery.Fields` (`GetAll()`) minus ID/timestamps/approval/extraction columns.
 * - Preserves `SQLDialectID`, `Reusable`, `Permissions`, and `QuerySQLs` (leaving `MJ: Query Parameters`
 *   to MJ's server-side SQL extraction pipeline so it never collides on `(QueryID, Name)`).
 * - Defaults `Status` to `'Pending'` unless `options.CanApprove` is true and `'Approved'` is requested.
 * - Rejects missing SQL, empty target name, or name collisions in the target category.
 */
export function BuildPromotedQueryPayload(
    sourceQuery: QuerySummaryRecord,
    targetCategoryID: string,
    options: PromoteQueryOptions = {},
): PromotedQueryPayload {
    const trimmedTarget = targetCategoryID.trim();
    if (!trimmedTarget) throw new Error('TargetCategoryID is required to promote a query.');

    const name = (options.Name ?? sourceQuery.Name ?? '').trim();
    if (!name) throw new Error('A non-empty query name is required to promote a query.');

    const existingLower = new Set((options.ExistingNamesInTargetCategory ?? []).map((n) => n.trim().toLowerCase()));
    if (existingLower.has(name.toLowerCase())) {
        throw new Error(`A query named "${name}" already exists in the target category. Choose a different name.`);
    }

    const sql = (sourceQuery.SQL ?? (typeof sourceQuery.Fields?.SQL === 'string' ? sourceQuery.Fields.SQL : '')).trim();
    if (!sql) throw new Error(`Cannot promote query "${sourceQuery.Name}": source SQL is missing.`);

    const copiedFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(sourceQuery.Fields ?? {})) {
        if (!EXCLUDED_PROMOTE_FIELDS.has(k)) copiedFields[k] = v;
    }
    copiedFields.Name = name;
    copiedFields.CategoryID = trimmedTarget;
    copiedFields.SQL = sql;
    if (sourceQuery.SQLDialectID !== undefined) copiedFields.SQLDialectID = sourceQuery.SQLDialectID;
    copiedFields.Reusable = sourceQuery.Reusable ?? Boolean(copiedFields.Reusable);
    copiedFields.Status = options.CanApprove && options.Status === 'Approved' ? 'Approved' : 'Pending';

    return {
        OriginalQueryID: sourceQuery.ID,
        TargetCategoryID: trimmedTarget,
        Fields: copiedFields,
        Permissions: [...(sourceQuery.Permissions ?? [])],
        QuerySQLs: [...(sourceQuery.QuerySQLs ?? [])],
    };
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
