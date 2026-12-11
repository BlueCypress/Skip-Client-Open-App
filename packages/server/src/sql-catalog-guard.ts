/**
 * Runtime enforcement of Skip Admin entity & field catalog exclusions on SQL and
 * RunView callbacks executed by Skip (`Skip-Client-Open-App#81`).
 *
 * ## Entry points enforced
 * - This app's resolvers: `TestAndProfileQuerySQL`, `TestQuerySQLBatch`
 * - MJ's generic resolvers (wrapped via `SkipMiddleware.GetSchemaTransformers()` ONLY
 *   when the authenticated caller is the Skip Service Account):
 *   - `TestQuerySQL`, `ExecuteAdhocQuery`
 *   - `GetQueryData`, `GetQueryDataByName`, `RunQueries`, `RunQueriesWithCacheCheck`
 *   - `RunViewByName`, `RunViewByID`, `RunDynamicView`, `RunViews`, `RunViewsWithCacheCheck`
 *
 * Normal MJ Explorer users running saved queries or views under their own MJ permissions
 * are unaffected.
 *
 * ## Fail-closed semantics
 * - If `LoadEntityCatalogRules()` throws, the query/view is rejected.
 * - When exclusions exist and a SQL statement cannot be parsed into an AST, it is rejected.
 * - With no exclusions active, behavior is unchanged.
 */
import type { GraphQLSchema, GraphQLFieldResolver } from 'graphql';
import {
    Metadata,
    type DatabasePlatform,
    type EntityFieldInfo,
    type EntityInfo,
    type UserInfo,
} from '@memberjunction/core';
import { QueryEngine } from '@memberjunction/core-entities';
import { GetDialect } from '@memberjunction/sql-dialect';
import { SQLParser, type SQLParserDialect } from '@memberjunction/sql-parser';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import {
    EvaluateFieldInclusion,
    EvaluateEntityInclusion,
    LoadEntityCatalogRules,
    type EntityCatalogRuleSet,
} from './entity-catalog-rules.js';
import { FindSkipServiceUser, SKIP_SERVICE_EMAIL } from './skip-service-user.js';

export interface EntityCatalogAccessInfo {
    readonly EntityID: string;
    readonly EntityName: string;
    readonly SchemaName: string;
    readonly BaseView: string;
    readonly BaseTable: string;
    readonly Included: boolean;
    /** Lowercased excluded field names -> canonical display name. */
    readonly ExcludedFields: ReadonlyMap<string, string>;
    /** Canonical names of all included fields on this entity. */
    readonly IncludedFields: readonly string[];
}

export interface CatalogExclusionIndex {
    readonly HasAnyExclusions: boolean;
    readonly ByEntityName: ReadonlyMap<string, EntityCatalogAccessInfo>;
    readonly ByEntityID: ReadonlyMap<string, EntityCatalogAccessInfo>;
    /** Keyed by `schema.object` (lowercased) for both BaseView and BaseTable. */
    readonly BySchemaObject: ReadonlyMap<string, EntityCatalogAccessInfo>;
    /** Keyed by unqualified `object` (lowercased) when unambiguous. */
    readonly ByUnqualifiedObject: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>;
}

export interface SQLCatalogValidationResult {
    readonly Allowed: boolean;
    readonly Violations: readonly string[];
    readonly ErrorMessage?: string;
}

export interface InlineSQLDependency {
    readonly Name: string;
    readonly CategoryPath?: string;
    readonly SQL: string;
    readonly Dependencies?: readonly InlineSQLDependency[];
}

export interface RunViewGuardInput {
    EntityName?: string | null;
    ViewName?: string | null;
    ViewID?: string | null;
    ExtraFilter?: string | null;
    OrderBy?: string | null;
    Fields?: string[] | null;
}

export interface RunViewGuardResult {
    readonly Allowed: boolean;
    readonly ErrorMessage?: string;
    /** Populated when caller omitted `Fields` on an entity that has excluded fields. */
    readonly ConstrainedFields?: string[];
}

type MinimalEntity = Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'BaseView' | 'BaseTable' | 'ScopeDefault'> & {
    readonly Fields: readonly Pick<EntityFieldInfo, 'ID' | 'Name' | 'ScopeDefault'>[];
};

const COMPOSITION_TOKEN_RE = /\{\{\s*query\s*:\s*["']([^"']+)["'](?:\([^)]*\))?\s*\}\}/gi;

