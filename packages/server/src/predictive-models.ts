/**
 * Predictive Studio model discovery for Skip (`SkipClientCapability.PredictiveModels`).
 *
 * Discovers published Predictive Studio models (`MJ: ML Models`) with active scoring bindings
 * (`MJ: ML Model Scoring Bindings`) and their most recent completed scoring run (`MJ: ML Scoring Runs`),
 * returning compact metadata summaries (never client row data).
 *
 * Gracefully returns `[]` on MJ instances that do not have Predictive Studio installed
 * (zero DB queries, zero errors).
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
    Name?: string;
    Version?: number;
    MLTrainingPipelineID?: string;
    Status?: string;
    ServingWhileUnevaluated?: boolean | number;
    Description?: string | null;
    HoldoutMetricsSummary?: string | null;
    MetricsJSON?: string | null;
}

interface RawScoringBindingRow {
    ID?: string;
    MLTrainingPipelineID?: string;
    TargetEntityID?: string;
    FeatureName?: string;
    TargetColumn?: string | null;
    Mode?: string;
    Status?: string;
}

interface RawScoringRunRow {
    ID?: string;
    ModelID?: string;
    MLModelID?: string;
    MLModelScoringBindingID?: string;
    AsOfDate?: string | Date | null;
    Written?: number | null;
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

function formatMetricsSummary(row: RawMLModelRow): string | null {
    if (typeof row.HoldoutMetricsSummary === 'string' && row.HoldoutMetricsSummary.trim().length > 0) {
        return row.HoldoutMetricsSummary.trim();
    }
    if (typeof row.MetricsJSON === 'string' && row.MetricsJSON.trim().length > 0) {
        try {
            const parsed = JSON.parse(row.MetricsJSON) as Record<string, unknown>;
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

/**
 * Loads compact summaries of all servable Predictive Studio models with active scoring bindings.
 * Returns `[]` immediately if Predictive Studio entities are not present in MJ metadata.
 */
export async function LoadPublishedModelSummaries(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
): Promise<SkipPublishedModelSummary[]> {
    const md = provider ?? new Metadata();
    const entities: EntityInfo[] = md.Entities ?? [];

    const hasModels = entities.some(e => e.Name === ML_MODELS_ENTITY_NAME);
    const hasBindings = entities.some(e => e.Name === ML_SCORING_BINDINGS_ENTITY_NAME);
    if (!hasModels || !hasBindings) {
        return [];
    }

    const hasRuns = entities.some(e => e.Name === ML_SCORING_RUNS_ENTITY_NAME);
    const rv = new RunView(provider as unknown as IRunViewProvider | undefined);

    const viewParams = [
        {
            EntityName: ML_MODELS_ENTITY_NAME,
            ExtraFilter: `Status = 'Published' OR (Status = 'Unevaluated' AND ServingWhileUnevaluated = 1)`,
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

    const models = (modelsRes.Results ?? []) as RawMLModelRow[];
    const bindings = (bindingsRes.Results ?? []) as RawScoringBindingRow[];
    const runs = (runsRes?.Success ? (runsRes.Results ?? []) : []) as RawScoringRunRow[];

    if (models.length === 0 || bindings.length === 0) {
        return [];
    }

    const entityById = new Map<string, EntityInfo>();
    for (const e of entities) {
        entityById.set(normalizeId(e.ID), e);
    }

    // Index latest completed run by modelId (runs are ordered AsOfDate DESC)
    const latestRunByModelId = new Map<string, RawScoringRunRow>();
    for (const run of runs) {
        const modelKey = normalizeId(run.ModelID ?? run.MLModelID);
        if (modelKey && !latestRunByModelId.has(modelKey)) {
            latestRunByModelId.set(modelKey, run);
        }
    }

    // Index servable models by pipelineId (prefer Published over Unevaluated if both appear)
    const modelByPipelineId = new Map<string, RawMLModelRow>();
    for (const m of models) {
        const pipelineKey = normalizeId(m.MLTrainingPipelineID);
        if (!pipelineKey) continue;
        const existing = modelByPipelineId.get(pipelineKey);
        if (!existing || (existing.Status !== 'Published' && m.Status === 'Published')) {
            modelByPipelineId.set(pipelineKey, m);
        }
    }

    const summaries: SkipPublishedModelSummary[] = [];
    for (const b of bindings) {
        const pipelineKey = normalizeId(b.MLTrainingPipelineID);
        const model = modelByPipelineId.get(pipelineKey);
        if (!model?.ID || !b.TargetEntityID || !b.FeatureName) continue;

        const targetEntity = entityById.get(normalizeId(b.TargetEntityID));
        const latestRun = latestRunByModelId.get(normalizeId(model.ID));

        summaries.push({
            modelId: String(model.ID),
            name: String(model.Name ?? b.FeatureName),
            version: typeof model.Version === 'number' ? model.Version : 1,
            pipelineId: String(b.MLTrainingPipelineID),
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
            outputSemantics: typeof model.Description === 'string' && model.Description.trim().length > 0 ? model.Description.trim() : null,
            holdoutMetricsSummary: formatMetricsSummary(model),
        });
    }

    return summaries;
}
