/**
 * Skip Admin — Queries page domain logic (#68).
 *
 * Powers the Queries tab in `@askskip/ng-client/admin`:
 *  - Exposed queries browsing (expanding exposed category IDs to descendants, surfacing `Status` + `Reusable`
 *    flags since Skip composes only from Approved + Reusable queries).
 *  - `Skip/*` query review queue with component-breakage warnings on delete and SQL edit (components locate
 *    their queries by name + category path via `ComponentQueryDataRequirement`).
 *  - Promote-as-copy payload builder (copies to the target category while leaving the original in `Skip/*`
 *    untouched so existing Skip components never break).
 *  - Granular MJ Query entity + query-execution permission capability checks (Create/Read/Update/Delete/Run).
 *  - Diff computation for `skip_client.ExposedQueryCategory` rows.
 */

export const QUERIES_ENTITY_NAME = 'MJ: Queries';
export const EXPOSED_QUERY_CATEGORY_ENTITY_NAME = 'Skip Client: Exposed Query Categories';

/** Warning shown before deleting a query under `Skip/*` (#68). */
export const SKIP_QUERY_DELETE_WARNING =
    'Deleting a query in Skip/* may break existing Skip components, which find their queries by name and category path.';

/** Warning shown before editing the SQL of a query under `Skip/*` (#68). */
export const SKIP_QUERY_SQL_EDIT_WARNING =
    'Editing the SQL of a query in Skip/* may break existing Skip components that depend on its columns or parameters.';

export interface QueryCategoryNode {
    readonly ID: string;
    readonly Name: string;
    readonly ParentID?: string | null;
}

export interface ExposedQueryCategoryRecord {
    readonly ID: string;
    readonly QueryCategoryID: string;
}

export interface QuerySummaryRecord {
    readonly ID: string;
    readonly Name: string;
    readonly Description?: string | null;
    readonly CategoryID?: string | null;
    readonly CategoryPath?: string | null;
    readonly SQL?: string | null;
    readonly TechnicalDescription?: string | null;
    readonly UserQuestion?: string | null;
    readonly UsesTemplate?: boolean;
    readonly Status?: string | null;
    readonly Reusable?: boolean;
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
    readonly CanEditOrApprove: ActionCapability;
    readonly CanPromote: ActionCapability;
    readonly CanDelete: ActionCapability;
    readonly CanRun: ActionCapability;
}

export interface SkipAdminQueryRow {
    readonly Query: QuerySummaryRecord;
    readonly CategoryPath: string;
    readonly IsExposed: boolean;
    readonly IsSkipGenerated: boolean;
    /** Skip composes only from Approved + Reusable queries. */
    readonly IsComposable: boolean;
}

export interface SkipAdminQueryCatalogView {
    readonly ExposedQueries: readonly SkipAdminQueryRow[];
    readonly SkipReviewQueries: readonly SkipAdminQueryRow[];
    readonly EffectiveExposedCategoryIDs: readonly string[];
}

export interface PromotedQueryPayload {
    readonly OriginalQueryID: string;
    readonly TargetCategoryID: string;
    readonly Name: string;
    readonly Description: string | null;
    readonly SQL: string;
    readonly TechnicalDescription: string | null;
    readonly UserQuestion: string | null;
    readonly UsesTemplate: boolean;
    readonly Status: 'Approved' | 'Pending';
    readonly Reusable: boolean;
}

export interface PromoteQueryOptions {
    /** Override name for the copied query (defaults to source query's Name). */
    readonly Name?: string;
    /** Initial status for the promoted copy (defaults to `'Approved'`). */
    readonly Status?: 'Approved' | 'Pending';
    /** Reusable flag for the promoted copy (defaults to `true`). */
    readonly Reusable?: boolean;
}

export interface ExposedCategoryDiff {
    readonly ToCreate: readonly string[];
    readonly ToDelete: readonly string[];
}

/**
 * Checks per-action capabilities on the Skip Admin Queries page against the signed-in
 * user's MJ permissions on `MJ: Queries` and their permission to run queries (#68).
 */