/** Maps MJ's DatabasePlatform to `@memberjunction/sql-parser`'s dialect object. */
export function PlatformToParserDialect(platform: DatabasePlatform | string | undefined): SQLParserDialect {
    const key: DatabasePlatform = String(platform ?? '').toLowerCase() === 'postgresql' ? 'postgresql' : 'sqlserver';
    return GetDialect(key);
}

/** True when `user` is the Skip Service Account (matched by ID or canonical service email). */
export function IsSkipServiceUser(user: UserInfo | null | undefined): boolean {
    if (!user) return false;
    const serviceUser = FindSkipServiceUser();
    if (serviceUser?.ID && user.ID && user.ID.toLowerCase() === serviceUser.ID.toLowerCase()) {
        return true;
    }
    return (user.Email ?? '').trim().toLowerCase() === SKIP_SERVICE_EMAIL.toLowerCase();
}

/**
 * Builds the in-memory exclusion index for all MJ entities from the active catalog rules
 * and `skip.config.cjs` `entitiesToSend`.
 */
export function BuildCatalogExclusionIndex(
    entities: readonly MinimalEntity[],
    rules: EntityCatalogRuleSet,
    entitiesToSend?: SkipEntitiesToSendConfig,
): CatalogExclusionIndex {
    const byEntityName = new Map<string, EntityCatalogAccessInfo>();
    const byEntityID = new Map<string, EntityCatalogAccessInfo>();
    const bySchemaObject = new Map<string, EntityCatalogAccessInfo>();
    const byUnqualifiedObject = new Map<string, EntityCatalogAccessInfo[]>();

    let hasAnyExclusions = false;

    for (const entity of entities) {
        const entityDecision = EvaluateEntityInclusion(entity, rules, entitiesToSend);
        if (!entityDecision.Included) {
            hasAnyExclusions = true;
        }

        const excludedFields = new Map<string, string>();
        const includedFields: string[] = [];

        for (const field of entity.Fields ?? []) {
            const fieldDecision = EvaluateFieldInclusion(field, rules);
            if (!fieldDecision.Included) {
                hasAnyExclusions = true;
                excludedFields.set(field.Name.toLowerCase(), field.Name);
            } else {
                includedFields.push(field.Name);
            }
        }

        const info: EntityCatalogAccessInfo = {
            EntityID: entity.ID,
            EntityName: entity.Name,
            SchemaName: entity.SchemaName ?? '',
            BaseView: entity.BaseView ?? '',
            BaseTable: entity.BaseTable ?? '',
            Included: entityDecision.Included,
            ExcludedFields: excludedFields,
            IncludedFields: includedFields,
        };

        byEntityName.set(entity.Name.trim().toLowerCase(), info);
        byEntityID.set(entity.ID.trim().toLowerCase(), info);

        const schemaLower = info.SchemaName.trim().toLowerCase();
        for (const objName of [info.BaseView, info.BaseTable]) {
            const objLower = objName.trim().toLowerCase();
            if (!objLower) continue;
            if (schemaLower) {
                bySchemaObject.set(`${schemaLower}.${objLower}`, info);
            }
            const list = byUnqualifiedObject.get(objLower) ?? [];
            if (!list.includes(info)) {
                list.push(info);
                byUnqualifiedObject.set(objLower, list);
            }
        }
    }

    return {
        HasAnyExclusions: hasAnyExclusions,
        ByEntityName: byEntityName,
        ByEntityID: byEntityID,
        BySchemaObject: bySchemaObject,
        ByUnqualifiedObject: byUnqualifiedObject,
    };
}

/**
 * Parses `sql` with `@memberjunction/sql-parser` and checks every table/view reference,
 * wildcard (`SELECT *`, `alias.*`), and column reference (including aliases, aggregates,
 * expressions, JOINs, subqueries, and CTEs) against `index`.
 */
