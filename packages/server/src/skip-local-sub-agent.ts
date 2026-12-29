/**
 * @fileoverview SkipLocalSubAgent — Runtime settings enforcement driver for Skip Local sub-agents.
 *
 * Registered via `@RegisterClass(BaseAgent, 'SkipLocalSubAgent')` and assigned to the four
 * Skip Local sub-agents (`Skip: Data Answerer`, `Skip: Analyst`, `Skip: Schema Guide`,
 * `Skip: Visualizer`). Enforces the org's Skip Local settings (`enableSkipLocal`,
 * `dataSharingLevel`, `allowRunAdHocQuery`, `allowExecuteCode`) directly on every sub-agent
 * execution, regardless of whether the sub-agent was delegated from `SkipLocalAgent` or
 * invoked directly by ID.
 */

import { ActionEngineServer } from '@memberjunction/actions';
import type { ActionResult, MJActionEntityExtended } from '@memberjunction/actions-base';
import { BaseAgent } from '@memberjunction/ai-agents';
import type {
    AgentAction,
    AgentConfiguration,
    BaseAgentNextStep,
    ExecuteAgentParams,
    ExecuteAgentResult,
    MJAIAgentEntityExtended,
    MJAIAgentRunEntityExtended,
} from '@memberjunction/ai-core-plus';
import { LogError, type UserInfo } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import {
    SKIP_ANALYST_AGENT_ID,
    SKIP_DATA_ANSWERER_AGENT_ID,
    SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS,
    SKIP_LOCAL_WRAPPER_ACTION_NAMES,
    SKIP_SCHEMA_GUIDE_AGENT_ID,
    SKIP_VISUALIZER_AGENT_ID,
} from '@askskip/core';
import { DoesDataSharingAllowRows, type ResolvedSkipClientSettings } from '@askskip/settings';
import {
    BuildSkipLocalExecutionOverrides,
    CanRunSkipLocalSubAgent,
    CanUseSkipLocalTool,
    IsSkipLocalEnabled,
    SKIP_LOCAL_SUB_AGENTS,
    SKIP_LOCAL_TOOL_ACTION_NAMES,
    type SkipLocalAvailabilityDecision,
    type SkipLocalSubAgentName,
} from './skip-local-settings.js';
import { FindSkipServiceUser } from './skip-service-user.js';
import { LoadSkipClientSettings } from './skip-settings.js';

export interface SkipLocalAgentIdentityLike {
    readonly ID?: string | null;
    readonly Name?: string | null;
}

const CANONICAL_SUB_AGENT_BY_ID: ReadonlyArray<{
    readonly ID: string;
    readonly Name: SkipLocalSubAgentName;
}> = [
    { ID: SKIP_DATA_ANSWERER_AGENT_ID, Name: 'Skip: Data Answerer' },
    { ID: SKIP_ANALYST_AGENT_ID, Name: 'Skip: Analyst' },
    { ID: SKIP_SCHEMA_GUIDE_AGENT_ID, Name: 'Skip: Schema Guide' },
    { ID: SKIP_VISUALIZER_AGENT_ID, Name: 'Skip: Visualizer' },
];

const CANONICAL_SUB_AGENT_BY_LOWER = new Map<string, SkipLocalSubAgentName>(
    SKIP_LOCAL_SUB_AGENTS.map((name) => [name.toLowerCase(), name]),
);

const EXECUTE_CODE_NAME_LOWER = SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode.toLowerCase();
const AD_HOC_QUERY_NAMES_LOWER = new Set<string>([
    SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery.toLowerCase(),
    SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery.toLowerCase(),
]);
const ROW_READING_ACTION_NAMES_LOWER = new Set<string>([
    'run stored query',
    'get records',
    SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery.toLowerCase(),
    SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords.toLowerCase(),
]);

/**
 * Resolves a Skip Local sub-agent's canonical name from its stable ID first (resilient to
 * admin renames), falling back to its case-insensitive name. Returns `null` if unrecognized.
 */
export function ResolveSkipLocalSubAgentIdentity(
    agent: SkipLocalAgentIdentityLike | null | undefined,
): SkipLocalSubAgentName | null {
    if (!agent) {
        return null;
    }

    if (agent.ID) {
        for (const entry of CANONICAL_SUB_AGENT_BY_ID) {
            if (UUIDsEqual(agent.ID, entry.ID)) {
                return entry.Name;
            }
        }
    }

    if (agent.Name) {
        const canonical = CANONICAL_SUB_AGENT_BY_LOWER.get(agent.Name.trim().toLowerCase());
        if (canonical) {
            return canonical;
        }
    }

    return null;
}

/**
 * Evaluates whether a Skip Local sub-agent is permitted to run under the current org settings.
 * Unrecognized sub-agent identities fail closed conservatively as row-reading sub-agents.
 */
