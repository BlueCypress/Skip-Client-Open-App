/**
 * Predictive Studio model discovery for Skip (`SkipClientCapability.PredictiveModels`).
 *
 * Discovers published Predictive Studio models (`MJ: ML Models`) with active scoring bindings
 * (`MJ: ML Model Scoring Bindings`) and their most recent completed non-dry-run scoring run
 * (`MJ: ML Scoring Runs`), returning compact metadata summaries (never client row data).
 *
 * Schema-aligned with `V202611231001__v6.3.x__PS_Honest_Serving_Schema.sql`:
 * - `MLModel` joins on `PipelineID` (falling back to `MLTrainingPipelineID` if present),
 *   exposes `Pipeline` (display name), `OutputSemantics` (JSON), `HoldoutMetrics` / `Metrics` (JSON),
 *   and `ServingWhileUnevaluated` (filtered in JS for SQL Server + PostgreSQL boolean portability).
 * - `MLModelScoringBinding` joins on `MLTrainingPipelineID`, exposes `TargetEntityID`, `FeatureName`,
 *   `TargetColumn`, `Mode`, `Status`, and `ViewAuthorizationID` (fail-closed: restricted bindings
 *   carrying `ViewAuthorizationID` are omitted until per-user authorization checks are wired).
 * - `MLScoringRun` excludes `DryRun = 1` runs so dry-run calls never appear as `lastScoredAt`.
 * - Honors Skip Admin's fail-closed `allowedEntityIds` set so models targeting excluded entities
 *   never leak into Skip Brain prompts.
 * - Gracefully returns `[]` with zero DB queries on MJ instances without Predictive Studio or on
 *   pre-`#6517` Predictive Studio schemas lacking honest-serving columns.
 */
import {
    Metadata,
    RunView,
    type EntityInfo,
    type IMetadataProvider,
    type IRunViewProvider,
    type UserInfo,
} from '@memberjunction/core';
import type { SkipPublishedModelSummary } from '@askskip/types';

export const ML_MODELS_ENTITY_NAME = 'MJ: ML Models';
export const ML_SCORING_BINDINGS_ENTITY_NAME = 'MJ: ML Model Scoring Bindings';
export const ML_SCORING_RUNS_ENTITY_NAME = 'MJ: ML Scoring Runs';

/** MJ views Skip needs in its entity catalog when joining Predictive Studio predictions. */
export const PREDICTIVE_STUDIO_ENTITY_NAMES: readonly string[] = [
    'MJ: Latest Feature Values',
    'MJ: ML Scoring Runs',
];

interface RawMLModelRow {
    ID?: string;
    PipelineID?: string;
    MLTrainingPipelineID?: string;
    Pipeline?: string | null;
    Name?: string | null;
    Version?: number;
    Status?: string;
    ServingWhileUnevaluated?: boolean | number | null;
    OutputSemantics?: string | null;
    Description?: string | null;
    ProblemType?: string | null;
    TargetVariable?: string | null;
    HoldoutMetricsSummary?: string | null;
    HoldoutMetrics?: string | null;
    MetricsJSON?: string | null;
    Metrics?: string | null;
}

interface RawScoringBindingRow {
    ID?: string;
    MLTrainingPipelineID?: string;
    PipelineID?: string;
    TargetEntityID?: string;
    FeatureName?: string;
    TargetColumn?: string | null;
    Mode?: string;
    Status?: string;
    ViewAuthorizationID?: string | null;
}

interface RawScoringRunRow {
    ID?: string;
    ModelID?: string;
    MLModelID?: string;
    MLModelScoringBindingID?: string;
    AsOfDate?: string | Date | null;
    Written?: number | null;
    DryRun?: boolean | number | null;
    Status?: string;
}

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

