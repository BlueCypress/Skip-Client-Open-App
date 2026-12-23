import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_SKIP_CLIENT_SETTINGS, SkipDataSharingLevel, type ResolvedSkipClientSettings } from '@askskip/settings';
import type { ActionResult, MJActionEntityExtended } from '@memberjunction/actions-base';
import type {
    AgentAction,
    AgentConfiguration,
    BaseAgentNextStep,
    ExecuteAgentParams,
    ExecuteAgentResult,
    MJAIAgentEntityExtended,
    MJAIAgentRunEntityExtended,
} from '@memberjunction/ai-core-plus';
import type { UserInfo } from '@memberjunction/core';
import {
    SKIP_ANALYST_AGENT_ID,
    SKIP_COMPONENT_BUILDER_AGENT_ID,
    SKIP_DATA_ANSWERER_AGENT_ID,
    SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS,
    SKIP_LOCAL_WRAPPER_ACTION_NAMES,
    SKIP_SCHEMA_GUIDE_AGENT_ID,
    SKIP_SUB_AGENTS,
    SKIP_VISUALIZER_AGENT_ID,
} from '@askskip/core';

let currentSettings: ResolvedSkipClientSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };

const DEFAULT_MOCK_ACTIONS = [
    { ID: 'act-adhoc-raw', Name: 'Run Ad-hoc Query' },
    { ID: 'act-adhoc-wrap', Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery },
    { ID: 'act-exec-code', Name: 'Execute Code' },
];

const {
    loadSettingsMock,
    findServiceUserMock,
    actionEngineConfigMock,
    actionEngineState,
    baseValidateAgentMock,
    baseExecuteInternalMock,
    baseExecuteSingleActionMock,
    logErrorMock,
} = vi.hoisted(() => ({
    loadSettingsMock: vi.fn(async () => currentSettings),
    findServiceUserMock: vi.fn(() => ({ ID: 'svc-1' }) as unknown as UserInfo),
    actionEngineConfigMock: vi.fn(async () => true),
    actionEngineState: {
        Actions: [] as Array<{ ID: string; Name: string }>,
    },
    baseValidateAgentMock: vi.fn<() => Promise<ExecuteAgentResult | null>>(async () => null),
    baseExecuteInternalMock: vi.fn(),
    baseExecuteSingleActionMock: vi.fn(),
    logErrorMock: vi.fn(),
}));

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: loadSettingsMock,
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: findServiceUserMock,
}));

vi.mock('@memberjunction/core', () => ({
    LogStatus: vi.fn(),
    LogError: logErrorMock,
    UserInfo: class {},
}));

vi.mock('@memberjunction/ai-agents', () => ({
    BaseAgent: class MockBaseAgent {
        private _mockAgentRun: MJAIAgentRunEntityExtended | null = null;
        get AgentRun(): MJAIAgentRunEntityExtended | null {
            return this._mockAgentRun;
        }
        setMockAgentRun(run: MJAIAgentRunEntityExtended | null): void {
            this._mockAgentRun = run;
        }
        protected async validateAgent(_agent: MJAIAgentEntityExtended): Promise<ExecuteAgentResult | null> {
            return await baseValidateAgentMock();
        }
        protected async executeAgentInternal(params: ExecuteAgentParams, config: AgentConfiguration) {
            return await baseExecuteInternalMock(params, config);
        }
        public async ExecuteSingleAction(
            params: ExecuteAgentParams,
            action: AgentAction,
            actionEntity: MJActionEntityExtended,
            contextUser?: UserInfo,
        ): Promise<ActionResult> {
            return await baseExecuteSingleActionMock(params, action, actionEntity, contextUser);
        }
    },
}));

vi.mock('@memberjunction/actions', () => ({
    BaseAction: class {},
    ActionEngineServer: {
        Instance: {
            Config: actionEngineConfigMock,
            get Actions() {
                return actionEngineState.Actions;
            },
        },
    },
}));

import {
    EvaluateSkipLocalActionPolicy,
    EvaluateSkipLocalSubAgentPolicy,
    ResolveSkipLocalSubAgentIdentity,
    SkipLocalSubAgent,
} from '../../src/skip-local-sub-agent.js';

type InternalSkipLocalSubAgent = SkipLocalSubAgent & {
    setMockAgentRun(run: MJAIAgentRunEntityExtended | null): void;
    validateAgent(agent: MJAIAgentEntityExtended): Promise<ExecuteAgentResult | null>;
    executeAgentInternal(
        params: ExecuteAgentParams,
        config: AgentConfiguration,
    ): Promise<{ finalStep: BaseAgentNextStep; stepCount: number }>;
};