export function EvaluateSkipLocalSubAgentPolicy(
    agent: SkipLocalAgentIdentityLike | null | undefined,
    settings: Pick<ResolvedSkipClientSettings, 'EnableSkipLocal' | 'DataSharingLevel'>,
): SkipLocalAvailabilityDecision {
    if (!IsSkipLocalEnabled(settings)) {
        return {
            Allowed: false,
            Reason: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
        };
    }

    if (!agent) {
        return {
            Allowed: false,
            Reason: 'Skip Local sub-agent identity is required for execution.',
        };
    }

    const canonicalName = ResolveSkipLocalSubAgentIdentity(agent);
    if (canonicalName) {
        return CanRunSkipLocalSubAgent(canonicalName, settings);
    }

    // Fail closed for custom or renamed agents using SkipLocalSubAgent without a canonical match.
    if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
        return {
            Allowed: false,
            Reason: 'Row-reading Skip Local sub-agents are unavailable below data-sharing level "Schema + profiles + sample rows".',
        };
    }

    return { Allowed: true };
}

/**
 * Evaluates whether a single action invocation inside a Skip Local sub-agent is permitted
 * under the org's L3 tool settings (`allowExecuteCode`, `allowRunAdHocQuery`).
 */
export function EvaluateSkipLocalActionPolicy(
    candidateActionNames: readonly (string | null | undefined)[],
    settings: Pick<
        ResolvedSkipClientSettings,
        'EnableSkipLocal' | 'AllowRunAdHocQuery' | 'AllowExecuteCode' | 'DataSharingLevel'
    >,
): SkipLocalAvailabilityDecision {
    for (const rawName of candidateActionNames) {
        const normalized = (rawName ?? '').trim().toLowerCase();
        if (!normalized) {
            continue;
        }
        if (normalized === EXECUTE_CODE_NAME_LOWER) {
            return CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode, settings);
        }
        if (AD_HOC_QUERY_NAMES_LOWER.has(normalized)) {
            return CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery, settings);
        }
        if (ROW_READING_ACTION_NAMES_LOWER.has(normalized)) {
            if (!IsSkipLocalEnabled(settings)) {
                return {
                    Allowed: false,
                    Reason: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
                };
            }
            if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
                return {
                    Allowed: false,
                    Reason: `${rawName?.trim() || 'This action'} is unavailable below data-sharing level "Schema + profiles + sample rows".`,
                };
            }
        }
    }

    return { Allowed: true };
}

@RegisterClass(BaseAgent, SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS)
export class SkipLocalSubAgent extends BaseAgent {
    /**
     * Validate Skip Local availability before BaseAgent Phase 2 initialization
     * (context memory, preloads, prompt setup, or compaction).
     */
    protected override async validateAgent(
        agent: MJAIAgentEntityExtended,
    ): Promise<ExecuteAgentResult | null> {
        const baseValidation = await super.validateAgent(agent);
        if (baseValidation) {
            return baseValidation;
        }

        const loaded = await this.loadSettingsFailClosed();
        if (!loaded.settings) {
            return this.buildValidationFailure(loaded.errorMessage);
        }

        const decision = EvaluateSkipLocalSubAgentPolicy(agent, loaded.settings);
        if (!decision.Allowed) {
            return this.buildValidationFailure(
                decision.Reason ?? 'Skip Local sub-agent execution is disabled by Skip Admin settings.',
            );
        }

        return null;
    }

    /**
     * Enforce Skip Local org settings and privileged tool removals on every execution
     * (both delegated runs from `SkipLocalAgent` and direct sub-agent runs).
     */
    protected override async executeAgentInternal<P = any>(
        params: ExecuteAgentParams,
        config: AgentConfiguration,
    ): Promise<{
        finalStep: BaseAgentNextStep<P>;
        stepCount: number;
    }> {
        if (!params.contextUser) {
            return this.buildExecutionFailure<P>('ContextUser is required for Skip Local sub-agent execution.');
        }

        const loaded = await this.loadSettingsFailClosed();
        if (!loaded.settings) {
            return this.buildExecutionFailure<P>(loaded.errorMessage);
        }

        const settings = loaded.settings;
        const policy = EvaluateSkipLocalSubAgentPolicy(params.agent, settings);
        if (!policy.Allowed) {
            return this.buildExecutionFailure<P>(
                policy.Reason ?? 'Skip Local sub-agent execution is disabled by Skip Admin settings.',
            );
        }

        const overrides = BuildSkipLocalExecutionOverrides(settings);
        const actionRemovalsApplied = await this.applyActionRemovals(params, overrides.ActionRemovals);
        if (!actionRemovalsApplied) {
            return this.buildExecutionFailure<P>(
                'Could not resolve Skip Local tool restrictions; refusing sub-agent execution.',
            );
        }

        params.data = {
            ...(params.data || {}),
            skipLocalLimits: {
                maxRows: overrides.QueryLimits.MaxRows,
                columnMaxLength: overrides.QueryLimits.ColumnMaxLength,
            },
        };

        return await super.executeAgentInternal<P>(params, config);
    }

