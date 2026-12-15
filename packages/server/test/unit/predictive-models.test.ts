import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthorizationInfo, EntityInfo, IMetadataProvider, UserInfo } from '@memberjunction/core';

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

const AUTH_VIEW_PREDICTIONS_ID = '11111111-1111-4111-8111-111111111111';
const AUTH_RESTRICTED_ID = '22222222-2222-4222-8222-222222222222';
const BINDING_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const BINDING_2_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const BINDING_3_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

const mockUser = { ID: 'u-1', Email: 'test@example.com' } as unknown as UserInfo;

function makeAuth(id: string, allowed: boolean): AuthorizationInfo {
    return {
        ID: id,
        UserCanExecute: vi.fn(() => allowed),
    } as unknown as AuthorizationInfo;
}

const HONEST_MODEL_FIELDS = [
    { Name: 'ID', IsPrimaryKey: true },
    { Name: 'PipelineID' },
    { Name: 'Pipeline' },
    { Name: 'Version' },
    { Name: 'Status' },
    { Name: 'ServingWhileUnevaluated' },
    { Name: 'OutputSemantics' },
    { Name: 'HoldoutMetrics' },
];

const HONEST_BINDING_FIELDS = [
    { Name: 'ID', IsPrimaryKey: true },
    { Name: 'MLTrainingPipelineID' },
    { Name: 'TargetEntityID' },
    { Name: 'FeatureName' },
    { Name: 'TargetColumn' },
    { Name: 'Mode' },
    { Name: 'Status' },
    { Name: 'ViewAuthorizationID' },
];

function makeEntity(opts: {
    ID: string;
    Name: string;
    SchemaName?: string;
    BaseView?: string;
    Fields?: Array<{ Name: string; IsPrimaryKey?: boolean }>;
}): EntityInfo {
    const fields = opts.Fields ?? [];
    const primaryKeys = fields.filter(f => f.IsPrimaryKey);
    return {
        ID: opts.ID,
        Name: opts.Name,
        SchemaName: opts.SchemaName,
        BaseView: opts.BaseView,
        Fields: fields,
        PrimaryKeys: primaryKeys,
    } as unknown as EntityInfo;
}

function makeProvider(
    entities: EntityInfo[],
    authorizations: AuthorizationInfo[] = [
        makeAuth(AUTH_VIEW_PREDICTIONS_ID, true),
        makeAuth(AUTH_RESTRICTED_ID, false),
    ],
): IMetadataProvider {
    return {
        Entities: entities,
        Authorizations: authorizations,
    } as unknown as IMetadataProvider;
}

