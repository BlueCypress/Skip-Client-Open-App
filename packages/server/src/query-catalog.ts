/**
 * The query side of the catalog Skip receives: one projection of an MJ query (`SkipQueryInfo`), used both for the
 * query catalog the SDK sends and for the queries `GetSkipCatalogItems` returns on demand, so the same query always
 * becomes the same catalog item. And the exposed set: the queries the catalog carries.
 */
import { LogError, Metadata, RunView } from '@memberjunction/core';
import type { MJQueryEntityExtended, QueryEngine } from '@memberjunction/core-entities';
import { UUIDsEqual } from '@memberjunction/global';
import { getDbType } from '@askskip/core';
import type { SkipQueryCategoryExposureResolution } from '@askskip/core-entities';
import { IsExposedQueryCategory, type SkipCatalogItemRequest, type SkipQueryCategoryTreeEntry, type SkipQueryInfo } from '@askskip/types';
import { CanonicalizeCatalogItem, HashCatalogItemContent, type SkipCatalogItem } from '@askskip/types/catalog';
import { GetSkipServiceUser } from './skip-service-user.js';
import { RunAsInternalSkipConfigRead } from './internal-skip-read-context.js';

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
    /** The row's own ID, when the caller needs to point back at it. */
    readonly ID?: string;
    readonly QueryCategoryID: string;
    readonly IsExposed: boolean;
}

/** Where the base set came from: the `skip.config.cjs` list or the built-in defaults. */
export type ExposedQueryCategoryBaseSource = 'default' | 'config';

/** Short backstop TTL (5s); primary invalidation happens immediately on entity save/delete events. */
const EXPOSED_CATEGORIES_CACHE_TTL_MS = 5_000;

interface CachedOverrides {
    Value: ExposedQueryCategoryOverride[];
    ExpiresAt: number;
}

interface InFlightOverridesLoad {
    Generation: number;
    Result: Promise<ExposedQueryCategoryOverride[]>;
}

let cachedOverrides: CachedOverrides | null = null;
let lastKnownGoodOverrides: ExposedQueryCategoryOverride[] = [];
let inFlightOverridesLoad: InFlightOverridesLoad | null = null;
/** Bumped by every invalidation, so a read that started before one is neither cached nor shared afterwards. */
let overridesGeneration = 0;

/** Clears the in-memory exposed-category TTL cache so the next request re-reads `skip_client.ExposedQueryCategory`. */
export function InvalidateExposedQueryCategoriesCache(): void {
    cachedOverrides = null;
    overridesGeneration++;
}

/** The nearest ancestor of the category (not the category itself) that has an override row. Cycle-guarded. */
function findNearestAncestorOverride(
    categoryID: string,
    parentByID: ReadonlyMap<string, string | null>,
    overrideByID: ReadonlyMap<string, ExposedQueryCategoryOverride>,
): ExposedQueryCategoryOverride | undefined {
    const visited = new Set<string>([categoryID]);
    let currentID = parentByID.get(categoryID) ?? null;
    while (currentID && !visited.has(currentID)) {
        visited.add(currentID);
        const row = overrideByID.get(currentID);
        if (row) return row;
        currentID = parentByID.get(currentID) ?? null;
    }
    return undefined;
}

/**
 * Every query category's exposure and what decided it, sorted by path (#68). The catalog and the Skip Admin Queries
 * page both read this, so the page always shows what the catalog sends.
 *
 * - A category's own row in `overrides` wins: `IsExposed = true` exposes it, `false` hides it.
 * - Otherwise the nearest ancestor's row wins.
 * - Otherwise the category follows `baseRoots` (`IsExposedQueryCategory`).
 */
