/**
 * Server implementation of `SkipAdmin.GetSkipLocalModelSummaries` (#67 L5 / #80).
 *
 * Loads `MJ: AI Agents`, `MJ: AI Agent Prompts`, and `MJ: AI Prompt Models` for the Skip Local
 * sub-agents and groups them through `BuildSkipLocalModelSummaries` so the Settings page can display
 * each sub-agent's models read-only with links to edit.
 *
 * ## Authorization
 *
 * The caller needs read permission on `Skip Client: Settings`, which only Skip Administrator and
 * the Skip service account hold.
 */
import { BaseRemotableOperation, Metadata, RunView, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY,
    GetSkipLocalModelSummariesOperation,
    type GetSkipLocalModelSummariesInput,
    type GetSkipLocalModelSummariesOutput,
} from '@askskip/core-entities';
import { SKIP_CLIENT_SETTING_ENTITY_NAME } from '@askskip/settings';
import {
    BuildSkipLocalModelSummaries,
    SKIP_LOCAL_SUB_AGENTS,
    type SkipLocalPromptModelRecord,
} from '../skip-local-settings.js';
import { GetSkipServiceUser } from '../skip-service-user.js';

function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

@RegisterClass(BaseRemotableOperation, GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY)
export class GetSkipLocalModelSummariesOperationServer extends GetSkipLocalModelSummariesOperation {
    protected override async Authorize(_input: GetSkipLocalModelSummariesInput, user: UserInfo): Promise<boolean> {
        const entity = new Metadata().EntityByName(SKIP_CLIENT_SETTING_ENTITY_NAME);
        return entity?.GetUserPermisions(user)?.CanRead === true;
    }

    protected override async InternalExecute(
        _input: GetSkipLocalModelSummariesInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetSkipLocalModelSummariesOutput> {
        const contextUser = (await GetSkipServiceUser()) ?? user;
        const rv = new RunView();

        const agentNameFilter = SKIP_LOCAL_SUB_AGENTS.map(quoteSqlString).join(', ');
        const agentsRes = await rv.RunView<Record<string, unknown>>(
            {
                EntityName: 'MJ: AI Agents',
                ExtraFilter: `Name IN (${agentNameFilter})`,
                Fields: ['ID', 'Name'],
                ResultType: 'simple',
            },
            contextUser,
        );

        if (!agentsRes.Success) {
            throw new Error(
                `Failed to load MJ: AI Agents: ${agentsRes.ErrorMessage || 'RunView returned Success=false'}`,
            );
        }

        const agents = agentsRes.Results ?? [];
        if (agents.length === 0) {
            return { SubAgents: BuildSkipLocalModelSummaries([]) };
        }

        const agentNameById = new Map<string, string>();
        for (const agent of agents) {
            const id = String(agent['ID'] ?? '');
            const name = String(agent['Name'] ?? '');
            if (id && name) agentNameById.set(id.toLowerCase(), name);
        }

        const agentIdFilter = [...agentNameById.keys()].map(quoteSqlString).join(', ');
        const agentPromptsRes = await rv.RunView<Record<string, unknown>>(
            {
                EntityName: 'MJ: AI Agent Prompts',
                ExtraFilter: `AgentID IN (${agentIdFilter})`,
                Fields: ['AgentID', 'PromptID', 'Prompt'],
                ResultType: 'simple',
            },
            contextUser,
        );

        if (!agentPromptsRes.Success) {
            throw new Error(
                `Failed to load MJ: AI Agent Prompts: ${agentPromptsRes.ErrorMessage || 'RunView returned Success=false'}`,
            );
        }

        const agentPrompts = agentPromptsRes.Results ?? [];
        if (agentPrompts.length === 0) {
            return { SubAgents: BuildSkipLocalModelSummaries([]) };
        }

        const promptsByPromptId = new Map<string, Array<{ AgentName: string; PromptName: string }>>();
        for (const ap of agentPrompts) {
            const agentId = String(ap['AgentID'] ?? '').toLowerCase();
            const promptId = String(ap['PromptID'] ?? '').toLowerCase();
            const agentName = agentNameById.get(agentId);
            if (!agentName || !promptId) continue;
            const list = promptsByPromptId.get(promptId) ?? [];
            list.push({ AgentName: agentName, PromptName: String(ap['Prompt'] ?? '') });
            promptsByPromptId.set(promptId, list);
        }

        if (promptsByPromptId.size === 0) {
            return { SubAgents: BuildSkipLocalModelSummaries([]) };
        }

        const promptIdFilter = [...promptsByPromptId.keys()].map(quoteSqlString).join(', ');
        const promptModelsRes = await rv.RunView<Record<string, unknown>>(
            {
                EntityName: 'MJ: AI Prompt Models',
                ExtraFilter: `PromptID IN (${promptIdFilter})`,
                Fields: ['ID', 'PromptID', 'Prompt', 'ModelID', 'Model', 'Vendor', 'Priority'],
                OrderBy: 'Priority ASC',
                ResultType: 'simple',
            },
            contextUser,
        );

        if (!promptModelsRes.Success) {
            throw new Error(
                `Failed to load MJ: AI Prompt Models: ${promptModelsRes.ErrorMessage || 'RunView returned Success=false'}`,
            );
        }

        const records: SkipLocalPromptModelRecord[] = [];
        for (const pm of promptModelsRes.Results ?? []) {
            const promptId = String(pm['PromptID'] ?? '');
            const owners = promptsByPromptId.get(promptId.toLowerCase()) ?? [];
            for (const owner of owners) {
                records.push({
                    AgentName: owner.AgentName,
                    PromptID: promptId,
                    PromptName: String(pm['Prompt'] ?? owner.PromptName ?? ''),
                    PromptModelID: String(pm['ID'] ?? ''),
                    ModelID: String(pm['ModelID'] ?? ''),
                    ModelName: String(pm['Model'] ?? ''),
                    VendorName: pm['Vendor'] != null ? String(pm['Vendor']) : null,
                    Priority: typeof pm['Priority'] === 'number' ? pm['Priority'] : null,
                });
            }
        }

        return { SubAgents: BuildSkipLocalModelSummaries(records) };
    }
}
