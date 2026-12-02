/**
 * Client MJAPI GraphQL query runner & catalog helper for `@askskip/testing`.
 *
 * Uses `TestQuerySQL` (up to 5,000 rows) and `RunDynamicView` (`MJ: Queries`, `MJ: Query Categories`)
 * against the configured client MJAPI. Never exposes raw query rows to LLM judges or oracle details.
 */

import type { HeadlineCell, HeadlineRow } from './headline-numbers.js';
import type { SpecQueryParameter } from './spec-walker.js';

/** Maximum rows read per query; hitting this cap marks the query as `Capped`. */
export const HEADLINE_MAX_ROWS = 5000;

export interface MJAPIConfig {
    Url: string;
    ApiKey: string;
    FetchImpl?: typeof fetch;
}

export interface CatalogQueryRecord {
    ID: string;
    Name: string;
    CategoryID: string | null;
    CategoryPath: string;
    SQL: string;
    Status: string;
    CreatedAt: string | null;
    CreatedBy: string | null;
}

export interface QueryExecutionResult {
    Success: boolean;
    Rows: HeadlineRow[];
    Capped: boolean;
    HasRequiredParameters: boolean;
    Error?: string;
}

export interface QueryExecutor {
    RunSQL(
        sql: string,
        parameters?: Record<string, unknown>,
        maxRows?: number,
        compositionDependencies?: Record<string, unknown>[]
    ): Promise<QueryExecutionResult>;
    LoadCatalogQueries(): Promise<CatalogQueryRecord[]>;
    DeleteQuery(queryId: string): Promise<boolean>;
}

/** Converts a raw DB cell into a `HeadlineCell`. */
export function ToHeadlineCell(value: unknown): HeadlineCell {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    return JSON.stringify(value);
}

/** Converts a raw DB row into a `HeadlineRow`. */
export function ToHeadlineRow(row: Record<string, unknown>): HeadlineRow {
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, ToHeadlineCell(v)]));
}

/**
 * Extracts default parameter values from a query's parameter metadata and determines
 * whether any required parameter lacks a default value.
 */
export function ResolveDefaultParameters(parameters: SpecQueryParameter[] | undefined): {
    Defaults: Record<string, unknown>;
    HasRequiredParameters: boolean;
} {
    const defaults: Record<string, unknown> = {};
    let hasRequired = false;
    if (!Array.isArray(parameters)) {
        return { Defaults: defaults, HasRequiredParameters: false };
    }
    for (const p of parameters) {
        const hasDefault =
            p.defaultValue !== undefined && p.defaultValue !== null && String(p.defaultValue).trim() !== '';
        if (hasDefault) {
            defaults[p.name] = p.defaultValue;
        } else if (p.isRequired) {
            hasRequired = true;
        }
    }
    return { Defaults: defaults, HasRequiredParameters: hasRequired };
}

interface RawQueryRow {
    ID: string;
    Name: string;
    CategoryID: string | null;
    SQL: string | null;
    Status: string;
    __mj_CreatedAt?: string | null;
    __mj_CreatedBy?: string | null;
    UserID?: string | null;
}

interface RawCategoryRow {
    ID: string;
    Name: string;
    ParentID: string | null;
}

function buildCategoryPaths(categories: RawCategoryRow[]): Map<string, string> {
    const byID = new Map(categories.map(c => [c.ID.toUpperCase(), c]));
    const paths = new Map<string, string>();
    for (const category of categories) {
        const parts: string[] = [];
        let current: RawCategoryRow | undefined = category;
        const seen = new Set<string>();
        while (current && !seen.has(current.ID)) {
            seen.add(current.ID);
            parts.unshift(current.Name);
            current = current.ParentID ? byID.get(current.ParentID.toUpperCase()) : undefined;
        }
        paths.set(category.ID.toUpperCase(), parts.join('/'));
    }
    return paths;
}

/**
 * Resolves MJAPI URL and API key from oracle config or environment variables
 * (`MJAPI_PUBLIC_URL` / `MJ_API_URL` and `TEST_QUERY_SQL_API_KEY` / `MJ_API_KEY`).
 */
export function ResolveMJAPIConfig(config?: Record<string, unknown>): MJAPIConfig | null {
    const url =
        (typeof config?.mjApiUrl === 'string' && config.mjApiUrl.trim()) ||
        process.env.MJAPI_PUBLIC_URL?.trim() ||
        process.env.MJ_API_URL?.trim() ||
        '';
    const apiKey =
        (typeof config?.mjApiKey === 'string' && config.mjApiKey.trim()) ||
        process.env.TEST_QUERY_SQL_API_KEY?.trim() ||
        process.env.MJ_API_KEY?.trim() ||
        '';
    if (!url || !apiKey) return null;
    return { Url: url.replace(/\/$/, '') + '/', ApiKey: apiKey };
}

