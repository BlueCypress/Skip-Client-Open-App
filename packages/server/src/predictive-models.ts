/**
 * Predictive Studio model discovery for Skip (`SkipClientCapability.PredictiveModels`).
 *
 * Discovers published Predictive Studio models (`MJ: ML Models`) with active scoring bindings
 * (`MJ: ML Model Scoring Bindings`) that the requesting user is authorized to view, along with
 * each binding's most recent completed writing run (`MJ: ML Scoring Runs`), returning compact
 * metadata summaries (never client row data).
 *
 * Schema-aligned with `V202611231001__v6.3.x__PS_Honest_Serving_Schema.sql` (MJ 6.3+):
 * - Schema-version gated via `EntityInfo.Fields` so pre-6.3 instances return `[]` with zero DB queries.
 * - `MLModelScoringBinding.ViewAuthorizationID`: fail-closed per MJ 6.3 semantics — a binding with
 *   no `ViewAuthorizationID` is visible to no user, and a binding with one is included only when
 *   `AuthorizationInfo.UserCanExecute(contextUser)` returns `true`.
 * - Honors Skip Admin's fail-closed entity and field catalog allow-list (`allowedEntities`):
 *   an empty allow-list returns `[]` with zero DB queries, and any `TargetColumn` omitted from
 *   the allowed entity's exposed `Fields` is cleared to `null`.
 * - Bounds `MJ: ML Scoring Runs` reads strictly to the authorized active bindings (`MaxRows: 1`
 *   per binding, `Status = 'completed' AND Written > 0`, matched on `MLModelScoringBindingID`)
 *   so dry-run, predict, monitoring, and parity runs never become `lastScoredAt`.
 */
import {
    Metadata,
    RunView,
    type AuthorizationInfo,
    type EntityInfo,
    type IMetadataProvider,
    type IRunViewProvider,
    type UserInfo,
} from '@memberjunction/core';
import type { SkipPublishedModelSummary } from '@askskip/types';

export const ML_MODELS_ENTITY_NAME = 'MJ: ML Models';
export const ML_SCORING_BINDINGS_ENTITY_NAME = 'MJ: ML Model Scoring Bindings';
export const ML_SCORING_RUNS_ENTITY_NAME = 'MJ: ML Scoring Runs';

/** Exact MJ 6.3 `MLModel` view row columns used during discovery. */
interface MLModelDiscoveryRow {
    ID: string;
    PipelineID: string;
    Pipeline?: string | null;
    Version: number;
    Status: string;
    ServingWhileUnevaluated?: boolean | number | null;
    OutputSemantics?: string | null;
    HoldoutMetrics?: string | null;
    Metrics?: string | null;
    ProblemType?: string | null;
    TargetVariable?: string | null;
}

/** Exact MJ 6.3 `MLModelScoringBinding` row columns used during discovery. */
interface MLModelScoringBindingDiscoveryRow {
    ID: string;
    MLTrainingPipelineID: string;
    TargetEntityID: string | null;
    FeatureName: string;
    TargetColumn?: string | null;
    Mode: string;
    Status: string;
    ViewAuthorizationID?: string | null;
}