export function ValidateSQLAgainstCatalogRules(
    sql: string,
    dialect: SQLParserDialect,
    index: CatalogExclusionIndex,
): SQLCatalogValidationResult {
    if (!index.HasAnyExclusions) {
        return { Allowed: true, Violations: [] };
    }

    const trimmed = (sql ?? '').trim();
    if (!trimmed) {
        return { Allowed: true, Violations: [] };
    }

    // Strip MJ composition tokens before parsing so SQLParser gets clean SQL (composed
    // dependencies are validated separately by ValidateComposedSQLAgainstCatalogRules).
    const sanitizedForParse = trimmed.replace(COMPOSITION_TOKEN_RE, ' __mj_composed_query__ ');

    const parser = new SQLParser(sanitizedForParse, dialect);
    const ast = parser.AST;
    if (!ast) {
        const msg =
            'SQL blocked by Skip Data Access policy: query could not be parsed to verify excluded entities and fields.';
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }

    const violations = new Set<string>();
    const statements = Array.isArray(ast) ? ast : [ast];

    for (const stmt of statements) {
        walkStatementNode(stmt as unknown as Record<string, unknown>, index, new Set(), new Map(), violations);
    }

    if (violations.size > 0) {
        const list = [...violations];
        return {
            Allowed: false,
            Violations: list,
            ErrorMessage: `Query blocked by Skip Data Access exclusion rules: ${list.join(' ')}`,
        };
    }

    return { Allowed: true, Violations: [] };
}

/**
 * Validates `sql` plus any inline `Dependencies` and referenced saved `{{query:"..."}}`
 * compositions recursively against `index`.
 */
export function ValidateComposedSQLAgainstCatalogRules(
    sql: string,
    dialect: SQLParserDialect,
    index: CatalogExclusionIndex,
    options?: {
        readonly Dependencies?: readonly InlineSQLDependency[];
        readonly ResolveSavedQuery?: (ref: string) => { readonly Name: string; readonly SQL: string } | null;
        readonly VisitedRefs?: Set<string>;
    },
): SQLCatalogValidationResult {
    if (!index.HasAnyExclusions) {
        return { Allowed: true, Violations: [] };
    }

    const violations = new Set<string>();
    const visited = options?.VisitedRefs ?? new Set<string>();

    // 1. Validate the root SQL itself
    const rootRes = ValidateSQLAgainstCatalogRules(sql, dialect, index);
    for (const v of rootRes.Violations) violations.add(v);

    // 2. Validate inline dependencies recursively
    for (const dep of options?.Dependencies ?? []) {
        const depKey = `inline:${(dep.CategoryPath ?? '').toLowerCase()}/${dep.Name.toLowerCase()}`;
        if (visited.has(depKey)) continue;
        visited.add(depKey);
        const depRes = ValidateComposedSQLAgainstCatalogRules(dep.SQL, dialect, index, {
            Dependencies: dep.Dependencies,
            ResolveSavedQuery: options?.ResolveSavedQuery,
            VisitedRefs: visited,
        });
        for (const v of depRes.Violations) {
            violations.add(`[In composed dependency "${dep.Name}"] ${v}`);
        }
    }

    // 3. Validate referenced saved queries (`{{query:"Category/Name"}}`) recursively
    if (options?.ResolveSavedQuery) {
        for (const match of sql.matchAll(COMPOSITION_TOKEN_RE)) {
            const ref = (match[1] ?? '').trim();
            if (!ref) continue;
            const refKey = `saved:${ref.toLowerCase()}`;
            if (visited.has(refKey)) continue;
            visited.add(refKey);

            const saved = options.ResolveSavedQuery(ref);
            if (saved?.SQL) {
                const subRes = ValidateComposedSQLAgainstCatalogRules(saved.SQL, dialect, index, {
                    ResolveSavedQuery: options.ResolveSavedQuery,
                    VisitedRefs: visited,
                });
                for (const v of subRes.Violations) {
                    violations.add(`[In composed query "${saved.Name}"] ${v}`);
                }
            }
        }
    }

    if (violations.size > 0) {
        const list = [...violations];
        return {
            Allowed: false,
            Violations: list,
            ErrorMessage: `Query blocked by Skip Data Access exclusion rules: ${list.join(' ')}`,
        };
    }

    return { Allowed: true, Violations: [] };
}

/**
 * Validates and constrains a `RunView` callback request against `index`:
 * - Rejects excluded entities.
 * - Rejects `Fields`, `ExtraFilter`, or `OrderBy` referencing any excluded field.
 * - When `Fields` is omitted on an entity with excluded fields, returns `ConstrainedFields`
 *   containing only the included fields so excluded columns are never selected.
 */