const SUB_AGENT_CONFIG = {
    childPrompt: { ID: 'sub-prompt-1' },
    childAgents: [],
} as unknown as AgentConfiguration;

const USER = { ID: 'u-1' } as unknown as UserInfo;

function makeAgentEntity(id: string, name: string, status = 'Active'): MJAIAgentEntityExtended {
    return { ID: id, Name: name, Status: status } as unknown as MJAIAgentEntityExtended;
}

function makeParams(
    agent: MJAIAgentEntityExtended | undefined,
    overrides: Partial<ExecuteAgentParams> = {},
): ExecuteAgentParams {
    return {
        agent,
        contextUser: USER,
        conversationMessages: [{ role: 'user', content: 'Run check' }],
        ...overrides,
    } as unknown as ExecuteAgentParams;
}

function makeActionEntity(name: string, id = 'act-1'): MJActionEntityExtended {
    return { ID: id, Name: name } as unknown as MJActionEntityExtended;
}

describe('SkipLocalSubAgent pure policy helpers', () => {
    it('assigns SkipLocalSubAgent driverClass to all four local sub-agents and keeps SkipProxyAgent on Component Builder', () => {
        const builder = SKIP_SUB_AGENTS.find((s) => s.id === SKIP_COMPONENT_BUILDER_AGENT_ID);
        expect(builder?.driverClass).toBe('SkipProxyAgent');

        const local = SKIP_SUB_AGENTS.filter((s) => s.id !== SKIP_COMPONENT_BUILDER_AGENT_ID);
        expect(local.map((s) => s.name)).toEqual([
            'Skip: Data Answerer',
            'Skip: Analyst',
            'Skip: Schema Guide',
            'Skip: Visualizer',
        ]);
        for (const spec of local) {
            expect(spec.driverClass).toBe(SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS);
        }
    });

    it('resolves canonical identity by UUID first (resilient to renames) and falls back to name', () => {
        expect(
            ResolveSkipLocalSubAgentIdentity({
                ID: SKIP_ANALYST_AGENT_ID.toLowerCase(),
                Name: 'Custom Renamed Analyst',
            }),
        ).toBe('Skip: Analyst');
        expect(
            ResolveSkipLocalSubAgentIdentity({
                ID: '99999999-9999-4999-8999-999999999999',
                Name: '  skip: schema guide  ',
            }),
        ).toBe('Skip: Schema Guide');
        expect(
            ResolveSkipLocalSubAgentIdentity({
                ID: '99999999-9999-4999-8999-999999999999',
                Name: 'Unrelated Agent',
            }),
        ).toBeNull();
        expect(ResolveSkipLocalSubAgentIdentity(null)).toBeNull();
    });

    it('fails closed conservatively for unrecognized sub-agents below full data-sharing level', () => {
        const schemaSettings = {
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
        };
        const fullSettings = {
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        };
        const customAgent = { ID: '11111111-1111-4111-8111-111111111111', Name: 'Custom Cloned Analyst' };

        expect(EvaluateSkipLocalSubAgentPolicy(customAgent, schemaSettings).Allowed).toBe(false);
        expect(EvaluateSkipLocalSubAgentPolicy(customAgent, fullSettings).Allowed).toBe(true);
        expect(EvaluateSkipLocalSubAgentPolicy(null, fullSettings).Allowed).toBe(false);
    });

    it('evaluates privileged and row-reading actions accurately against org settings', () => {
        const schemaEnabled = {
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        };
        const fullNoTools = {
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        };
        const fullAllTools = {
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
        };

        expect(EvaluateSkipLocalActionPolicy(['Execute Code'], fullNoTools).Allowed).toBe(false);
        expect(EvaluateSkipLocalActionPolicy(['Execute Code'], fullAllTools).Allowed).toBe(true);
        expect(EvaluateSkipLocalActionPolicy(['Run Ad-hoc Query'], fullNoTools).Allowed).toBe(false);
        expect(EvaluateSkipLocalActionPolicy([SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery], fullNoTools).Allowed).toBe(false);
        expect(EvaluateSkipLocalActionPolicy([SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery], fullAllTools).Allowed).toBe(true);
        expect(EvaluateSkipLocalActionPolicy(['Run Stored Query'], schemaEnabled).Allowed).toBe(false);
        expect(EvaluateSkipLocalActionPolicy(['Get Records'], schemaEnabled).Allowed).toBe(false);
        expect(EvaluateSkipLocalActionPolicy(['Get Entity Details'], schemaEnabled).Allowed).toBe(true);
    });
});

