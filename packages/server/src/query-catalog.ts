/**
 * The query side of the catalog Skip receives: one projection of an MJ query (`SkipQueryInfo`), used both for the
 * query catalog the SDK sends and for the queries `GetSkipCatalogItems` returns on demand, so the same query always
 * becomes the same catalog item. And the exposed set: the queries the catalog carries.
 */
import { LogError, Metadata, RunView } from '@memberjunction/core';
import type { MJQueryEntityExtended, QueryEngine } from '@memberjunction/core-entities';
import { UUIDsEqual } from '@memberjunction/global';
import { getDbType } from '@askskip/core';
import { IsExposedQueryCategory, type SkipCatalogItemRequest, type SkipQueryCategoryTreeEntry, type SkipQueryInfo } from '@askskip/types';
import { CanonicalizeCatalogItem, HashCatalogItemContent, type SkipCatalogItem } from '@askskip/types/catalog';
import { GetSkipServiceUser } from './skip-service-user.js';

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

/** Per-category override row from `skip_client.ExposedQueryCategory` (#68). */
export interface ExposedQueryCategoryOverride {
    readonly QueryCategoryID: string;
    readonly IsExposed: boolean;
}

/** Short backstop TTL (5s); primary invalidation happens immediately on entity save/delete events. */
const EXPOSED_CATEGORIES_CACHE_TTL_MS = 5_000;

interface CachedOverrides {
    Value: ExposedQueryCategoryOverride[];
    ExpiresAt: number;
}

let cachedOverrides: CachedOverrides | null = null;
let lastKnownGoodOverrides: ExposedQueryCategoryOverride[] = [];
let inFlightOverridesLoad: Promise<ExposedQueryCategoryOverride[]> | null = null;

/** Clears the in-memory exposed-category TTL cache so the next request re-reads `skip_client.ExposedQueryCategory`. */
export function InvalidateExposedQueryCategoriesCache(): void {
    cachedOverrides = null;
}

/** Resets all module-level cache state (for unit tests). */
export function ResetExposedQueryCategoriesStateForTests(): void {
    cachedOverrides = null;
    lastKnownGoodOverrides = [];
    inFlightOverridesLoad = null;
}

/**
 * Resolves the effective set of exposed `QueryCategoryID`s (lowercased) using per-category
 * overrides on top of `baseRoots` (`configRoots` when configured, else `defaultRoots`) (#68).
 *
 * For each category, walks up `ParentID` (cycle-guarded):
 * - The **nearest ancestor** (including the category itself) with a row in `overrides` wins:
 *   `IsExposed = true` exposes it, `IsExposed = false` hides it.
 * - If no ancestor has an override row, falls back to `IsExposedQueryCategory(path, baseRoots)`.
 * - With no override rows, behavior is identical to `BuildExposedQueries(qe, baseRoots)`.
 */
export function ResolveEffectiveExposedCategoryIDs(
    qe: QueryEngine,
    overrides: readonly ExposedQueryCategoryOverride[],
    baseRoots: readonly string[],
): Set<string> {
    const byId = new Map(qe.Categories.map((c) => [c.ID.toLowerCase(), c]));
    const overrideById = new Map<string, boolean>();
    for (const row of overrides) {
        const key = row.QueryCategoryID.trim().toLowerCase();
        if (key) overrideById.set(key, row.IsExposed);
    }

    const effective = new Set<string>();
    for (const cat of qe.Categories) {
        const catIdLower = cat.ID.toLowerCase();
        let decided: boolean | undefined;
        let currentId: string | null | undefined = catIdLower;
        const visited = new Set<string>();

        while (currentId && !visited.has(currentId)) {
            visited.add(currentId);
            if (overrideById.has(currentId)) {
                decided = overrideById.get(currentId);
                break;
            }
            const node = byId.get(currentId);
            currentId = node?.ParentID ? node.ParentID.toLowerCase() : null;
        }

        if (decided === undefined) {
            decided = IsExposedQueryCategory(QueryCategoryPath(qe, cat.ID), baseRoots);
        }
        if (decided) {
            effective.add(catIdLower);
        }
    }
    return effective;
}

/**
 * Approved queries whose category is effectively exposed after applying `overrides` on top of `baseRoots` (#68).
 */
