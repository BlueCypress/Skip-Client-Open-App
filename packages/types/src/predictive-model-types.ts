/**
 * Compact metadata summary of a published Predictive Studio model and its active scoring binding,
 * sent to Skip when the client advertises `SkipClientCapability.PredictiveModels`.
 *
 * Contains metadata and summary holdout metrics only — never client row data.
 */
export interface SkipPublishedModelSummary {
    /** Primary key of the `MJ: ML Models` record. */
    modelId: string;
    /** Display name of the model (or training pipeline). */
    name: string;
    /** Integer model version number. */
    version: number;
    /** Primary key of the parent `MJ: ML Training Pipelines` record. */
    pipelineId: string;
    /** Serving lifecycle status (`Published` or pre-gate `Unevaluated` with `ServingWhileUnevaluated = 1`). */
    status: 'Published' | 'Unevaluated';
    /** Primary key of the target `MJ: Entities` record that this model scores. */
    targetEntityId: string;
    /** Display name of the target entity (e.g., `Members`, `Contacts`). */
    targetEntityName: string;
    /** SQL schema name of the target entity (when resolvable from metadata). */
    targetSchemaName?: string;
    /** SQL base view name of the target entity (when resolvable from metadata). */
    targetBaseView?: string;
    /** Single-column primary key field name of the target entity (for 1:1 `RecordID` joins; omitted for composite PKs). */
    targetEntityPrimaryKey?: string;
    /** Feature name stored in `MJ: Feature Values` / `vwLatestFeatureValues` (`Source = 'Model'`, `Role = 'Champion'`). */
    featureName: string;
    /** Optional materialized column on the target entity if the binding writes directly to it. */
    targetColumn?: string | null;
    /** Scoring binding mode (`OnDemand` or `Scheduled`). */
    mode: 'OnDemand' | 'Scheduled';
    /** ISO timestamp / `AsOfDate` of the most recent completed scoring run, if any. */
    lastScoredAt?: string | null;
    /** Number of rows written by the most recent completed scoring run, if any. */
    lastScoredRowCount?: number | null;
    /** Optional description / output semantics (e.g., probability 0..1 of 12-month churn). */
    outputSemantics?: string | null;
    /** Optional compact summary of holdout evaluation metrics (e.g., `AUC=0.84, Brier=0.14`). */
    holdoutMetricsSummary?: string | null;
}
