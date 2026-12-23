/**
 * Runtime enforcement of Skip Admin entity & field catalog exclusions on SQL and
 * RunView callbacks executed by Skip (`Skip-Client-Open-App#81`).
 *
 * ## Entry points enforced
 * - This app's resolvers: `TestAndProfileQuerySQL`, `TestQuerySQLBatch`
 * - MJ's GraphQL schema (via `SkipMiddleware.GetSchemaTransformers()`, active ONLY when
 *   the authenticated caller is the Skip Service Account):
 *   - Allow-listed SQL fields: `TestQuerySQL`, `ExecuteAdhocQuery`
 *   - Allow-listed saved-query fields: `GetQueryData`, `GetQueryDataByName`, `RunQueries`, `RunQueriesWithCacheCheck`
 *   - Allow-listed RunView fields: `RunViewByName`, `RunViewByID`, `RunDynamicView`, `RunViews`, `RunViewsWithCacheCheck`
 *     (enforced at the provider boundary by `SkipMiddleware.PreRunView`)
 *   - Allow-listed Skip/MJ callback utility fields: `TestAndProfileQuerySQL`, `TestQuerySQLBatch`,
 *     `ProfileEntityFields`, `GetSkipCatalogItems`, `GetSkipQueryCategoryTree`,
 *     `CheckEntityPermissionsSystemUser`, `CurrentUser`
 *   - All other Query fields on the schema are refused for the Skip Service Account while
 *     exclusions are active.
 * - `SkipMiddleware.PreRunView`: enforces catalog rules on every `RunView` executed as the
 *   Skip Service Account (except internal config loaders wrapped in `RunAsInternalSkipConfigRead`).
 *
 * Normal MJ Explorer users running saved queries or views under their own MJ permissions
 * are unaffected.
 *
 * ## Fail-closed semantics
 * - If `LoadEntityCatalogRules()` throws, the query/view is rejected.
 * - SQL is rendered through MJ's `RenderPipeline` (composition + Nunjucks templates) first,
 *   then parsed into an AST and checked against an allow-list of included MJ entities and fields.
 * - Any table, view, synonym, table-valued function, cross-database reference, unresolved
 *   composition ref, unfound saved query, or unparseable SQL is rejected while exclusions exist.
 */
import type { GraphQLSchema, GraphQLFieldResolver } from 'graphql';
import {
    Metadata,
    type DatabasePlatform,
    type EntityFieldInfo,
    type EntityInfo,
    type QueryDependencySpec,
    type RunViewParams,
    type UserInfo,
} from '@memberjunction/core';
import {
    QueryEngine,
    ViewInfo,
    type MJQueryEntityExtended,
    type MJUserViewEntityExtended,
} from '@memberjunction/core-entities';
import { RenderPipeline } from '@memberjunction/generic-database-provider';
import { GetDialect } from '@memberjunction/sql-dialect';
import { SQLParser, type SQLAst, type SQLParserDialect } from '@memberjunction/sql-parser';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import {
    EvaluateEntityInclusion,
    EvaluateFieldInclusion,
    LoadEntityCatalogRules,
    type EntityCatalogRuleSet,
} from './entity-catalog-rules.js';
import { IsInternalSkipConfigRead, RunAsInternalSkipConfigRead } from './internal-skip-read-context.js';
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
    /** Excluded fields that can participate in `UserSearchString` (IncludeInUserSearchAPI !== false). */
    readonly SearchableExcludedFields: readonly string[];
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
    readonly UsesTemplate?: boolean;
    readonly Parameters?: Record<string, string>;
    readonly Dependencies?: readonly InlineSQLDependency[];
}

export interface SQLCatalogCheckInput {
    readonly SQL: string;
    readonly Parameters?: Record<string, string>;
    readonly UsesTemplate?: boolean;
    readonly Dependencies?: readonly InlineSQLDependency[];
    /** Defaults to `true` for caller-supplied SQL (`TestQuerySQL`, `TestAndProfileQuerySQL`, `ExecuteAdhocQuery`). */
    readonly RequireReadStatement?: boolean;
}

export interface SavedQueryCatalogLookup {
    readonly QueryID?: string;
    readonly QueryName?: string;
    readonly CategoryID?: string;
    readonly CategoryPath?: string;
    readonly Parameters?: Record<string, string>;
}

export interface RunViewAggregateGuardInput {
    readonly expression: string;
    readonly alias?: string;
}

export interface RunViewGuardInput {
    EntityName?: string | null;
    ViewName?: string | null;
    ViewID?: string | null;
    ExtraFilter?: string | null;
    OrderBy?: string | null;
    OverrideExcludeFilter?: string | null;
    UserSearchString?: string | null;
    Fields?: string[] | null;
    Aggregates?: readonly RunViewAggregateGuardInput[] | null;
}

export interface RunViewGuardResult {
    readonly Allowed: boolean;
    readonly ErrorMessage?: string;
    /** Populated when caller omitted `Fields` on an entity that has excluded fields. */
    readonly ConstrainedFields?: string[];
}

type MinimalEntityField = Pick<EntityFieldInfo, 'ID' | 'Name' | 'ScopeDefault'> & {
    readonly IncludeInUserSearchAPI?: boolean;
};

type MinimalEntity = Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'BaseView' | 'BaseTable' | 'ScopeDefault'> & {
    readonly Fields: readonly MinimalEntityField[];
};

// ════════════════════════════════════════════════════════════════════════════
// Allow-listed GraphQL Query fields for Skip Service Account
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
 * Other Query fields Skip-Brain legitimately invokes on client MJAPI (each either enforces
 * catalog rules inside its own resolver or exposes read-only metadata/permissions only).
 */
