import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaseRemotableOperation, type UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY } from '@askskip/core-entities';

const mockGetUserPermisions = vi.fn();
const mockRunView = vi.fn();

vi.mock('@memberjunction/core', async () => {
    const actual = await vi.importActual<typeof import('@memberjunction/core')>('@memberjunction/core');
    return {
        ...actual,
        Metadata: class MockMetadata {
            EntityByName() {
                return { GetUserPermisions: mockGetUserPermisions };
            }
        },
        RunView: class MockRunView {
            RunView = mockRunView;
        },
    };
});

vi.mock('../../src/skip-service-user.js', () => ({
    GetSkipServiceUser: vi.fn().mockResolvedValue(null),
}));

import { GetSkipLocalModelSummariesOperationServer } from '../../src/operations/GetSkipLocalModelSummariesOperationServer.js';

describe('SkipAdmin.GetSkipLocalModelSummaries Remote Operation (#67 L5 / #80)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('registers the server implementation in MJGlobal ClassFactory', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseRemotableOperation,
            GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY,
        );
        expect(reg?.SubClass).toBe(GetSkipLocalModelSummariesOperationServer);
    });

    it('authorizes callers with Read permission on Skip Client: Settings and rejects others', async () => {
        const op = new GetSkipLocalModelSummariesOperationServer();
        const fakeUser = { ID: 'u1', Name: 'Admin' } as unknown as UserInfo;

        mockGetUserPermisions.mockReturnValue({ CanRead: false });
        expect(await (op as unknown as { Authorize: (i: unknown, u: UserInfo) => Promise<boolean> }).Authorize({}, fakeUser)).toBe(false);

        mockGetUserPermisions.mockReturnValue({ CanRead: true });
        expect(await (op as unknown as { Authorize: (i: unknown, u: UserInfo) => Promise<boolean> }).Authorize({}, fakeUser)).toBe(true);
    });

    it('loads AI Prompt Models for Skip Local sub-agents and groups them sorted by priority', async () => {
        const op = new GetSkipLocalModelSummariesOperationServer();
        const fakeUser = { ID: 'u1', Name: 'Admin' } as unknown as UserInfo;

        mockRunView
            .mockResolvedValueOnce({
                Success: true,
                Results: [
                    { ID: 'agent-1', Name: 'Skip: Data Answerer' },
                    { ID: 'agent-2', Name: 'Skip: Schema Guide' },
                ],
            })
            .mockResolvedValueOnce({
                Success: true,
                Results: [
                    { AgentID: 'agent-1', PromptID: 'prompt-1', Prompt: 'Data Answerer Prompt' },
                    { AgentID: 'agent-2', PromptID: 'prompt-2', Prompt: 'Schema Guide Prompt' },
                ],
            })
            .mockResolvedValueOnce({
                Success: true,
                Results: [
                    {
                        ID: 'pm-2',
                        PromptID: 'prompt-1',
                        Prompt: 'Data Answerer Prompt',
                        ModelID: 'm-2',
                        Model: 'GPT-5',
                        Vendor: 'OpenAI',
                        Priority: 2,
                    },
                    {
                        ID: 'pm-1',
                        PromptID: 'prompt-1',
                        Prompt: 'Data Answerer Prompt',
                        ModelID: 'm-1',
                        Model: 'Claude Sonnet',
                        Vendor: 'Anthropic',
                        Priority: 1,
                    },
                ],
            });

        const out = await (
            op as unknown as {
                InternalExecute: (i: unknown, p: unknown, u: UserInfo, c: unknown) => Promise<{
                    SubAgents: Array<{ AgentName: string; ReadsRows: boolean; PromptModels: Array<{ ModelName: string }> }>;
                }>;
            }
        ).InternalExecute({}, {}, fakeUser, {});

        const answerer = out.SubAgents.find((s) => s.AgentName === 'Skip: Data Answerer');
        expect(answerer?.ReadsRows).toBe(true);
        expect(answerer?.PromptModels.map((m) => m.ModelName)).toEqual(['Claude Sonnet', 'GPT-5']);

        const guide = out.SubAgents.find((s) => s.AgentName === 'Skip: Schema Guide');
        expect(guide?.ReadsRows).toBe(false);
        expect(guide?.PromptModels).toEqual([]);
    });

    it('propagates RunView failures as Success=false errors instead of returning empty summaries', async () => {
        const op = new GetSkipLocalModelSummariesOperationServer();
        const fakeUser = { ID: 'u1', Name: 'Admin' } as unknown as UserInfo;
        mockGetUserPermisions.mockReturnValue({ CanRead: true });

        // 1. Failure loading MJ: AI Agents
        mockRunView.mockResolvedValueOnce({ Success: false, ErrorMessage: 'AI Agents DB timeout' });
        const agentsFailed = await op.ExecuteServer({}, { provider: {} as never, user: fakeUser, emitProgress: () => undefined });
        expect(agentsFailed.Success).toBe(false);
        expect(agentsFailed.Output).toBeUndefined();
        expect(agentsFailed.ErrorMessage).toContain('AI Agents DB timeout');

        // 2. Failure loading MJ: AI Agent Prompts
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: 'agent-1', Name: 'Skip: Data Answerer' }] })
            .mockResolvedValueOnce({ Success: false, ErrorMessage: 'Agent Prompts permission denied' });
        const promptsFailed = await op.ExecuteServer({}, { provider: {} as never, user: fakeUser, emitProgress: () => undefined });
        expect(promptsFailed.Success).toBe(false);
        expect(promptsFailed.Output).toBeUndefined();
        expect(promptsFailed.ErrorMessage).toContain('Agent Prompts permission denied');

        // 3. Failure loading MJ: AI Prompt Models
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: 'agent-1', Name: 'Skip: Data Answerer' }] })
            .mockResolvedValueOnce({ Success: true, Results: [{ AgentID: 'agent-1', PromptID: 'prompt-1', Prompt: 'P1' }] })
            .mockResolvedValueOnce({ Success: false, ErrorMessage: 'Prompt Models query failed' });
        const modelsFailed = await op.ExecuteServer({}, { provider: {} as never, user: fakeUser, emitProgress: () => undefined });
        expect(modelsFailed.Success).toBe(false);
        expect(modelsFailed.Output).toBeUndefined();
        expect(modelsFailed.ErrorMessage).toContain('Prompt Models query failed');
    });
});