describe('SkipLocalSubAgent runtime enforcement', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };
        actionEngineState.Actions = DEFAULT_MOCK_ACTIONS.map((a) => ({ ...a }));
        loadSettingsMock.mockImplementation(async () => currentSettings);
        actionEngineConfigMock.mockResolvedValue(true);
        baseValidateAgentMock.mockResolvedValue(null);
        baseExecuteInternalMock.mockResolvedValue({
            finalStep: { step: 'Success', terminate: true, message: 'sub-agent completed' },
            stepCount: 1,
        });
        baseExecuteSingleActionMock.mockResolvedValue({
            Success: true,
            Message: 'action completed',
            Params: [],
        } as unknown as ActionResult);
    });

    describe('validateAgent', () => {
        it.each([
            [SKIP_DATA_ANSWERER_AGENT_ID, 'Skip: Data Answerer'],
            [SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'],
            [SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'],
            [SKIP_VISUALIZER_AGENT_ID, 'Skip: Visualizer'],
        ])('refuses %s in validateAgent when Skip Local is disabled', async (id, name) => {
            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const run = { Status: 'Running', Success: true } as unknown as MJAIAgentRunEntityExtended;
            subAgent.setMockAgentRun(run);

            const result = await subAgent.validateAgent(makeAgentEntity(id, name));

            expect(result).not.toBeNull();
            expect(result?.success).toBe(false);
            expect(run.Status).toBe('Failed');
            expect(run.Success).toBe(false);
            expect(run.FinalStep).toBe('Failed');
            expect(run.ErrorMessage).toContain('Skip Local is disabled');
        });

        it('refuses row-reading sub-agents below full data-sharing level and allows Schema Guide', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.Schema,
            };
            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;

            const analystResult = await subAgent.validateAgent(
                makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'),
            );
            expect(analystResult?.success).toBe(false);
            expect(analystResult?.agentRun?.ErrorMessage).toContain('data-sharing level');

            const schemaResult = await subAgent.validateAgent(
                makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'),
            );
            expect(schemaResult).toBeNull();
        });

        it('respects BaseAgent.validateAgent failure before checking Skip settings', async () => {
            const baseFailure = {
                success: false,
                agentRun: { ErrorMessage: 'Agent is not active' },
            } as unknown as ExecuteAgentResult;
            baseValidateAgentMock.mockResolvedValueOnce(baseFailure);

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.validateAgent(
                makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst', 'Disabled'),
            );

            expect(result).toBe(baseFailure);
            expect(loadSettingsMock).not.toHaveBeenCalled();
        });

        it('fails closed in validateAgent when loading settings throws', async () => {
            loadSettingsMock.mockRejectedValueOnce(new Error('DB connection lost'));
            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;

            const result = await subAgent.validateAgent(
                makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'),
            );

            expect(result?.success).toBe(false);
            expect(result?.agentRun?.ErrorMessage).toContain('Could not verify Skip Local settings');
        });
    });

    describe('executeAgentInternal', () => {
        it.each([
            [SKIP_DATA_ANSWERER_AGENT_ID, 'Skip: Data Answerer'],
            [SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'],
            [SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'],
            [SKIP_VISUALIZER_AGENT_ID, 'Skip: Visualizer'],
        ])('refuses %s directly when Skip Local is disabled without invoking BaseAgent', async (id, name) => {
            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(id, name)),
                SUB_AGENT_CONFIG,
            );

            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
            expect(result.stepCount).toBe(0);
            expect(result.finalStep.step).toBe('Failed');
            expect(result.finalStep.terminate).toBe(true);
            expect(result.finalStep.errorMessage).toContain('Skip Local is disabled');
        });

        it.each([
            [SKIP_DATA_ANSWERER_AGENT_ID, 'Skip: Data Answerer'],
            [SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'],
            [SKIP_VISUALIZER_AGENT_ID, 'Skip: Visualizer'],
        ])('refuses row-reading sub-agent %s when DataSharingLevel is below full sharing', async (id, name) => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles,
            };

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(id, name)),
                SUB_AGENT_CONFIG,
            );

            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
            expect(result.stepCount).toBe(0);
            expect(result.finalStep.step).toBe('Failed');
            expect(result.finalStep.errorMessage).toContain('data-sharing level');
        });

        it('allows Skip: Schema Guide at schema level, appends global action removals, and sets query limits', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.Schema,
                AllowRunAdHocQuery: false,
                AllowExecuteCode: false,
                SkipLocalMaxRows: 75,
                SkipLocalColumnMaxLength: 120,
            };

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const params = makeParams(makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'));

            const result = await subAgent.executeAgentInternal(params, SUB_AGENT_CONFIG);

            expect(baseExecuteInternalMock).toHaveBeenCalledTimes(1);
            expect(result.finalStep.step).toBe('Success');
            expect(params.actionChanges).toEqual([
                {
                    scope: 'global',
                    mode: 'remove',
                    actionIds: ['act-adhoc-raw', 'act-adhoc-wrap', 'act-exec-code'],
                },
            ]);
            expect(params.data).toMatchObject({
                skipLocalLimits: { maxRows: 75, columnMaxLength: 120 },
            });
        });

        it('removes Execute Code on Skip: Analyst when allowExecuteCode is off and appends after existing actionChanges', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: false,
            };

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const params = makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'), {
                actionChanges: [{ scope: 'global', mode: 'add', actionIds: ['act-exec-code'] }],
            });

            const result = await subAgent.executeAgentInternal(params, SUB_AGENT_CONFIG);

            expect(baseExecuteInternalMock).toHaveBeenCalledTimes(1);
            expect(result.finalStep.step).toBe('Success');
            expect(params.actionChanges).toEqual([
                { scope: 'global', mode: 'add', actionIds: ['act-exec-code'] },
                { scope: 'global', mode: 'remove', actionIds: ['act-exec-code'] },
            ]);
        });

        it('skips ActionEngineServer lookup when all privileged tools are permitted', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: true,
            };

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const params = makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'));

            const result = await subAgent.executeAgentInternal(params, SUB_AGENT_CONFIG);

            expect(baseExecuteInternalMock).toHaveBeenCalledTimes(1);
            expect(actionEngineConfigMock).not.toHaveBeenCalled();
            expect(params.actionChanges).toBeUndefined();
            expect(result.finalStep.step).toBe('Success');
        });

        it('fails closed when ActionEngineServer.Config throws while resolving tool removals', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: false,
            };
            actionEngineConfigMock.mockRejectedValueOnce(new Error('ActionEngine unavailable'));

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst')),
                SUB_AGENT_CONFIG,
            );

            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
            expect(result.finalStep.step).toBe('Failed');
            expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('ActionEngine unavailable'));
        });

        it('fails closed when an expected disallowed action ID cannot be resolved', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: false,
            };
            actionEngineState.Actions = DEFAULT_MOCK_ACTIONS.filter((a) => a.Name !== 'Execute Code');

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst')),
                SUB_AGENT_CONFIG,
            );

            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
            expect(result.finalStep.step).toBe('Failed');
            expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('Execute Code'));
        });

        it('fails closed when contextUser or agent identity is missing or settings loader throws', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: true,
            };
            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;

            const noUserResult = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'), {
                    contextUser: undefined as unknown as UserInfo,
                }),
                SUB_AGENT_CONFIG,
            );
            expect(noUserResult.finalStep.step).toBe('Failed');

            const noAgentResult = await subAgent.executeAgentInternal(
                makeParams(undefined),
                SUB_AGENT_CONFIG,
            );
            expect(noAgentResult.finalStep.step).toBe('Failed');

            loadSettingsMock.mockRejectedValueOnce(new Error('settings error'));
            const settingsErrResult = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst')),
                SUB_AGENT_CONFIG,
            );
            expect(settingsErrResult.finalStep.step).toBe('Failed');
            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        });

        it('enforces row-reading restrictions by canonical ID even if the sub-agent was renamed', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.Schema,
            };

            const subAgent = new SkipLocalSubAgent() as InternalSkipLocalSubAgent;
            const result = await subAgent.executeAgentInternal(
                makeParams(makeAgentEntity(SKIP_DATA_ANSWERER_AGENT_ID, 'Renamed Helper')),
                SUB_AGENT_CONFIG,
            );

            expect(baseExecuteInternalMock).not.toHaveBeenCalled();
            expect(result.finalStep.step).toBe('Failed');
        });
    });

    describe('ExecuteSingleAction', () => {
        it('blocks any action (including metadata actions) when Skip Local is disabled', async () => {
            const subAgent = new SkipLocalSubAgent();
            const params = makeParams(makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'));

            const result = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Get Entity Details', params: { EntityName: 'Users' } } as AgentAction,
                makeActionEntity('Get Entity Details'),
                USER,
            );

            expect(baseExecuteSingleActionMock).not.toHaveBeenCalled();
            expect(result.Success).toBe(false);
            expect(result.Message).toContain('Skip Local is disabled');
        });

        it('blocks Execute Code when allowExecuteCode is false even when Skip Local is enabled at full sharing', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: true,
                AllowExecuteCode: false,
            };

            const subAgent = new SkipLocalSubAgent();
            const params = makeParams(makeAgentEntity(SKIP_ANALYST_AGENT_ID, 'Skip: Analyst'));

            const blocked = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Execute Code', params: { code: '1+1' } } as AgentAction,
                makeActionEntity('Execute Code', 'act-exec-code'),
                USER,
            );

            expect(baseExecuteSingleActionMock).not.toHaveBeenCalled();
            expect(blocked.Success).toBe(false);
            expect(blocked.Message).toContain('Execute Code');

            // Non-privileged action on the same agent still proceeds
            const allowed = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Get Graph Context', params: {} } as AgentAction,
                makeActionEntity('Get Graph Context', 'act-graph'),
                USER,
            );

            expect(baseExecuteSingleActionMock).toHaveBeenCalledTimes(1);
            expect(allowed.Success).toBe(true);
        });

        it('blocks Run Ad-hoc Query and its wrapper when allowRunAdHocQuery is false', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
                AllowRunAdHocQuery: false,
                AllowExecuteCode: true,
            };

            const subAgent = new SkipLocalSubAgent();
            const params = makeParams(makeAgentEntity(SKIP_DATA_ANSWERER_AGENT_ID, 'Skip: Data Answerer'));

            const rawBlocked = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Run Ad-hoc Query', params: { Query: 'SELECT 1' } } as AgentAction,
                makeActionEntity('Run Ad-hoc Query', 'act-adhoc-raw'),
                USER,
            );
            const wrapperBlocked = await subAgent.ExecuteSingleAction(
                params,
                { name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery, params: { Query: 'SELECT 1' } } as AgentAction,
                makeActionEntity(SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery, 'act-adhoc-wrap'),
                USER,
            );

            expect(baseExecuteSingleActionMock).not.toHaveBeenCalled();
            expect(rawBlocked.Success).toBe(false);
            expect(wrapperBlocked.Success).toBe(false);
        });

        it('allows permitted actions on Skip: Schema Guide at schema level and blocks row-reading actions', async () => {
            currentSettings = {
                ...DEFAULT_SKIP_CLIENT_SETTINGS,
                EnableSkipLocal: true,
                DataSharingLevel: SkipDataSharingLevel.Schema,
                AllowRunAdHocQuery: false,
                AllowExecuteCode: false,
            };

            const subAgent = new SkipLocalSubAgent();
            const params = makeParams(makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'));

            const metadataAllowed = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Get Entity Details', params: { EntityName: 'Members' } } as AgentAction,
                makeActionEntity('Get Entity Details'),
                USER,
            );
            expect(metadataAllowed.Success).toBe(true);
            expect(baseExecuteSingleActionMock).toHaveBeenCalledTimes(1);

            const rowBlocked = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Get Records', params: { EntityName: 'Members' } } as AgentAction,
                makeActionEntity('Get Records'),
                USER,
            );
            expect(rowBlocked.Success).toBe(false);
            expect(baseExecuteSingleActionMock).toHaveBeenCalledTimes(1);
        });

        it('fails closed in ExecuteSingleAction when settings load throws', async () => {
            loadSettingsMock.mockRejectedValueOnce(new Error('timeout'));
            const subAgent = new SkipLocalSubAgent();
            const params = makeParams(makeAgentEntity(SKIP_SCHEMA_GUIDE_AGENT_ID, 'Skip: Schema Guide'));

            const result = await subAgent.ExecuteSingleAction(
                params,
                { name: 'Get Entity Details', params: {} } as AgentAction,
                makeActionEntity('Get Entity Details'),
                USER,
            );

            expect(baseExecuteSingleActionMock).not.toHaveBeenCalled();
            expect(result.Success).toBe(false);
            expect(result.Message).toContain('Could not verify Skip Local settings');
        });
    });
});