/** Exact MJ 6.3 `MLScoringRun` row columns used during discovery. */
interface MLScoringRunDiscoveryRow {
    ID: string;
    ModelID: string | null;
    MLModelScoringBindingID: string | null;
    AsOfDate?: string | Date | null;
    Written: number;
    DryRun?: boolean | number | null;
    Status: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeId(value: unknown): string {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function toIsoStringOrNull(value: unknown): string | null {
    if (!value) return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
    const s = String(value).trim();
    return s.length > 0 ? s : null;
}

function isTruthyFlag(value: unknown): boolean {
    return value === true || value === 1 || value === '1' || value === 'true';
}

function isRunViewProvider(candidate: IMetadataProvider | undefined): candidate is IMetadataProvider & IRunViewProvider {
    return candidate != null && typeof (candidate as Partial<IRunViewProvider>).RunViews === 'function';
}

function formatMetricsSummary(row: MLModelDiscoveryRow): string | null {
    const rawJson = row.HoldoutMetrics ?? row.Metrics;
    if (typeof rawJson === 'string' && rawJson.trim().length > 0) {
        try {
            const parsed = JSON.parse(rawJson) as Record<string, unknown>;
            const pairs = Object.entries(parsed)
                .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
                .slice(0, 4)
                .map(([k, v]) => `${k}=${Number(v).toFixed(3)}`);
            return pairs.length > 0 ? pairs.join(', ') : null;
        } catch {
            return null;
        }
    }
    return null;
}

function formatOutputSemantics(row: MLModelDiscoveryRow): string | null {
    if (typeof row.OutputSemantics === 'string' && row.OutputSemantics.trim().length > 0) {
        const trimmed = row.OutputSemantics.trim();
        try {
            const parsed = JSON.parse(trimmed) as Record<string, unknown>;
            const parts = Object.entries(parsed)
                .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
                .map(([k, v]) => `${k}=${String(v)}`);
            if (parts.length > 0) return parts.join(', ');
        } catch {
            return trimmed;
        }
    }
    const fallbackParts = [
        row.ProblemType ? `problemType=${row.ProblemType}` : null,
        row.TargetVariable ? `target=${row.TargetVariable}` : null,
    ].filter(Boolean);
    return fallbackParts.length > 0 ? fallbackParts.join(', ') : null;
}

/** Fail-closed field presence check for the MJ 6.3 honest-serving schema gate. */
function entityHasField(entity: EntityInfo, fieldName: string): boolean {
    const fields = entity.Fields;
    if (!Array.isArray(fields) || fields.length === 0) return false;
    const lower = fieldName.toLowerCase();
    return fields.some(f => f.Name?.toLowerCase() === lower);
}

/** Resolves the target entity's single-column primary key name (undefined for composite or unknown PKs). */
function resolveSinglePrimaryKeyName(entity: EntityInfo | undefined): string | undefined {
    if (!entity) return undefined;
    const pks = Array.isArray(entity.PrimaryKeys) && entity.PrimaryKeys.length > 0
        ? entity.PrimaryKeys
        : (Array.isArray(entity.Fields) ? entity.Fields.filter(f => f.IsPrimaryKey) : []);
    return pks.length === 1 && typeof pks[0]?.Name === 'string' && pks[0].Name.trim().length > 0
        ? pks[0].Name.trim()
        : undefined;
}

/**
 * Loads compact summaries of all servable Predictive Studio models with active scoring bindings
 * that `contextUser` is authorized to view and that pass Skip Admin's entity/field allow-list.
 *
 * Returns `[]` with zero DB queries when:
 * - `allowedEntities` is supplied and empty (fail-closed), or
 * - Predictive Studio (MJ 6.3+ honest-serving schema) is not installed.
 *
 * @param contextUser Active MJ user context (evaluated against each binding's `ViewAuthorizationID`)
 * @param provider Optional metadata/RunView provider
 * @param allowedEntities Optional fail-closed list of Skip-exposed entities (with field exclusions already applied)
 */
export async function LoadPublishedModelSummaries(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
    allowedEntities?: ReadonlyArray<EntityInfo>,
): Promise<SkipPublishedModelSummary[]> {
    // Fail closed when caller supplies an explicit empty allow-list
    if (allowedEntities !== undefined && allowedEntities.length === 0) {
        return [];
    }

    const md = provider ?? new Metadata();
    const entities: EntityInfo[] = md.Entities ?? [];

    const modelsEntity = entities.find(e => e.Name === ML_MODELS_ENTITY_NAME);
    const bindingsEntity = entities.find(e => e.Name === ML_SCORING_BINDINGS_ENTITY_NAME);
    if (!modelsEntity || !bindingsEntity) {
        return [];
    }

    // Schema-version gate: pre-6.3 (#6517) schemas lack honest-serving model/binding columns
    if (
        !entityHasField(modelsEntity, 'PipelineID') ||
        !entityHasField(modelsEntity, 'ServingWhileUnevaluated') ||
        !entityHasField(bindingsEntity, 'MLTrainingPipelineID') ||
        !entityHasField(bindingsEntity, 'FeatureName') ||
        !entityHasField(bindingsEntity, 'Status') ||
        !entityHasField(bindingsEntity, 'ViewAuthorizationID')
    ) {
        return [];
    }

    const rv = new RunView(isRunViewProvider(provider) ? provider : undefined);

    // Step 1: Load servable models and active bindings in one batch.
    // Boolean ServingWhileUnevaluated is evaluated in JS for SQL Server + PostgreSQL portability.
    const [modelsRes, bindingsRes] = await rv.RunViews(
        [
            {
                EntityName: ML_MODELS_ENTITY_NAME,
                ExtraFilter: `Status IN ('Published', 'Unevaluated')`,
                ResultType: 'simple' as const,
            },
            {
                EntityName: ML_SCORING_BINDINGS_ENTITY_NAME,
                ExtraFilter: `Status = 'Active'`,
                ResultType: 'simple' as const,
            },
        ],
        contextUser,
    );

    if (!modelsRes?.Success || !bindingsRes?.Success) {
        return [];
    }

    const rawModels = (modelsRes.Results ?? []) as MLModelDiscoveryRow[];
    const models = rawModels.filter(
        m => m.Status === 'Published' || (m.Status === 'Unevaluated' && isTruthyFlag(m.ServingWhileUnevaluated)),
    );
    const bindings = (bindingsRes.Results ?? []) as MLModelScoringBindingDiscoveryRow[];

    if (models.length === 0 || bindings.length === 0) {
        return [];
    }

    const entityById = new Map<string, EntityInfo>();
    for (const e of entities) {
        entityById.set(normalizeId(e.ID), e);
    }

    // Build fail-closed allow-list of entity IDs -> exposed lowercase field names
    const allowedEntityMap = allowedEntities !== undefined
        ? new Map<string, { entity: EntityInfo; exposedFields: Set<string> | null }>(
              allowedEntities.map(e => [
                  normalizeId(e.ID),
                  {
                      entity: e,
                      exposedFields: Array.isArray(e.Fields) && e.Fields.length > 0
                          ? new Set(e.Fields.map(f => (f.Name ?? '').trim().toLowerCase()).filter(Boolean))
                          : null,
                  },
              ]),
          )
        : undefined;

    // Index MJ Authorizations by normalized ID for ViewAuthorizationID checks
    const authById = new Map<string, AuthorizationInfo>();
    for (const a of md.Authorizations ?? []) {
        authById.set(normalizeId(a.ID), a);
    }

    // Index servable models by PipelineID (preferring Published over Unevaluated if both appear)
    const modelByPipelineId = new Map<string, MLModelDiscoveryRow>();
    for (const m of models) {
        const pipelineKey = normalizeId(m.PipelineID);
        if (!pipelineKey) continue;
        const existing = modelByPipelineId.get(pipelineKey);
        if (!existing || (existing.Status !== 'Published' && m.Status === 'Published')) {
            modelByPipelineId.set(pipelineKey, m);
        }
    }

    // Filter active bindings to those matching a servable model, passing ViewAuthorizationID, and allowed by Skip Admin
    const matchedEntries: Array<{
        binding: MLModelScoringBindingDiscoveryRow;
        model: MLModelDiscoveryRow;
        targetEntity: EntityInfo | undefined;
        targetColumn: string | null;
    }> = [];

    for (const b of bindings) {
        // MJ 6.3 semantics: a binding with no ViewAuthorizationID is visible to NO user.
        const viewAuthKey = normalizeId(b.ViewAuthorizationID);
        if (!viewAuthKey) continue;
        const auth = authById.get(viewAuthKey);
        if (!auth || !auth.UserCanExecute(contextUser)) continue;

        const model = modelByPipelineId.get(normalizeId(b.MLTrainingPipelineID));
        if (!model?.ID || !b.TargetEntityID || !b.FeatureName) continue;

        const targetIdNorm = normalizeId(b.TargetEntityID);
        let targetEntity = entityById.get(targetIdNorm);
        let exposedFields: Set<string> | null = null;
        if (allowedEntityMap !== undefined) {
            const allowedEntry = allowedEntityMap.get(targetIdNorm);
            if (!allowedEntry) continue;
            targetEntity = allowedEntry.entity;
            exposedFields = allowedEntry.exposedFields;
        }

        // Respect Skip Admin field-level exclusions on materialized TargetColumn
        let targetColumn: string | null = b.TargetColumn ? String(b.TargetColumn).trim() || null : null;
        if (targetColumn && exposedFields && !exposedFields.has(targetColumn.toLowerCase())) {
            targetColumn = null;
        }

        matchedEntries.push({ binding: b, model, targetEntity, targetColumn });
    }

    if (matchedEntries.length === 0) {
        return [];
    }

    // Step 2: Bounded per-binding lookup of the most recent completed run that actually wrote predictions.
    // Filtering by MLModelScoringBindingID + Written > 0 excludes DryRun, predict-without-binding,
    // monitoring, and parity runs while capping the read to at most 1 row per authorized binding.
    const latestRunByBindingId = new Map<string, MLScoringRunDiscoveryRow>();
    const hasRuns = entities.some(e => e.Name === ML_SCORING_RUNS_ENTITY_NAME);
    const bindingsWithValidIds = hasRuns
        ? matchedEntries.map(e => e.binding.ID).filter((id): id is string => typeof id === 'string' && UUID_RE.test(id.trim()))
        : [];

    if (bindingsWithValidIds.length > 0) {
        const uniqueBindingIds = [...new Set(bindingsWithValidIds.map(id => id.trim()))];
        const runResults = await rv.RunViews(
            uniqueBindingIds.map(bindingId => ({
                EntityName: ML_SCORING_RUNS_ENTITY_NAME,
                ExtraFilter: `Status = 'completed' AND Written > 0 AND MLModelScoringBindingID = '${bindingId}'`,
                OrderBy: 'AsOfDate DESC',
                MaxRows: 1,
                ResultType: 'simple' as const,
            })),
            contextUser,
        );

        for (let i = 0; i < uniqueBindingIds.length; i++) {
            const res = runResults?.[i];
            if (!res?.Success || !Array.isArray(res.Results) || res.Results.length === 0) continue;
            const run = res.Results[0] as MLScoringRunDiscoveryRow;
            if (!isTruthyFlag(run.DryRun) && typeof run.Written === 'number' && run.Written > 0) {
                latestRunByBindingId.set(normalizeId(uniqueBindingIds[i]), run);
            }
        }
    }

    return matchedEntries.map(({ binding: b, model, targetEntity, targetColumn }) => {
        const latestRun = latestRunByBindingId.get(normalizeId(b.ID));
        const displayName =
            (typeof model.Pipeline === 'string' && model.Pipeline.trim()) ||
            String(b.FeatureName);
        const targetEntityPrimaryKey = resolveSinglePrimaryKeyName(targetEntity);

        return {
            modelId: String(model.ID),
            name: displayName,
            version: typeof model.Version === 'number' ? model.Version : 1,
            pipelineId: String(b.MLTrainingPipelineID),
            status: model.Status === 'Published' ? 'Published' : 'Unevaluated',
            targetEntityId: String(b.TargetEntityID),
            targetEntityName: targetEntity?.Name ?? String(b.TargetEntityID),
            targetSchemaName: targetEntity?.SchemaName,
            targetBaseView: targetEntity?.BaseView,
            ...(targetEntityPrimaryKey ? { targetEntityPrimaryKey } : {}),
            featureName: String(b.FeatureName),
            targetColumn,
            mode: b.Mode === 'Scheduled' ? 'Scheduled' : 'OnDemand',
            lastScoredAt: toIsoStringOrNull(latestRun?.AsOfDate),
            lastScoredRowCount: typeof latestRun?.Written === 'number' ? latestRun.Written : null,
            outputSemantics: formatOutputSemantics(model),
            holdoutMetricsSummary: formatMetricsSummary(model),
        };
    });
}
