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
 *     (run inside `RunAsSkipRunViewRequest`; enforced at the provider boundary by `SkipMiddleware.PreRunView`
 *     and `SkipMiddleware.PostRunView`)
 *   - Allow-listed Skip/MJ callback utility fields: `TestAndProfileQuerySQL`, `TestQuerySQLBatch`,
 *     `ProfileEntityFields`, `GetSkipCatalogItems`, `GetSkipQueryCategoryTree`, `GetSkipArtifactContent`,
 *     `CheckEntityPermissionsSystemUser`, `CurrentUser`
 *   - All other Query fields on the schema are refused for the Skip Service Account while
 *     exclusions are active.
 * - `SkipMiddleware.PreRunView` / `PostRunView`: enforce catalog rules on the RunView requests the Skip
 *   Service Account sends through those fields, and only there. Reads MJ makes as the Skip user inside
 *   other resolvers (a query save's category lookup, an attachment's conversation check) are MJ's own
 *   bookkeeping and are left alone. `MJ: Queries` is readable despite the default `__mj` exclusion, for
 *   Skip-Brain's save recovery (`SKIP_QUERY_METADATA_ENTITIES`).
 *
 * Normal MJ Explorer users running saved queries or views under their own MJ permissions
 * are unaffected.
 *
 * ## Fail-closed semantics
 * - If `LoadEntityCatalogRules()` throws, the query/view is rejected.
 * - SQL is rendered through MJ's `RenderPipeline` (composition + Nunjucks templates) first, then
 *   read with MJ's structural `SqlDocument` parser and checked against an allow-list of included MJ
 *   entities and fields: every table it reads, every column reference (bound to its source), and every
 *   whole-row read (`*`, `alias.*`, row functions).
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
    type RunViewResult,
    type UserInfo,
} from '@memberjunction/core';
import {
    QueryEngine,
    ViewInfo,
    type MJQueryEntityExtended,
    type MJUserViewEntityExtended,
} from '@memberjunction/core-entities';
import { RenderPipeline } from '@memberjunction/generic-database-provider';
import { GetDialect, type SQLDialect } from '@memberjunction/sql-dialect';
import {
    SqlDocument,
    type ColumnReference,
    type IdentifierNode,
    type QueryScope,
    type ReadOnlyCheck,
    type ScopeSource,
    type Span,
    type TableReference,
    type WholeRowConstruct,
    type WholeRowKind,
} from '@memberjunction/sql-parser';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import { SKIP_CALLBACK_SESSION_PREFIX } from '@askskip/types';
import {
    EvaluateEntityInclusion,
    EvaluateFieldInclusion,
    LoadEntityCatalogRules,
    type CatalogInclusionSource,
    type EntityCatalogRuleSet,
} from './entity-catalog-rules.js';
import {
    IsInternalSkipConfigRead,
    IsSkipRunViewRequest,
    RunAsInternalSkipConfigRead,
    RunAsSkipRunViewRequest,
} from './internal-skip-read-context.js';
import { GetSkipCallbackContext, IsUserTokenSkipCallback } from './skip-callback-context.js';
import { FindSkipServiceUser, SKIP_SERVICE_EMAIL } from './skip-service-user.js';

export interface EntityCatalogAccessInfo {
    readonly EntityID: string;
    readonly EntityName: string;
    readonly SchemaName: string;
    readonly BaseView: string;
    readonly BaseTable: string;
    readonly Included: boolean;
    /** Why the entity is included or excluded (an entity or schema rule, `entitiesToSend`, a default). */
    readonly InclusionSource: CatalogInclusionSource;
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

export interface SQLCatalogValidationOptions {
    /**
     * Lowercased entity IDs read as included even though the catalog excludes them: the query
     * metadata entities Skip reads back after its own saves (see {@link SKIP_QUERY_METADATA_ENTITIES}).
     */
    readonly AllowedEntityIDs?: ReadonlySet<string>;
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
    'GetSkipArtifactContent',
    'CheckEntityPermissionsSystemUser',
    'CurrentUser',
]);

/** Exact GraphQL `Query` root fields permitted on an `askskip-callback` user-token request (§3.3.4, §3.5). */
export const USER_CALLBACK_ALLOWED_QUERY_FIELDS: ReadonlySet<string> = new Set([
    'RunDynamicView',
    'RunViewByName',
    'RunViewByID',
    'RunViews',
    'RunViewsWithCacheCheck',
    'GetQueryData',
    'GetQueryDataByName',
    'RunQueries',
    'RunQueriesWithCacheCheck',
    'TestQuerySQL',
    'TestAndProfileQuerySQL',
    'TestQuerySQLBatch',
    'GetSkipArtifactContent',
]);