export function ValidateRunViewAgainstCatalogRules(
    input: RunViewGuardInput,
    index: CatalogExclusionIndex,
): RunViewGuardResult {
    if (!index.HasAnyExclusions) {
        return { Allowed: true };
    }

    const entityName = (input.EntityName ?? '').trim();
    if (!entityName) {
        return { Allowed: true };
    }

    const entity = index.ByEntityName.get(entityName.toLowerCase());
    if (!entity) {
        return { Allowed: true };
    }

    if (!entity.Included) {
        return {
            Allowed: false,
            ErrorMessage: `Entity "${entity.EntityName}" is excluded from Skip Data Access.`,
        };
    }

    if (entity.ExcludedFields.size === 0) {
        return { Allowed: true };
    }

    // Check explicit Fields list
    if (Array.isArray(input.Fields) && input.Fields.length > 0) {
        const blocked = input.Fields
            .map((f) => entity.ExcludedFields.get(f.trim().toLowerCase()))
            .filter((name): name is string => Boolean(name));
        if (blocked.length > 0) {
            return {
                Allowed: false,
                ErrorMessage: `Field(s) ${blocked.map((f) => `"${entity.EntityName}.${f}"`).join(', ')} are excluded from Skip Data Access.`,
            };
        }
    }

    // Check ExtraFilter and OrderBy for references to excluded fields
    for (const [clauseName, clauseText] of [
        ['ExtraFilter', input.ExtraFilter],
        ['OrderBy', input.OrderBy],
    ] as const) {
        if (!clauseText || !clauseText.trim()) continue;
        const referencedExcluded = findExcludedIdentifiersInFragment(clauseText, entity.ExcludedFields);
        if (referencedExcluded.length > 0) {
            return {
                Allowed: false,
                ErrorMessage: `${clauseName} references excluded field(s) ${referencedExcluded.map((f) => `"${entity.EntityName}.${f}"`).join(', ')}.`,
            };
        }
    }

    // Caller sent no field list: constrain to included fields only
    if (!Array.isArray(input.Fields) || input.Fields.length === 0) {
        return {
            Allowed: true,
            ConstrainedFields: [...entity.IncludedFields],
        };
    }

    return { Allowed: true };
}

// ════════════════════════════════════════════════════════════════════════════
// AST Walker
// ════════════════════════════════════════════════════════════════════════════

