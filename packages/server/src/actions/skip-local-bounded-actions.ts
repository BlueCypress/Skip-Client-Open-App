/**
 * Thin Skip-owned wrapper actions enforcing L4 (`skipLocalMaxRows`, `skipLocalColumnMaxLength`)
 * and L1/L3/data-sharing gates around MJ's core query/record actions (#67).
 *
 * Binding Skip Local sub-agents to these wrappers keeps the app compatible with MJ `^6.1.5`
 * without requiring MJ core changes, while guaranteeing that row counts and column lengths are
 * strictly clamped in code before results reach the LLM.
 */
import { ActionEngineServer, BaseAction } from '@memberjunction/actions';
import { type ActionParam, type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { Metadata, type EntityInfo } from '@memberjunction/core';
import { QueryEngine } from '@memberjunction/core-entities';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import { getSkipConfig, SKIP_LOCAL_WRAPPER_ACTION_NAMES } from '@askskip/core';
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

function escapeRegExp(literal: string): string {
    return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMentionedIdentifier(text: string | undefined, identifiers: readonly string[]): string | null {
    if (!text || identifiers.length === 0) return null;
    for (const id of identifiers) {
        if (!id) continue;
        const pattern = new RegExp(`(?:^|[^\\w$])${escapeRegExp(id)}(?=$|[^\\w$])`, 'i');
        if (pattern.test(text)) {
            return id;
        }
    }
    return null;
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

function collectExcludedEntityIdentifiers(
    entities: readonly EntityInfo[],
    rules: EntityCatalogRuleSet,
    entitiesToSend: ReturnType<typeof getSkipConfig>['entitiesToSend'],
): {
    excludedEntities: EntityInfo[];
    excludedTableOrViewNames: string[];
    excludedEntityMap: Map<string, EntityInfo>;
} {
    const excludedEntities: EntityInfo[] = [];
    const excludedTableOrViewNames: string[] = [];
    const excludedEntityMap = new Map<string, EntityInfo>();

    for (const entity of entities) {
        const decision = EvaluateEntityInclusion(entity, rules, entitiesToSend);
        if (!decision.Included) {
            excludedEntities.push(entity);
            excludedEntityMap.set(entity.ID.toLowerCase(), entity);
            if (entity.BaseView) excludedTableOrViewNames.push(entity.BaseView);
            if (entity.BaseTable) excludedTableOrViewNames.push(entity.BaseTable);
        }
    }

    return { excludedEntities, excludedTableOrViewNames, excludedEntityMap };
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
     * Subclass hook to enforce instance entity & field catalog exclusions (#24) before executing
     * the underlying MJ action and to report excluded column names to strip from row outputs.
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

        const entities = getMetadataEntities();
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
        if (entities.length === 0) return {};
        const entitiesToSend = getSkipConfig().entitiesToSend;
        const { excludedTableOrViewNames } = collectExcludedEntityIdentifiers(entities, catalogRules, entitiesToSend);

        const qe = QueryEngine.Instance;
        if (!qe || !Array.isArray(qe.Queries) || qe.Queries.length === 0) {
            return {};
        }

        const queryId = extractStringParam(params.Params ?? [], ['QueryID']);
        const queryName = extractStringParam(params.Params ?? [], ['QueryName']);
        const categoryId = extractStringParam(params.Params ?? [], ['CategoryID']);
        const query = queryId
            ? qe.Queries.find((q) => UUIDsEqual(q.ID, queryId))
            : queryName
              ? qe.Queries.find(
                    (q) =>
                        (q.Name ?? '').trim().toLowerCase() === queryName.toLowerCase() &&
                        (!categoryId || (q.CategoryID != null && UUIDsEqual(q.CategoryID, categoryId))),
                )
              : undefined;

        if (!query) return {};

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
                        Message: `Stored query "${query.Name}" references entity "${entity.Name}", which is excluded from Skip data access.`,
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
            if (!sourceEntity || !qf.SourceFieldName) continue;
            const entityField = (sourceEntity.Fields ?? []).find(
                (f) => f.Name.toLowerCase() === qf.SourceFieldName!.trim().toLowerCase(),
            );
            if (entityField && !EvaluateFieldInclusion(entityField, catalogRules).Included) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'FIELD_EXCLUDED',
                        Message: `Stored query "${query.Name}" selects field "${sourceEntity.Name}.${entityField.Name}", which is excluded from Skip data access.`,
                    },
                };
            }
        }

        const sqlText = typeof query.SQL === 'string' ? query.SQL : '';
        const mentionedExcludedTable = findMentionedIdentifier(sqlText, excludedTableOrViewNames);
        if (mentionedExcludedTable) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'ENTITY_EXCLUDED',
                    Message: `Stored query "${query.Name}" references excluded relation "${mentionedExcludedTable}".`,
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
        if (entities.length === 0) return {};

        const entityName = extractStringParam(params.Params ?? [], ['EntityName']);
        if (!entityName) return {};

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

        const excludedFieldNames = getExcludedFieldNamesForEntity(entity, catalogRules);
        const { excludedTableOrViewNames } = collectExcludedEntityIdentifiers(entities, catalogRules, entitiesToSend);
        const filter = extractStringParam(params.Params ?? [], ['Filter', 'ExtraFilter']);
        const orderBy = extractStringParam(params.Params ?? [], ['OrderBy']);

        for (const [label, clause] of [
            ['Filter', filter],
            ['OrderBy', orderBy],
        ] as const) {
            if (!clause) continue;
            const excludedFieldHit = findMentionedIdentifier(clause, Array.from(excludedFieldNames));
            if (excludedFieldHit) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'FIELD_EXCLUDED',
                        Message: `${label} references field "${entity.Name}.${excludedFieldHit}", which is excluded from Skip data access.`,
                    },
                };
            }
            const excludedRelationHit = findMentionedIdentifier(clause, excludedTableOrViewNames);
            if (excludedRelationHit) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'ENTITY_EXCLUDED',
                        Message: `${label} references excluded relation "${excludedRelationHit}".`,
                    },
                };
            }
        }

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
        catalogRules: EntityCatalogRuleSet,
        entities: readonly EntityInfo[],
    ): Promise<CatalogValidationOutcome> {
        if (entities.length === 0) return {};

        const sqlText = extractStringParam(params.Params ?? [], ['Query', 'SQL']);
        if (!sqlText) return {};

        const entitiesToSend = getSkipConfig().entitiesToSend;
        const { excludedTableOrViewNames } = collectExcludedEntityIdentifiers(entities, catalogRules, entitiesToSend);
        const excludedRelationHit = findMentionedIdentifier(sqlText, excludedTableOrViewNames);
        if (excludedRelationHit) {
            return {
                Denied: {
                    Success: false,
                    ResultCode: 'ENTITY_EXCLUDED',
                    Message: `Ad-hoc query references excluded relation "${excludedRelationHit}".`,
                },
            };
        }

        // Check excluded fields on any included entity whose table/view is referenced in the SQL.
        // Once #86's AST-based `CheckSQLAgainstSkipCatalogRules` is merged onto this branch,
        // route this validation through it as well.
        for (const entity of entities) {
            if (!EvaluateEntityInclusion(entity, catalogRules, entitiesToSend).Included) continue;
            const entityRelations = [entity.BaseView, entity.BaseTable].filter(Boolean);
            if (!findMentionedIdentifier(sqlText, entityRelations)) continue;
            const excludedFields = getExcludedFieldNamesForEntity(entity, catalogRules);
            const excludedFieldHit = findMentionedIdentifier(sqlText, Array.from(excludedFields));
            if (excludedFieldHit) {
                return {
                    Denied: {
                        Success: false,
                        ResultCode: 'FIELD_EXCLUDED',
                        Message: `Ad-hoc query references excluded field "${entity.Name}.${excludedFieldHit}".`,
                    },
                };
            }
        }

        return {};
    }
}
