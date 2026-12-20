/**
 * `SkipAdmin.GetSkipLocalModelSummaries` — MJ Remote Operation returning the configured
 * `MJ: AI Prompt Models` for each Skip Local sub-agent (#67 L5 / #80).
 *
 * Groups existing `MJ: AI Prompt Models` records by Skip Local sub-agent so Skip Admin → Settings
 * can list each sub-agent's models read-only and link directly to editing the prompt/model records
 * (no separate vendor allow-list).
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

/** Stable registry key and wire token of the operation. */
export const GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY = 'SkipAdmin.GetSkipLocalModelSummaries';

export interface SkipLocalPromptModelSummaryItem {
    readonly AgentName: string;
    readonly PromptID: string;
    readonly PromptName: string;
    readonly PromptModelID: string;
    readonly ModelID: string;
    readonly ModelName: string;
    readonly VendorName?: string | null;
    readonly Priority?: number | null;
}

export interface SkipLocalSubAgentModelsOutputItem {
    readonly AgentName: string;
    readonly ReadsRows: boolean;
    readonly PromptModels: readonly SkipLocalPromptModelSummaryItem[];
}

/** The operation takes no input. */
export type GetSkipLocalModelSummariesInput = Record<string, never>;

export interface GetSkipLocalModelSummariesOutput {
    /** One entry per Skip Local sub-agent, with its configured AI Prompt Model records sorted by Priority. */
    readonly SubAgents: readonly SkipLocalSubAgentModelsOutputItem[];
}

@RegisterClass(BaseRemotableOperation, GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY)
export class GetSkipLocalModelSummariesOperation extends BaseRemotableOperation<
    GetSkipLocalModelSummariesInput,
    GetSkipLocalModelSummariesOutput
> {
    public readonly OperationKey: string = GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY;

    protected override async InternalExecute(
        _input: GetSkipLocalModelSummariesInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetSkipLocalModelSummariesOutput> {
        throw new Error(
            `${GET_SKIP_LOCAL_MODEL_SUMMARIES_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
            `(GetSkipLocalModelSummariesOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