function formatMetricsSummary(row: RawMLModelRow): string | null {
    if (typeof row.HoldoutMetricsSummary === 'string' && row.HoldoutMetricsSummary.trim().length > 0) {
        return row.HoldoutMetricsSummary.trim();
    }
    const rawJson = row.HoldoutMetrics ?? row.MetricsJSON ?? row.Metrics;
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

function formatOutputSemantics(row: RawMLModelRow): string | null {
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
    if (typeof row.Description === 'string' && row.Description.trim().length > 0) {
        return row.Description.trim();
    }
    const fallbackParts = [
        row.ProblemType ? `problemType=${row.ProblemType}` : null,
        row.TargetVariable ? `target=${row.TargetVariable}` : null,
    ].filter(Boolean);
    return fallbackParts.length > 0 ? fallbackParts.join(', ') : null;
}

function entityHasField(entity: EntityInfo, fieldName: string): boolean {
    const fields = entity.Fields;
    // When unit tests pass lightweight mock EntityInfo without Fields populated, allow proceeding.
    if (!Array.isArray(fields) || fields.length === 0) return true;
    const lower = fieldName.toLowerCase();
    return fields.some(f => f.Name?.toLowerCase() === lower);
}

/**
 * Loads compact summaries of all servable Predictive Studio models with active scoring bindings.
 * Returns `[]` immediately if Predictive Studio (honest serving schema) is not installed.
 *
 * @param contextUser Active MJ user context
 * @param provider Optional metadata/RunView provider
 * @param allowedEntityIds Optional fail-closed set of lowercase entity IDs allowed by Skip Admin catalog rules
 */
export async function LoadPublishedModelSummaries(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
    allowedEntityIds?: ReadonlySet<string>,
): Promise<SkipPublishedModelSummary[]> {
    const md = provider ?? new Metadata();
    const entities: EntityInfo[] = md.Entities ?? [];

    const modelsEntity = entities.find(e => e.Name === ML_MODELS_ENTITY_NAME);
    const bindingsEntity = entities.find(e => e.Name === ML_SCORING_BINDINGS_ENTITY_NAME);
    if (!modelsEntity || !bindingsEntity) {
        return [];
    }

    // Schema-version gate: pre-#6517 Predictive Studio schemas lack honest-serving binding columns
    if (!entityHasField(bindingsEntity, 'FeatureName') || !entityHasField(bindingsEntity, 'Status')) {
        return [];
    }

    const hasRuns = entities.some(e => e.Name === ML_SCORING_RUNS_ENTITY_NAME);
    const rv = new RunView(provider as unknown as IRunViewProvider | undefined);

    // Dialect-portable SQL filters (SQL Server + PostgreSQL): boolean ServingWhileUnevaluated
    // and DryRun checks are evaluated in JavaScript to avoid `boolean = 1` PostgreSQL errors.
    const viewParams = [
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
        ...(hasRuns
            ? [{
                EntityName: ML_SCORING_RUNS_ENTITY_NAME,
                ExtraFilter: `Status = 'completed'`,
                OrderBy: 'AsOfDate DESC',
                ResultType: 'simple' as const,
            }]
            : []),
    ];

    const results = await rv.RunViews(viewParams, contextUser);
    const modelsRes = results[0];
    const bindingsRes = results[1];
    const runsRes = hasRuns ? results[2] : undefined;

    if (!modelsRes?.Success || !bindingsRes?.Success) {
        return [];
    }

    const rawModels = (modelsRes.Results ?? []) as RawMLModelRow[];
    const models = rawModels.filter(
        m => m.Status === 'Published' || (m.Status === 'Unevaluated' && isTruthyFlag(m.ServingWhileUnevaluated)),
    );
    const bindings = (bindingsRes.Results ?? []) as RawScoringBindingRow[];
    const runs = ((runsRes?.Success ? (runsRes.Results ?? []) : []) as RawScoringRunRow[]).filter(
        r => !isTruthyFlag(r.DryRun),
    );

    if (models.length === 0 || bindings.length === 0) {
        return [];
    }

    const entityById = new Map<string, EntityInfo>();
    for (const e of entities) {
        entityById.set(normalizeId(e.ID), e);
    }

    // Index latest completed non-dry-run scoring run by modelId (runs are ordered AsOfDate DESC)
    const latestRunByModelId = new Map<string, RawScoringRunRow>();
    for (const run of runs) {
        const modelKey = normalizeId(run.ModelID ?? run.MLModelID);
        if (modelKey && !latestRunByModelId.has(modelKey)) {
            latestRunByModelId.set(modelKey, run);
        }
    }

    // Index servable models by PipelineID (real MLModel column) with fallback to MLTrainingPipelineID
    const modelByPipelineId = new Map<string, RawMLModelRow>();
    for (const m of models) {
        const pipelineKey = normalizeId(m.PipelineID ?? m.MLTrainingPipelineID);
        if (!pipelineKey) continue;
        const existing = modelByPipelineId.get(pipelineKey);
        if (!existing || (existing.Status !== 'Published' && m.Status === 'Published')) {
            modelByPipelineId.set(pipelineKey, m);
        }
    }

    const summaries: SkipPublishedModelSummary[] = [];
    for (const b of bindings) {
        // Fail closed on authorization-restricted bindings until per-user authorization resolution is wired
        if (b.ViewAuthorizationID) continue;

        const pipelineKey = normalizeId(b.MLTrainingPipelineID ?? b.PipelineID);
        const model = modelByPipelineId.get(pipelineKey);
        if (!model?.ID || !b.TargetEntityID || !b.FeatureName) continue;

        const targetIdNorm = normalizeId(b.TargetEntityID);
        // Honor Skip Admin's fail-closed entity catalog rules (never leak excluded entities)
        if (allowedEntityIds && !allowedEntityIds.has(targetIdNorm)) continue;

        const targetEntity = entityById.get(targetIdNorm);
        const latestRun = latestRunByModelId.get(normalizeId(model.ID));
        const displayName =
            (typeof model.Name === 'string' && model.Name.trim()) ||
            (typeof model.Pipeline === 'string' && model.Pipeline.trim()) ||
            String(b.FeatureName);

        summaries.push({
            modelId: String(model.ID),
            name: displayName,
            version: typeof model.Version === 'number' ? model.Version : 1,
            pipelineId: String(b.MLTrainingPipelineID ?? b.PipelineID),
            status: model.Status === 'Published' ? 'Published' : 'Unevaluated',
            targetEntityId: String(b.TargetEntityID),
            targetEntityName: targetEntity?.Name ?? String(b.TargetEntityID),
            targetSchemaName: targetEntity?.SchemaName,
            targetBaseView: targetEntity?.BaseView,
            featureName: String(b.FeatureName),
            targetColumn: b.TargetColumn ?? null,
            mode: b.Mode === 'Scheduled' ? 'Scheduled' : 'OnDemand',
            lastScoredAt: toIsoStringOrNull(latestRun?.AsOfDate),
            lastScoredRowCount: typeof latestRun?.Written === 'number' ? latestRun.Written : null,
            outputSemantics: formatOutputSemantics(model),
            holdoutMetricsSummary: formatMetricsSummary(model),
        });
    }

    return summaries;
}
