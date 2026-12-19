/**
 * Server implementation of `SkipAdmin.GetSkipLocalModelSummaries` (#67 L5 / #80).
 *
 * Loads `MJ: AI Agents`, `MJ: AI Agent Prompts`, and `MJ: AI Prompt Models` for the Skip Local
 * sub-agents and groups them through `BuildSkipLocalModelSummaries` so the Settings page can display
 * each sub-agent's models read-only with links to edit.
 *
 * ## Authorization
 *
 * The caller needs the `Skip Administrator` role and read permission on `Skip Client: Settings`.
 * The AI rows are read as the caller, like the other Skip Admin operations: Skip Administrator grants
 * only `skip_client` tables, so read on the AI entities comes from the caller's MJ roles (MJ grants it
 * to `UI`, the same role the Skip service account reads them through), and the page links to editing
 * these records, which the caller needs that access for anyway.
 */
import { BaseRemotableOperation, Metadata, RunView, type IMetadataProvider, type RemoteOpServerContext, type RunViewResult, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY,
    GetSkipLocalModelSummariesOperation,
    HasSkipAdministratorRole,
    type GetSkipLocalModelSummariesInput,
    type GetSkipLocalModelSummariesOutput,
} from '@askskip/core-entities';
import { SKIP_CLIENT_SETTING_ENTITY_NAME } from '@askskip/settings';
import {
    BuildSkipLocalModelSummaries,
    SKIP_LOCAL_SUB_AGENTS,
    type SkipLocalPromptModelRecord,
} from '../skip-local-settings.js';

type SimpleRow = Record<string, unknown>;

/** The Skip Local agent prompts that own a prompt, by lowercased prompt ID. */
type PromptOwnersByPromptID = Map<string, Array<{ AgentName: string; PromptName: string }>>;

function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

function rowsOf(result: RunViewResult<SimpleRow>, entityName: string): SimpleRow[] {
    if (!result.Success) {
        throw new Error(`Failed to load ${entityName}: ${result.ErrorMessage || 'RunView returned Success=false'}`);
    }
    return result.Results ?? [];
}

/** The Skip Local sub-agents' names, by lowercased agent ID. */
async function loadSkipLocalAgents(rv: RunView, user: UserInfo): Promise<Map<string, string>> {
    const agentNameFilter = SKIP_LOCAL_SUB_AGENTS.map(quoteSqlString).join(', ');
    const agentsRes = await rv.RunView<SimpleRow>(
        { EntityName: 'MJ: AI Agents', ExtraFilter: `Name IN (${agentNameFilter})`, Fields: ['ID', 'Name'], ResultType: 'simple' },
        user,
    );
    const agentNameById = new Map<string, string>();
    for (const agent of rowsOf(agentsRes, 'MJ: AI Agents')) {
        const id = String(agent['ID'] ?? '');
        const name = String(agent['Name'] ?? '');
        if (id && name) agentNameById.set(id.toLowerCase(), name);
    }
    return agentNameById;
}

async function loadAgentPromptOwners(rv: RunView, user: UserInfo, agentNameById: ReadonlyMap<string, string>): Promise<PromptOwnersByPromptID> {
    const agentIdFilter = [...agentNameById.keys()].map(quoteSqlString).join(', ');
    const agentPromptsRes = await rv.RunView<SimpleRow>(
        { EntityName: 'MJ: AI Agent Prompts', ExtraFilter: `AgentID IN (${agentIdFilter})`, Fields: ['AgentID', 'PromptID', 'Prompt'], ResultType: 'simple' },
        user,
    );
    const promptsByPromptId: PromptOwnersByPromptID = new Map();
    for (const ap of rowsOf(agentPromptsRes, 'MJ: AI Agent Prompts')) {
        const agentName = agentNameById.get(String(ap['AgentID'] ?? '').toLowerCase());
        const promptId = String(ap['PromptID'] ?? '').toLowerCase();
        if (!agentName || !promptId) continue;
        const list = promptsByPromptId.get(promptId) ?? [];
        list.push({ AgentName: agentName, PromptName: String(ap['Prompt'] ?? '') });
        promptsByPromptId.set(promptId, list);
    }
    return promptsByPromptId;
}

function toPromptModelRecords(pm: SimpleRow, promptsByPromptId: PromptOwnersByPromptID): SkipLocalPromptModelRecord[] {
    const promptId = String(pm['PromptID'] ?? '');
    const owners = promptsByPromptId.get(promptId.toLowerCase()) ?? [];
    return owners.map((owner) => ({
        AgentName: owner.AgentName,
        PromptID: promptId,
        PromptName: String(pm['Prompt'] ?? owner.PromptName ?? ''),
        PromptModelID: String(pm['ID'] ?? ''),
        ModelID: String(pm['ModelID'] ?? ''),
        ModelName: String(pm['Model'] ?? ''),
        VendorName: pm['Vendor'] != null ? String(pm['Vendor']) : null,
        Priority: typeof pm['Priority'] === 'number' ? pm['Priority'] : null,
    }));
}

async function loadPromptModelRecords(rv: RunView, user: UserInfo, promptsByPromptId: PromptOwnersByPromptID): Promise<SkipLocalPromptModelRecord[]> {
    const promptIdFilter = [...promptsByPromptId.keys()].map(quoteSqlString).join(', ');
    const promptModelsRes = await rv.RunView<SimpleRow>(
        {
            EntityName: 'MJ: AI Prompt Models',
            ExtraFilter: `PromptID IN (${promptIdFilter})`,
            Fields: ['ID', 'PromptID', 'Prompt', 'ModelID', 'Model', 'Vendor', 'Priority'],
            OrderBy: 'Priority ASC',
            ResultType: 'simple',
        },
        user,
    );
    return rowsOf(promptModelsRes, 'MJ: AI Prompt Models').flatMap((pm) => toPromptModelRecords(pm, promptsByPromptId));
}

@RegisterClass(BaseRemotableOperation, GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY)
export class GetSkipLocalModelSummariesOperationServer extends GetSkipLocalModelSummariesOperation {
    protected override async Authorize(_input: GetSkipLocalModelSummariesInput, user: UserInfo): Promise<boolean> {
        if (!HasSkipAdministratorRole(user)) return false;
        const entity = new Metadata().EntityByName(SKIP_CLIENT_SETTING_ENTITY_NAME);
        return entity?.GetUserPermisions(user)?.CanRead === true;
    }

    protected override async InternalExecute(
        _input: GetSkipLocalModelSummariesInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetSkipLocalModelSummariesOutput> {
        const rv = new RunView();
        const agentNameById = await loadSkipLocalAgents(rv, user);
        if (agentNameById.size === 0) {
            return { SubAgents: BuildSkipLocalModelSummaries([]) };
        }
        const promptsByPromptId = await loadAgentPromptOwners(rv, user, agentNameById);
        if (promptsByPromptId.size === 0) {
            return { SubAgents: BuildSkipLocalModelSummaries([]) };
        }
        return { SubAgents: BuildSkipLocalModelSummaries(await loadPromptModelRecords(rv, user, promptsByPromptId)) };
    }
}
