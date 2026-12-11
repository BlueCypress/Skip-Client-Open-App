import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_SKIP_CLIENT_SETTINGS, SkipDataSharingLevel, type ResolvedSkipClientSettings } from '@askskip/settings';
import type { UserInfo } from '@memberjunction/core';
import type { AgentConfiguration, ExecuteAgentParams } from '@memberjunction/ai-core-plus';

let currentSettings: ResolvedSkipClientSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: vi.fn(async () => currentSettings),
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: vi.fn(() => ({ ID: 'svc-1' }) as unknown as UserInfo),
}));

vi.mock('@memberjunction/aiengine', () => ({
    AIEngine: {
        Instance: {
            Config: vi.fn(async () => true),
            Agents: [
                { ID: 'a-builder', Name: 'Skip: Component Builder' },
                { ID: 'a-answerer', Name: 'Skip: Data Answerer' },
                { ID: 'a-analyst', Name: 'Skip: Analyst' },
                { ID: 'a-viz', Name: 'Skip: Visualizer' },
                { ID: 'a-schema', Name: 'Skip: Schema Guide' },
            ],
        },
    },
}));

vi.mock('@memberjunction/actions', () => ({
    BaseAction: class {},
    ActionEngineServer: {
        Instance: {
            Config: vi.fn(async () => true),
            Actions: [
                { ID: 'act-adhoc-raw', Name: 'Run Ad-hoc Query' },
                { ID: 'act-adhoc-wrap', Name: 'Skip Local: Run Ad-hoc Query' },
                { ID: 'act-exec-code', Name: 'Execute Code' },
            ],
        },
    },
}));

import { SkipLocalAgent, SKIP_COMPONENT_BUILDER_NAME } from '../../src/skip-local-agent.js';

describe('SkipLocalAgent runtime settings enforcement (#67)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };
    });

    it('routes every request directly to Skip: Component Builder when Skip Local is off (default)', async () => {
        const agent = new SkipLocalAgent();
        const delegateSpy = vi
            .spyOn(agent as unknown as { delegateToComponentBuilder: (...args: unknown[]) => Promise<unknown> }, 'delegateToComponentBuilder')
            .mockResolvedValue({ finalStep: { step: 'Success', terminate: true, message: 'from brain' }, stepCount: 1 });

        const params = {
            contextUser: { ID: 'u1' } as unknown as UserInfo,
            conversationMessages: [{ role: 'user', content: 'How many members do we have?' }],
        } as unknown as ExecuteAgentParams;

        const config = { childPrompt: { ID: 'p1' }, childAgents: [] } as unknown as AgentConfiguration;
        const result = await (agent as unknown as { executeAgentInternal: (p: ExecuteAgentParams, c: AgentConfiguration) => Promise<unknown> }).executeAgentInternal(params, config);

        expect(delegateSpy).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ finalStep: { message: 'from brain' } });
    });

    it('removes row-reading sub-agents and privileged tools below full sharing and redirects blocked routes', async () => {
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        };

        const agent = new SkipLocalAgent();
        const params = {
            contextUser: { ID: 'u1' } as unknown as UserInfo,
            conversationMessages: [{ role: 'user', content: 'What tables exist?' }],
        } as unknown as ExecuteAgentParams;

        await (
            agent as unknown as {
                applySkipLocalExecutionOverrides: (p: ExecuteAgentParams, o: unknown) => Promise<void>;
            }
        ).applySkipLocalExecutionOverrides(params, {
            RouteToSkipBrainOnly: false,
            SubAgentRemovals: ['Skip: Data Answerer', 'Skip: Analyst', 'Skip: Visualizer'],
            ActionRemovals: ['Run Ad-hoc Query', 'Skip Local: Run Ad-hoc Query', 'Execute Code'],
            QueryLimits: { MaxRows: 100, ColumnMaxLength: 250 },
        });

        expect(params.subAgentChanges).toEqual([
            { scope: 'root', mode: 'remove', subAgentIds: ['a-answerer', 'a-analyst', 'a-viz'] },
        ]);
        expect(params.actionChanges).toEqual([
            { scope: 'all-subagents', mode: 'remove', actionIds: ['act-adhoc-raw', 'act-adhoc-wrap', 'act-exec-code'] },
        ]);

        // Defense-in-depth: sanitizeRouterDecision redirects any attempt to route to a blocked sub-agent
        params.data = { skipLocalBlockedSubAgents: ['Skip: Data Answerer'] };
        const sanitized = agent.sanitizeRouterDecision(params, {
            step: 'Sub-Agent',
            terminate: false,
            subAgent: { name: 'Skip: Data Answerer', message: 'run query', terminateAfter: true },
        });
        expect(sanitized.subAgent?.name).toBe(SKIP_COMPONENT_BUILDER_NAME);
    });
});
