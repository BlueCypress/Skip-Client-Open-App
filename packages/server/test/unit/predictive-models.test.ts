import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';

const { mockRunViews } = vi.hoisted(() => ({
    mockRunViews: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    class MockRunView {
        RunViews = mockRunViews;
    }
    return {
        ...actual,
        RunView: MockRunView,
    };
});

import {
    LoadPublishedModelSummaries,
    ML_MODELS_ENTITY_NAME,
    ML_SCORING_BINDINGS_ENTITY_NAME,
    ML_SCORING_RUNS_ENTITY_NAME,
} from '../../src/predictive-models.js';

const mockUser = { ID: 'u-1', Email: 'test@example.com' } as unknown as UserInfo;

function makeProvider(entityNames: Array<{ ID: string; Name: string; SchemaName?: string; BaseView?: string }>): IMetadataProvider {
    return {
        Entities: entityNames,
    } as unknown as IMetadataProvider;
}

describe('LoadPublishedModelSummaries', () => {
    beforeEach(() => {
        mockRunViews.mockReset();
    });

    it('returns [] with zero DB queries when Predictive Studio entities are not installed', async () => {
        const provider = makeProvider([
            { ID: 'e-1', Name: 'Members', SchemaName: 'crm', BaseView: 'vwMembers' },
        ]);
        const result = await LoadPublishedModelSummaries(mockUser, provider);
        expect(result).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();
    });

    it('joins Published models, active bindings, latest completed scoring run, and target entity metadata', async () => {
        const provider = makeProvider([
            { ID: 'e-models', Name: ML_MODELS_ENTITY_NAME },
            { ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME },
            { ID: 'e-runs', Name: ML_SCORING_RUNS_ENTITY_NAME },
            { ID: 'E-MEMBERS', Name: 'Members', SchemaName: 'AssociationDemo', BaseView: 'vwMembers' },
        ]);

        mockRunViews.mockResolvedValue([
            {
                Success: true,
                Results: [
                    {
                        ID: 'm-1',
                        Name: 'Member Churn Risk',
                        Version: 3,
                        MLTrainingPipelineID: 'p-1',
                        Status: 'Published',
                        Description: '12-month renewal churn probability (0..1)',
                        MetricsJSON: JSON.stringify({ auc: 0.842, brier: 0.141 }),
                    },
                    {
                        ID: 'm-2',
                        Name: 'Unevaluated Fallback',
                        Version: 1,
                        MLTrainingPipelineID: 'p-2',
                        Status: 'Unevaluated',
                        ServingWhileUnevaluated: 1,
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    {
                        ID: 'b-1',
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-members',
                        FeatureName: 'churn_risk_score',
                        TargetColumn: null,
                        Mode: 'Scheduled',
                        Status: 'Active',
                    },
                    {
                        ID: 'b-2',
                        MLTrainingPipelineID: 'p-2',
                        TargetEntityID: 'e-members',
                        FeatureName: 'upgrade_propensity',
                        TargetColumn: 'UpgradeScore',
                        Mode: 'OnDemand',
                        Status: 'Active',
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    {
                        ID: 'r-new',
                        ModelID: 'm-1',
                        AsOfDate: '2026-12-01T00:00:00.000Z',
                        Written: 4120,
                        Status: 'completed',
                    },
                    {
                        ID: 'r-old',
                        ModelID: 'm-1',
                        AsOfDate: '2026-11-01T00:00:00.000Z',
                        Written: 3900,
                        Status: 'completed',
                    },
                ],
            },
        ]);

        const summaries = await LoadPublishedModelSummaries(mockUser, provider);
        expect(summaries).toHaveLength(2);
        expect(summaries[0]).toEqual({
            modelId: 'm-1',
            name: 'Member Churn Risk',
            version: 3,
            pipelineId: 'p-1',
            status: 'Published',
            targetEntityId: 'e-members',
            targetEntityName: 'Members',
            targetSchemaName: 'AssociationDemo',
            targetBaseView: 'vwMembers',
            featureName: 'churn_risk_score',
            targetColumn: null,
            mode: 'Scheduled',
            lastScoredAt: '2026-12-01T00:00:00.000Z',
            lastScoredRowCount: 4120,
            outputSemantics: '12-month renewal churn probability (0..1)',
            holdoutMetricsSummary: 'auc=0.842, brier=0.141',
        });
        expect(summaries[1]).toMatchObject({
            modelId: 'm-2',
            status: 'Unevaluated',
            featureName: 'upgrade_propensity',
            targetColumn: 'UpgradeScore',
            mode: 'OnDemand',
            lastScoredAt: null,
            lastScoredRowCount: null,
        });
    });

    it('returns [] gracefully when RunViews reports failure', async () => {
        const provider = makeProvider([
            { ID: 'e-models', Name: ML_MODELS_ENTITY_NAME },
            { ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME },
        ]);
        mockRunViews.mockResolvedValue([{ Success: false }, { Success: true, Results: [] }]);
        const summaries = await LoadPublishedModelSummaries(mockUser, provider);
        expect(summaries).toEqual([]);
    });

    it('matches real PS_Honest_Serving_Schema columns (PipelineID, Pipeline, OutputSemantics, HoldoutMetrics), skips DryRun/ViewAuthorizationID/excluded entities, and gates pre-#6517 schemas', async () => {
        // 1. Pre-#6517 schema (no FeatureName on bindings) -> returns [] with zero DB calls
        const preGateProvider = {
            Entities: [
                { ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: [{ Name: 'PipelineID' }] },
                { ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: [{ Name: 'MLModelID' }, { Name: 'TargetEntityID' }] },
            ],
        } as unknown as IMetadataProvider;
        expect(await LoadPublishedModelSummaries(mockUser, preGateProvider)).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();

        // 2. Real PS_Honest_Serving_Schema columns + DryRun skip + ViewAuthorizationID skip + allowedEntityIds filter
        const provider = makeProvider([
            { ID: 'e-models', Name: ML_MODELS_ENTITY_NAME },
            { ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME },
            { ID: 'e-runs', Name: ML_SCORING_RUNS_ENTITY_NAME },
            { ID: 'e-members', Name: 'Members', SchemaName: 'AssociationDemo', BaseView: 'vwMembers' },
            { ID: 'e-secret', Name: 'HR Salaries', SchemaName: 'hr', BaseView: 'vwSalaries' },
        ]);

        mockRunViews.mockResolvedValue([
            {
                Success: true,
                Results: [
                    {
                        ID: 'm-real',
                        PipelineID: 'pipe-real',
                        Pipeline: 'Member Churn Pipeline',
                        Version: 2,
                        Status: 'Published',
                        OutputSemantics: JSON.stringify({ task: 'classification', adverseClass: 'Churned' }),
                        HoldoutMetrics: JSON.stringify({ auc: 0.871, logLoss: 0.312 }),
                    },
                    {
                        ID: 'm-nonserving',
                        PipelineID: 'pipe-nonserving',
                        Pipeline: 'Demoted Unserved',
                        Version: 1,
                        Status: 'Unevaluated',
                        ServingWhileUnevaluated: false,
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    {
                        ID: 'b-ok',
                        MLTrainingPipelineID: 'pipe-real',
                        TargetEntityID: 'e-members',
                        FeatureName: 'churn_prob',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: null,
                    },
                    {
                        ID: 'b-auth-restricted',
                        MLTrainingPipelineID: 'pipe-real',
                        TargetEntityID: 'e-members',
                        FeatureName: 'restricted_churn',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: 'auth-guid-1',
                    },
                    {
                        ID: 'b-excluded-entity',
                        MLTrainingPipelineID: 'pipe-real',
                        TargetEntityID: 'e-secret',
                        FeatureName: 'salary_risk',
                        Mode: 'Scheduled',
                        Status: 'Active',
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    {
                        ID: 'r-dry',
                        ModelID: 'm-real',
                        AsOfDate: '2026-12-14T12:00:00.000Z',
                        Written: 0,
                        DryRun: 1,
                        Status: 'completed',
                    },
                    {
                        ID: 'r-live',
                        ModelID: 'm-real',
                        AsOfDate: '2026-12-10T06:00:00.000Z',
                        Written: 1850,
                        DryRun: 0,
                        Status: 'completed',
                    },
                ],
            },
        ]);

        const allowed = new Set(['e-members']);
        const summaries = await LoadPublishedModelSummaries(mockUser, provider, allowed);
        expect(summaries).toHaveLength(1);
        expect(summaries[0]).toMatchObject({
            modelId: 'm-real',
            name: 'Member Churn Pipeline',
            pipelineId: 'pipe-real',
            featureName: 'churn_prob',
            lastScoredAt: '2026-12-10T06:00:00.000Z',
            lastScoredRowCount: 1850,
            outputSemantics: 'task=classification, adverseClass=Churned',
            holdoutMetricsSummary: 'auc=0.871, logLoss=0.312',
        });
    });
});