export function CheckQueryPageCapabilities(
    queryPerms: QueryEntityPermissions | null | undefined,
    canRunQueries: boolean,
): QueryPageCapabilities {
    const perms: QueryEntityPermissions = queryPerms ?? {
        CanCreate: false,
        CanRead: false,
        CanUpdate: false,
        CanDelete: false,
    };

    return {
        CanBrowse: perms.CanRead
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Viewing queries is disabled: missing Read permission on "${QUERIES_ENTITY_NAME}".` },
        CanEditOrApprove: perms.CanUpdate
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Editing and approving queries is disabled: missing Update permission on "${QUERIES_ENTITY_NAME}".` },
        CanPromote: perms.CanCreate
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Promoting (copying) queries is disabled: missing Create permission on "${QUERIES_ENTITY_NAME}".` },
        CanDelete: perms.CanDelete
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: `Deleting queries is disabled: missing Delete permission on "${QUERIES_ENTITY_NAME}".` },
        CanRun: canRunQueries
            ? { Allowed: true, DisabledReason: null }
            : { Allowed: false, DisabledReason: 'Running queries is disabled: you do not have permission to execute queries.' },
    };
}

/** Builds full slash-delimited paths (`Parent/Child`) for each query category ID. */
export function BuildCategoryPathMap(categories: readonly QueryCategoryNode[]): Map<string, string> {
    const byId = new Map<string, QueryCategoryNode>();
    for (const cat of categories) {
        byId.set(cat.ID.toLowerCase(), cat);
    }

    const cache = new Map<string, string>();
    const resolve = (idLower: string, visited: Set<string>): string => {
        const cached = cache.get(idLower);
        if (cached !== undefined) return cached;
        const node = byId.get(idLower);
        if (!node) return '';
        if (visited.has(idLower)) return node.Name;
        visited.add(idLower);
        const parentLower = node.ParentID?.toLowerCase();
        const parentPath = parentLower ? resolve(parentLower, visited) : '';
        const fullPath = parentPath ? `${parentPath}/${node.Name}` : node.Name;
        cache.set(idLower, fullPath);
        return fullPath;
    };

    for (const cat of categories) {
        resolve(cat.ID.toLowerCase(), new Set());
    }
    return cache;
}

/** Expands directly-selected exposed category IDs to include all descendant category IDs. */
export function ExpandCategoryIDsWithDescendants(
    categories: readonly QueryCategoryNode[],
    selectedCategoryIDs: readonly string[],
): string[] {
    const childrenByParent = new Map<string, QueryCategoryNode[]>();
    const canonicalByLower = new Map<string, string>();

    for (const cat of categories) {
        const idLower = cat.ID.toLowerCase();
        canonicalByLower.set(idLower, cat.ID);
        if (cat.ParentID) {
            const parentLower = cat.ParentID.toLowerCase();
            const list = childrenByParent.get(parentLower) ?? [];
            list.push(cat);
            childrenByParent.set(parentLower, list);
        }
    }

    const result: string[] = [];
    const seen = new Set<string>();
    const queue: string[] = [];

    for (const rawId of selectedCategoryIDs) {
        const lower = rawId.trim().toLowerCase();
        if (lower && !seen.has(lower)) {
            seen.add(lower);
            result.push(canonicalByLower.get(lower) ?? rawId.trim());
            queue.push(lower);
        }
    }

    while (queue.length > 0) {
        const current = queue.shift()!;
        const children = childrenByParent.get(current) ?? [];
        for (const child of children) {
            const childLower = child.ID.toLowerCase();
            if (!seen.has(childLower)) {
                seen.add(childLower);
                result.push(child.ID);
                queue.push(childLower);
            }
        }
    }

    return result;
}

/** Returns true when a category path is `Skip` or `Skip/*` (case-insensitive). */
export function IsSkipGeneratedCategoryPath(categoryPath: string | null | undefined): boolean {
    if (!categoryPath) return false;
    const normalized = categoryPath.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
    return normalized === 'skip' || normalized.startsWith('skip/');
}

/**
 * Returns the component-breakage warning for deleting or editing SQL on a `Skip/*` query,
 * or `null` for non-Skip queries.
 */
export function GetSkipQueryMutationWarning(
    categoryPath: string | null | undefined,
    action: 'delete' | 'edit-sql',
): string | null {
    if (!IsSkipGeneratedCategoryPath(categoryPath)) return null;
    return action === 'delete' ? SKIP_QUERY_DELETE_WARNING : SKIP_QUERY_SQL_EDIT_WARNING;
}

/**
 * Splits queries into the Exposed Queries view and the `Skip/*` Review queue, annotating
 * each row with `IsExposed`, `IsSkipGenerated`, and `IsComposable` (Approved + Reusable).
 */
export function BuildSkipAdminQueryCatalogView(
    queries: readonly QuerySummaryRecord[],
    categories: readonly QueryCategoryNode[],
    exposedCategoryIDs: readonly string[],
): SkipAdminQueryCatalogView {
    const pathMap = BuildCategoryPathMap(categories);
    const expandedIds = ExpandCategoryIDsWithDescendants(categories, exposedCategoryIDs);
    const exposedSet = new Set(expandedIds.map(id => id.toLowerCase()));

    const exposedQueries: SkipAdminQueryRow[] = [];
    const skipReviewQueries: SkipAdminQueryRow[] = [];

    for (const query of queries) {
        const catIdLower = query.CategoryID?.toLowerCase() ?? '';
        const resolvedPath =
            (catIdLower ? pathMap.get(catIdLower) : undefined) ??
            query.CategoryPath ??
            '';
        const isExposed = catIdLower !== '' && exposedSet.has(catIdLower);
        const isSkipGenerated = IsSkipGeneratedCategoryPath(resolvedPath);
        const isComposable =
            (query.Status ?? '').trim().toLowerCase() === 'approved' &&
            query.Reusable === true;

        const row: SkipAdminQueryRow = {
            Query: query,
            CategoryPath: resolvedPath,
            IsExposed: isExposed,
            IsSkipGenerated: isSkipGenerated,
            IsComposable: isComposable,
        };

        if (isExposed) exposedQueries.push(row);
        if (isSkipGenerated) skipReviewQueries.push(row);
    }

    const sortByPathThenName = (a: SkipAdminQueryRow, b: SkipAdminQueryRow) =>
        a.CategoryPath.localeCompare(b.CategoryPath) || a.Query.Name.localeCompare(b.Query.Name);

    exposedQueries.sort(sortByPathThenName);
    skipReviewQueries.sort(sortByPathThenName);

    return {
        ExposedQueries: exposedQueries,
        SkipReviewQueries: skipReviewQueries,
        EffectiveExposedCategoryIDs: expandedIds,
    };
}

/**
 * Builds the payload for promoting a query by **copying** it into `targetCategoryID` (#68).
 *
 * The original query stays untouched in `Skip/*` so existing interactive components
 * referencing it by name + category path continue to work.
 */
export function BuildPromotedQueryPayload(
    sourceQuery: QuerySummaryRecord,
    targetCategoryID: string,
    options: PromoteQueryOptions = {},
): PromotedQueryPayload {
    const trimmedTarget = targetCategoryID.trim();
    if (!trimmedTarget) {
        throw new Error('TargetCategoryID is required to promote a query.');
    }

    return {
        OriginalQueryID: sourceQuery.ID,
        TargetCategoryID: trimmedTarget,
        Name: (options.Name ?? sourceQuery.Name).trim(),
        Description: sourceQuery.Description ?? null,
        SQL: sourceQuery.SQL ?? '',
        TechnicalDescription: sourceQuery.TechnicalDescription ?? null,
        UserQuestion: sourceQuery.UserQuestion ?? null,
        UsesTemplate: sourceQuery.UsesTemplate ?? false,
        Status: options.Status ?? 'Approved',
        Reusable: options.Reusable ?? true,
    };
}

/**
 * Computes the minimal create/delete operations on `skip_client.ExposedQueryCategory`
 * to update the set of directly exposed category IDs.
 */
export function ComputeExposedCategoryDiff(
    existingRows: readonly ExposedQueryCategoryRecord[],
    desiredCategoryIDs: readonly string[],
): ExposedCategoryDiff {
    const existingByCatLower = new Map<string, ExposedQueryCategoryRecord>();
    for (const row of existingRows) {
        existingByCatLower.set(row.QueryCategoryID.toLowerCase(), row);
    }

    const desiredByLower = new Map<string, string>();
    for (const rawId of desiredCategoryIDs) {
        const trimmed = rawId.trim();
        if (trimmed) desiredByLower.set(trimmed.toLowerCase(), trimmed);
    }

    const toCreate: string[] = [];
    for (const [lower, canonical] of desiredByLower.entries()) {
        if (!existingByCatLower.has(lower)) {
            toCreate.push(canonical);
        }
    }

    const toDelete: string[] = [];
    for (const [lower, row] of existingByCatLower.entries()) {
        if (!desiredByLower.has(lower)) {
            toDelete.push(row.ID);
        }
    }

    return { ToCreate: toCreate, ToDelete: toDelete };
}
