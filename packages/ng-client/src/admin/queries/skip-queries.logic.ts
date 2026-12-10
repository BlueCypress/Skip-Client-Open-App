/**
 * Skip Admin — Queries page domain logic (#68).
 *
 * Powers the Queries tab in `@askskip/ng-client/admin`:
 *  - Consumes per-category exposure resolution (computed by the same function `@askskip/server`
 *    uses so the page matches what Skip receives 1-to-1), with 3-state overrides (`inherit` /
 *    `expose` / `hide`), source attribution (`default` / `config` / `row` / `inherited-row`),
 *    and reporting of unmatched `skip.config.cjs` entries.
 *  - `Skip/*` review queue with breakage warnings on delete, SQL edit, and rename, plus a hard
 *    block on moving `Skip/*` queries (directing admins to promote-as-copy instead).
 *  - Full promote-as-copy builder preserving all entity fields (including `SQLDialectID` and
 *    `Reusable`), `QueryPermissions`, `QuerySQLs`, and parameter samples, defaulting to `Pending`
 *    unless the user can approve, and rejecting empty SQL or name collisions.
 *  - Per-query `UserCanRun` and split `CanEdit` vs. `CanApprove` capabilities.
 */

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

export type CategoryOverrideState = 'inherit' | 'expose' | 'hide';
export type CategoryExposureSource = 'default' | 'config' | 'row' | 'inherited-row' | 'none';

/** Per-category resolution returned by the server's query-catalog resolver (#68, #71). */
export interface CategoryExposureResolution {
    readonly CategoryID: string;
    readonly CategoryPath: string;
    /** Effective exposure after applying overrides on top of config/defaults. */
    readonly EffectiveExposed: boolean;
    /** Exposure before this category's own override row (from ancestor row, config, or defaults). */
    readonly InheritedExposed: boolean;
    readonly Source: CategoryExposureSource;
    readonly OverrideState: CategoryOverrideState;
    readonly OverrideRowID: string | null;
}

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
    readonly ExposureSource: CategoryExposureSource;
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
    readonly Parameters: readonly QueryParameterSampleCopy[];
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
            : { Allowed: false, DisabledReason: `Viewing queries is disabled: missing Read permission on "${QUERIES_ENTITY_NAME}".` },
        CanEdit: p.CanUpdate
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Editing queries is disabled: missing Update permission on "${QUERIES_ENTITY_NAME}".` },
        CanApprove: canApproveQueries
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: 'Approving queries is disabled: missing Queries: Approve authorization.' },
        CanPromote: p.CanCreate
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Promoting (copying) queries is disabled: missing Create permission on "${QUERIES_ENTITY_NAME}".` },
        CanDelete: p.CanDelete
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Deleting queries is disabled: missing Delete permission on "${QUERIES_ENTITY_NAME}".` },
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
    resolutions: readonly CategoryExposureResolution[],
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
 * Builds a complete promote-as-copy payload:
 * - Copies all fields from `sourceQuery.Fields` (`GetAll()`) minus ID/timestamps/approval/extraction columns.
 * - Preserves `SQLDialectID`, `Reusable`, `Permissions`, `QuerySQLs`, and `Parameters` (samples).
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
        Parameters: [...(sourceQuery.Parameters ?? [])],
    };
}

/**
 * Computes the minimal create/update/delete operations on `skip_client.ExposedQueryCategory`
 * for 3-state per-category overrides (`inherit` / `expose` / `hide`).
 *
 * Writes ONLY rows that differ from `InheritedExposed`; resetting to `inherit` or matching
 * `InheritedExposed` deletes any existing row so defaults/config are never frozen into the DB.
 */
export function ComputeExposedCategoryOverrideDiff(
    resolutions: readonly CategoryExposureResolution[],
    desiredOverrides: ReadonlyMap<string, CategoryOverrideState>,
): ExposedCategoryOverrideDiff {
    const toCreate: Array<{ QueryCategoryID: string; IsExposed: boolean }> = [];
    const toUpdate: Array<{ ID: string; QueryCategoryID: string; IsExposed: boolean }> = [];
    const toDelete: string[] = [];

    for (const res of resolutions) {
        const desired = desiredOverrides.get(res.CategoryID) ?? desiredOverrides.get(res.CategoryID.toLowerCase());
        if (!desired || desired === res.OverrideState) continue;

        const targetExposed = desired === 'inherit' ? res.InheritedExposed : desired === 'expose';
        if (desired === 'inherit' || targetExposed === res.InheritedExposed) {
            if (res.OverrideRowID) toDelete.push(res.OverrideRowID);
        } else if (res.OverrideRowID) {
            toUpdate.push({ ID: res.OverrideRowID, QueryCategoryID: res.CategoryID, IsExposed: targetExposed });
        } else {
            toCreate.push({ QueryCategoryID: res.CategoryID, IsExposed: targetExposed });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate, ToDelete: toDelete };
}
