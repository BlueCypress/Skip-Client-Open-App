import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_SKIP_CLIENT_SETTINGS, SkipDataSharingLevel, type ResolvedSkipClientSettings } from '@askskip/settings';
import type { UserInfo } from '@memberjunction/core';
import type { AgentConfiguration, BaseAgentNextStep, ExecuteAgentParams } from '@memberjunction/ai-core-plus';

let currentSettings: ResolvedSkipClientSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };

const DEFAULT_MOCK_AGENTS = [
    { ID: 'a-builder', Name: 'Skip: Component Builder' },
    { ID: 'a-answerer', Name: 'Skip: Data Answerer' },
    { ID: 'a-analyst', Name: 'Skip: Analyst' },
    { ID: 'a-viz', Name: 'Skip: Visualizer' },
    { ID: 'a-schema', Name: 'Skip: Schema Guide' },
];

const DEFAULT_MOCK_ACTIONS = [
    { ID: 'act-adhoc-raw', Name: 'Run Ad-hoc Query' },
    { ID: 'act-adhoc-wrap', Name: 'Skip Local: Run Ad-hoc Query' },
    { ID: 'act-exec-code', Name: 'Execute Code' },
];

const {
    aiEngineConfigMock,
    aiEngineState,
    actionEngineConfigMock,
    actionEngineState,
    baseExecuteInternalMock,
    runViewMock,
    runQueryMock,
    logErrorMock,
} = vi.hoisted(() => ({
    aiEngineConfigMock: vi.fn(async () => true),
    aiEngineState: {
        Agents: [] as Array<{ ID: string; Name: string }>,
    },
    actionEngineConfigMock: vi.fn(async () => true),
    actionEngineState: {
        Actions: [] as Array<{ ID: string; Name: string }>,
    },
    baseExecuteInternalMock: vi.fn(),
    runViewMock: vi.fn(async () => ({ Success: true, Results: [] })),
    runQueryMock: vi.fn(async () => ({ Success: true, Results: [] })),
    logErrorMock: vi.fn(),
}));

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: vi.fn(async () => currentSettings),
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: vi.fn(() => ({ ID: 'svc-1' }) as unknown as UserInfo),
}));

vi.mock('@memberjunction/core', () => ({
    LogStatus: vi.fn(),
    LogError: logErrorMock,
    RunView: class {
        RunView = runViewMock;
    },
    RunQuery: class {
        RunQuery = runQueryMock;
    },
    UserInfo: class {},
}));

vi.mock('@memberjunction/ai-agents', () => ({
    BaseAgent: class MockBaseAgent {
        AgentRun: { ID?: string; LastRunID?: string } | null = null;
        protected async executeAgentInternal(params: ExecuteAgentParams, config: AgentConfiguration) {
            return await baseExecuteInternalMock(params, config);
        }
        protected async executeNextStep(
            _params: ExecuteAgentParams,
            _config: AgentConfiguration,
            previousDecision: BaseAgentNextStep,
        ) {
            return previousDecision;
        }
        protected resolveSubAgentByName() {
            return undefined;
        }
    },
}));

