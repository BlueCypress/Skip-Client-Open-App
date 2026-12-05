/**
 * The query side of the catalog Skip receives: one projection of an MJ query (`SkipQueryInfo`), used both for the
 * query catalog the SDK sends and for the queries `GetSkipCatalogItems` returns on demand, so the same query always
 * becomes the same catalog item. And the exposed set: the queries the catalog carries.
 */
import { RunView, type UserInfo } from '@memberjunction/core';
import type { MJQueryEntityExtended, QueryEngine } from '@memberjunction/core-entities';
import { UUIDsEqual } from '@memberjunction/global';
import { getDbType } from '@askskip/core';
import { IsExposedQueryCategory, type SkipCatalogItemRequest, type SkipQueryCategoryTreeEntry, type SkipQueryInfo } from '@askskip/types';
import { CanonicalizeCatalogItem, HashCatalogItemContent, type SkipCatalogItem } from '@askskip/types/catalog';

/** The query's category path, from the root down (`Golden-Queries/Sales`). Empty when the category is unknown. */
export function QueryCategoryPath(qe: QueryEngine, categoryID: string | null): string {
    const cat = categoryID ? qe.Categories.find((c) => UUIDsEqual(c.ID, categoryID)) : undefined;
    if (!cat) return '';
    if (!cat.ParentID) return cat.Name;
    const parentPath = QueryCategoryPath(qe, cat.ParentID);
    return parentPath ? `${parentPath}/${cat.Name}` : cat.Name;
}

/** One MJ query as Skip receives it. */
export function BuildSkipQueryInfo(qe: QueryEngine, q: MJQueryEntityExtended): SkipQueryInfo {
    return {
        ID: q.ID,
        Name: q.Name,
        Description: q.Description,
        Category: q.Category,
        CategoryPath: QueryCategoryPath(qe, q.CategoryID),
        CategoryID: q.CategoryID,
        SQL: q.GetPlatformSQL(getDbType()),
        Status: q.Status,
        Reusable: q.Reusable,
        TechnicalDescription: q.TechnicalDescription,
        Fields: qe.GetQueryFields(q.ID).map((f) => ({
            ID: f.ID,
            QueryID: f.QueryID,
            Name: f.Name,
            Description: f.Description,
            Sequence: f.Sequence,
            SQLBaseType: f.SQLBaseType,
            SQLFullType: f.SQLFullType,
            SourceEntityID: f.SourceEntityID,
            SourceEntity: f.SourceEntity,
            SourceFieldName: f.SourceFieldName,
            IsComputed: f.IsComputed,
            ComputationDescription: f.ComputationDescription,
            IsSummary: f.IsSummary,
            SummaryDescription: f.SummaryDescription
        })),
        Parameters: qe.GetQueryParameters(q.ID).map((p) => ({
            ID: p.ID,
            QueryID: p.QueryID,
            Name: p.Name,
            Description: p.Description,
            Type: p.Type,
            IsRequired: p.IsRequired,
            DefaultValue: p.DefaultValue,
            SampleValue: p.SampleValue,
            ValidationFilters: p.ValidationFilters
        })),
        Entities: qe.QueryEntities.filter(e => UUIDsEqual(e.QueryID, q.ID)).map((e) => ({
            ID: e.ID,
            QueryID: e.QueryID,
            EntityID: e.EntityID,
            Entity: e.Entity
        })),
        IsApproved: q.IsApproved,
    };
}

/** The queries the catalog carries: Approved queries in the exposed category roots. */
export function BuildExposedQueries(qe: QueryEngine, exposedRoots: readonly string[]): SkipQueryInfo[] {
    return qe.Queries
        .filter((q) => q.Status === 'Approved')
        .map((q) => ({ q, path: QueryCategoryPath(qe, q.CategoryID) }))
        .filter(({ path }) => IsExposedQueryCategory(path, exposedRoots))
        .map(({ q }) => BuildSkipQueryInfo(qe, q));
}