const SKIP_ALLOWED_OTHER_QUERY_FIELDS = new Set([
    'TestAndProfileQuerySQL',
    'TestQuerySQLBatch',
    'ProfileEntityFields',
    'GetSkipCatalogItems',
    'GetSkipQueryCategoryTree',
    'CheckEntityPermissionsSystemUser',
    'CurrentUser',
]);

// ════════════════════════════════════════════════════════════════════════════
// Exclusion index construction & identity caching
// ════════════════════════════════════════════════════════════════════════════

interface CachedExclusionIndex {
    readonly RulesRef: EntityCatalogRuleSet;
    readonly EntitiesRef: readonly MinimalEntity[];
    readonly EntitiesLength: number;
    readonly ConfigKey: string;
    readonly Index: CatalogExclusionIndex;
}

let cachedIndex: CachedExclusionIndex | null = null;

/** Clears the cached exclusion index (primarily for tests). */
export function ResetCatalogExclusionIndexCache(): void {
    cachedIndex = null;
}

/** Maps MJ's DatabasePlatform to `@memberjunction/sql-parser`'s dialect object. */
export function PlatformToParserDialect(platform: DatabasePlatform | string | undefined): SQLParserDialect {
    return GetDialect(normalizePlatform(platform));
}

function normalizePlatform(platform: DatabasePlatform | string | undefined): DatabasePlatform {
    return String(platform ?? '').toLowerCase() === 'postgresql' ? 'postgresql' : 'sqlserver';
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
        const searchableExcludedFields: string[] = [];
        const includedFields: string[] = [];

        for (const field of entity.Fields ?? []) {
            const fieldDecision = EvaluateFieldInclusion(field, rules);
            if (!fieldDecision.Included) {
                hasAnyExclusions = true;
                excludedFields.set(field.Name.toLowerCase(), field.Name);
                if (field.IncludeInUserSearchAPI !== false) {
                    searchableExcludedFields.push(field.Name);
                }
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
            SearchableExcludedFields: searchableExcludedFields,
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

async function loadExclusionIndex(): Promise<CatalogExclusionIndex> {
    const rules = await LoadEntityCatalogRules();
    const entities: readonly MinimalEntity[] = Metadata.Provider.Entities;
    const entitiesToSend = getSkipConfig().entitiesToSend;
    const configKey = JSON.stringify(entitiesToSend ?? null);

    if (
        cachedIndex &&
        cachedIndex.RulesRef === rules &&
        cachedIndex.EntitiesRef === entities &&
        cachedIndex.EntitiesLength === entities.length &&
        cachedIndex.ConfigKey === configKey
    ) {
        return cachedIndex.Index;
    }

    const index = BuildCatalogExclusionIndex(entities, rules, entitiesToSend);
    cachedIndex = {
        RulesRef: rules,
        EntitiesRef: entities,
        EntitiesLength: entities.length,
        ConfigKey: configKey,
        Index: index,
    };
    return index;
}

// ════════════════════════════════════════════════════════════════════════════
// Allow-List SQL AST Validation
// ════════════════════════════════════════════════════════════════════════════

/**
 * Parses rendered `sql` with `@memberjunction/sql-parser` and enforces an allow-list
 * over every table/view source, wildcard, whole-row reference, and column reference
 * across CTEs, derived tables, `CROSS APPLY`/`LATERAL`, `VALUES`, `PIVOT`, `DISTINCT ON`,
 * `OVER`/`FILTER` clauses, `JOIN ON`, `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, and `UNION`.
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

    const parser = new SQLParser(trimmed, dialect);
    const ast: SQLAst | SQLAst[] | null = parser.AST;
    if (!ast) {
        const msg =
            'SQL blocked by Skip Data Access policy: query could not be parsed to verify excluded entities and fields.';
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }

    const identifierAliases = parser.IdentifierAliases;
    const lowerAliases =
        identifierAliases && identifierAliases.size > 0
            ? new Map(
                  Array.from(identifierAliases.entries()).map(([alias, original]) => [
                      alias.toLowerCase(),
                      unbracketIdentifierAlias(original),
                  ]),
              )
            : null;

    const violations = new Set<string>();
    const statements: readonly SQLAst[] = Array.isArray(ast) ? ast : [ast];
    const isTSQL = dialect.ParserDialect.toLowerCase() === 'transactsql';

    for (const stmt of statements) {
        if (stmt.type !== 'select') {
            violations.add(`Only SELECT statements are allowed under Skip Data Access policy (found "${stmt.type}").`);
            continue;
        }
        const stmtRecord = lowerAliases
            ? restoreIdentifierAliasesInRecord(asNodeRecord(stmt), lowerAliases)
            : asNodeRecord(stmt);
        walkStatementNode(stmtRecord, index, isTSQL, new Set(), new Map(), violations);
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
 * - Fails closed when `EntityName` is missing or not found in `index`.
 * - Rejects excluded entities.
 * - Rejects explicit `Fields` containing excluded fields.
 * - Validates `ExtraFilter`, `OrderBy`, `OverrideExcludeFilter`, and `Aggregates` using the
 *   allow-list SQL AST walker (even when the target entity itself has zero excluded fields,
 *   catching subqueries against excluded entities or fields).
 * - Blocks `UserSearchString` when the target entity has searchable excluded fields.
 * - When `Fields` is omitted on an entity with excluded fields, returns `ConstrainedFields`
 *   containing only the included fields.
 */
export function ValidateRunViewAgainstCatalogRules(
    input: RunViewGuardInput,
    index: CatalogExclusionIndex,
    dialect: SQLParserDialect = PlatformToParserDialect('sqlserver'),
): RunViewGuardResult {
    if (!index.HasAnyExclusions) {
        return { Allowed: true };
    }

    const entityName = (input.EntityName ?? '').trim();
    if (!entityName) {
        return {
            Allowed: false,
            ErrorMessage: 'RunView blocked by Skip Data Access policy: target entity could not be resolved.',
        };
    }

    const entity = index.ByEntityName.get(entityName.toLowerCase());
    if (!entity) {
        return {
            Allowed: false,
            ErrorMessage: `Entity "${entityName}" is not in the allowed Skip Data Access catalog.`,
        };
    }

    if (!entity.Included) {
        return {
            Allowed: false,
            ErrorMessage: `Entity "${entity.EntityName}" is excluded from Skip Data Access.`,
        };
    }

    // 1. Check explicit Fields list
    if (Array.isArray(input.Fields) && input.Fields.length > 0 && entity.ExcludedFields.size > 0) {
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

    // 2. Check UserSearchString when excluded fields can be matched by search
    if (input.UserSearchString && input.UserSearchString.trim() && entity.SearchableExcludedFields.length > 0) {
        return {
            Allowed: false,
            ErrorMessage: `UserSearchString is not permitted on "${entity.EntityName}" while searchable fields are excluded from Skip Data Access.`,
        };
    }

    // 3. Validate ExtraFilter, OverrideExcludeFilter, OrderBy, and Aggregates via the SQL AST walker
    const fromTarget = formatEntityFromReference(entity, dialect);
    if (!fromTarget) {
        return {
            Allowed: false,
            ErrorMessage: `Entity "${entity.EntityName}" has no resolvable view or table for Skip Data Access clause verification.`,
        };
    }

    for (const [clauseName, clauseText] of [
        ['ExtraFilter', input.ExtraFilter],
        ['OverrideExcludeFilter', input.OverrideExcludeFilter],
    ] as const) {
        if (!clauseText || !clauseText.trim()) continue;
        const wrapped = `SELECT 1 FROM ${fromTarget} WHERE (${clauseText})`;
        const check = ValidateSQLAgainstCatalogRules(wrapped, dialect, index);
        if (!check.Allowed) {
            return {
                Allowed: false,
                ErrorMessage: `${clauseName} blocked by Skip Data Access policy: ${check.Violations.join(' ')}`,
            };
        }
    }

    if (input.OrderBy && input.OrderBy.trim()) {
        const wrapped = `SELECT 1 FROM ${fromTarget} ORDER BY ${input.OrderBy}`;
        const check = ValidateSQLAgainstCatalogRules(wrapped, dialect, index);
        if (!check.Allowed) {
            return {
                Allowed: false,
                ErrorMessage: `OrderBy blocked by Skip Data Access policy: ${check.Violations.join(' ')}`,
            };
        }
    }

    if (Array.isArray(input.Aggregates) && input.Aggregates.length > 0) {
        for (const agg of input.Aggregates) {
            const expr = (agg?.expression ?? '').trim();
            if (!expr) continue;
            const wrapped = `SELECT (${expr}) AS __skip_agg FROM ${fromTarget}`;
            const check = ValidateSQLAgainstCatalogRules(wrapped, dialect, index);
            if (!check.Allowed) {
                return {
                    Allowed: false,
                    ErrorMessage: `Aggregate "${expr}" blocked by Skip Data Access policy: ${check.Violations.join(' ')}`,
                };
            }
        }
    }

    // 4. Caller sent no field list on an entity with excluded fields: constrain to included fields only
    if (entity.ExcludedFields.size > 0 && (!Array.isArray(input.Fields) || input.Fields.length === 0)) {
        return {
            Allowed: true,
            ConstrainedFields: [...entity.IncludedFields],
        };
    }

    return { Allowed: true };
}

function formatEntityFromReference(entity: EntityCatalogAccessInfo, dialect: SQLParserDialect): string | null {
    const obj = (entity.BaseView || entity.BaseTable).trim();
    if (!obj) return null;
    const schema = entity.SchemaName.trim();
    return schema ? `${dialect.QuoteIdentifier(schema)}.${dialect.QuoteIdentifier(obj)}` : dialect.QuoteIdentifier(obj);
}

// ════════════════════════════════════════════════════════════════════════════
// AST Walker (Allow-List)
// ════════════════════════════════════════════════════════════════════════════

type AstRecord = Record<string, unknown>;

function isRecord(val: unknown): val is AstRecord {
    return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asNodeRecord(ast: SQLAst): AstRecord {
    return Object.fromEntries(Object.entries(ast));
}

function unbracketIdentifierAlias(original: string): string {
    const trimmed = original.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        return trimmed.slice(1, -1).replace(/\]\]/g, ']');
    }
    return trimmed.replace(/^["`]|["`]$/g, '');
}

function restoreIdentifierAliases(value: unknown, lowerAliases: ReadonlyMap<string, string>): unknown {
    if (typeof value === 'string') {
        const mapped = lowerAliases.get(value.toLowerCase());
        return mapped !== undefined ? mapped : value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => restoreIdentifierAliases(item, lowerAliases));
    }
    if (isRecord(value)) {
        return restoreIdentifierAliasesInRecord(value, lowerAliases);
    }
    return value;
}

function restoreIdentifierAliasesInRecord(record: AstRecord, lowerAliases: ReadonlyMap<string, string>): AstRecord {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
        out[k] = restoreIdentifierAliases(v, lowerAliases);
    }
    return out;
}

function normalizeIdent(raw: unknown): string {
    if (typeof raw === 'string') {
        return raw.replace(/^[\["`]|[\]"`]$/g, '').trim();
    }
    if (isRecord(raw)) {
        if (typeof raw['value'] === 'string') return normalizeIdent(raw['value']);
        if (raw['expr'] !== undefined) return normalizeIdent(raw['expr']);
        if (raw['column'] !== undefined) return normalizeIdent(raw['column']);
    }
    return '';
}

function resolveTableToEntities(
    schema: string,
    table: string,
    index: CatalogExclusionIndex,
): readonly EntityCatalogAccessInfo[] {
    const tLower = table.toLowerCase();
    if (!tLower) return [];

    const sLower = schema.toLowerCase();
    if (sLower) {
        const exact = index.BySchemaObject.get(`${sLower}.${tLower}`);
        return exact ? [exact] : [];
    }

    return index.ByUnqualifiedObject.get(tLower) ?? [];
}

function addEntitiesToScope(
    scope: Map<string, readonly EntityCatalogAccessInfo[]>,
    key: string,
    entities: readonly EntityCatalogAccessInfo[],
): void {
    const existing = scope.get(key);
    if (!existing) {
        scope.set(key, entities);
        return;
    }
    const merged = [...existing];
    for (const e of entities) {
        if (!merged.some((m) => m.EntityID === e.EntityID)) {
            merged.push(e);
        }
    }
    scope.set(key, merged);
}

function walkStatementNode(
    node: AstRecord | null | undefined,
    index: CatalogExclusionIndex,
    isTSQL: boolean,
    outerCtes: ReadonlySet<string>,
    outerScope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    if (!node || !isRecord(node)) return;

    if (typeof node['type'] === 'string' && node['type'] !== 'select') {
        violations.add(`Only SELECT statements are allowed under Skip Data Access policy (found "${node['type']}").`);
        return;
    }

    // 1. Collect CTEs defined on this statement and walk each CTE body
    const ctes = new Set(outerCtes);
    if (Array.isArray(node['with'])) {
        for (const cte of node['with']) {
            if (!isRecord(cte)) continue;
            const cteName = normalizeIdent(cte['name']).toLowerCase();
            const rawStmt = cte['stmt'];
            const cteStmt = isRecord(rawStmt) && isRecord(rawStmt['ast']) ? rawStmt['ast'] : rawStmt;
            if (isRecord(cteStmt)) {
                walkStatementNode(cteStmt, index, isTSQL, ctes, outerScope, violations);
            }
            if (cteName) ctes.add(cteName);
        }
    }

    // 2. Build local FROM / JOIN scope using allow-list rules
    const localScope = new Map<string, readonly EntityCatalogAccessInfo[]>();
    const fromEntries = Array.isArray(node['from']) ? node['from'] : [];

    for (const entry of fromEntries) {
        if (!isRecord(entry)) continue;

        // Derived table, VALUES source, or table-valued function in FROM / CROSS APPLY / LATERAL
        if (isRecord(entry['expr'])) {
            const exprObj = entry['expr'];
            const exprType = typeof exprObj['type'] === 'string' ? exprObj['type'] : '';
            const mergedSoFar = mergeScopes(outerScope, localScope);

            if (isRecord(exprObj['ast'])) {
                walkStatementNode(exprObj['ast'], index, isTSQL, ctes, mergedSoFar, violations);
            } else if (exprType === 'select') {
                walkStatementNode(exprObj, index, isTSQL, ctes, mergedSoFar, violations);
            } else if (exprType === 'values') {
                walkExpressionNode(exprObj, index, isTSQL, ctes, mergedSoFar, violations);
            } else if (exprType === 'function' || exprType === 'tablefunc') {
                const fnName = extractFunctionName(exprObj) || 'table-valued function';
                violations.add(`Table-valued function "${fnName}" in FROM is not permitted under Skip Data Access policy.`);
                walkExpressionNode(exprObj, index, isTSQL, ctes, mergedSoFar, violations);
            } else {
                violations.add('Unrecognized FROM expression is not permitted under Skip Data Access policy.');
                walkExpressionNode(exprObj, index, isTSQL, ctes, mergedSoFar, violations);
            }
            continue;
        }

        const tableName = normalizeIdent(entry['table']);
        const dbPart = normalizeIdent(entry['db']);
        const schemaPart = normalizeIdent(entry['schema']);
        const explicitAlias = normalizeIdent(entry['as']);

        if (!tableName) {
            violations.add('Unrecognized FROM source is not permitted under Skip Data Access policy.');
            continue;
        }

        // Three-part names (database.schema.object) are always disallowed
        if (dbPart && schemaPart) {
            violations.add(`Cross-database reference "${dbPart}.${schemaPart}.${tableName}" is not permitted under Skip Data Access policy.`);
            continue;
        }

        const schemaName = schemaPart || dbPart;

        // Unqualified CTE reference
        if (!schemaName && ctes.has(tableName.toLowerCase())) {
            continue;
        }

        const matched = resolveTableToEntities(schemaName, tableName, index);
        if (matched.length === 0) {
            const display = schemaName ? `${schemaName}.${tableName}` : tableName;
            violations.add(`Source "${display}" is not in the allowed Skip Data Access catalog.`);
            continue;
        }

        // Bind ONLY the active scope name: the explicit alias when aliased, or bare table name when unaliased.
        // Merging instead of overwriting prevents a later JOIN from shadowing an earlier alias binding.
        const scopeKey = (explicitAlias || tableName).toLowerCase();
        addEntitiesToScope(localScope, scopeKey, matched);

        for (const entity of matched) {
            if (!entity.Included) {
                violations.add(
                    `Entity "${entity.EntityName}" (${entity.SchemaName ? `${entity.SchemaName}.` : ''}${tableName}) is excluded from Skip Data Access.`,
                );
            }
        }
    }

    const effectiveScope = mergeScopes(outerScope, localScope);

    // 3. Walk PIVOT / UNPIVOT operators and JOIN ON conditions on FROM entries
    for (const entry of fromEntries) {
        if (!isRecord(entry)) continue;
        if (entry['operator']) {
            walkExpressionNode(entry['operator'], index, isTSQL, ctes, effectiveScope, violations);
        }
        if (entry['on']) {
            walkExpressionNode(entry['on'], index, isTSQL, ctes, effectiveScope, violations);
        }
    }

    // 4. Walk DISTINCT / DISTINCT ON expressions
    if (node['distinct']) {
        walkExpressionNode(node['distinct'], index, isTSQL, ctes, effectiveScope, violations);
    }

    // 5. Check SELECT columns (including SELECT * and SELECT alias.*)
    if (node['columns'] === '*') {
        checkWildcard(null, localScope, effectiveScope, violations);
    } else if (Array.isArray(node['columns'])) {
        for (const col of node['columns']) {
            if (!isRecord(col)) continue;
            const expr = col['expr'];
            if (isRecord(expr) && expr['type'] === 'column_ref' && normalizeIdent(expr['column']) === '*') {
                const qualifier = normalizeIdent(expr['table']) || null;
                checkWildcard(qualifier, localScope, effectiveScope, violations);
            } else {
                walkExpressionNode(expr, index, isTSQL, ctes, effectiveScope, violations);
            }
        }
    }

    // 6. Walk WHERE, GROUP BY, HAVING, ORDER BY
    walkExpressionNode(node['where'], index, isTSQL, ctes, effectiveScope, violations);
    walkExpressionNode(node['groupby'], index, isTSQL, ctes, effectiveScope, violations);
    walkExpressionNode(node['having'], index, isTSQL, ctes, effectiveScope, violations);
    walkExpressionNode(node['orderby'], index, isTSQL, ctes, effectiveScope, violations);

    // 7. Walk UNION / INTERSECT / EXCEPT chains (`_next`)
    if (isRecord(node['_next'])) {
        walkStatementNode(node['_next'], index, isTSQL, ctes, outerScope, violations);
    }
}

function extractFunctionName(fnNode: AstRecord): string {
    const rawName = fnNode['name'];
    if (typeof rawName === 'string') return rawName;
    if (isRecord(rawName) && Array.isArray(rawName['name'])) {
        return rawName['name'].map((p) => normalizeIdent(p)).filter(Boolean).join('.');
    }
    return normalizeIdent(rawName);
}

function checkWildcard(
    qualifier: string | null,
    localScope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    effectiveScope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    const targets: EntityCatalogAccessInfo[] = [];
    if (qualifier) {
        const list = effectiveScope.get(qualifier.toLowerCase()) ?? [];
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

function checkIdentifierInScope(
    identLower: string,
    qualifier: string,
    scope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    if (qualifier) {
        const entities = scope.get(qualifier.toLowerCase()) ?? [];
        for (const entity of entities) {
            const canonical = entity.ExcludedFields.get(identLower);
            if (canonical) {
                violations.add(`Field "${entity.EntityName}.${canonical}" is excluded from Skip Data Access.`);
            }
        }
        return;
    }

    // Whole-row reference (e.g. PG `SELECT e`, `row_to_json(e)`, `e::text`, `SELECT "vwEmployees"`)
    const wholeRowEntities = scope.get(identLower);
    if (wholeRowEntities) {
        for (const entity of wholeRowEntities) {
            if (entity.ExcludedFields.size > 0) {
                const names = [...entity.ExcludedFields.values()].sort().join(', ');
                violations.add(
                    `Whole-row reference "${identLower}" on "${entity.EntityName}" would expose excluded field(s): ${names}.`,
                );
            }
        }
    }

    // Unqualified column reference against all entities in scope
    const seen = new Set<string>();
    for (const list of scope.values()) {
        for (const entity of list) {
            if (seen.has(entity.EntityID)) continue;
            seen.add(entity.EntityID);
            const canonical = entity.ExcludedFields.get(identLower);
            if (canonical) {
                violations.add(`Field "${entity.EntityName}.${canonical}" is excluded from Skip Data Access.`);
            }
        }
    }
}

function walkExpressionNode(
    node: unknown,
    index: CatalogExclusionIndex,
    isTSQL: boolean,
    ctes: ReadonlySet<string>,
    scope: ReadonlyMap<string, readonly EntityCatalogAccessInfo[]>,
    violations: Set<string>,
): void {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
        for (const item of node) {
            walkExpressionNode(item, index, isTSQL, ctes, scope, violations);
        }
        return;
    }

    const obj = node as AstRecord;

    // Nested SELECT subquery (in WHERE IN (...), EXISTS (...), scalar SELECT (...), ARRAY(...), etc.)
    if (obj['type'] === 'select') {
        walkStatementNode(obj, index, isTSQL, ctes, scope, violations);
        return;
    }
    if (isRecord(obj['ast'])) {
        walkStatementNode(obj['ast'], index, isTSQL, ctes, scope, violations);
        return;
    }

    // COUNT(*) does not read column values from its argument, but OVER (...) and FILTER (...) still must be walked
    if (obj['type'] === 'aggr_func') {
        const fnName = normalizeIdent(obj['name']).toLowerCase();
        const args = isRecord(obj['args']) ? obj['args'] : undefined;
        const innerExpr = args && isRecord(args['expr']) ? args['expr'] : undefined;
        if (fnName === 'count' && (innerExpr?.['type'] === 'star' || innerExpr?.['value'] === '*')) {
            walkExpressionNode(obj['over'], index, isTSQL, ctes, scope, violations);
            walkExpressionNode(obj['filter'], index, isTSQL, ctes, scope, violations);
            return;
        }
    }

    // On SQL Server (QUOTED_IDENTIFIER ON by default in tedious), double-quoted strings are identifiers
    if (isTSQL && obj['type'] === 'double_quote_string' && typeof obj['value'] === 'string') {
        const identLower = obj['value'].trim().toLowerCase();
        if (identLower) {
            checkIdentifierInScope(identLower, '', scope, violations);
        }
        return;
    }

    // Column reference (including wildcard inside expression & whole-row alias references)
    if (obj['type'] === 'column_ref') {
        const colName = normalizeIdent(obj['column']);
        if (!colName) return;
        const qualifier = normalizeIdent(obj['table']);
        if (colName === '*') {
            checkWildcard(qualifier || null, scope, scope, violations);
            return;
        }
        checkIdentifierInScope(colName.toLowerCase(), qualifier, scope, violations);
        return;
    }

    // Recurse into all child properties
    for (const value of Object.values(obj)) {
        if (value && typeof value === 'object') {
            walkExpressionNode(value, index, isTSQL, ctes, scope, violations);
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

// ════════════════════════════════════════════════════════════════════════════
// Runtime entry-point helpers (render first, then allow-list validate, fail closed)
// ════════════════════════════════════════════════════════════════════════════

function toCoreDependencies(deps?: readonly InlineSQLDependency[]): QueryDependencySpec[] | undefined {
    if (!deps || deps.length === 0) return undefined;
    return deps.map((d) => ({
        Name: d.Name,
        CategoryPath: d.CategoryPath ?? '',
        SQL: d.SQL,
        UsesTemplate: d.UsesTemplate,
        Parameters: d.Parameters,
        Dependencies: toCoreDependencies(d.Dependencies),
    }));
}

/**
 * Validates transient or composed SQL against the client's Skip Data Access exclusion rules.
 * Renders composition tokens and Nunjucks templates through MJ's `RenderPipeline` first so
 * the exact SQL MJ will execute is validated by the allow-list AST walker.
 * Fails closed if rules cannot be loaded, rendering fails, or SQL cannot be parsed while exclusions exist.
 */
export async function CheckSQLAgainstSkipCatalogRules(
    input: SQLCatalogCheckInput,
    platform: DatabasePlatform | string | undefined,
    contextUser?: UserInfo,
): Promise<SQLCatalogValidationResult> {
    try {
        const index = await loadExclusionIndex();
        if (!index.HasAnyExclusions) {
            return { Allowed: true, Violations: [] };
        }

        const rawSQL = (input.SQL ?? '').trim();
        if (!rawSQL) {
            return { Allowed: true, Violations: [] };
        }

        const hasComposition = RenderPipeline.HasCompositionTokens(rawSQL);
        if (hasComposition && !contextUser) {
            const msg = 'Query blocked by Skip Data Access policy: composed queries require a user context to resolve dependencies.';
            return { Allowed: false, Violations: [msg], ErrorMessage: msg };
        }
        if (hasComposition && contextUser) {
            await QueryEngine.Instance.Config(false, contextUser);
        }

        const normalizedPlatform = normalizePlatform(platform);
        const rendered = RenderPipeline.Run(rawSQL, {
            Platform: normalizedPlatform,
            ContextUser: contextUser,
            Parameters: input.Parameters,
            UsesTemplate: input.UsesTemplate,
            Dependencies: toCoreDependencies(input.Dependencies),
            OriginalSQL: rawSQL,
            RequireReadStatement: input.RequireReadStatement ?? true,
        });

        return ValidateSQLAgainstCatalogRules(
            rendered.Trace.AfterTemplates,
            PlatformToParserDialect(normalizedPlatform),
            index,
        );
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `Query blocked by Skip Data Access policy (fail closed): ${detail}`;
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }
}

function findSavedQuery(lookup: SavedQueryCatalogLookup): MJQueryEntityExtended | undefined {
    const queries = QueryEngine.Instance.Queries ?? [];
    if (lookup.QueryID) {
        const targetID = lookup.QueryID.trim().toLowerCase();
        return queries.find((q) => q.ID.trim().toLowerCase() === targetID);
    }
    if (!lookup.QueryName) {
        return undefined;
    }

    const targetName = lookup.QueryName.trim().toLowerCase();
    const targetCategoryID = (lookup.CategoryID ?? '').trim().toLowerCase();
    const targetPath = (lookup.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

    return queries.find((q) => {
        if (q.Name.trim().toLowerCase() !== targetName) return false;
        if (targetCategoryID && (q.CategoryID ?? '').trim().toLowerCase() !== targetCategoryID) return false;
        if (targetPath && (q.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase() !== targetPath) return false;
        return true;
    });
}

/**
 * Validates a saved query (looked up by ID or Name + CategoryID/CategoryPath) before Skip executes it.
 * Force-refreshes `QueryEngine` once on a cache miss and fails closed if the query is not found or
 * cannot be rendered and validated.
 */
export async function CheckSavedQueryAgainstSkipCatalogRules(
    lookup: SavedQueryCatalogLookup,
    platform: DatabasePlatform | string | undefined,
    contextUser: UserInfo,
): Promise<SQLCatalogValidationResult> {
    try {
        const index = await loadExclusionIndex();
        if (!index.HasAnyExclusions) {
            return { Allowed: true, Violations: [] };
        }

        await QueryEngine.Instance.Config(false, contextUser);
        let query = findSavedQuery(lookup);
        if (!query) {
            // Mirror MJ's QueryResolver.findQuery: force-refresh once on a miss so newly created queries are seen
            await QueryEngine.Instance.Config(true, contextUser);
            query = findSavedQuery(lookup);
        }

        if (!query) {
            const label = lookup.QueryID || lookup.QueryName || '(unspecified)';
            const msg = `Saved query "${label}" blocked by Skip Data Access policy: query could not be resolved for verification.`;
            return { Allowed: false, Violations: [msg], ErrorMessage: msg };
        }

        const normalizedPlatform = normalizePlatform(platform);
        const querySQL = (
            typeof query.GetPlatformSQL === 'function'
                ? query.GetPlatformSQL(normalizedPlatform)
                : query.SQL
        ) ?? '';

        if (!querySQL.trim()) {
            const label = lookup.QueryID || lookup.QueryName || '(unspecified)';
            const msg = `Saved query "${label}" blocked by Skip Data Access policy: query has no SQL to verify.`;
            return { Allowed: false, Violations: [msg], ErrorMessage: msg };
        }

        const rendered = RenderPipeline.Run(querySQL, {
            Platform: normalizedPlatform,
            ContextUser: contextUser,
            Parameters: lookup.Parameters,
            UsesTemplate: query.UsesTemplate ?? false,
            QueryInfo: {
                SQL: querySQL,
                UsesTemplate: query.UsesTemplate ?? false,
                Parameters: query.QueryParameters ?? [],
            },
            OriginalSQL: querySQL,
            RequireReadStatement: false,
        });

        return ValidateSQLAgainstCatalogRules(
            rendered.Trace.AfterTemplates,
            PlatformToParserDialect(normalizedPlatform),
            index,
        );
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `Saved query blocked by Skip Data Access policy (fail closed): ${detail}`;
        return { Allowed: false, Violations: [msg], ErrorMessage: msg };
    }
}

/**
 * Provider-level `PreRunView` enforcement invoked by `SkipMiddleware.PreRunView`.
 * Covers every RunView path (`RunViewByID`, `RunViewByName`, `RunDynamicView`, `RunViews`,
 * `RunViewsWithCacheCheck`, and typed per-entity `Run<Entity>View*` resolvers) after MJ
 * resolves the target `EntityName`.
 */
export async function EnforceSkipRunViewCatalogRules(
    params: RunViewParams,
    contextUser: UserInfo | undefined,
    platform?: DatabasePlatform | string,
): Promise<RunViewParams> {
    if (!contextUser || !IsSkipServiceUser(contextUser) || IsInternalSkipConfigRead()) {
        return params;
    }

    let index: CatalogExclusionIndex;
    try {
        index = await loadExclusionIndex();
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(`RunView blocked: unable to load Skip Data Access exclusion rules (fail closed): ${detail}`);
    }

    if (!index.HasAnyExclusions) {
        return params;
    }

    const resolvedPlatform = platform ?? getProviderPlatform();
    const dialect = PlatformToParserDialect(resolvedPlatform);

    let effectiveEntityName = params.EntityName;
    const hasSavedViewRef = Boolean(params.ViewEntity || params.ViewID?.trim() || params.ViewName?.trim());
    if (hasSavedViewRef) {
        let viewEntity: MJUserViewEntityExtended | null = null;
        try {
            viewEntity = await resolveSavedViewEntity(params, contextUser);
        } catch (err: unknown) {
            const detail = err instanceof Error ? err.message : String(err);
            throw new Error(`RunView blocked: unable to resolve saved view for Skip Data Access verification (fail closed): ${detail}`);
        }
        if (!viewEntity || !viewEntity.EntityID) {
            throw new Error('RunView blocked by Skip Data Access policy: saved view could not be resolved.');
        }
        const resolvedEntity = index.ByEntityID.get(viewEntity.EntityID.trim().toLowerCase());
        if (!resolvedEntity) {
            throw new Error(`RunView blocked: saved view entity "${viewEntity.EntityID}" is not in the allowed Skip Data Access catalog.`);
        }
        effectiveEntityName = resolvedEntity.EntityName;

        // Validate the saved view's stored WHERE / SmartFilter / ORDER BY clauses against the authoritative entity
        const viewClauseCheck = ValidateRunViewAgainstCatalogRules(
            {
                EntityName: resolvedEntity.EntityName,
                ExtraFilter: viewEntity.WhereClause,
                OverrideExcludeFilter: viewEntity.SmartFilterWhereClause,
                OrderBy: typeof viewEntity.OrderByClause === 'string' ? viewEntity.OrderByClause : undefined,
            },
            index,
            dialect,
        );
        if (!viewClauseCheck.Allowed) {
            throw new Error(viewClauseCheck.ErrorMessage || 'Saved view blocked by Skip Data Access exclusion rules.');
        }
    }

    const res = ValidateRunViewAgainstCatalogRules(
        {
            EntityName: effectiveEntityName,
            ViewName: params.ViewName,
            ViewID: params.ViewID,
            ExtraFilter: typeof params.ExtraFilter === 'string' ? params.ExtraFilter : undefined,
            OrderBy: typeof params.OrderBy === 'string' ? params.OrderBy : undefined,
            OverrideExcludeFilter: params.OverrideExcludeFilter,
            UserSearchString: params.UserSearchString,
            Fields: params.Fields,
            Aggregates: params.Aggregates,
        },
        index,
        dialect,
    );

    if (!res.Allowed) {
        throw new Error(res.ErrorMessage || 'RunView blocked by Skip Data Access exclusion rules.');
    }

    if (res.ConstrainedFields) {
        return { ...params, Fields: res.ConstrainedFields };
    }
    return params;
}

async function resolveSavedViewEntity(
    params: RunViewParams,
    contextUser: UserInfo,
): Promise<MJUserViewEntityExtended | null> {
    if (params.ViewEntity) {
        return params.ViewEntity as MJUserViewEntityExtended;
    }
    return RunAsInternalSkipConfigRead(async () => {
        if (params.ViewID?.trim()) {
            return (await ViewInfo.GetViewEntity(params.ViewID, contextUser)) ?? null;
        }
        if (params.ViewName?.trim()) {
            return (await ViewInfo.GetViewEntityByName(params.ViewName, contextUser)) ?? null;
        }
        return null;
    });
}

function getProviderPlatform(): DatabasePlatform {
    const provider = Metadata.Provider as { PlatformKey?: DatabasePlatform } | undefined;
    return normalizePlatform(provider?.PlatformKey);
}

// ════════════════════════════════════════════════════════════════════════════
// GraphQL Schema Transformer (deny-by-default for Skip Service Account)
// ════════════════════════════════════════════════════════════════════════════

function buildBlockedRunQueryResult(
    errorMessage: string | undefined,
    queryID = '',
    queryName = '',
): Record<string, unknown> {
    return {
        QueryID: queryID,
        QueryName: queryName,
        Success: false,
        Results: '[]',
        RowCount: 0,
        TotalRowCount: 0,
        ExecutionTime: 0,
        ErrorMessage: errorMessage ?? 'Query blocked by Skip Data Access exclusion rules.',
    };
}

function extractSavedQueryLookup(raw: AstRecord): SavedQueryCatalogLookup {
    const rawParams = raw['Parameters'];
    const parameters = isRecord(rawParams) ? (rawParams as Record<string, string>) : undefined;
    return {
        QueryID: typeof raw['QueryID'] === 'string' ? raw['QueryID'] : undefined,
        QueryName: typeof raw['QueryName'] === 'string' ? raw['QueryName'] : undefined,
        CategoryID: typeof raw['CategoryID'] === 'string' ? raw['CategoryID'] : undefined,
        CategoryPath: typeof raw['CategoryPath'] === 'string' ? raw['CategoryPath'] : undefined,
        Parameters: parameters,
    };
}

/**
 * Returns a GraphQL schema transformer (registered via `SkipMiddleware.GetSchemaTransformers()`)
 * that enforces Skip Data Access exclusions ONLY when the caller is the Skip Service Account:
 * - Guards `TestQuerySQL`, `ExecuteAdhocQuery`, `GetQueryData`, `GetQueryDataByName`,
 *   `RunQueries`, and `RunQueriesWithCacheCheck` (unwrapping `{ params }` items).
 * - Permits allow-listed RunView fields (enforced by `SkipMiddleware.PreRunView`) and
 *   Skip callback utility fields.
 * - Denies all other Query fields (including generated per-entity `<Entity>(ID)` / `All<Entity>`
 *   and typed per-entity `Run<Entity>View*` resolvers) while exclusions are active.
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
                        const rawInput = isRecord(args) && isRecord(args['input']) ? args['input'] : undefined;
                        const sql = typeof rawInput?.['SQL'] === 'string' ? rawInput['SQL'] : '';
                        if (sql) {
                            const check = await CheckSQLAgainstSkipCatalogRules(
                                {
                                    SQL: sql,
                                    Parameters: isRecord(rawInput?.['Parameters'])
                                        ? (rawInput['Parameters'] as Record<string, string>)
                                        : undefined,
                                    UsesTemplate: typeof rawInput?.['UsesTemplate'] === 'boolean' ? rawInput['UsesTemplate'] : undefined,
                                    Dependencies: Array.isArray(rawInput?.['Dependencies'])
                                        ? (rawInput['Dependencies'] as InlineSQLDependency[])
                                        : undefined,
                                    RequireReadStatement: true,
                                },
                                getContextPlatform(context),
                                user,
                            );
                            if (!check.Allowed) {
                                return fieldName === 'ExecuteAdhocQuery'
                                    ? buildBlockedRunQueryResult(check.ErrorMessage)
                                    : {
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
                        const a = isRecord(args) ? args : {};
                        if (fieldName === 'GetQueryData' || fieldName === 'GetQueryDataByName') {
                            const lookup = extractSavedQueryLookup(a);
                            const check = await CheckSavedQueryAgainstSkipCatalogRules(lookup, platform, user);
                            if (!check.Allowed) {
                                return buildBlockedRunQueryResult(
                                    check.ErrorMessage,
                                    lookup.QueryID ?? '',
                                    lookup.QueryName ?? '',
                                );
                            }
                        } else if (Array.isArray(a['input'])) {
                            for (const rawItem of a['input']) {
                                if (!isRecord(rawItem)) {
                                    throw new Error('Saved query batch item blocked by Skip Data Access policy: invalid input shape.');
                                }
                                const itemPayload =
                                    fieldName === 'RunQueriesWithCacheCheck'
                                        ? isRecord(rawItem['params'])
                                            ? rawItem['params']
                                            : null
                                        : rawItem;
                                if (!itemPayload) {
                                    throw new Error('RunQueriesWithCacheCheck item blocked by Skip Data Access policy: missing params.');
                                }
                                const check = await CheckSavedQueryAgainstSkipCatalogRules(
                                    extractSavedQueryLookup(itemPayload),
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
            } else if (SKIP_GUARDED_RUN_VIEW_FIELDS.has(fieldName) || SKIP_ALLOWED_OTHER_QUERY_FIELDS.has(fieldName)) {
                // Allow-listed: RunView fields are enforced at the provider seam by SkipMiddleware.PreRunView;
                // Skip utility fields enforce rules internally or read metadata only.
                continue;
            } else {
                // Deny-by-default for any other Query field (generated per-entity `<Entity>(ID)`, `All<Entity>`, etc.)
                fieldDef.resolve = async (source, args, context, info) => {
                    const user = getContextUser(context);
                    if (user && IsSkipServiceUser(user)) {
                        let index: CatalogExclusionIndex;
                        try {
                            index = await loadExclusionIndex();
                        } catch (err: unknown) {
                            const detail = err instanceof Error ? err.message : String(err);
                            throw new Error(
                                `Query "${fieldName}" blocked: unable to load Skip Data Access exclusion rules (fail closed): ${detail}`,
                            );
                        }
                        if (index.HasAnyExclusions) {
                            throw new Error(
                                `Query field "${fieldName}" is not permitted for the Skip Service Account while Skip Data Access exclusions are active.`,
                            );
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
    const payload = context?.['userPayload'];
    if (!isRecord(payload)) return undefined;
    return payload['userRecord'] as UserInfo | undefined;
}

function getContextPlatform(context: Record<string, unknown> | undefined): DatabasePlatform | undefined {
    const providers = context?.['providers'];
    if (!Array.isArray(providers) || providers.length === 0) return undefined;
    const first = providers[0];
    if (!isRecord(first) || !isRecord(first['provider'])) return undefined;
    const key = first['provider']['PlatformKey'];
    return key === 'postgresql' || key === 'sqlserver' ? key : undefined;
}