vi.mock('@memberjunction/aiengine', () => ({
    AIEngine: {
        Instance: {
            Config: aiEngineConfigMock,
            get Agents() {
                return aiEngineState.Agents;
            },
            GetAgentByName: vi.fn(() => undefined),
        },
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

import { SkipLocalAgent, SKIP_COMPONENT_BUILDER_NAME } from '../../src/skip-local-agent.js';
import { BuildSkipLocalExecutionOverrides } from '../../src/skip-local-settings.js';

type InternalSkipLocalAgent = SkipLocalAgent & {
    executeAgentInternal(
        p: ExecuteAgentParams,
        c: AgentConfiguration,
    ): Promise<{ finalStep: BaseAgentNextStep; stepCount: number }>;
    applySkipLocalExecutionOverrides(
        p: ExecuteAgentParams,
        o: ReturnType<typeof BuildSkipLocalExecutionOverrides>,
    ): Promise<boolean>;
    delegateToComponentBuilder(
        p: ExecuteAgentParams,
        c: AgentConfiguration,
        reasoning: string,
    ): Promise<{ finalStep: BaseAgentNextStep; stepCount: number }>;
};

function makeParams(text = 'How many members do we have?'): ExecuteAgentParams {
    return {
        contextUser: { ID: 'u1' } as unknown as UserInfo,
        conversationMessages: [{ role: 'user', content: text }],
    } as unknown as ExecuteAgentParams;
}

const ROUTER_CONFIG = {
    childPrompt: { ID: 'router-prompt-1' },
    childAgents: [],
} as unknown as AgentConfiguration;

describe('SkipLocalAgent runtime settings enforcement (#67)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };
        aiEngineState.Agents = DEFAULT_MOCK_AGENTS.map((a) => ({ ...a }));
        actionEngineState.Actions = DEFAULT_MOCK_ACTIONS.map((a) => ({ ...a }));
        aiEngineConfigMock.mockResolvedValue(true);
        actionEngineConfigMock.mockResolvedValue(true);
        baseExecuteInternalMock.mockResolvedValue({
            finalStep: { step: 'Success', terminate: true, message: 'from local router' },
            stepCount: 1,
        });
    });

    it('returns early and delegates to Skip: Component Builder without running the base router when Skip Local is off', async () => {
        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi
            .spyOn(agent, 'delegateToComponentBuilder')
            .mockResolvedValue({
                finalStep: { step: 'Success', terminate: true, message: 'from brain' },
                stepCount: 1,
            });

        const result = await agent.executeAgentInternal(makeParams(), ROUTER_CONFIG);

        expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('from brain');
    });

    it('applies subAgentChanges, actionChanges, blocked sub-agents, and query limits through executeAgentInternal', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
            SkipLocalMaxRows: 42,
            SkipLocalColumnMaxLength: 90,
        };

        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi.spyOn(agent, 'delegateToComponentBuilder');
        const params = makeParams('What tables exist?');

        const result = await agent.executeAgentInternal(params, ROUTER_CONFIG);

        expect(delegateSpy).not.toHaveBeenCalled();
        expect(baseExecuteInternalMock).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('from local router');

        expect(params.subAgentChanges).toEqual([
            { scope: 'root', mode: 'remove', subAgentIds: ['a-answerer', 'a-analyst', 'a-viz'] },
        ]);
        expect(params.actionChanges).toEqual([
            { scope: 'all-subagents', mode: 'remove', actionIds: ['act-adhoc-raw', 'act-adhoc-wrap', 'act-exec-code'] },
        ]);
        expect(params.data).toMatchObject({
            skipLocalBlockedSubAgents: ['Skip: Data Answerer', 'Skip: Analyst', 'Skip: Visualizer'],
            skipLocalLimits: { maxRows: 42, columnMaxLength: 90 },
        });
    });

    it('delegates to Skip: Component Builder when AIEngine.Config throws while resolving sub-agent overrides', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
        };
        aiEngineConfigMock.mockRejectedValueOnce(new Error('AIEngine unavailable'));

        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi
            .spyOn(agent, 'delegateToComponentBuilder')
            .mockResolvedValue({
                finalStep: { step: 'Success', terminate: true, message: 'delegated on aiengine error' },
                stepCount: 1,
            });

        const params = makeParams('What tables exist?');
        const result = await agent.executeAgentInternal(params, ROUTER_CONFIG);

        expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('delegated on aiengine error');
        expect(params.subAgentChanges).toBeUndefined();
        expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('AIEngine unavailable'));
    });

    it('delegates to Skip: Component Builder when ActionEngineServer.Config throws while resolving action overrides', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        };
        actionEngineConfigMock.mockRejectedValueOnce(new Error('ActionEngine unavailable'));

        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi
            .spyOn(agent, 'delegateToComponentBuilder')
            .mockResolvedValue({
                finalStep: { step: 'Success', terminate: true, message: 'delegated on actionengine error' },
                stepCount: 1,
            });

        const params = makeParams('How many active members?');
        const result = await agent.executeAgentInternal(params, ROUTER_CONFIG);

        expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('delegated on actionengine error');
        expect(params.actionChanges).toBeUndefined();
        expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('ActionEngine unavailable'));
    });

    it('delegates to Skip: Component Builder when an expected sub-agent ID cannot be resolved', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
        };
        // Simulate a renamed or missing sub-agent in AIEngine cache
        aiEngineState.Agents = DEFAULT_MOCK_AGENTS.filter((a) => a.Name !== 'Skip: Analyst');

        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi
            .spyOn(agent, 'delegateToComponentBuilder')
            .mockResolvedValue({
                finalStep: { step: 'Success', terminate: true, message: 'delegated on missing sub-agent' },
                stepCount: 1,
            });

        const result = await agent.executeAgentInternal(makeParams('What tables exist?'), ROUTER_CONFIG);

        expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('delegated on missing sub-agent');
        expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('Skip: Analyst'));
    });

    it('delegates to Skip: Component Builder when an expected action ID cannot be resolved', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: false,
        };
        // Simulate a renamed or missing action in ActionEngine cache
        actionEngineState.Actions = DEFAULT_MOCK_ACTIONS.filter((a) => a.Name !== 'Execute Code');

        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const delegateSpy = vi
            .spyOn(agent, 'delegateToComponentBuilder')
            .mockResolvedValue({
                finalStep: { step: 'Success', terminate: true, message: 'delegated on missing action' },
                stepCount: 1,
            });

        const result = await agent.executeAgentInternal(makeParams('Analyze trends'), ROUTER_CONFIG);

        expect(baseExecuteInternalMock).not.toHaveBeenCalled();
        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result.finalStep.message).toBe('delegated on missing action');
        expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('Execute Code'));
    });

    it('returns false from applySkipLocalExecutionOverrides when contextUser is missing and removals are required', async () => {
        const agent = new SkipLocalAgent() as InternalSkipLocalAgent;
        const overridesWithRemovals = BuildSkipLocalExecutionOverrides({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        });

        const paramsWithoutUser = {
            conversationMessages: [{ role: 'user', content: 'What tables exist?' }],
        } as unknown as ExecuteAgentParams;

        const applied = await agent.applySkipLocalExecutionOverrides(paramsWithoutUser, overridesWithRemovals);

        expect(applied).toBe(false);
        expect(aiEngineConfigMock).not.toHaveBeenCalled();
        expect(actionEngineConfigMock).not.toHaveBeenCalled();
        expect(paramsWithoutUser.subAgentChanges).toBeUndefined();
        expect(paramsWithoutUser.actionChanges).toBeUndefined();
    });

    describe('sanitizeRouterDecision redirects unavailable sub-agents across all step forms', () => {
        it('redirects singular decision.subAgent when target is blocked', () => {
            const agent = new SkipLocalAgent();
            const params = makeParams('List top 10 customers');
            params.data = { skipLocalBlockedSubAgents: ['Skip: Data Answerer'] };

            const sanitized = agent.sanitizeRouterDecision(params, {
                step: 'Sub-Agent',
                terminate: false,
                subAgent: { name: 'Skip: Data Answerer', message: 'run query', terminateAfter: true },
            });

            expect(sanitized.step).toBe('Sub-Agent');
            expect(sanitized.terminate).toBe(false);
            expect(sanitized.subAgent?.name).toBe(SKIP_COMPONENT_BUILDER_NAME);
            expect(sanitized.subAgent?.terminateAfter).toBe(true);
        });

        it('redirects compact router JSON envelopes when mapped target is blocked', () => {
            const agent = new SkipLocalAgent();
            const params = makeParams('Count active members');
            params.data = { skipLocalBlockedSubAgents: ['Skip: Data Answerer'] };

            const sanitized = agent.sanitizeRouterDecision(params, {
                step: 'Success',
                terminate: true,
                message: JSON.stringify({
                    route: 'data_answerer',
                    confidence: 'high',
                    reasoning: 'Factual count question',
                    reply: null,
                }),
            });

            expect(sanitized.step).toBe('Sub-Agent');
            expect(sanitized.terminate).toBe(false);
            expect(sanitized.subAgent?.name).toBe(SKIP_COMPONENT_BUILDER_NAME);
            expect(sanitized.subAgent?.terminateAfter).toBe(true);
        });

        it('sanitizes and redirects plural decision.subAgents entries for parallel fan-out', () => {
            const agent = new SkipLocalAgent();
            const params = makeParams('Show schema and row count');
            params.data = { skipLocalBlockedSubAgents: ['Skip: Data Answerer', 'Skip: Analyst'] };

            // Single blocked entry in plural subAgents with templateParameters
            const singleParallel = agent.sanitizeRouterDecision(params, {
                step: 'Sub-Agent',
                terminate: false,
                subAgents: [
                    {
                        name: 'Skip: Data Answerer',
                        message: 'count rows',
                        terminateAfter: false,
                        templateParameters: { conversationId: 'override-id' },
                    },
                ],
            } as BaseAgentNextStep);

            expect(singleParallel.step).toBe('Sub-Agent');
            expect(singleParallel.terminate).toBe(false);
            expect(singleParallel.subAgents).toHaveLength(1);
            expect(singleParallel.subAgents?.[0].name).toBe(SKIP_COMPONENT_BUILDER_NAME);
            expect(singleParallel.subAgents?.[0].terminateAfter).toBe(true);
            expect('templateParameters' in (singleParallel.subAgents?.[0] as Record<string, unknown>)).toBe(false);

            // Mixed allowed + multiple blocked entries: preserves allowed entry and deduplicates redirected Component Builder
            const mixedParallel = agent.sanitizeRouterDecision(params, {
                step: 'Sub-Agent',
                terminate: false,
                subAgents: [
                    { name: 'Skip: Schema Guide', message: 'describe tables', terminateAfter: false },
                    { name: 'Skip: Data Answerer', message: 'query rows', terminateAfter: true },
                    { name: 'Skip: Analyst', message: 'analyze rows', terminateAfter: true },
                ],
            } as BaseAgentNextStep);

            expect(mixedParallel.subAgents?.map((s) => s.name)).toEqual([
                'Skip: Schema Guide',
                SKIP_COMPONENT_BUILDER_NAME,
            ]);
            expect(mixedParallel.subAgents?.every((s) => s.terminateAfter === true)).toBe(true);
        });
    });
});