describe('LoadPublishedModelSummaries', () => {
    beforeEach(() => {
        mockRunViews.mockReset();
    });

    it('returns [] with zero DB queries when Predictive Studio entities are not installed', async () => {
        const provider = makeProvider([
            makeEntity({ ID: 'e-1', Name: 'Members', SchemaName: 'crm', BaseView: 'vwMembers', Fields: [{ Name: 'ID', IsPrimaryKey: true }] }),
        ]);
        const result = await LoadPublishedModelSummaries(mockUser, provider);
        expect(result).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();
    });

    it('fails closed when entity Fields metadata is empty or pre-6.3 honest-serving columns are missing', async () => {
        // Empty Fields -> must NOT pass schema gate
        const emptyFieldsProvider = makeProvider([
            makeEntity({ ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: [] }),
            makeEntity({ ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: [] }),
        ]);
        expect(await LoadPublishedModelSummaries(mockUser, emptyFieldsProvider)).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();

        // Pre-6.3 schema (lacks FeatureName / ViewAuthorizationID / ServingWhileUnevaluated)
        const pre63Provider = makeProvider([
            makeEntity({ ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: [{ Name: 'ID', IsPrimaryKey: true }, { Name: 'PipelineID' }] }),
            makeEntity({ ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: [{ Name: 'MLModelID' }, { Name: 'TargetEntityID' }] }),
        ]);
        expect(await LoadPublishedModelSummaries(mockUser, pre63Provider)).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();
    });

    it('fails closed with zero DB queries when allowedEntities is explicitly empty', async () => {
        const provider = makeProvider([
            makeEntity({ ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: HONEST_MODEL_FIELDS }),
            makeEntity({ ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: HONEST_BINDING_FIELDS }),
        ]);
        const result = await LoadPublishedModelSummaries(mockUser, provider, []);
        expect(result).toEqual([]);
        expect(mockRunViews).not.toHaveBeenCalled();
    });

    it('enforces MJ 6.3 ViewAuthorizationID semantics, entity/field allow-lists, targetEntityPrimaryKey, and bounded per-binding MLScoringRun reads', async () => {
        const membersEntity = makeEntity({
            ID: 'E-MEMBERS',
            Name: 'Members',
            SchemaName: 'AssociationDemo',
            BaseView: 'vwMembers',
            Fields: [
                { Name: 'MemberKey', IsPrimaryKey: true },
                { Name: 'Name' },
                { Name: 'UpgradeScore' },
                // ExcludedScore intentionally omitted from allowed entity fields!
            ],
        });
        const compositeEntity = makeEntity({
            ID: 'E-COMPOSITE',
            Name: 'CompositeLinks',
            SchemaName: 'AssociationDemo',
            BaseView: 'vwCompositeLinks',
            Fields: [
                { Name: 'TenantID', IsPrimaryKey: true },
                { Name: 'RecordNum', IsPrimaryKey: true },
            ],
        });
        const secretEntity = makeEntity({
            ID: 'E-SECRET',
            Name: 'HR Salaries',
            SchemaName: 'hr',
            BaseView: 'vwSalaries',
            Fields: [{ Name: 'ID', IsPrimaryKey: true }],
        });

        const provider = makeProvider([
            makeEntity({ ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: HONEST_MODEL_FIELDS }),
            makeEntity({ ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: HONEST_BINDING_FIELDS }),
            makeEntity({ ID: 'e-runs', Name: ML_SCORING_RUNS_ENTITY_NAME, Fields: [{ Name: 'ID', IsPrimaryKey: true }] }),
            membersEntity,
            compositeEntity,
            secretEntity,
        ]);

        // Call 1: models + bindings batch
        mockRunViews.mockResolvedValueOnce([
            {
                Success: true,
                Results: [
                    {
                        ID: 'm-1',
                        PipelineID: 'p-1',
                        Pipeline: 'Member Churn Pipeline',
                        Version: 3,
                        Status: 'Published',
                        OutputSemantics: JSON.stringify({ task: 'classification', adverseClass: 'Churned' }),
                        HoldoutMetrics: JSON.stringify({ auc: 0.871, brier: 0.141 }),
                    },
                    {
                        ID: 'm-2',
                        PipelineID: 'p-2',
                        Pipeline: 'Upgrade Propensity',
                        Version: 1,
                        Status: 'Unevaluated',
                        ServingWhileUnevaluated: 1,
                        ProblemType: 'classification',
                        TargetVariable: 'Upgraded',
                    },
                    {
                        ID: 'm-unserved',
                        PipelineID: 'p-3',
                        Pipeline: 'Unserved Draft',
                        Version: 1,
                        Status: 'Unevaluated',
                        ServingWhileUnevaluated: false,
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    // Included: user holds AUTH_VIEW_PREDICTIONS_ID, entity allowed, ExcludedScore stripped by field rules
                    {
                        ID: BINDING_1_ID,
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-members',
                        FeatureName: 'churn_risk_score',
                        TargetColumn: 'ExcludedScore',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: AUTH_VIEW_PREDICTIONS_ID,
                    },
                    // Included: Unevaluated + ServingWhileUnevaluated=1, UpgradeScore IS in allowed fields
                    {
                        ID: BINDING_2_ID,
                        MLTrainingPipelineID: 'p-2',
                        TargetEntityID: 'e-members',
                        FeatureName: 'upgrade_propensity',
                        TargetColumn: 'UpgradeScore',
                        Mode: 'OnDemand',
                        Status: 'Active',
                        ViewAuthorizationID: AUTH_VIEW_PREDICTIONS_ID,
                    },
                    // Included (composite PK -> targetEntityPrimaryKey omitted)
                    {
                        ID: BINDING_3_ID,
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-composite',
                        FeatureName: 'composite_churn',
                        TargetColumn: null,
                        Mode: 'OnDemand',
                        Status: 'Active',
                        ViewAuthorizationID: AUTH_VIEW_PREDICTIONS_ID,
                    },
                    // EXCLUDED: null ViewAuthorizationID -> visible to NO user per MJ 6.3
                    {
                        ID: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-members',
                        FeatureName: 'hidden_null_auth',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: null,
                    },
                    // EXCLUDED: user lacks AUTH_RESTRICTED_ID
                    {
                        ID: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-members',
                        FeatureName: 'denied_auth_feature',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: AUTH_RESTRICTED_ID,
                    },
                    // EXCLUDED: unknown authorization ID (fail-closed)
                    {
                        ID: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-members',
                        FeatureName: 'unknown_auth_feature',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: '99999999-9999-4999-8999-999999999999',
                    },
                    // EXCLUDED: target entity excluded by Skip Admin catalog
                    {
                        ID: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
                        MLTrainingPipelineID: 'p-1',
                        TargetEntityID: 'e-secret',
                        FeatureName: 'salary_risk',
                        Mode: 'Scheduled',
                        Status: 'Active',
                        ViewAuthorizationID: AUTH_VIEW_PREDICTIONS_ID,
                    },
                ],
            },
        ]);

        // Call 2: bounded per-binding MLScoringRun batch (1 MaxRows:1 view per matched authorized binding)
        mockRunViews.mockResolvedValueOnce([
            {
                Success: true,
                Results: [
                    {
                        ID: 'r-b1',
                        ModelID: 'm-1',
                        MLModelScoringBindingID: BINDING_1_ID,
                        AsOfDate: '2026-12-10T06:00:00.000Z',
                        Written: 4120,
                        DryRun: 0,
                        Status: 'completed',
                    },
                ],
            },
            {
                Success: true,
                Results: [], // no writing runs for BINDING_2_ID yet
            },
            {
                Success: true,
                Results: [
                    // Defensive check: even if a zero-written row slipped through, JS ignores it
                    {
                        ID: 'r-b3-zero',
                        ModelID: 'm-1',
                        MLModelScoringBindingID: BINDING_3_ID,
                        AsOfDate: '2026-12-12T06:00:00.000Z',
                        Written: 0,
                        DryRun: 1,
                        Status: 'completed',
                    },
                ],
            },
        ]);

        const summaries = await LoadPublishedModelSummaries(mockUser, provider, [membersEntity, compositeEntity]);
        expect(summaries).toHaveLength(3);

        // Verify Call 2 bounded MLScoringRun queries per binding with MaxRows=1 and Written > 0
        expect(mockRunViews).toHaveBeenCalledTimes(2);
        const secondBatchParams = mockRunViews.mock.calls[1][0] as Array<Record<string, unknown>>;
        expect(secondBatchParams).toHaveLength(3);
        expect(secondBatchParams[0]).toMatchObject({
            EntityName: ML_SCORING_RUNS_ENTITY_NAME,
            MaxRows: 1,
            OrderBy: 'AsOfDate DESC',
            ExtraFilter: `Status = 'completed' AND Written > 0 AND MLModelScoringBindingID = '${BINDING_1_ID}'`,
        });

        expect(summaries[0]).toEqual({
            modelId: 'm-1',
            name: 'Member Churn Pipeline',
            version: 3,
            pipelineId: 'p-1',
            status: 'Published',
            targetEntityId: 'e-members',
            targetEntityName: 'Members',
            targetSchemaName: 'AssociationDemo',
            targetBaseView: 'vwMembers',
            targetEntityPrimaryKey: 'MemberKey',
            featureName: 'churn_risk_score',
            targetColumn: null, // ExcludedScore stripped because not in allowed entity Fields
            mode: 'Scheduled',
            lastScoredAt: '2026-12-10T06:00:00.000Z',
            lastScoredRowCount: 4120,
            outputSemantics: 'task=classification, adverseClass=Churned',
            holdoutMetricsSummary: 'auc=0.871, brier=0.141',
        });

        expect(summaries[1]).toMatchObject({
            modelId: 'm-2',
            name: 'Upgrade Propensity',
            status: 'Unevaluated',
            targetEntityPrimaryKey: 'MemberKey',
            featureName: 'upgrade_propensity',
            targetColumn: 'UpgradeScore', // Kept because present in allowed entity Fields
            mode: 'OnDemand',
            lastScoredAt: null,
            lastScoredRowCount: null,
        });

        expect(summaries[2]).toMatchObject({
            modelId: 'm-1',
            targetEntityName: 'CompositeLinks',
            featureName: 'composite_churn',
            lastScoredAt: null,
            lastScoredRowCount: null,
        });
        expect('targetEntityPrimaryKey' in summaries[2]).toBe(false);
    });

    it('returns [] gracefully when RunViews reports failure', async () => {
        const provider = makeProvider([
            makeEntity({ ID: 'e-models', Name: ML_MODELS_ENTITY_NAME, Fields: HONEST_MODEL_FIELDS }),
            makeEntity({ ID: 'e-bindings', Name: ML_SCORING_BINDINGS_ENTITY_NAME, Fields: HONEST_BINDING_FIELDS }),
        ]);
        mockRunViews.mockResolvedValueOnce([{ Success: false }, { Success: true, Results: [] }]);
        const summaries = await LoadPublishedModelSummaries(mockUser, provider);
        expect(summaries).toEqual([]);
    });
});