    /**
     * Defense-in-depth gate before dispatching any single action from a Skip Local sub-agent.
     * Ensures org settings and L3 tool restrictions are honored even if settings change
     * mid-run or an action is dispatched outside prompt-level filtering.
     */
    public override async ExecuteSingleAction(
        params: ExecuteAgentParams,
        action: AgentAction,
        actionEntity: MJActionEntityExtended,
        contextUser?: UserInfo,
    ): Promise<ActionResult> {
        const loaded = await this.loadSettingsFailClosed();
        if (!loaded.settings) {
            return this.buildBlockedActionResult(params, action, actionEntity, contextUser, loaded.errorMessage);
        }

        const subAgentDecision = EvaluateSkipLocalSubAgentPolicy(params.agent, loaded.settings);
        if (!subAgentDecision.Allowed) {
            const reason =
                subAgentDecision.Reason ?? 'Skip Local sub-agent execution is disabled by Skip Admin settings.';
            return this.buildBlockedActionResult(params, action, actionEntity, contextUser, reason);
        }

        const actionDecision = EvaluateSkipLocalActionPolicy(
            [actionEntity?.Name, action?.name],
            loaded.settings,
        );
        if (!actionDecision.Allowed) {
            const reason =
                actionDecision.Reason ?? 'This Skip Local tool is disabled in Skip Admin → Settings.';
            return this.buildBlockedActionResult(params, action, actionEntity, contextUser, reason);
        }

        return await super.ExecuteSingleAction(params, action, actionEntity, contextUser);
    }

    /**
     * Resolves disallowed L3 tool action IDs and appends a `global` removal entry to
     * `params.actionChanges` so it applies in both direct (root) and delegated sub-agent runs
     * and takes precedence over any earlier entries.
     */
    private async applyActionRemovals(
        params: ExecuteAgentParams,
        actionRemovals: readonly string[],
    ): Promise<boolean> {
        if (actionRemovals.length === 0) {
            return true;
        }
        if (!params.contextUser) {
            return false;
        }

        const removedActionIds: string[] = [];
        try {
            await ActionEngineServer.Instance.Config(false, params.contextUser);
            const actions = ActionEngineServer.Instance.Actions ?? [];
            const missingActions: string[] = [];

            for (const name of actionRemovals) {
                const target = name.trim().toLowerCase();
                const matches = actions.filter((a) => (a.Name ?? '').trim().toLowerCase() === target);
                if (matches.length === 0) {
                    missingActions.push(name);
                } else {
                    for (const match of matches) {
                        removedActionIds.push(match.ID);
                    }
                }
            }

            if (missingActions.length > 0) {
                LogError(
                    `[SkipLocalSubAgent] Could not resolve action IDs for removals (${missingActions.join(', ')}).`,
                );
                return false;
            }
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            LogError(`[SkipLocalSubAgent] Could not resolve ActionIDs for ActionRemovals: ${message}`);
            return false;
        }

        if (removedActionIds.length > 0) {
            params.actionChanges = [
                ...(params.actionChanges ?? []),
                { scope: 'global', mode: 'remove', actionIds: removedActionIds },
            ];
        }

        return true;
    }

    private async loadSettingsFailClosed(): Promise<
        { settings: ResolvedSkipClientSettings; errorMessage?: undefined } |
        { settings: null; errorMessage: string }
    > {
        try {
            const settings = await LoadSkipClientSettings(FindSkipServiceUser());
            return { settings };
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            LogError(`[SkipLocalSubAgent] Failed to load Skip Client settings: ${message}`);
            return {
                settings: null,
                errorMessage: 'Could not verify Skip Local settings; refusing sub-agent execution.',
            };
        }
    }

    private buildValidationFailure(errorMessage: string): ExecuteAgentResult {
        LogError(`[SkipLocalSubAgent] ${errorMessage}`);
        const agentRun = this.AgentRun;
        if (agentRun) {
            agentRun.ErrorMessage = errorMessage;
            agentRun.Status = 'Failed';
            agentRun.Success = false;
            agentRun.FinalStep = 'Failed';
        }
        return {
            success: false,
            agentRun: agentRun ?? ({ ErrorMessage: errorMessage } as MJAIAgentRunEntityExtended),
        };
    }

    private buildExecutionFailure<P>(errorMessage: string): {
        finalStep: BaseAgentNextStep<P>;
        stepCount: number;
    } {
        LogError(`[SkipLocalSubAgent] ${errorMessage}`);
        return {
            finalStep: {
                terminate: true,
                step: 'Failed',
                message: errorMessage,
                errorMessage,
            } as BaseAgentNextStep<P>,
            stepCount: 0,
        };
    }

    private buildBlockedActionResult(
        params: ExecuteAgentParams,
        action: AgentAction,
        actionEntity: MJActionEntityExtended,
        contextUser: UserInfo | undefined,
        reason: string,
    ): ActionResult {
        LogError(`[SkipLocalSubAgent] Blocked action "${actionEntity?.Name ?? action?.name ?? 'unknown'}": ${reason}`);
        return {
            Success: false,
            Message: reason,
            Params: [],
            RunParams: {
                Action: actionEntity,
                Params: Object.entries(action?.params || {}).map(([key, value]) => ({
                    Name: key,
                    Value: value,
                    Type: 'Input',
                })),
                ContextUser: (contextUser ?? params.contextUser) as UserInfo,
                Filters: [],
                SkipActionLog: false,
            },
        };
    }
}
