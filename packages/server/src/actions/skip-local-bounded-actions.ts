/**
 * Thin Skip-owned wrapper actions enforcing L4 (`skipLocalMaxRows`, `skipLocalColumnMaxLength`),
 * L1/L3/data-sharing gates (#67), and entity & field catalog exclusions (#24, #86) around MJ's
 * core query and record actions.
 *
 * Binding Skip Local sub-agents to these wrappers keeps the app compatible with MJ `^6.1.5`
 * without requiring MJ core changes, while guaranteeing that row counts, column lengths, and
 * catalog access rules are enforced in code before results reach the LLM.
 */
import { ActionEngineServer, BaseAction } from '@memberjunction/actions';
import { type ActionParam, type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { Metadata, type DatabasePlatform, type EntityInfo } from '@memberjunction/core';
import { QueryEngine } from '@memberjunction/core-entities';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { getDbType, getSkipConfig, SKIP_LOCAL_WRAPPER_ACTION_NAMES } from '@askskip/core';
import { DoesDataSharingAllowRows } from '@askskip/settings';
import {
    EvaluateEntityInclusion,
    EvaluateFieldInclusion,
    LoadEntityCatalogRules,
    type EntityCatalogRuleSet,
} from '../entity-catalog-rules.js';
import { FindSkipServiceUser } from '../skip-service-user.js';
import { LoadSkipClientSettings } from '../skip-settings.js';
import {
    CanUseSkipLocalTool,
    EnforceSkipLocalQueryLimits,
    EnforceSkipLocalResultLimits,
    IsSkipLocalEnabled,
    SKIP_LOCAL_TOOL_ACTION_NAMES,
    type SkipLocalQueryLimits,
} from '../skip-local-settings.js';
import {
    BuildCatalogExclusionIndex,
    CheckSavedQueryAgainstSkipCatalogRules,
    CheckSQLAgainstSkipCatalogRules,
    PlatformToParserDialect,
    ValidateRunViewAgainstCatalogRules,
} from '../sql-catalog-guard.js';

export { SKIP_LOCAL_WRAPPER_ACTION_NAMES };

const ROW_RESULT_PARAM_NAMES = new Set(['results', 'records', 'rows', 'data', 'queryresults']);

function extractStringParam(params: readonly ActionParam[], names: readonly string[]): string | undefined {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    const match = params.find(
        (p) => p.Type !== 'Output' && lowerSet.has((p.Name ?? '').trim().toLowerCase()),
    );
    if (!match || match.Value == null) return undefined;
    const text = String(match.Value).trim();
    return text.length > 0 ? text : undefined;
}

function extractStringListParam(params: readonly ActionParam[], names: readonly string[]): string[] | undefined {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    const match = params.find(
        (p) => p.Type !== 'Output' && lowerSet.has((p.Name ?? '').trim().toLowerCase()),
    );
    if (!match || match.Value == null) return undefined;
    if (Array.isArray(match.Value)) {
        const items = match.Value.map((v) => String(v).trim()).filter(Boolean);
        return items.length > 0 ? items : undefined;
    }
    if (typeof match.Value === 'string') {
        const trimmed = match.Value.trim();
        if (!trimmed) return undefined;
        if (trimmed.startsWith('[')) {
            try {
                const parsed: unknown = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    const items = parsed.map((v) => String(v).trim()).filter(Boolean);
                    return items.length > 0 ? items : undefined;
                }
            } catch {
                // Fall through to comma-separated parsing
            }
        }
        const items = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
        return items.length > 0 ? items : undefined;
    }
    return undefined;
}