/** Entity name for `skip_client.ExposedQueryCategory` in MJ metadata (#68). */
export const SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME = 'Skip Client: Exposed Query Categories';

/** Short cache TTL (5s) so admin changes take effect on the next request without restarting MJAPI (#68). */
const EXPOSED_CATEGORIES_CACHE_TTL_MS = 5_000;

interface CachedExposedCategoryIDs {
    Value: string[];
    ExpiresAt: number;
}

let cachedExposedCategoryIDs: CachedExposedCategoryIDs | null = null;

/** Clears the in-memory exposed-category cache so the next request re-reads `skip_client.ExposedQueryCategory`. */
export function InvalidateExposedQueryCategoriesCache(): void {
    cachedExposedCategoryIDs = null;
}

/**
 * Expands a list of exposed `QueryCategoryID`s to include all descendant categories via `ParentID` (#68).
 * Keyed by ID so renaming a category keeps it (and its children) exposed.
 */
export function ExpandExposedCategoryIDs(qe: QueryEngine, exposedCategoryIDs: readonly string[]): Set<string> {
    const exposed = new Set(exposedCategoryIDs.map((id) => id.trim().toLowerCase()).filter(Boolean));
    if (exposed.size === 0) return exposed;

    // Fixed-point expansion over the category tree (bounded by category depth).
    let added = true;
    while (added) {
        added = false;
        for (const cat of qe.Categories) {
            const catId = cat.ID.toLowerCase();
            if (exposed.has(catId)) continue;
            if (cat.ParentID && exposed.has(cat.ParentID.toLowerCase())) {
                exposed.add(catId);
                added = true;
            }
        }
    }
    return exposed;
}

/**
 * Approved queries whose `CategoryID` is in `exposedCategoryIDs` or any descendant category (#68).
 */
export function BuildExposedQueriesByCategoryIDs(qe: QueryEngine, exposedCategoryIDs: readonly string[]): SkipQueryInfo[] {
    const allowed = ExpandExposedCategoryIDs(qe, exposedCategoryIDs);
    if (allowed.size === 0) return [];
    return qe.Queries
        .filter((q) => q.Status === 'Approved' && !!q.CategoryID && allowed.has(q.CategoryID.toLowerCase()))
        .map((q) => BuildSkipQueryInfo(qe, q));
}

export interface LoadExposedQueryCategoryIDsOptions {
    /** Override cache TTL in ms (set `0` to bypass cache). */
    CacheTtlMs?: number;
    /** Optional custom loader for testing. */
    RunViewFn?: (entityName: string, user: UserInfo) => Promise<Array<{ QueryCategoryID?: string | null }>>;
}

/**
 * Loads admin-configured exposed `QueryCategoryID`s from `skip_client.ExposedQueryCategory` as `systemUser` (#68).
 * Returns an empty array when no rows exist or the table is not yet migrated.
 */
export async function LoadExposedQueryCategoryIDs(
    systemUser: UserInfo | undefined,
    options: LoadExposedQueryCategoryIDsOptions = {},
): Promise<string[]> {
    const ttlMs = options.CacheTtlMs ?? EXPOSED_CATEGORIES_CACHE_TTL_MS;
    const now = Date.now();
    if (ttlMs > 0 && cachedExposedCategoryIDs && cachedExposedCategoryIDs.ExpiresAt > now) {
        return cachedExposedCategoryIDs.Value;
    }
    if (!systemUser) {
        return [];
    }

    try {
        const rows = options.RunViewFn
            ? await options.RunViewFn(SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME, systemUser)
            : await defaultExposedCategoriesLoader(systemUser);
        const ids = rows
            .map((r) => (r.QueryCategoryID ?? '').trim())
            .filter((id) => id.length > 0);
        if (ttlMs > 0) {
            cachedExposedCategoryIDs = { Value: ids, ExpiresAt: now + ttlMs };
        }
        return ids;
    } catch {
        return [];
    }
}