export function ResolveExposedQueryCategories(
    qe: QueryEngine,
    overrides: readonly ExposedQueryCategoryOverride[],
    baseRoots: readonly string[],
    baseSource: ExposedQueryCategoryBaseSource,
): SkipQueryCategoryExposureResolution[] {
    const parentByID = new Map(qe.Categories.map((c) => [c.ID.toLowerCase(), c.ParentID ? c.ParentID.toLowerCase() : null]));
    const overrideByID = new Map(overrides.map((row) => [row.QueryCategoryID.trim().toLowerCase(), row]));

    return qe.Categories
        .map((category): SkipQueryCategoryExposureResolution => {
            const id = category.ID.toLowerCase();
            const categoryPath = QueryCategoryPath(qe, category.ID);
            const ownRow = overrideByID.get(id);
            const ancestorRow = findNearestAncestorOverride(id, parentByID, overrideByID);
            const baseExposed = IsExposedQueryCategory(categoryPath, baseRoots);
            const inheritedExposed = ancestorRow ? ancestorRow.IsExposed : baseExposed;
            const inheritedSource = ancestorRow ? 'inherited-row' : baseExposed ? baseSource : 'none';
            return {
                CategoryID: category.ID,
                CategoryPath: categoryPath,
                EffectiveExposed: ownRow ? ownRow.IsExposed : inheritedExposed,
                InheritedExposed: inheritedExposed,
                Source: ownRow ? 'row' : inheritedSource,
                OverrideState: ownRow ? (ownRow.IsExposed ? 'expose' : 'hide') : 'inherit',
                OverrideRowID: ownRow?.ID ?? null,
            };
        })
        .sort((a, b) => a.CategoryPath.localeCompare(b.CategoryPath));
}

/** The entries of `roots` that are not the path of any existing query category, so they expose nothing. */
export function FindUnmatchedExposedCategoryRoots(qe: QueryEngine, roots: readonly string[]): string[] {
    const normalize = (path: string) => path.trim().replace(/\/+$/, '').toLowerCase();
    const categoryPaths = new Set(qe.Categories.map((c) => normalize(QueryCategoryPath(qe, c.ID))));
    return roots.filter((root) => !categoryPaths.has(normalize(root)));
}

/** The exposed `QueryCategoryID`s (lowercased) after applying `overrides` on top of `baseRoots` (#68). */
export function ResolveEffectiveExposedCategoryIDs(
    qe: QueryEngine,
    overrides: readonly ExposedQueryCategoryOverride[],
    baseRoots: readonly string[],
): Set<string> {
    return new Set(
        ResolveExposedQueryCategories(qe, overrides, baseRoots, 'default')
            .filter((c) => c.EffectiveExposed)
            .map((c) => c.CategoryID.toLowerCase()),
    );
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
    if (ttlMs > 0 && cachedOverrides && cachedOverrides.ExpiresAt > Date.now()) {
        return cachedOverrides.Value;
    }

    if (!isExposedCategoriesEntityInstalled()) {
        return [];
    }

    if (inFlightOverridesLoad?.Generation === overridesGeneration) {
        return inFlightOverridesLoad.Result;
    }

    const load: InFlightOverridesLoad = { Generation: overridesGeneration, Result: loadOverridesInner(ttlMs, overridesGeneration) };
    inFlightOverridesLoad = load;
    try {
        return await load.Result;
    } finally {
        if (inFlightOverridesLoad === load) {
            inFlightOverridesLoad = null;
        }
    }
}

async function loadOverridesInner(ttlMs: number, generation: number): Promise<ExposedQueryCategoryOverride[]> {
    try {
        const serviceUser = GetSkipServiceUser();
        const rv = new RunView();
        const result = await RunAsInternalSkipConfigRead(() =>
            rv.RunView<{ ID?: string | null; QueryCategoryID?: string | null; IsExposed?: boolean | number | null }>({
                EntityName: SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
                Fields: ['ID', 'QueryCategoryID', 'IsExposed'],
                ResultType: 'simple',
            }, serviceUser),
        );
        if (!result.Success) {
            throw new Error(result.ErrorMessage || `RunView for ${SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME} returned Success=false`);
        }

        const overrides: ExposedQueryCategoryOverride[] = [];
        for (const r of result.Results ?? []) {
            const id = (r.QueryCategoryID ?? '').trim();
            if (!id) continue;
            overrides.push({
                ...(r.ID ? { ID: r.ID } : {}),
                QueryCategoryID: id,
                IsExposed: r.IsExposed === undefined || r.IsExposed === null ? true : Boolean(r.IsExposed),
            });
        }
        // A read that an invalidation overtook may predate the write that caused it, so its rows are not kept.
        if (generation === overridesGeneration) {
            lastKnownGoodOverrides = overrides;
            if (ttlMs > 0) {
                cachedOverrides = { Value: overrides, ExpiresAt: Date.now() + ttlMs };
            }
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