function extractParametersMap(
    params: readonly ActionParam[],
    names: readonly string[],
): { value?: Record<string, string>; error?: string } {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    const match = params.find(
        (p) => p.Type !== 'Output' && lowerSet.has((p.Name ?? '').trim().toLowerCase()),
    );
    if (!match || match.Value == null) return {};

    let rawObj: unknown = match.Value;
    if (typeof rawObj === 'string') {
        const trimmed = rawObj.trim();
        if (!trimmed) return {};
        try {
            rawObj = JSON.parse(trimmed);
        } catch (err: unknown) {
            return {
                error: `Invalid JSON in Parameters: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
    }

    if (typeof rawObj !== 'object' || rawObj === null || Array.isArray(rawObj)) {
        return { error: 'Parameters must be a JSON object.' };
    }

    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawObj as Record<string, unknown>)) {
        if (v !== undefined && v !== null) {
            out[k] = String(v);
        }
    }
    return { value: out };
}

/**
 * Mirrors MJ's `RunAdhocQueryAction` whitespace normalization so SQL inspection evaluates
 * the exact same statement string that the underlying action executes.
 */
function normalizeSQLWhitespace(sql: string): string {
    return sql
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t');
}

function resolveDatabasePlatform(): DatabasePlatform {
    try {
        const providerPlatform = (Metadata.Provider as { PlatformKey?: DatabasePlatform } | undefined)?.PlatformKey;
        if (providerPlatform) return providerPlatform;
    } catch {
        // Fall back to configured database type
    }
    return getDbType();
}

function classifyCatalogViolationCode(result: {
    Violations?: readonly string[];
    ErrorMessage?: string;
}): string {
    const text = [...(result.Violations ?? []), result.ErrorMessage ?? ''].join(' ');
    if (
        /Entity\s+"|Source\s+"|Cross-database reference|Table-valued function/i.test(text)
    ) {
        return 'ENTITY_EXCLUDED';
    }
    if (
        /Field\s+"|Field\(s\)\s+|excluded field\(s\)|UserSearchString/i.test(text)
    ) {
        return 'FIELD_EXCLUDED';
    }
    return 'CATALOG_ACCESS_DENIED';
}

function stripExcludedFieldsFromRows(
    rows: readonly Record<string, unknown>[],
    excludedFieldNames: ReadonlySet<string> | undefined,
): Record<string, unknown>[] {
    if (!excludedFieldNames || excludedFieldNames.size === 0) {
        return rows as Record<string, unknown>[];
    }
    return rows.map((row) => {
        const cleaned: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(row)) {
            if (!excludedFieldNames.has(key.toLowerCase())) {
                cleaned[key] = value;
            }
        }
        return cleaned;
    });
}

function getMetadataEntities(): readonly EntityInfo[] {
    try {
        return Metadata.Provider?.Entities ?? [];
    } catch {
        return [];
    }
}

function getExcludedFieldNamesForEntity(
    entity: EntityInfo,
    rules: EntityCatalogRuleSet,
): Set<string> {
    const excluded = new Set<string>();
    for (const field of entity.Fields ?? []) {
        const decision = EvaluateFieldInclusion(field, rules);
        if (!decision.Included && field.Name) {
            excluded.add(field.Name.toLowerCase());
        }
    }
    return excluded;
}

interface StoredQueryLookupTarget {
    readonly queryId?: string;
    readonly queryName?: string;
    readonly categoryId?: string;
    readonly categoryPath?: string;
}

interface StoredQueryLike {
    readonly ID: string;
    readonly Name?: string | null;
    readonly CategoryID?: string | null;
    readonly CategoryPath?: string | null;
    readonly SQL?: string | null;
    readonly UsesTemplate?: boolean | null;
    GetPlatformSQL?: (platform: DatabasePlatform) => string;
}

function findStoredQuery<T extends StoredQueryLike>(
    queries: readonly T[] | undefined,
    lookup: StoredQueryLookupTarget,
): T | undefined {
    if (!Array.isArray(queries) || queries.length === 0) return undefined;
    if (lookup.queryId) {
        return queries.find((q) => UUIDsEqual(q.ID, lookup.queryId!));
    }
    if (!lookup.queryName) return undefined;

    const targetName = lookup.queryName.trim().toLowerCase();
    const targetPath = (lookup.categoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

    return queries.find((q) => {
        if ((q.Name ?? '').trim().toLowerCase() !== targetName) return false;
        if (lookup.categoryId && (!q.CategoryID || !UUIDsEqual(q.CategoryID, lookup.categoryId))) {
            return false;
        }
        if (targetPath) {
            const qPath = (q.CategoryPath ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
            if (qPath !== targetPath) return false;
        }
        return true;
    });
}

function extractNumericParam(params: readonly ActionParam[], names: readonly string[]): number | undefined {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    const match = params.find(
        (p) => p.Type !== 'Output' && lowerSet.has((p.Name ?? '').trim().toLowerCase()),
    );
    if (!match || match.Value == null || match.Value === '') return undefined;
    const n = Number(match.Value);
    return Number.isFinite(n) ? n : undefined;
}

interface ForwardedParamOptions {
    readonly enforceColumnMaxLength: boolean;
    readonly stripAnalysisParams: boolean;
}

function prepareForwardedParams(
    params: readonly ActionParam[],
    limits: SkipLocalQueryLimits,
    options: ForwardedParamOptions,
): ActionParam[] {
    let hasInputMaxRows = false;
    let hasInputColumnMaxLength = false;
    const next: ActionParam[] = [];

    for (const p of params) {
        const lower = (p.Name ?? '').trim().toLowerCase();

        if (options.stripAnalysisParams && (lower === 'analysisrequest' || lower === 'returntype')) {
            continue;
        }

        if (lower === 'maxrows') {
            if (p.Type === 'Input') {
                if (hasInputMaxRows) continue;
                hasInputMaxRows = true;
            }
            next.push({ ...p, Value: limits.MaxRows });
            continue;
        }

        if (lower === 'limit') {
            next.push({ ...p, Value: limits.MaxRows });
            continue;
        }

        if (options.enforceColumnMaxLength && lower === 'columnmaxlength') {
            if (p.Type === 'Input') {
                if (hasInputColumnMaxLength) continue;
                hasInputColumnMaxLength = true;
            }
            next.push({ ...p, Value: limits.ColumnMaxLength });
            continue;
        }

        if (options.enforceColumnMaxLength && lower === 'dataformat' && p.Type === 'Input') {
            const normalized = typeof p.Value === 'string' ? p.Value.trim().toLowerCase() : '';
            next.push({ ...p, Value: normalized === 'json' ? 'json' : 'csv' });
            continue;
        }

        next.push({ ...p });
    }

    if (!hasInputMaxRows) {
        next.push({ Name: 'MaxRows', Type: 'Input', Value: limits.MaxRows });
    }
    if (options.enforceColumnMaxLength && !hasInputColumnMaxLength) {
        next.push({ Name: 'ColumnMaxLength', Type: 'Input', Value: limits.ColumnMaxLength });
    }

    return next;
}

/**
 * Applies `EnforceSkipLocalResultLimits` (and optional excluded-field stripping) to any row-array
 * output params (array or JSON string) returned by the underlying MJ action, without mutating
 * original objects.
 */
export function ApplySkipLocalLimitsToActionParams(
    outputParams: readonly ActionParam[] | undefined,
    limits: SkipLocalQueryLimits,
    excludedFieldNames?: ReadonlySet<string>,
): { Params: ActionParam[]; TruncatedRowCount: number; TruncatedCellCount: number } {
    if (!outputParams?.length) {
        return { Params: [], TruncatedRowCount: 0, TruncatedCellCount: 0 };
    }

    let totalTruncatedRows = 0;
    let totalTruncatedCells = 0;

    const clamped = outputParams.map((param) => {
        const nameLower = (param.Name ?? '').trim().toLowerCase();
        if (!ROW_RESULT_PARAM_NAMES.has(nameLower) || param.Value == null) {
            return param;
        }

        if (Array.isArray(param.Value)) {
            const stripped = stripExcludedFieldsFromRows(
                param.Value as Record<string, unknown>[],
                excludedFieldNames,
            );
            const limited = EnforceSkipLocalResultLimits(stripped, limits);
            totalTruncatedRows += limited.TruncatedRowCount;
            totalTruncatedCells += limited.TruncatedCellCount;
            return { ...param, Value: limited.Rows };
        }

        if (typeof param.Value === 'string') {
            const trimmed = param.Value.trim();
            if (trimmed.startsWith('[')) {
                try {
                    const parsed: unknown = JSON.parse(trimmed);
                    if (Array.isArray(parsed)) {
                        const stripped = stripExcludedFieldsFromRows(
                            parsed as Record<string, unknown>[],
                            excludedFieldNames,
                        );
                        const limited = EnforceSkipLocalResultLimits(stripped, limits);
                        totalTruncatedRows += limited.TruncatedRowCount;
                        totalTruncatedCells += limited.TruncatedCellCount;
                        return { ...param, Value: JSON.stringify(limited.Rows) };
                    }
                } catch {
                    // Not a JSON array — leave unchanged
                }
            }
        }

        return param;
    });

    return {
        Params: clamped,
        TruncatedRowCount: totalTruncatedRows,
        TruncatedCellCount: totalTruncatedCells,
    };
}

interface CatalogValidationOutcome {
    readonly Denied?: ActionResultSimple;
    readonly ExcludedFieldNames?: ReadonlySet<string>;
}

abstract class SkipLocalBoundedActionBase extends BaseAction {
    protected abstract readonly UnderlyingActionName: string;
    protected readonly RequiresAdHocQueryPermission: boolean = false;
    protected readonly SupportsColumnMaxLengthParam: boolean = false;
    protected readonly StripAnalysisParams: boolean = false;

    /**
     * Subclass hook to enforce instance entity & field catalog exclusions (#24, #86) before
     * executing the underlying MJ action and to report excluded column names to strip from row
     * outputs.
     */
    protected async ValidateCatalogAccess(
        _params: RunActionParams,
        _catalogRules: EntityCatalogRuleSet,
        _entities: readonly EntityInfo[],
    ): Promise<CatalogValidationOutcome> {
        return {};
    }

    protected override async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const settings = await LoadSkipClientSettings(FindSkipServiceUser());

        if (!IsSkipLocalEnabled(settings)) {
            return {
                Success: false,
                ResultCode: 'SKIP_LOCAL_DISABLED',
                Message: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
            };
        }

        if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
            return {
                Success: false,
                ResultCode: 'DATA_SHARING_RESTRICTED',
                Message: `${this.UnderlyingActionName} is unavailable below data-sharing level "Schema + profiles + sample rows".`,
            };
        }

        if (this.RequiresAdHocQueryPermission) {
            const decision = CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery, settings);
            if (!decision.Allowed) {
                return {
                    Success: false,
                    ResultCode: 'TOOL_DISABLED',
                    Message: decision.Reason || 'Run Ad-hoc Query is disabled in Skip Admin → Settings.',
                };
            }
        }

        let catalogRules: EntityCatalogRuleSet;
        try {
            catalogRules = await LoadEntityCatalogRules();
        } catch (err: unknown) {
            return {
                Success: false,
                ResultCode: 'CATALOG_RULES_UNAVAILABLE',
                Message: `Could not load Skip entity catalog rules: ${err instanceof Error ? err.message : String(err)}`,
            };
        }

        // Fail closed when MJ entity metadata is unloaded so catalog rules cannot be bypassed.
        const entities = getMetadataEntities();
        if (entities.length === 0) {
            return {
                Success: false,
                ResultCode: 'METADATA_UNAVAILABLE',
                Message: 'Entity metadata is not loaded; cannot verify Skip Data Access catalog rules.',
            };
        }

        const catalogOutcome = await this.ValidateCatalogAccess(params, catalogRules, entities);
        if (catalogOutcome.Denied) {
            return catalogOutcome.Denied;
        }

        const requestedMaxRows = extractNumericParam(params.Params ?? [], ['MaxRows', 'Limit']);
        const requestedColLen = extractNumericParam(params.Params ?? [], ['ColumnMaxLength']);
        const limits = EnforceSkipLocalQueryLimits(
            { MaxRows: requestedMaxRows, ColumnMaxLength: requestedColLen },
            settings,
        );

        await ActionEngineServer.Instance.Config(false, params.ContextUser);
        const underlying = ActionEngineServer.Instance.Actions.find(
            (a) => a.Name.trim().toLowerCase() === this.UnderlyingActionName.toLowerCase(),
        );
        if (!underlying) {
            return {
                Success: false,
                ResultCode: 'ACTION_NOT_FOUND',
                Message: `Underlying MJ action "${this.UnderlyingActionName}" was not found.`,
            };
        }

        const forwardedParams = prepareForwardedParams(params.Params ?? [], limits, {
            enforceColumnMaxLength: this.SupportsColumnMaxLengthParam,
            stripAnalysisParams: this.StripAnalysisParams,
        });
        const result = await ActionEngineServer.Instance.RunAction({
            Action: underlying,
            Params: forwardedParams,
            ContextUser: params.ContextUser,
            Filters: params.Filters ?? [],
            SkipActionLog: params.SkipActionLog,
        });

        const limited = ApplySkipLocalLimitsToActionParams(
            result.Params,
            limits,
            catalogOutcome.ExcludedFieldNames,
        );

        return {
            Success: result.Success,
            ResultCode: result.Result?.ResultCode ?? (result.Success ? 'SUCCESS' : 'FAILED'),
            Message: result.Message,
            Params: limited.Params,
            ...(result.AIDirectives ? { AIDirectives: result.AIDirectives } : {}),
        };
    }
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery)
export class SkipLocalRunStoredQueryAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Run Stored Query';
    protected override readonly SupportsColumnMaxLengthParam = true;

    protected override async ValidateCatalogAccess(
        params: RunActionParams,
        catalogRules: EntityCatalogRuleSet,
        entities: readonly EntityInfo[],
    ): Promise<CatalogValidationOutcome> {
        if (entities.length === 0) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'METADATA_UNAVAILABLE',
                    Message: 'Entity metadata is not loaded; cannot verify Skip Data Access catalog rules.',
                },
            };
        }

        const queryId = extractStringParam(params.Params ?? [], ['QueryID']);
        const queryName = extractStringParam(params.Params ?? [], ['QueryName']);
        const categoryId = extractStringParam(params.Params ?? [], ['CategoryID']);
        const categoryPath = extractStringParam(params.Params ?? [], ['CategoryPath']);
        if (!queryId && !queryName) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'QUERY_NOT_SPECIFIED',
                    Message: 'Either QueryID or QueryName is required to verify a stored query.',
                },
            };
        }

        const parsedParams = extractParametersMap(params.Params ?? [], ['Parameters']);
        if (parsedParams.error) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'INVALID_PARAMETERS',
                    Message: parsedParams.error,
                },
            };
        }

        const qe = QueryEngine.Instance;
        if (!qe) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'QUERY_CATALOG_UNAVAILABLE',
                    Message: 'QueryEngine is not available; cannot verify stored query against Skip Data Access rules.',
                },
            };
        }

        try {
            if (typeof qe.Config === 'function') {
                await qe.Config(false, params.ContextUser);
            }
        } catch (err: unknown) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'QUERY_CATALOG_UNAVAILABLE',
                    Message: `Could not load QueryEngine to verify stored query: ${err instanceof Error ? err.message : String(err)}`,
                },
            };
        }

        const lookup: StoredQueryLookupTarget = { queryId, queryName, categoryId, categoryPath };
        let query = findStoredQuery(qe.Queries as readonly StoredQueryLike[] | undefined, lookup);
        if (!query && typeof qe.Config === 'function') {
            try {
                await qe.Config(true, params.ContextUser);
                query = findStoredQuery(qe.Queries as readonly StoredQueryLike[] | undefined, lookup);
            } catch (err: unknown) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'QUERY_CATALOG_UNAVAILABLE',
                        Message: `Could not refresh QueryEngine to verify stored query: ${err instanceof Error ? err.message : String(err)}`,
                    },
                };
            }
        }

        if (!Array.isArray(qe.Queries) || qe.Queries.length === 0) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'QUERY_CATALOG_UNAVAILABLE',
                    Message: 'Query catalog is empty; cannot verify stored query against Skip Data Access rules.',
                },
            };
        }

        if (!query) {
            const label = queryId || queryName || '(unspecified)';
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'QUERY_NOT_FOUND',
                    Message: `Stored query "${label}" could not be resolved in the query catalog.`,
                },
            };
        }

        const entitiesToSend = getSkipConfig().entitiesToSend;
        const entitiesById = new Map(entities.map((e) => [e.ID.toLowerCase(), e]));
        const entitiesByName = new Map(entities.map((e) => [e.Name.trim().toLowerCase(), e]));
        const excludedFields = new Set<string>();

        const queryEntities = (qe.QueryEntities ?? []).filter((link) => UUIDsEqual(link.QueryID, query.ID));
        for (const link of queryEntities) {
            const entity =
                (link.EntityID ? entitiesById.get(link.EntityID.toLowerCase()) : undefined) ??
                (link.Entity ? entitiesByName.get(link.Entity.trim().toLowerCase()) : undefined);
            if (!entity) continue;
            if (!EvaluateEntityInclusion(entity, catalogRules, entitiesToSend).Included) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'ENTITY_EXCLUDED',
                        Message: `Stored query "${query.Name ?? query.ID}" references entity "${entity.Name}", which is excluded from Skip data access.`,
                    },
                };
            }
            for (const f of getExcludedFieldNamesForEntity(entity, catalogRules)) {
                excludedFields.add(f);
            }
        }

        const queryFields = typeof qe.GetQueryFields === 'function' ? qe.GetQueryFields(query.ID) : [];
        for (const qf of queryFields) {
            const sourceEntity =
                (qf.SourceEntityID ? entitiesById.get(qf.SourceEntityID.toLowerCase()) : undefined) ??
                (qf.SourceEntity ? entitiesByName.get(qf.SourceEntity.trim().toLowerCase()) : undefined);
            if (!sourceEntity) continue;
            if (!EvaluateEntityInclusion(sourceEntity, catalogRules, entitiesToSend).Included) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'ENTITY_EXCLUDED',
                        Message: `Stored query "${query.Name ?? query.ID}" selects from excluded entity "${sourceEntity.Name}".`,
                    },
                };
            }
            if (!qf.SourceFieldName) continue;
            const entityField = (sourceEntity.Fields ?? []).find(
                (f) => f.Name.toLowerCase() === qf.SourceFieldName!.trim().toLowerCase(),
            );
            if (entityField && !EvaluateFieldInclusion(entityField, catalogRules).Included) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'FIELD_EXCLUDED',
                        Message: `Stored query "${query.Name ?? query.ID}" selects field "${sourceEntity.Name}.${entityField.Name}", which is excluded from Skip data access.`,
                    },
                };
            }
        }

        const platform = resolveDatabasePlatform();
        const querySQL = (
            typeof query.GetPlatformSQL === 'function'
                ? query.GetPlatformSQL(platform)
                : query.SQL
        ) ?? '';

        if (!querySQL.trim()) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'CATALOG_ACCESS_DENIED',
                    Message: `Stored query "${query.Name ?? query.ID}" has no SQL to verify against Skip Data Access rules.`,
                },
            };
        }

        // Enforces catalog exclusions via AST SQL inspection on rendered stored query SQL.
        const usesTemplate = Boolean(query.UsesTemplate);
        const sqlCheck =
            usesTemplate && params.ContextUser
                ? await CheckSavedQueryAgainstSkipCatalogRules(
                      {
                          QueryID: query.ID,
                          QueryName: query.Name ?? undefined,
                          CategoryID: categoryId,
                          CategoryPath: categoryPath,
                          Parameters: parsedParams.value,
                      },
                      platform,
                      params.ContextUser,
                  )
                : await CheckSQLAgainstSkipCatalogRules(
                      {
                          SQL: querySQL,
                          Parameters: parsedParams.value,
                          UsesTemplate: usesTemplate,
                          RequireReadStatement: false,
                      },
                      platform,
                      params.ContextUser,
                  );

        if (!sqlCheck.Allowed) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: classifyCatalogViolationCode(sqlCheck),
                    Message:
                        sqlCheck.ErrorMessage ||
                        `Stored query "${query.Name ?? query.ID}" blocked by Skip Data Access exclusion rules.`,
                },
            };
        }

        return excludedFields.size > 0 ? { ExcludedFieldNames: excludedFields } : {};
    }
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords)
export class SkipLocalGetRecordsAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Get Records';

    protected override async ValidateCatalogAccess(
        params: RunActionParams,
        catalogRules: EntityCatalogRuleSet,
        entities: readonly EntityInfo[],
    ): Promise<CatalogValidationOutcome> {
        if (entities.length === 0) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'METADATA_UNAVAILABLE',
                    Message: 'Entity metadata is not loaded; cannot verify Skip Data Access catalog rules.',
                },
            };
        }

        const entityName = extractStringParam(params.Params ?? [], ['EntityName']);
        if (!entityName) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'ENTITY_NOT_SPECIFIED',
                    Message: 'EntityName parameter is required to verify Get Records access.',
                },
            };
        }

        const entitiesToSend = getSkipConfig().entitiesToSend;
        const entity = entities.find((e) => e.Name.trim().toLowerCase() === entityName.toLowerCase());
        if (!entity) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'ENTITY_NOT_FOUND',
                    Message: `Entity "${entityName}" was not found in Skip metadata.`,
                },
            };
        }

        const entityDecision = EvaluateEntityInclusion(entity, catalogRules, entitiesToSend);
        if (!entityDecision.Included) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'ENTITY_EXCLUDED',
                    Message: `Entity "${entity.Name}" is excluded from Skip data access.`,
                },
            };
        }

        const filter = extractStringParam(params.Params ?? [], ['Filter', 'ExtraFilter']);
        const orderBy = extractStringParam(params.Params ?? [], ['OrderBy']);
        const userSearchString = extractStringParam(params.Params ?? [], ['UserSearchString']);
        const fields = extractStringListParam(params.Params ?? [], ['Fields']);

        // Enforces catalog exclusions via AST SQL inspection on filter and sort clauses.
        const index = BuildCatalogExclusionIndex(entities, catalogRules, entitiesToSend);
        const rvCheck = ValidateRunViewAgainstCatalogRules(
            {
                EntityName: entity.Name,
                ExtraFilter: filter,
                OrderBy: orderBy,
                Fields: fields,
                UserSearchString: userSearchString,
            },
            index,
            PlatformToParserDialect(resolveDatabasePlatform()),
        );
        if (!rvCheck.Allowed) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: classifyCatalogViolationCode({ ErrorMessage: rvCheck.ErrorMessage }),
                    Message:
                        rvCheck.ErrorMessage ||
                        `Get Records on "${entity.Name}" blocked by Skip Data Access exclusion rules.`,
                },
            };
        }

        const excludedFieldNames = getExcludedFieldNamesForEntity(entity, catalogRules);
        return excludedFieldNames.size > 0 ? { ExcludedFieldNames: excludedFieldNames } : {};
    }
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery)
export class SkipLocalRunAdHocQueryAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Run Ad-hoc Query';
    protected override readonly RequiresAdHocQueryPermission = true;
    protected override readonly SupportsColumnMaxLengthParam = true;
    protected override readonly StripAnalysisParams = true;

    protected override async ValidateCatalogAccess(
        params: RunActionParams,
        _catalogRules: EntityCatalogRuleSet,
        entities: readonly EntityInfo[],
    ): Promise<CatalogValidationOutcome> {
        if (entities.length === 0) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'METADATA_UNAVAILABLE',
                    Message: 'Entity metadata is not loaded; cannot verify Skip Data Access catalog rules.',
                },
            };
        }

        const rawSql = extractStringParam(params.Params ?? [], ['Query', 'SQL']);
        if (!rawSql) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'SQL_REQUIRED',
                    Message: 'Query SQL is required to verify ad-hoc query access.',
                },
            };
        }

        // Enforces catalog exclusions via AST SQL inspection.
        const sqlText = normalizeSQLWhitespace(rawSql);
        const sqlCheck = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: sqlText,
                RequireReadStatement: true,
            },
            resolveDatabasePlatform(),
            params.ContextUser,
        );

        if (!sqlCheck.Allowed) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: classifyCatalogViolationCode(sqlCheck),
                    Message:
                        sqlCheck.ErrorMessage ||
                        'Ad-hoc query blocked by Skip Data Access exclusion rules.',
                },
            };
        }

        return {};
    }
}