async function defaultExposedCategoriesLoader(systemUser: UserInfo): Promise<Array<{ QueryCategoryID?: string | null }>> {
    const rv = new RunView();
    const result = await rv.RunView<{ QueryCategoryID?: string | null }>({
        EntityName: SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
        Fields: ['QueryCategoryID'],
        ResultType: 'simple',
    }, systemUser);
    return result.Success ? (result.Results ?? []) : [];
}

/**
 * Resolves the client's exposed query catalog following `#68` precedence:
 * 1. Rows in `skip_client.ExposedQueryCategory` (by `QueryCategoryID` + descendants)
 * 2. `configRoots` (`exposedQueryCategories` from `skip.config.cjs`)
 * 3. `defaultRoots` (built-in `SKIP_EXPOSED_QUERY_CATEGORIES`)
 */
export async function ResolveExposedQueries(
    qe: QueryEngine,
    systemUser: UserInfo | undefined,
    configRoots: readonly string[] | undefined,
    defaultRoots: readonly string[],
    options: LoadExposedQueryCategoryIDsOptions = {},
): Promise<SkipQueryInfo[]> {
    const dbCategoryIDs = await LoadExposedQueryCategoryIDs(systemUser, options);
    if (dbCategoryIDs.length > 0) {
        return BuildExposedQueriesByCategoryIDs(qe, dbCategoryIDs);
    }
    const roots = configRoots ?? defaultRoots;
    return BuildExposedQueries(qe, roots);
}

/** Most lookups one GetSkipCatalogItems call answers. */
export const MAX_CATALOG_ITEM_REQUESTS = 200;

function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
    return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

/** The query a request names: by ID when it has one, else by name and category path. */
function findQuery(qe: QueryEngine, request: SkipCatalogItemRequest): MJQueryEntityExtended | undefined {
    if (request.ID) {
        return qe.Queries.find((q) => UUIDsEqual(q.ID, request.ID));
    }
    if (!request.Name) {
        return undefined;
    }
    return qe.Queries.find((q) => sameText(q.Name, request.Name) && sameText(QueryCategoryPath(qe, q.CategoryID), request.CategoryPath));
}

/**
 * Catalog items for the requested queries, in any status, in the same canonical form as the query catalog. A request
 * nothing matches is returned in `NotFound`; one query requested twice is returned once.
 */
export function FindCatalogItems(qe: QueryEngine, requests: readonly SkipCatalogItemRequest[]): { Items: SkipCatalogItem[]; NotFound: SkipCatalogItemRequest[] } {
    const items = new Map<string, SkipCatalogItem>();
    const notFound: SkipCatalogItemRequest[] = [];
    for (const request of requests) {
        const query = findQuery(qe, request);
        if (!query) {
            notFound.push(request);
            continue;
        }
        const content = CanonicalizeCatalogItem(BuildSkipQueryInfo(qe, query));
        items.set(query.ID.toLowerCase(), { id: query.ID, hash: HashCatalogItemContent(content), content });
    }
    return { Items: [...items.values()], NotFound: notFound };
}

/**
 * Every category at or under the path, with how many queries (in any status) it holds directly, sorted by path. Empty
 * categories are included: they are still places a new query can go.
 */
export function CategoriesUnderPath(qe: QueryEngine, rootPath: string): SkipQueryCategoryTreeEntry[] {
    const counts = new Map<string, number>();
    for (const q of qe.Queries) {
        const id = (q.CategoryID ?? '').toLowerCase();
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return qe.Categories
        .map((c) => ({ CategoryPath: QueryCategoryPath(qe, c.ID), QueryCount: counts.get(c.ID.toLowerCase()) ?? 0 }))
        .filter((c) => IsExposedQueryCategory(c.CategoryPath, [rootPath]))
        .sort((a, b) => a.CategoryPath.localeCompare(b.CategoryPath));
}