/**
 * Creates a `QueryExecutor` backed by a client MJAPI's GraphQL endpoint.
 */
export function CreateMJAPIQueryExecutor(config: MJAPIConfig): QueryExecutor {
    const fetchFn = config.FetchImpl ?? fetch;

    async function graphqlRequest<T>(query: string, variables: Record<string, unknown>): Promise<T> {
        const response = await fetchFn(config.Url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-mj-api-key': config.ApiKey,
            },
            body: JSON.stringify({ query, variables }),
        });
        if (!response.ok) {
            throw new Error(`MJAPI HTTP ${response.status} ${response.statusText}`);
        }
        const json = (await response.json()) as {
            data?: T;
            errors?: Array<{ message: string }>;
        };
        if (json.errors?.length) {
            throw new Error(`MJAPI GraphQL error: ${json.errors.map(e => e.message).join('; ')}`);
        }
        if (!json.data) {
            throw new Error('MJAPI GraphQL returned empty data');
        }
        return json.data;
    }

    async function runDynamicView<T>(entityName: string, fields: string[]): Promise<T[]> {
        const gql = `query ($input: RunDynamicViewInput!) {
            RunDynamicView(input: $input) { Success ErrorMessage Results { Data } }
        }`;
        const data = await graphqlRequest<{
            RunDynamicView?: { Success: boolean; ErrorMessage?: string; Results: Array<{ Data: string }> };
        }>(gql, { input: { EntityName: entityName, Fields: fields } });
        const result = data.RunDynamicView;
        if (!result?.Success) {
            throw new Error(`RunDynamicView(${entityName}) failed: ${result?.ErrorMessage ?? 'unknown error'}`);
        }
        return result.Results.map(r => JSON.parse(r.Data) as T);
    }

    return {
        async RunSQL(sql, parameters = {}, maxRows = HEADLINE_MAX_ROWS, compositionDependencies = []) {
            const gql = `query ($input: TestQuerySQLInput!) {
                TestQuerySQL(input: $input) { Success ErrorMessage Results }
            }`;
            try {
                const input: Record<string, unknown> = {
                    SQL: sql,
                    Parameters: JSON.stringify(parameters),
                    MaxRows: maxRows,
                };
                if (compositionDependencies.length > 0) {
                    input.CompositionDependencies = JSON.stringify(compositionDependencies);
                }
                const data = await graphqlRequest<{
                    TestQuerySQL?: { Success: boolean; ErrorMessage?: string; Results?: string | Record<string, unknown>[] };
                }>(gql, { input });
                const res = data.TestQuerySQL;
                if (!res?.Success) {
                    return {
                        Success: false,
                        Rows: [],
                        Capped: false,
                        HasRequiredParameters: false,
                        Error: res?.ErrorMessage ?? 'TestQuerySQL returned unsuccessful',
                    };
                }
                const rawRows: Record<string, unknown>[] =
                    typeof res.Results === 'string'
                        ? (JSON.parse(res.Results) as Record<string, unknown>[])
                        : Array.isArray(res.Results)
                          ? res.Results
                          : [];
                const rows = rawRows.slice(0, maxRows).map(ToHeadlineRow);
                return {
                    Success: true,
                    Rows: rows,
                    Capped: rawRows.length >= maxRows,
                    HasRequiredParameters: false,
                };
            } catch (error) {
                return {
                    Success: false,
                    Rows: [],
                    Capped: false,
                    HasRequiredParameters: false,
                    Error: error instanceof Error ? error.message : String(error),
                };
            }
        },

        async LoadCatalogQueries() {
            const [queries, categories] = await Promise.all([
                runDynamicView<RawQueryRow>('MJ: Queries', [
                    'ID',
                    'Name',
                    'CategoryID',
                    'SQL',
                    'Status',
                    '__mj_CreatedAt',
                    '__mj_CreatedBy',
                ]),
                runDynamicView<RawCategoryRow>('MJ: Query Categories', ['ID', 'Name', 'ParentID']),
            ]);
            const paths = buildCategoryPaths(categories);
            return queries.map(q => ({
                ID: q.ID,
                Name: q.Name,
                CategoryID: q.CategoryID,
                CategoryPath: q.CategoryID ? (paths.get(q.CategoryID.toUpperCase()) ?? '') : '',
                SQL: q.SQL ?? '',
                Status: q.Status,
                CreatedAt: q.__mj_CreatedAt ?? null,
                CreatedBy: q.__mj_CreatedBy ?? q.UserID ?? null,
            }));
        },

        async DeleteQuery(queryId: string) {
            const gql = `mutation ($ID: String!) {
                DeleteMJQuery(ID: $ID) { ID }
            }`;
            const data = await graphqlRequest<{ DeleteMJQuery?: { ID?: string } }>(gql, { ID: queryId });
            return Boolean(data.DeleteMJQuery?.ID);
        },
    };
}