export function BuildExposedQueriesWithOverrides(
    qe: QueryEngine,
    overrides: readonly ExposedQueryCategoryOverride[],
    baseRoots: readonly string[],
): SkipQueryInfo[] {
    if (overrides.length === 0) {
        return BuildExposedQueries(qe, baseRoots);
    }
    const allowed = ResolveEffectiveExposedCategoryIDs(qe, overrides, baseRoots);
    if (allowed.size === 0) return [];
    return qe.Queries
        .filter((q) => q.Status === 'Approved' && !!q.CategoryID && allowed.has(q.CategoryID.toLowerCase()))
        .map((q) => BuildSkipQueryInfo(qe, q));
}

export interface LoadExposedQueryCategoryOverridesOptions {
    /** Override cache TTL in ms (set `0` to bypass cache). */
    CacheTtlMs?: number;
}

function isExposedCategoriesEntityInstalled(): boolean {
    try {
        return Boolean(new Metadata().EntityByName(SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME));
    } catch {
        return false;
    }
}

/**
 * Loads per-category overrides from `skip_client.ExposedQueryCategory` as the Skip service account
 * (`GetSkipServiceUser()`). Deduplicates concurrent in-flight reads, logs any error via `LogError`,
 * and retains the last known good overrides rather than silently resetting admin choices (#68).
 */
export async function LoadExposedQueryCategoryOverrides(
    options: LoadExposedQueryCategoryOverridesOptions = {},
): Promise<ExposedQueryCategoryOverride[]> {
    const ttlMs = options.CacheTtlMs ?? EXPOSED_CATEGORIES_CACHE_TTL_MS;
    const now = Date.now();
    if (ttlMs > 0 && cachedOverrides && cachedOverrides.ExpiresAt > now) {
        return cachedOverrides.Value;
    }

    if (!isExposedCategoriesEntityInstalled()) {
        return [];
    }

    if (inFlightOverridesLoad) {
        return inFlightOverridesLoad;
    }

    inFlightOverridesLoad = loadOverridesInner(ttlMs);
    try {
        return await inFlightOverridesLoad;
    } finally {
        inFlightOverridesLoad = null;
    }
}

async function loadOverridesInner(ttlMs: number): Promise<ExposedQueryCategoryOverride[]> {
    try {
        const serviceUser = GetSkipServiceUser();
        const rv = new RunView();
        const result = await rv.RunView<{ QueryCategoryID?: string | null; IsExposed?: boolean | number | null }>({
            EntityName: SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
            Fields: ['QueryCategoryID', 'IsExposed'],
            ResultType: 'simple',
        }, serviceUser);
        if (!result.Success) {
            throw new Error(result.ErrorMessage || `RunView for ${SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME} returned Success=false`);
        }

        const overrides: ExposedQueryCategoryOverride[] = [];
        for (const r of result.Results ?? []) {
            const id = (r.QueryCategoryID ?? '').trim();
            if (!id) continue;
            overrides.push({
                QueryCategoryID: id,
                IsExposed: r.IsExposed === undefined || r.IsExposed === null ? true : Boolean(r.IsExposed),
            });
        }
        lastKnownGoodOverrides = overrides;
        if (ttlMs > 0) {
            cachedOverrides = { Value: overrides, ExpiresAt: Date.now() + ttlMs };
        }
        return overrides;
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        LogError(`[SkipQueryCatalog] Failed to load ${SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME}: ${message}; retaining last known good overrides.`);
        return lastKnownGoodOverrides;
    }
}

/**
 * Resolves the client's exposed query catalog following `#68` per-category override precedence:
 * 1. Base set: `configRoots` (`exposedQueryCategories` from `skip.config.cjs`) when configured,
 *    else `defaultRoots` (built-in `SKIP_EXPOSED_QUERY_CATEGORIES`).
 * 2. Per-category overrides in `skip_client.ExposedQueryCategory` (`IsExposed = 1` adds,
 *    `IsExposed = 0` hides; nearest ancestor wins).
 */
export async function ResolveExposedQueries(
    qe: QueryEngine,
    configRoots: readonly string[] | undefined,
    defaultRoots: readonly string[],
    options: LoadExposedQueryCategoryOverridesOptions = {},
): Promise<SkipQueryInfo[]> {
    const baseRoots = configRoots ?? defaultRoots;
    const overrides = await LoadExposedQueryCategoryOverrides(options);
    return BuildExposedQueriesWithOverrides(qe, overrides, baseRoots);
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