/** Exact GraphQL `Mutation` root fields permitted on an `askskip-callback` user-token request (`RemoteMJUtilities` search/AI helpers). */
export const USER_CALLBACK_ALLOWED_MUTATION_FIELDS: ReadonlySet<string> = new Set([
    'SearchKnowledge',
    'PreviewSearch',
    'ExecuteSimplePrompt',
    'EmbedText',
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
export function PlatformToParserDialect(platform: DatabasePlatform | string | undefined): SQLDialect {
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
            InclusionSource: entityDecision.Source,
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
// Allow-List SQL Validation (MJ SqlDocument)
// ════════════════════════════════════════════════════════════════════════════

const ALLOWED_RESULT: SQLCatalogValidationResult = { Allowed: true, Violations: [] };

const UNPARSEABLE_MESSAGE =
    'SQL blocked by Skip Data Access policy: query could not be parsed to verify excluded entities and fields.';

/** The reads `SqlDocument` found in one SQL text, present only when every analysis read the text completely. */
interface DocumentReads {
    readonly Tables: readonly TableReference[];
    readonly Columns: readonly ColumnReference[];
    readonly WholeRows: readonly WholeRowConstruct[];
    readonly ReadOnly: ReadOnlyCheck;
    readonly Scopes: readonly QueryScope[];
}

/**
 * Parses rendered `sql` with MJ's structural `SqlDocument` parser and enforces an allow-list over
 * every table or view it reads, every column reference (in every clause, bound to its source), and
 * every whole-row construct (`*`, `alias.*`, row functions, NATURAL JOIN). Bracketed, quoted and
 * composed (`[__cte_…]`) names are read as written, so there is no renamed-identifier fallback to
 * slip past. Fails closed when any part of the SQL cannot be read completely.
 */
export function ValidateSQLAgainstCatalogRules(
    sql: string,
    dialect: SQLDialect,
    index: CatalogExclusionIndex,
    options: SQLCatalogValidationOptions = {},
): SQLCatalogValidationResult {
    const trimmed = (sql ?? '').trim();
    if (!trimmed) {
        return ALLOWED_RESULT;
    }

    const reads = readDocument(SqlDocument.Parse(trimmed, dialect));
    if (!reads) {
        return { Allowed: false, Violations: [UNPARSEABLE_MESSAGE], ErrorMessage: UNPARSEABLE_MESSAGE };
    }

    const violations = new Set<string>();
    checkReadOnly(reads.ReadOnly, violations);
    checkTableReferences(reads.Tables, index, options, violations);
    if (index.HasAnyExclusions) {
        checkColumnReferences(reads, index, violations);
        checkWholeRowConstructs(reads, index, violations);
    }
    return toValidationResult(violations);
}

function readDocument(doc: SqlDocument): DocumentReads | null {
    const tables = doc.TableReferences();
    const columns = doc.ColumnReferences();
    const wholeRows = doc.WholeRowConstructs();
    const readOnly = doc.IsReadOnly();
    if (!tables.Complete || !columns.Complete || !wholeRows.Complete || !readOnly.Complete) {
        return null;
    }
    return {
        Tables: tables.Value,
        Columns: columns.Value,
        WholeRows: wholeRows.Value,
        ReadOnly: readOnly.Value,
        Scopes: doc.Scope().Scopes,
    };
}

function toValidationResult(violations: ReadonlySet<string>): SQLCatalogValidationResult {
    if (violations.size === 0) {
        return ALLOWED_RESULT;
    }
    const list = [...violations];
    return {
        Allowed: false,
        Violations: list,
        ErrorMessage: `Query blocked by Skip Data Access exclusion rules: ${list.join(' ')}`,
    };
}

function checkReadOnly(readOnly: ReadOnlyCheck, violations: Set<string>): void {
    if (!readOnly.IsReadOnly) {
        const reason = readOnly.Reason ? ` (${readOnly.Reason})` : '';
        violations.add(`Only read-only SELECT statements are allowed under Skip Data Access policy${reason}.`);
    }
}

function isEntityAllowed(entity: EntityCatalogAccessInfo, options: SQLCatalogValidationOptions): boolean {
    return entity.Included || (options.AllowedEntityIDs?.has(entity.EntityID.toLowerCase()) ?? false);
}

/** Every table, view, CTE and table function the SQL reads: CTEs pass, functions and unknown sources are refused. */
function checkTableReferences(
    tables: readonly TableReference[],
    index: CatalogExclusionIndex,
    options: SQLCatalogValidationOptions,
    violations: Set<string>,
): void {
    for (const ref of tables) {
        const display = ref.Name.Parts.map((p) => p.Value).join('.');
        if (ref.Kind === 'CTE') continue;
        if (ref.Kind === 'Function') {
            violations.add(`Table-valued function "${display}" in FROM is not permitted under Skip Data Access policy.`);
            continue;
        }
        if (ref.Name.Parts.length > 2) {
            violations.add(`Cross-database reference "${display}" is not permitted under Skip Data Access policy.`);
            continue;
        }
        if (!index.HasAnyExclusions) {
            continue;
        }
        const matched = entitiesForObjectName(ref.Name.Parts, index);
        if (matched.length === 0) {
            violations.add(`Source "${display}" is not in the allowed Skip Data Access catalog.`);
            continue;
        }
        for (const entity of matched) {
            if (!isEntityAllowed(entity, options)) {
                violations.add(`Entity "${entity.EntityName}" (${display}) is excluded from Skip Data Access.`);
            }
        }
    }
}

/** Every column reference, checked against the entity it reads (or, when that cannot be told, every entity it could read). */
function checkColumnReferences(reads: DocumentReads, index: CatalogExclusionIndex, violations: Set<string>): void {
    for (const ref of reads.Columns) {
        if (ref.RefersToOutputAlias) continue;
        const columnLower = ref.Column.Value.trim().toLowerCase();
        for (const entity of entitiesForColumn(ref, columnLower, reads, index)) {
            const canonical = entity.ExcludedFields.get(columnLower);
            if (canonical) {
                violations.add(`Field "${entity.EntityName}.${canonical}" is excluded from Skip Data Access.`);
            }
        }
    }
}

/**
 * The entities a column reference may read:
 * - bound through its qualifier: that source only;
 * - bound because its block has one source: that source, plus every enclosing block's tables when the
 *   source is not a known entity with that column (an unqualified name in a correlated subquery
 *   resolves to the outer query's table when the inner one has no such column);
 * - unbound: every table its block and the enclosing blocks read (all tables when the block is unknown).
 */
function entitiesForColumn(
    ref: ColumnReference,
    columnLower: string,
    reads: DocumentReads,
    index: CatalogExclusionIndex,
): readonly EntityCatalogAccessInfo[] {
    const binding = ref.Binding;
    if (binding?.Via === 'Qualifier') {
        return entitiesForScopeSource(binding.Source, index);
    }
    if (binding?.Via === 'OnlySource') {
        const bound = entitiesForScopeSource(binding.Source, index);
        if (bound.length > 0 && bound.every((e) => entityHasField(e, columnLower))) {
            return bound;
        }
        return [...bound, ...entitiesInScopeChain(binding.Scope.Parent, index)];
    }
    // Unbound (several sources, an unknown qualifier, or an expression outside any block such as a VALUES row)
    const candidates = ref.Scope ? entitiesInScopeChain(ref.Scope, index) : entitiesForAllTables(reads.Tables, index);
    return ref.Qualifier.length > 0 ? [...entitiesForObjectName(ref.Qualifier, index), ...candidates] : candidates;
}

/** Whole-row reads: `*`, `alias.*`, row functions and row references, and NATURAL JOIN's implicit column matching. */
function checkWholeRowConstructs(reads: DocumentReads, index: CatalogExclusionIndex, violations: Set<string>): void {
    for (const construct of reads.WholeRows) {
        if (!WHOLE_ROW_KINDS_THAT_READ_COLUMNS.has(construct.Kind)) continue;
        const entities = construct.Binding
            ? entitiesForScopeSource(construct.Binding.Source, index)
            : entitiesInInnermostScope(construct.Span, reads, index);
        for (const entity of entities) {
            if (entity.ExcludedFields.size > 0) {
                const names = [...entity.ExcludedFields.values()].sort().join(', ');
                violations.add(`${describeWholeRow(construct)} on "${entity.EntityName}" would read excluded field(s): ${names}.`);
            }
        }
    }
}

/** `ForDocument`, `SetOperation` and `OrdinalOrderBy` act on a block's output columns, which are checked as column references. */
const WHOLE_ROW_KINDS_THAT_READ_COLUMNS: ReadonlySet<WholeRowKind> = new Set<WholeRowKind>([
    'Star',
    'QualifiedStar',
    'RowFunction',
    'RowReference',
    'NaturalJoin',
]);

function describeWholeRow(construct: WholeRowConstruct): string {
    if (construct.Kind === 'Star' || construct.Kind === 'QualifiedStar') {
        return `SELECT ${construct.Detail || '*'}`;
    }
    if (construct.Kind === 'NaturalJoin') {
        return 'NATURAL JOIN';
    }
    return `Whole-row reference "${construct.Detail}"`;
}

function entityHasField(entity: EntityCatalogAccessInfo, columnLower: string): boolean {
    return entity.ExcludedFields.has(columnLower) || entity.IncludedFields.some((f) => f.toLowerCase() === columnLower);
}

/** The entities a FROM item resolves to: only plain table or view sources map to entities. */
function entitiesForScopeSource(source: ScopeSource, index: CatalogExclusionIndex): readonly EntityCatalogAccessInfo[] {
    if (source.Kind !== 'Table' || source.Source.Kind !== 'Table') {
        return [];
    }
    return entitiesForObjectName(source.Source.Name.Parts, index);
}

function entitiesForObjectName(parts: readonly IdentifierNode[], index: CatalogExclusionIndex): readonly EntityCatalogAccessInfo[] {
    if (parts.length === 0 || parts.length > 2) {
        return [];
    }
    const table = parts[parts.length - 1].Value.trim();
    const schema = parts.length === 2 ? parts[0].Value.trim() : '';
    return resolveTableToEntities(schema, table, index);
}

function entitiesInScopeChain(scope: QueryScope | null, index: CatalogExclusionIndex): EntityCatalogAccessInfo[] {
    const result: EntityCatalogAccessInfo[] = [];
    for (let current = scope; current; current = current.Parent) {
        for (const source of current.Sources) {
            result.push(...entitiesForScopeSource(source, index));
        }
    }
    return result;
}

function entitiesForAllTables(tables: readonly TableReference[], index: CatalogExclusionIndex): EntityCatalogAccessInfo[] {
    return tables.filter((t) => t.Kind === 'Table').flatMap((t) => [...entitiesForObjectName(t.Name.Parts, index)]);
}

/** An unqualified `*` reads every source of the innermost block around it (every table when no block contains it). */
function entitiesInInnermostScope(span: Span, reads: DocumentReads, index: CatalogExclusionIndex): EntityCatalogAccessInfo[] {
    let innermost: QueryScope | null = null;
    for (const scope of reads.Scopes) {
        const core = scope.Core.Span;
        if (core.Start <= span.Start && span.End <= core.End) {
            if (!innermost || core.End - core.Start < innermost.Core.Span.End - innermost.Core.Span.Start) {
                innermost = scope;
            }
        }
    }
    if (!innermost) {
        return entitiesForAllTables(reads.Tables, index);
    }
    return innermost.Sources.flatMap((source) => [...entitiesForScopeSource(source, index)]);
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

/**
 * Validates and constrains a `RunView` callback request against `index`:
 * - Fails closed when `EntityName` is missing or not found in `index`.
 * - Rejects excluded entities (unless `options.AllowedEntityIDs` names it).
 * - Rejects explicit `Fields` containing excluded fields.
 * - Validates `ExtraFilter`, `OrderBy`, `OverrideExcludeFilter`, and `Aggregates` with the SQL
 *   allow-list (even when the target entity has no excluded fields, catching subqueries against
 *   excluded entities or fields).
 * - Blocks `UserSearchString` when the target entity has searchable excluded fields.
 * - When `Fields` is omitted on an entity with excluded fields, returns `ConstrainedFields`
 *   containing only the included fields.
 */
export function ValidateRunViewAgainstCatalogRules(
    input: RunViewGuardInput,
    index: CatalogExclusionIndex,
    dialect: SQLDialect = PlatformToParserDialect('sqlserver'),
    options: SQLCatalogValidationOptions = {},
): RunViewGuardResult {
    if (!index.HasAnyExclusions) {
        return { Allowed: true };
    }

    const resolved = resolveRunViewEntity(input.EntityName, index, options);
    if ('ErrorMessage' in resolved) {
        return { Allowed: false, ErrorMessage: resolved.ErrorMessage };
    }
    const entity = resolved.Entity;

    const refusal =
        checkRunViewFields(input, entity) ??
        checkRunViewUserSearch(input, entity) ??
        checkRunViewClauses(input, entity, index, dialect, options);
    if (refusal) {
        return { Allowed: false, ErrorMessage: refusal };
    }

    // Caller sent no field list on an entity with excluded fields: constrain to included fields only
    if (entity.ExcludedFields.size > 0 && (!Array.isArray(input.Fields) || input.Fields.length === 0)) {
        return { Allowed: true, ConstrainedFields: [...entity.IncludedFields] };
    }
    return { Allowed: true };
}

function resolveRunViewEntity(
    entityName: string | null | undefined,
    index: CatalogExclusionIndex,
    options: SQLCatalogValidationOptions,
): { Entity: EntityCatalogAccessInfo } | { ErrorMessage: string } {
    const name = (entityName ?? '').trim();
    if (!name) {
        return { ErrorMessage: 'RunView blocked by Skip Data Access policy: target entity could not be resolved.' };
    }
    const entity = index.ByEntityName.get(name.toLowerCase());
    if (!entity) {
        return { ErrorMessage: `Entity "${name}" is not in the allowed Skip Data Access catalog.` };
    }
    if (!isEntityAllowed(entity, options)) {
        return { ErrorMessage: `Entity "${entity.EntityName}" is excluded from Skip Data Access.` };
    }
    return { Entity: entity };
}

function checkRunViewFields(input: RunViewGuardInput, entity: EntityCatalogAccessInfo): string | null {
    if (!Array.isArray(input.Fields) || input.Fields.length === 0 || entity.ExcludedFields.size === 0) {
        return null;
    }
    const blocked = input.Fields
        .map((f) => entity.ExcludedFields.get(f.trim().toLowerCase()))
        .filter((name): name is string => Boolean(name));
    if (blocked.length === 0) {
        return null;
    }
    return `Field(s) ${blocked.map((f) => `"${entity.EntityName}.${f}"`).join(', ')} are excluded from Skip Data Access.`;
}

function checkRunViewUserSearch(input: RunViewGuardInput, entity: EntityCatalogAccessInfo): string | null {
    if (!input.UserSearchString?.trim() || entity.SearchableExcludedFields.length === 0) {
        return null;
    }
    return `UserSearchString is not permitted on "${entity.EntityName}" while searchable fields are excluded from Skip Data Access.`;
}

/** Wraps each caller-supplied clause in a statement over the target entity and validates it with the SQL allow-list. */
function checkRunViewClauses(
    input: RunViewGuardInput,
    entity: EntityCatalogAccessInfo,
    index: CatalogExclusionIndex,
    dialect: SQLDialect,
    options: SQLCatalogValidationOptions,
): string | null {
    const fromTarget = formatEntityFromReference(entity, dialect);
    if (!fromTarget) {
        return `Entity "${entity.EntityName}" has no resolvable view or table for Skip Data Access clause verification.`;
    }
    for (const clause of buildRunViewClauseChecks(input, fromTarget)) {
        const check = ValidateSQLAgainstCatalogRules(clause.SQL, dialect, index, options);
        if (!check.Allowed) {
            return `${clause.Label} blocked by Skip Data Access policy: ${check.Violations.join(' ')}`;
        }
    }
    return null;
}

interface RunViewClauseCheck {
    readonly Label: string;
    readonly SQL: string;
}

function buildRunViewClauseChecks(input: RunViewGuardInput, fromTarget: string): RunViewClauseCheck[] {
    const checks: RunViewClauseCheck[] = [];
    for (const [label, text] of [
        ['ExtraFilter', input.ExtraFilter],
        ['OverrideExcludeFilter', input.OverrideExcludeFilter],
    ] as const) {
        if (text?.trim()) checks.push({ Label: label, SQL: `SELECT 1 FROM ${fromTarget} WHERE (${text})` });
    }
    if (input.OrderBy?.trim()) {
        checks.push({ Label: 'OrderBy', SQL: `SELECT 1 FROM ${fromTarget} ORDER BY ${input.OrderBy}` });
    }
    for (const agg of input.Aggregates ?? []) {
        const expr = (agg?.expression ?? '').trim();
        if (expr) checks.push({ Label: `Aggregate "${expr}"`, SQL: `SELECT (${expr}) AS __skip_agg FROM ${fromTarget}` });
    }
    return checks;
}

function formatEntityFromReference(entity: EntityCatalogAccessInfo, dialect: SQLDialect): string | null {
    const obj = (entity.BaseView || entity.BaseTable).trim();
    if (!obj) return null;
    const schema = entity.SchemaName.trim();
    return schema ? `${dialect.QuoteIdentifier(schema)}.${dialect.QuoteIdentifier(obj)}` : dialect.QuoteIdentifier(obj);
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
 * `__mj` query metadata the Skip Service Account reads back through RunView after its own query
 * saves: Skip-Brain's save recovery reads `MJ: Queries` by name to find a save that landed. These
 * are exempt from the default `excludeSchemas: ['__mj']` setting only; an explicit entity or schema
 * rule still excludes them, and their filter clauses are still checked for other entities.
 */
export const SKIP_QUERY_METADATA_ENTITIES: ReadonlySet<string> = new Set(['mj: queries']);

function queryMetadataExemption(
    entityName: string | null | undefined,
    index: CatalogExclusionIndex,
    contextUser: UserInfo | undefined,
): SQLCatalogValidationOptions {
    // Only the Skip Service Account (save-recovery check) gets the MJ: Queries exemption, never user-token callbacks.
    if (!contextUser || !IsSkipServiceUser(contextUser)) {
        return {};
    }
    const entity = entityName ? index.ByEntityName.get(entityName.trim().toLowerCase()) : undefined;
    if (
        !entity ||
        entity.Included ||
        entity.InclusionSource !== 'config' ||
        !SKIP_QUERY_METADATA_ENTITIES.has(entity.EntityName.toLowerCase())
    ) {
        return {};
    }
    return { AllowedEntityIDs: new Set([entity.EntityID.toLowerCase()]) };
}

/**
 * Whether `PreRunView`/`PostRunView` enforce for this read: the Skip Service Account or a user-token
 * Skip callback, inside one of its GraphQL RunView requests ({@link RunAsSkipRunViewRequest}), and not
 * an internal config read.
 */
function isEnforcedSkipRunView(contextUser: UserInfo | undefined): contextUser is UserInfo {
    return (
        Boolean(contextUser) &&
        (IsSkipServiceUser(contextUser) || IsUserTokenSkipCallback()) &&
        IsSkipRunViewRequest() &&
        !IsInternalSkipConfigRead()
    );
}

async function loadExclusionIndexForRunView(): Promise<CatalogExclusionIndex> {
    try {
        return await loadExclusionIndex();
    } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(`RunView blocked: unable to load Skip Data Access exclusion rules (fail closed): ${detail}`);
    }
}

/**
 * Provider-level `PreRunView` enforcement invoked by `SkipMiddleware.PreRunView`, for the RunView
 * requests the Skip Service Account sends through MJ's GraphQL RunView fields (the schema
 * transformer marks them). Reads MJ makes as the Skip user inside other resolvers are not checked:
 * they are MJ's own bookkeeping, not data Skip asked for.
 */
export async function EnforceSkipRunViewCatalogRules(
    params: RunViewParams,
    contextUser: UserInfo | undefined,
    platform?: DatabasePlatform | string,
): Promise<RunViewParams> {
    if (!isEnforcedSkipRunView(contextUser)) {
        return params;
    }
    const index = await loadExclusionIndexForRunView();
    if (!index.HasAnyExclusions) {
        return params;
    }

    const dialect = PlatformToParserDialect(platform ?? getProviderPlatform());
    const entityName = await resolveRunViewTargetEntity(params, contextUser, index, dialect);
    const res = ValidateRunViewAgainstCatalogRules(
        toRunViewGuardInput(params, entityName),
        index,
        dialect,
        queryMetadataExemption(entityName, index, contextUser),
    );
    if (!res.Allowed) {
        throw new Error(res.ErrorMessage || 'RunView blocked by Skip Data Access exclusion rules.');
    }
    if (res.ConstrainedFields) {
        // In place: MJ runs the query with the params object it handed to the hooks, not one a hook returns.
        params.Fields = res.ConstrainedFields;
    }
    return params;
}

function toRunViewGuardInput(params: RunViewParams, entityName: string | undefined): RunViewGuardInput {
    return {
        EntityName: entityName,
        ViewName: params.ViewName,
        ViewID: params.ViewID,
        ExtraFilter: typeof params.ExtraFilter === 'string' ? params.ExtraFilter : undefined,
        OrderBy: typeof params.OrderBy === 'string' ? params.OrderBy : undefined,
        OverrideExcludeFilter: params.OverrideExcludeFilter,
        UserSearchString: params.UserSearchString,
        Fields: params.Fields,
        Aggregates: params.Aggregates,
    };
}

/** The entity a RunView reads: `EntityName`, or a saved view's entity after checking the view's stored clauses. */
async function resolveRunViewTargetEntity(
    params: RunViewParams,
    contextUser: UserInfo,
    index: CatalogExclusionIndex,
    dialect: SQLDialect,
): Promise<string | undefined> {
    if (!(params.ViewEntity || params.ViewID?.trim() || params.ViewName?.trim())) {
        return params.EntityName;
    }
    const viewEntity = await loadSavedViewEntity(params, contextUser);
    const resolvedEntity = index.ByEntityID.get(viewEntity.EntityID.trim().toLowerCase());
    if (!resolvedEntity) {
        throw new Error(`RunView blocked: saved view entity "${viewEntity.EntityID}" is not in the allowed Skip Data Access catalog.`);
    }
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
    return resolvedEntity.EntityName;
}

async function loadSavedViewEntity(params: RunViewParams, contextUser: UserInfo): Promise<MJUserViewEntityExtended> {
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
    return viewEntity;
}

/**
 * Provider-level `PostRunView` enforcement invoked by `SkipMiddleware.PostRunView`: removes every
 * excluded field from the rows a Skip RunView request returns. It backs up `PreRunView`'s field
 * constraint on every path, cache hits included, and copies rows rather than changing them (cached
 * rows are frozen and shared).
 */
export async function EnforceSkipRunViewResultCatalogRules(
    params: RunViewParams,
    result: RunViewResult,
    contextUser: UserInfo | undefined,
): Promise<RunViewResult> {
    if (!isEnforcedSkipRunView(contextUser) || !result.Success || !Array.isArray(result.Results)) {
        return result;
    }
    const index = await loadExclusionIndexForRunView();
    if (!index.HasAnyExclusions) {
        return result;
    }
    const entity = resolveResultEntity(params, index);
    if (entity.ExcludedFields.size === 0) {
        return result;
    }
    return { ...result, Results: result.Results.map((row: unknown) => stripExcludedFields(row, entity)) };
}

function resolveResultEntity(params: RunViewParams, index: CatalogExclusionIndex): EntityCatalogAccessInfo {
    const byName = params.EntityName ? index.ByEntityName.get(params.EntityName.trim().toLowerCase()) : undefined;
    const viewEntityID = params.ViewEntity?.Get('EntityID');
    const entity = byName ?? (typeof viewEntityID === 'string' ? index.ByEntityID.get(viewEntityID.toLowerCase()) : undefined);
    if (!entity) {
        throw new Error('RunView result blocked by Skip Data Access policy: the entity it read could not be resolved.');
    }
    return entity;
}

function stripExcludedFields(row: unknown, entity: EntityCatalogAccessInfo): unknown {
    if (!isRecord(row)) {
        return row;
    }
    if (typeof row['GetAll'] === 'function') {
        throw new Error('RunView result blocked by Skip Data Access policy: entity-object rows cannot be field-filtered.');
    }
    return Object.fromEntries(Object.entries(row).filter(([key]) => !entity.ExcludedFields.has(key.toLowerCase())));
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

/** A plain object from GraphQL args or context (never an array). */
type ArgsRecord = Record<string, unknown>;

function isRecord(val: unknown): val is ArgsRecord {
    return typeof val === 'object' && val !== null && !Array.isArray(val);
}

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

/** GraphQL args parameters as RenderPipeline takes them: primitive values as strings, anything else ignored. */
function toParameterRecord(val: unknown): Record<string, string> | undefined {
    if (!isRecord(val)) return undefined;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(val)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            out[key] = String(value);
        }
    }
    return out;
}

/** Inline dependencies from GraphQL args; an item without a string `Name` and `SQL` fails the whole list closed. */
function toInlineDependencies(val: unknown): InlineSQLDependency[] | undefined {
    if (!Array.isArray(val)) return undefined;
    return val.map((item: unknown): InlineSQLDependency => {
        if (!isRecord(item) || typeof item['Name'] !== 'string' || typeof item['SQL'] !== 'string') {
            throw new Error('Query blocked by Skip Data Access policy: an inline dependency has no Name or SQL.');
        }
        return {
            Name: item['Name'],
            SQL: item['SQL'],
            CategoryPath: typeof item['CategoryPath'] === 'string' ? item['CategoryPath'] : undefined,
            UsesTemplate: typeof item['UsesTemplate'] === 'boolean' ? item['UsesTemplate'] : undefined,
            Parameters: toParameterRecord(item['Parameters']),
            Dependencies: toInlineDependencies(item['Dependencies']),
        };
    });
}

function extractSavedQueryLookup(raw: ArgsRecord): SavedQueryCatalogLookup {
    return {
        QueryID: typeof raw['QueryID'] === 'string' ? raw['QueryID'] : undefined,
        QueryName: typeof raw['QueryName'] === 'string' ? raw['QueryName'] : undefined,
        CategoryID: typeof raw['CategoryID'] === 'string' ? raw['CategoryID'] : undefined,
        CategoryPath: typeof raw['CategoryPath'] === 'string' ? raw['CategoryPath'] : undefined,
        Parameters: toParameterRecord(raw['Parameters']),
    };
}

type QueryFieldResolver = GraphQLFieldResolver<unknown, Record<string, unknown>>;

/**
 * Returns a GraphQL schema transformer (registered via `SkipMiddleware.GetSchemaTransformers()`)
 * that enforces Skip Data Access exclusions ONLY when the caller is the Skip Service Account:
 * - Guards `TestQuerySQL`, `ExecuteAdhocQuery`, `GetQueryData`, `GetQueryDataByName`,
 *   `RunQueries`, and `RunQueriesWithCacheCheck` (unwrapping `{ params }` items).
 * - Runs the allow-listed RunView fields inside {@link RunAsSkipRunViewRequest}, the scope in which
 *   `SkipMiddleware.PreRunView`/`PostRunView` enforce the catalog.
 * - Permits the Skip callback utility fields, which enforce rules internally or read metadata only.
 * - Denies all other Query fields (including generated per-entity `<Entity>(ID)` / `All<Entity>`
 *   and typed per-entity `Run<Entity>View*` resolvers) while exclusions are active.
 */
/** The seven Mutation fields Skip-Brain legitimately invokes via the Skip Service Account. */
export const SKIP_ALLOWED_MUTATION_FIELDS: ReadonlySet<string> = new Set([
    'CreateQueryExtended',
    'UpdateQueryExtended',
    'DeleteQueryExtended',
    'SearchKnowledge',
    'PreviewSearch',
    'ExecuteSimplePrompt',
    'EmbedText',
]);

export function CreateSkipCatalogEnforcementSchemaTransformer(): (schema: GraphQLSchema) => GraphQLSchema {
    return (schema: GraphQLSchema): GraphQLSchema => {
        const queryType = schema.getQueryType();
        if (queryType) {
            for (const [fieldName, fieldDef] of Object.entries(queryType.getFields())) {
                const origResolve = fieldDef.resolve as QueryFieldResolver | undefined;
                if (!origResolve) continue;
                fieldDef.resolve = wrapQueryField(fieldName, origResolve);
            }
        }

        const mutationType = schema.getMutationType();
        if (mutationType) {
            for (const [fieldName, fieldDef] of Object.entries(mutationType.getFields())) {
                const origResolve = fieldDef.resolve as QueryFieldResolver | undefined;
                if (!origResolve) continue;
                fieldDef.resolve = wrapRootNonQueryField('Mutation', fieldName, origResolve);
            }
        }

        const subscriptionType = schema.getSubscriptionType();
        if (subscriptionType) {
            for (const [fieldName, fieldDef] of Object.entries(subscriptionType.getFields())) {
                const origResolve = fieldDef.resolve as QueryFieldResolver | undefined;
                if (!origResolve) continue;
                fieldDef.resolve = wrapRootNonQueryField('Subscription', fieldName, origResolve);
            }
        }
        return schema;
    };
}

function wrapQueryField(fieldName: string, origResolve: QueryFieldResolver): QueryFieldResolver {
    const inner: QueryFieldResolver = SKIP_ALLOWED_OTHER_QUERY_FIELDS.has(fieldName)
        ? origResolve
        : SKIP_GUARDED_SQL_FIELDS.has(fieldName)
            ? wrapGuardedSQLField(fieldName, origResolve)
            : SKIP_GUARDED_SAVED_QUERY_FIELDS.has(fieldName)
                ? wrapSavedQueryField(fieldName, origResolve)
                : SKIP_GUARDED_RUN_VIEW_FIELDS.has(fieldName)
                    ? wrapRunViewField(origResolve)
                    : wrapDeniedField(fieldName, origResolve);

    return async (source, args, context, info) => {
        if (isUserTokenCallbackSession(context)) {
            assertUserTokenCallbackFieldAllowed('Query', fieldName, context);
        }
        return inner(source, args, context, info);
    };
}

function wrapRootNonQueryField(
    rootKind: 'Mutation' | 'Subscription',
    fieldName: string,
    origResolve: QueryFieldResolver,
): QueryFieldResolver {
    return async (source, args, context, info) => {
        if (isUserTokenCallbackSession(context)) {
            assertUserTokenCallbackFieldAllowed(rootKind, fieldName, context);
        } else if (rootKind === 'Mutation' && !SKIP_ALLOWED_MUTATION_FIELDS.has(fieldName)) {
            const user = getContextUser(context);
            if (user && IsSkipServiceUser(user)) {
                throw new Error(`Mutation field "${fieldName}" is not permitted for the Skip Service Account.`);
            }
        }
        return origResolve(source, args, context, info);
    };
}

function isUserTokenCallbackSession(context: Record<string, unknown> | undefined): boolean {
    if (IsUserTokenSkipCallback()) return true;
    const payload = context?.['userPayload'];
    if (!isRecord(payload)) return false;
    const sessionId = payload['sessionId'];
    return typeof sessionId === 'string' && sessionId.startsWith(SKIP_CALLBACK_SESSION_PREFIX);
}

function isEnforcedSkipCallbackCaller(
    user: UserInfo | undefined,
    context: Record<string, unknown> | undefined,
): user is UserInfo {
    return Boolean(user) && (IsSkipServiceUser(user) || isUserTokenCallbackSession(context));
}

function assertUserTokenCallbackFieldAllowed(
    rootKind: 'Query' | 'Mutation' | 'Subscription',
    fieldName: string,
    context: Record<string, unknown> | undefined,
): void {
    const cbCtx = GetSkipCallbackContext();
    if (!cbCtx || cbCtx.AuthMode !== 'user-token') {
        throw new Error('Skip user-token callbacks are permitted only over authenticated HTTP POST GraphQL requests.');
    }
    const user = getContextUser(context);
    if (!user?.ID || !UUIDsEqual(user.ID, cbCtx.ExpectedSub)) {
        throw new Error('Skip user-token callback user identity mismatch (JWT sub does not match resolved MJ user).');
    }

    const allowed = rootKind === 'Query'
        ? USER_CALLBACK_ALLOWED_QUERY_FIELDS.has(fieldName)
        : rootKind === 'Mutation'
            ? USER_CALLBACK_ALLOWED_MUTATION_FIELDS.has(fieldName)
            : false;
    if (!allowed) {
        throw new Error(`GraphQL ${rootKind} field "${fieldName}" is not permitted on a Skip user-token callback.`);
    }

    if (rootKind === 'Query') {
        const requiredScope = SKIP_GUARDED_SQL_FIELDS.has(fieldName)
            ? 'query:test'
            : SKIP_GUARDED_RUN_VIEW_FIELDS.has(fieldName)
                ? 'view:run'
                : SKIP_GUARDED_SAVED_QUERY_FIELDS.has(fieldName)
                    ? 'query:run'
                    : null;
        if (requiredScope && !cbCtx.GrantedScopes.has(requiredScope)) {
            throw new Error(`Skip callback key lacks required scope "${requiredScope}" for GraphQL field "${fieldName}".`);
        }
    }
}

function wrapGuardedSQLField(fieldName: string, origResolve: QueryFieldResolver): QueryFieldResolver {
    return async (source, args, context, info) => {
        const user = getContextUser(context);
        const rawInput = isRecord(args) && isRecord(args['input']) ? args['input'] : undefined;
        const sql = typeof rawInput?.['SQL'] === 'string' ? rawInput['SQL'] : '';
        if (isEnforcedSkipCallbackCaller(user, context) && rawInput && sql) {
            const check = await CheckSQLAgainstSkipCatalogRules(
                {
                    SQL: sql,
                    Parameters: toParameterRecord(rawInput['Parameters']),
                    UsesTemplate: typeof rawInput['UsesTemplate'] === 'boolean' ? rawInput['UsesTemplate'] : undefined,
                    Dependencies: toInlineDependencies(rawInput['Dependencies']),
                    RequireReadStatement: true,
                },
                getContextPlatform(context),
                user,
            );
            if (!check.Allowed) {
                return fieldName === 'ExecuteAdhocQuery'
                    ? buildBlockedRunQueryResult(check.ErrorMessage)
                    : { Success: false, RowCount: 0, ExecutionTime: 0, ErrorMessage: check.ErrorMessage };
            }
        }
        return origResolve(source, args, context, info);
    };
}

function wrapSavedQueryField(fieldName: string, origResolve: QueryFieldResolver): QueryFieldResolver {
    return async (source, args, context, info) => {
        const user = getContextUser(context);
        if (isEnforcedSkipCallbackCaller(user, context)) {
            const platform = getContextPlatform(context);
            const a = isRecord(args) ? args : {};
            if (fieldName === 'GetQueryData' || fieldName === 'GetQueryDataByName') {
                const lookup = extractSavedQueryLookup(a);
                const check = await CheckSavedQueryAgainstSkipCatalogRules(lookup, platform, user);
                if (!check.Allowed) {
                    return buildBlockedRunQueryResult(check.ErrorMessage, lookup.QueryID ?? '', lookup.QueryName ?? '');
                }
            } else if (Array.isArray(a['input'])) {
                await checkSavedQueryBatch(fieldName, a['input'], platform, user);
            }
        }
        return origResolve(source, args, context, info);
    };
}

async function checkSavedQueryBatch(
    fieldName: string,
    items: readonly unknown[],
    platform: DatabasePlatform | undefined,
    user: UserInfo,
): Promise<void> {
    for (const rawItem of items) {
        if (!isRecord(rawItem)) {
            throw new Error('Saved query batch item blocked by Skip Data Access policy: invalid input shape.');
        }
        const payload = fieldName === 'RunQueriesWithCacheCheck' ? rawItem['params'] : rawItem;
        if (!isRecord(payload)) {
            throw new Error('RunQueriesWithCacheCheck item blocked by Skip Data Access policy: missing params.');
        }
        const check = await CheckSavedQueryAgainstSkipCatalogRules(extractSavedQueryLookup(payload), platform, user);
        if (!check.Allowed) {
            throw new Error(check.ErrorMessage);
        }
    }
}

/** RunView fields run as usual; for Skip callbacks (Service Account or user-token), inside the scope the RunView hooks enforce in. */
function wrapRunViewField(origResolve: QueryFieldResolver): QueryFieldResolver {
    return async (source, args, context, info) => {
        const user = getContextUser(context);
        if (isEnforcedSkipCallbackCaller(user, context)) {
            return RunAsSkipRunViewRequest(async () => origResolve(source, args, context, info));
        }
        return origResolve(source, args, context, info);
    };
}

/** Any other Query field (generated per-entity `<Entity>(ID)`, `All<Entity>`, etc.) is always refused for the Skip Service Account. */
function wrapDeniedField(fieldName: string, origResolve: QueryFieldResolver): QueryFieldResolver {
    return async (source, args, context, info) => {
        const user = getContextUser(context);
        if (user && IsSkipServiceUser(user)) {
            throw new Error(`Query field "${fieldName}" is not permitted for the Skip Service Account.`);
        }
        return origResolve(source, args, context, info);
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