function normalizeIdent(raw: unknown): string {
    if (typeof raw === 'string') {
        return raw.replace(/^[\["`]|[\]"`]$/g, '').trim();
    }
    if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        if (typeof obj['value'] === 'string') return normalizeIdent(obj['value']);
        if (obj['expr'] !== undefined) return normalizeIdent(obj['expr']);
        if (obj['column'] !== undefined) return normalizeIdent(obj['column']);
    }
    return '';
}

function resolveTableToEntities(
    schema: string,
    table: string,
    index: CatalogExclusionIndex,
): readonly EntityCatalogAccessInfo[] {
    const tLower = table.toLowerCase();
    if (!tLower || tLower === '__mj_composed_query__') return [];

    const sLower = schema.toLowerCase();
    if (sLower) {
        const exact = index.BySchemaObject.get(`${sLower}.${tLower}`);
        if (exact) return [exact];
    }

    return index.ByUnqualifiedObject.get(tLower) ?? [];
}

function walkStatementNode(
    node: Record<string, unknown> | null | undefined,
    index: CatalogExclusionIndex,
    outerCtes: ReadonlySet<string>,
    outerScope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    if (!node || typeof node !== 'object') return;

    // 1. Collect CTEs defined on this statement and walk each CTE body
    const ctes = new Set(outerCtes);
    if (Array.isArray(node['with'])) {
        for (const cte of node['with'] as Array<Record<string, unknown>>) {
            const cteName = normalizeIdent(cte['name']).toLowerCase();
            const cteStmt = (cte['stmt'] as Record<string, unknown> | undefined)?.['ast'] ?? cte['stmt'];
            walkStatementNode(cteStmt as Record<string, unknown>, index, ctes, outerScope, violations);
            if (cteName) ctes.add(cteName);
        }
    }

    // 2. Build local FROM / JOIN scope (entities keyed by alias/table name)
    const localScope = new Map<string, readonly EntityCatalogAccessInfo[]>();
    const fromEntries = Array.isArray(node['from']) ? (node['from'] as Array<Record<string, unknown>>) : [];

    for (const entry of fromEntries) {
        if (!entry || typeof entry !== 'object') continue;

        // Derived table / subquery in FROM or JOIN
        if (entry['expr'] && typeof entry['expr'] === 'object') {
            const exprObj = entry['expr'] as Record<string, unknown>;
            const subAst = (exprObj['ast'] as Record<string, unknown> | undefined) ?? exprObj;
            walkStatementNode(subAst, index, ctes, mergeScopes(outerScope, localScope), violations);
            continue;
        }

        const tableName = normalizeIdent(entry['table']);
        const schemaName = normalizeIdent(entry['db']);
        const aliasName = normalizeIdent(entry['as']) || tableName;

        if (!tableName) continue;
        if (!schemaName && ctes.has(tableName.toLowerCase())) {
            continue;
        }

        const matched = resolveTableToEntities(schemaName, tableName, index);
        if (matched.length > 0) {
            localScope.set(aliasName.toLowerCase(), matched);
            localScope.set(tableName.toLowerCase(), matched);
            for (const entity of matched) {
                if (!entity.Included) {
                    violations.add(
                        `Entity "${entity.EntityName}" (${entity.SchemaName ? `${entity.SchemaName}.` : ''}${tableName}) is excluded from Skip Data Access.`,
                    );
                }
            }
        }
    }

    const effectiveScope = mergeScopes(outerScope, localScope);

    // 3. Check SELECT columns (including SELECT * and SELECT alias.*)
    if (node['columns'] === '*') {
        checkWildcard(null, localScope, violations);
    } else if (Array.isArray(node['columns'])) {
        for (const col of node['columns'] as Array<Record<string, unknown>>) {
            const expr = col?.['expr'] as Record<string, unknown> | undefined;
            if (expr && expr['type'] === 'column_ref' && normalizeIdent(expr['column']) === '*') {
                const qualifier = normalizeIdent(expr['table']) || null;
                checkWildcard(qualifier, localScope, violations);
            } else {
                walkExpressionNode(expr, index, ctes, effectiveScope, violations);
            }
        }
    }

    // 4. Walk JOIN ON conditions, WHERE, GROUP BY, HAVING, ORDER BY
    for (const entry of fromEntries) {
        if (entry?.['on']) {
            walkExpressionNode(entry['on'], index, ctes, effectiveScope, violations);
        }
    }
    walkExpressionNode(node['where'], index, ctes, effectiveScope, violations);
    walkExpressionNode(node['groupby'], index, ctes, effectiveScope, violations);
    walkExpressionNode(node['having'], index, ctes, effectiveScope, violations);
    walkExpressionNode(node['orderby'], index, ctes, effectiveScope, violations);

    // 5. Walk UNION / INTERSECT / EXCEPT chains (`_next`)
    if (node['_next'] && typeof node['_next'] === 'object') {
        walkStatementNode(node['_next'] as Record<string, unknown>, index, ctes, outerScope, violations);
    }
}

function checkWildcard(
    qualifier: string | null,
    localScope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    const targets: EntityCatalogAccessInfo[] = [];
    if (qualifier) {
        const list = localScope.get(qualifier.toLowerCase()) ?? [];
        targets.push(...list);
    } else {
        const seen = new Set<string>();
        for (const list of localScope.values()) {
            for (const entity of list) {
                if (!seen.has(entity.EntityID)) {
                    seen.add(entity.EntityID);
                    targets.push(entity);
                }
            }
        }
    }

    for (const entity of targets) {
        if (entity.ExcludedFields.size > 0) {
            const names = [...entity.ExcludedFields.values()].sort().join(', ');
            const star = qualifier ? `${qualifier}.*` : '*';
            violations.add(
                `SELECT ${star} on "${entity.EntityName}" would read excluded field(s): ${names}.`,
            );
        }
    }
}

function walkExpressionNode(
    node: unknown,
    index: CatalogExclusionIndex,
    ctes: ReadonlySet<string>,
    scope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
        for (const item of node) {
            walkExpressionNode(item, index, ctes, scope, violations);
        }
        return;
    }

    const obj = node as Record<string, unknown>;

    // Nested SELECT subquery (in WHERE IN (...), EXISTS (...), scalar SELECT (...), etc.)
    if (obj['type'] === 'select') {
        walkStatementNode(obj, index, ctes, scope, violations);
        return;
    }
    if (obj['ast'] && typeof obj['ast'] === 'object') {
        walkStatementNode(obj['ast'] as Record<string, unknown>, index, ctes, scope, violations);
        return;
    }

    // COUNT(*) does not read any column value — allow it even when the entity has excluded fields
    if (obj['type'] === 'aggr_func') {
        const fnName = normalizeIdent(obj['name']).toLowerCase();
        const args = obj['args'] as Record<string, unknown> | undefined;
        const innerExpr = args?.['expr'] as Record<string, unknown> | undefined;
        if (fnName === 'count' && (innerExpr?.['type'] === 'star' || innerExpr?.['value'] === '*')) {
            return;
        }
    }

    // Column reference: check against qualified or unqualified entities in scope
    if (obj['type'] === 'column_ref') {
        const colName = normalizeIdent(obj['column']);
        if (!colName || colName === '*') return;
        const colLower = colName.toLowerCase();
        const qualifier = normalizeIdent(obj['table']);

        if (qualifier) {
            const entities = scope.get(qualifier.toLowerCase()) ?? [];
            for (const entity of entities) {
                const canonical = entity.ExcludedFields.get(colLower);
                if (canonical) {
                    violations.add(`Field "${entity.EntityName}.${canonical}" is excluded from Skip Data Access.`);
                }
            }
        } else {
            const seen = new Set<string>();
            for (const list of scope.values()) {
                for (const entity of list) {
                    if (seen.has(entity.EntityID)) continue;
                    seen.add(entity.EntityID);
                    const canonical = entity.ExcludedFields.get(colLower);
                    if (canonical) {
                        violations.add(`Field "${entity.EntityName}.${canonical}" is excluded from Skip Data Access.`);
                    }
                }
            }
        }
        return;
    }

    // Recurse into all child properties
    for (const value of Object.values(obj)) {
        if (value && typeof value === 'object') {
            walkExpressionNode(value, index, ctes, scope, violations);
        }
    }
}

function mergeScopes(
    outer: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    inner: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
): Map<string, readonly EntityCatalogAccessInfo[]> {
    const merged = new Map(outer);
    for (const [k, v] of inner) {
        merged.set(k, v);
    }
    return merged;
}

function findExcludedIdentifiersInFragment(
    fragment: string,
    excludedFields: ReadonlyMap<string, string>,
): string[] {
    // Strip single-quoted string literals so a literal value equal to a column name is not falsely flagged
    const withoutStrings = fragment.replace(/'(?:''|[^'])*'/g, "''");
    const found = new Set<string>();
    const identRe = /\[([^\]]+)\]|"([^"]+)"|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
    for (const match of withoutStrings.matchAll(identRe)) {
        const token = (match[1] ?? match[2] ?? match[3] ?? '').trim().toLowerCase();
        const canonical = excludedFields.get(token);
        if (canonical) found.add(canonical);
    }
    return [...found].sort();
}

// ════════════════════════════════════════════════════════════════════════════
// Runtime entry-point helpers (fail-closed)
// ════════════════════════════════════════════════════════════════════════════

async function loadExclusionIndex(): Promise<CatalogExclusionIndex> {
    const rules = await LoadEntityCatalogRules();
    const entities = Metadata.Provider.Entities as unknown as readonly MinimalEntity[];
    return BuildCatalogExclusionIndex(entities, rules, getSkipConfig().entitiesToSend);
}

function resolveSavedQueryFromEngine(ref: string): { readonly Name: string; readonly SQL: string } | null {
    const trimmed = ref.trim().replace(/^\/+|\/+$/g, '');
    const queries = QueryEngine.Instance.Queries ?? [];
    for (const q of queries) {
        const catPath = (q.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '');
        const fullPath = catPath ? `${catPath}/${q.Name}` : q.Name;
        if (fullPath.toLowerCase() === trimmed.toLowerCase() || q.Name.toLowerCase() === trimmed.toLowerCase()) {
            return { Name: q.Name, SQL: q.SQL ?? '' };
        }
    }
    return null;
}

/**
 * Validates transient or composed SQL against the client's Skip Data Access exclusion rules.
 * Fails closed if rules cannot be loaded or if SQL cannot be parsed while exclusions exist.
 */
export async function CheckSQLAgainstSkipCatalogRules(
    sql: string,
    platform: DatabasePlatform | string | undefined,
    dependencies?: readonly InlineSQLDependency[],
    contextUser?: UserInfo,
): Promise<SQLCatalogValidationResult> {
    try {
        const index = await loadExclusionIndex();
        if (!index.HasAnyExclusions) {
            return { Allowed: true, Violations: [] };
        }
        if (contextUser) {
            await QueryEngine.Instance.Config(false, contextUser);
        }
        return ValidateComposedSQLAgainstCatalogRules(sql, PlatformToParserDialect(platform), index, {
            Dependencies: dependencies,
            ResolveSavedQuery: resolveSavedQueryFromEngine,
        });
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `Query blocked: unable to load Skip Data Access exclusion rules (fail closed): ${detail}`;
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }
}

/**
 * Validates a saved query (looked up by ID or Name+Category) before Skip executes it.
 */
export async function CheckSavedQueryAgainstSkipCatalogRules(
    lookup: { readonly QueryID?: string; readonly QueryName?: string; readonly CategoryPath?: string },
    platform: DatabasePlatform | string | undefined,
    contextUser: UserInfo,
): Promise<SQLCatalogValidationResult> {
    try {
        const index = await loadExclusionIndex();
        if (!index.HasAnyExclusions) {
            return { Allowed: true, Violations: [] };
        }
        await QueryEngine.Instance.Config(false, contextUser);

        const query = lookup.QueryID
            ? QueryEngine.Instance.Queries.find(
                  (q) => q.ID.toLowerCase() === lookup.QueryID!.trim().toLowerCase(),
              )
            : lookup.QueryName
              ? QueryEngine.Instance.Queries.find((q) => {
                    const targetName = lookup.QueryName!.trim().toLowerCase();
                    const targetPath = (lookup.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
                    if (q.Name.trim().toLowerCase() !== targetName) return false;
                    if (!targetPath) return true;
                    return (q.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase() === targetPath;
                })
              : undefined;

        if (!query || !query.SQL) {
            return { Allowed: true, Violations: [] };
        }

        return ValidateComposedSQLAgainstCatalogRules(query.SQL, PlatformToParserDialect(platform), index, {
            ResolveSavedQuery: resolveSavedQueryFromEngine,
        });
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `Saved query blocked: unable to verify Skip Data Access exclusion rules (fail closed): ${detail}`;
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }
}

// ════════════════════════════════════════════════════════════════════════════
// GraphQL Schema Transformer (guards MJ's generic resolvers for Skip callbacks)
// ════════════════════════════════════════════════════════════════════════════

const SKIP_GUARDED_SQL_FIELDS = new Set(['TestQuerySQL', 'ExecuteAdhocQuery']);
const SKIP_GUARDED_SAVED_QUERY_FIELDS = new Set([
    'GetQueryData',
    'GetQueryDataByName',
    'RunQueries',
    'RunQueriesWithCacheCheck',
]);
const SKIP_GUARDED_RUN_VIEW_FIELDS = new Set([
    'RunViewByName',
    'RunViewByID',
    'RunDynamicView',
    'RunViews',
    'RunViewsWithCacheCheck',
]);

/**
 * Returns a GraphQL schema transformer (registered via `SkipMiddleware.GetSchemaTransformers()`)
 * that enforces Skip Data Access exclusions on MJ's generic `TestQuerySQL`, `GetQueryData*`,
 * `RunQueries*`, and `RunView*` resolvers ONLY when the caller is the Skip Service Account.
 */
export function CreateSkipCatalogEnforcementSchemaTransformer(): (schema: GraphQLSchema) => GraphQLSchema {
    return (schema: GraphQLSchema): GraphQLSchema => {
        const queryType = schema.getQueryType();
        if (!queryType) return schema;

        const fields = queryType.getFields();
        for (const [fieldName, fieldDef] of Object.entries(fields)) {
            const origResolve = fieldDef.resolve as GraphQLFieldResolver<unknown, Record<string, unknown>> | undefined;
            if (!origResolve) continue;

            if (SKIP_GUARDED_SQL_FIELDS.has(fieldName)) {
                fieldDef.resolve = async (source, args, context, info) => {
                    const user = getContextUser(context);
                    if (user && IsSkipServiceUser(user)) {
                        const input = (args as Record<string, unknown>)?.['input'] as
                            | { SQL?: string; Dependencies?: InlineSQLDependency[] }
                            | undefined;
                        if (input?.SQL) {
                            const check = await CheckSQLAgainstSkipCatalogRules(
                                input.SQL,
                                getContextPlatform(context),
                                input.Dependencies,
                                user,
                            );
                            if (!check.Allowed) {
                                return {
                                    Success: false,
                                    RowCount: 0,
                                    ExecutionTime: 0,
                                    ErrorMessage: check.ErrorMessage,
                                };
                            }
                        }
                    }
                    return origResolve(source, args, context, info);
                };
            } else if (SKIP_GUARDED_SAVED_QUERY_FIELDS.has(fieldName)) {
                fieldDef.resolve = async (source, args, context, info) => {
                    const user = getContextUser(context);
                    if (user && IsSkipServiceUser(user)) {
                        const platform = getContextPlatform(context);
                        const a = args as Record<string, unknown>;
                        if (fieldName === 'GetQueryData' || fieldName === 'GetQueryDataByName') {
                            const check = await CheckSavedQueryAgainstSkipCatalogRules(
                                {
                                    QueryID: typeof a['QueryID'] === 'string' ? a['QueryID'] : undefined,
                                    QueryName: typeof a['QueryName'] === 'string' ? a['QueryName'] : undefined,
                                    CategoryPath: typeof a['CategoryPath'] === 'string' ? a['CategoryPath'] : undefined,
                                },
                                platform,
                                user,
                            );
                            if (!check.Allowed) {
                                return {
                                    Success: false,
                                    RowCount: 0,
                                    TotalRowCount: 0,
                                    ExecutionTime: 0,
                                    ErrorMessage: check.ErrorMessage,
                                };
                            }
                        } else if (Array.isArray(a['input'])) {
                            for (const item of a['input'] as Array<Record<string, unknown>>) {
                                const check = await CheckSavedQueryAgainstSkipCatalogRules(
                                    {
                                        QueryID: typeof item['QueryID'] === 'string' ? item['QueryID'] : undefined,
                                        QueryName: typeof item['QueryName'] === 'string' ? item['QueryName'] : undefined,
                                        CategoryPath: typeof item['CategoryPath'] === 'string' ? item['CategoryPath'] : undefined,
                                    },
                                    platform,
                                    user,
                                );
                                if (!check.Allowed) {
                                    throw new Error(check.ErrorMessage);
                                }
                            }
                        }
                    }
                    return origResolve(source, args, context, info);
                };
            } else if (SKIP_GUARDED_RUN_VIEW_FIELDS.has(fieldName)) {
                fieldDef.resolve = async (source, args, context, info) => {
                    const user = getContextUser(context);
                    if (user && IsSkipServiceUser(user)) {
                        let index: CatalogExclusionIndex;
                        try {
                            index = await loadExclusionIndex();
                        } catch (err: unknown) {
                            const detail = err instanceof Error ? err.message : String(err);
                            throw new Error(
                                `RunView blocked: unable to load Skip Data Access exclusion rules (fail closed): ${detail}`,
                            );
                        }

                        if (index.HasAnyExclusions) {
                            const a = args as Record<string, unknown>;
                            const applyGuard = (viewInput: RunViewGuardInput): void => {
                                const res = ValidateRunViewAgainstCatalogRules(viewInput, index);
                                if (!res.Allowed) {
                                    throw new Error(res.ErrorMessage);
                                }
                                if (res.ConstrainedFields) {
                                    viewInput.Fields = res.ConstrainedFields;
                                }
                            };

                            if (Array.isArray(a['input'])) {
                                for (const item of a['input'] as RunViewGuardInput[]) {
                                    applyGuard(item);
                                }
                            } else if (a['input'] && typeof a['input'] === 'object') {
                                applyGuard(a['input'] as RunViewGuardInput);
                            }
                        }
                    }
                    return origResolve(source, args, context, info);
                };
            }
        }

        return schema;
    };
}

function getContextUser(context: Record<string, unknown> | undefined): UserInfo | undefined {
    const payload = context?.['userPayload'] as { userRecord?: UserInfo } | undefined;
    return payload?.userRecord;
}

function getContextPlatform(context: Record<string, unknown> | undefined): DatabasePlatform | undefined {
    const providers = context?.['providers'] as Array<{ provider?: { PlatformKey?: DatabasePlatform } }> | undefined;
    return providers?.[0]?.provider?.PlatformKey;
}
