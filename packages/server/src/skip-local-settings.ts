/**
 * Skip Local opt-in policy & runtime enforcement helpers (#67).
 *
 * Local sub-agents send real rows to the client's own LLM vendors, so everything
 * here is opt-in (off by default on every fresh install and upgrade):
 *  - L1: `enableSkipLocal` master switch (off by default; when off, all requests go to Skip-Brain).
 *  - L2: Sub-agent role access is controlled via `MJ: AI Agent Permissions` (`CanRun`), not a new setting.
 *  - L3: `allowRunAdHocQuery` & `allowExecuteCode` (both off by default; enabling Skip Local does not enable them).
 *  - L4: `skipLocalMaxRows` (1-500) & `skipLocalColumnMaxLength` (50-250), enforced in code where actions run.
 *  - L5: Models use the existing `AI Prompt Model` records for each local sub-agent (no separate vendor allow-list).
 *  - Data-sharing level: below `schema-profiles-and-sample-rows`, row-reading sub-agents (`Skip: Data Answerer`,
 *    `Skip: Analyst`) and ad-hoc query execution are unavailable even when Skip Local is enabled.
 */
import { SkipDataSharingLevel } from '@askskip/types';
import {
    type ResolvedSkipClientSettings,
    SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS,
    SKIP_LOCAL_MAX_ROWS_BOUNDS,
} from './skip-settings.js';

/** Skip Local sub-agents that read or chart real database rows and pass them to the client's LLM vendor. */
export const SKIP_LOCAL_ROW_READING_SUB_AGENTS = [
    'Skip: Data Answerer',
    'Skip: Analyst',
    'Skip: Visualizer',
] as const;

/** Skip Local sub-agents that operate strictly on schema/metadata without reading rows. */
export const SKIP_LOCAL_SCHEMA_ONLY_SUB_AGENTS = [
    'Skip: Schema Guide',
] as const;

/** All Skip Local sub-agents managed by Skip Admin (#67). */
export const SKIP_LOCAL_SUB_AGENTS = [
    ...SKIP_LOCAL_ROW_READING_SUB_AGENTS,
    ...SKIP_LOCAL_SCHEMA_ONLY_SUB_AGENTS,
] as const;

export const SKIP_LOCAL_TOOL_ACTION_NAMES = {
    RunAdHocQuery: 'Run Ad-hoc Query',
    ExecuteCode: 'Execute Code',
} as const;

export type SkipLocalSubAgentName = (typeof SKIP_LOCAL_SUB_AGENTS)[number];
export type SkipLocalToolName =
    | (typeof SKIP_LOCAL_TOOL_ACTION_NAMES)[keyof typeof SKIP_LOCAL_TOOL_ACTION_NAMES]
    | 'run-ad-hoc-query'
    | 'execute-code';

export interface SkipLocalAvailabilityDecision {
    readonly Allowed: boolean;
    readonly Reason?: string;
}

export interface SkipLocalSubAgentStatus {
    readonly AgentName: SkipLocalSubAgentName;
    readonly ReadsRows: boolean;
    readonly Allowed: boolean;
    readonly Reason?: string;
}

export interface SkipLocalQueryLimits {
    readonly MaxRows: number;
    readonly ColumnMaxLength: number;
}

export interface EnforceSkipLocalResultLimitsOutput {
    readonly Rows: Array<Record<string, unknown>>;
    readonly TruncatedRowCount: number;
    readonly TruncatedCellCount: number;
}

export interface SkipLocalPromptModelRecord {
    readonly AgentName: string;
    readonly PromptID: string;
    readonly PromptName: string;
    readonly PromptModelID: string;
    readonly ModelID: string;
    readonly ModelName: string;
    readonly VendorName?: string | null;
    readonly Priority?: number | null;
}

export interface SkipLocalSubAgentModelSummary {
    readonly AgentName: SkipLocalSubAgentName;
    readonly ReadsRows: boolean;
    readonly PromptModels: readonly SkipLocalPromptModelRecord[];
}

const ROW_READING_SET = new Set(SKIP_LOCAL_ROW_READING_SUB_AGENTS.map(name => name.toLowerCase()));
const SUB_AGENT_BY_LOWER = new Map<string, SkipLocalSubAgentName>(
    SKIP_LOCAL_SUB_AGENTS.map(name => [name.toLowerCase(), name]),
);

/** Returns true if `agentName` is one of the row-reading Skip Local sub-agents (`Skip: Data Answerer`, `Skip: Analyst`). */
export function IsRowReadingSkipLocalSubAgent(agentName: string): boolean {
    return ROW_READING_SET.has(agentName.trim().toLowerCase());
}

/** Returns true when the configured data-sharing level permits sending row data to an LLM. */
export function DoesDataSharingAllowRows(level: SkipDataSharingLevel): boolean {
    return level === SkipDataSharingLevel.SchemaProfilesAndSampleRows;
}

/** L1: Returns true only when Skip Local has been explicitly enabled in Skip Admin settings. */
export function IsSkipLocalEnabled(settings: Pick<ResolvedSkipClientSettings, 'EnableSkipLocal'>): boolean {
    return settings.EnableSkipLocal === true;
}

/**
 * Evaluates whether a Skip Local sub-agent is allowed to run under the current org settings (L1 + data-sharing level).
 * Note: Role-based `CanRun` checks on `MJ: AI Agent Permissions` (L2) are enforced separately by MJ's agent runner.
 */
export function CanRunSkipLocalSubAgent(
    agentName: string,
    settings: Pick<ResolvedSkipClientSettings, 'EnableSkipLocal' | 'DataSharingLevel'>,
): SkipLocalAvailabilityDecision {
    if (!IsSkipLocalEnabled(settings)) {
        return {
            Allowed: false,
            Reason: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
        };
    }

    if (IsRowReadingSkipLocalSubAgent(agentName) && !DoesDataSharingAllowRows(settings.DataSharingLevel)) {
        return {
            Allowed: false,
            Reason: 'Row-reading Skip Local sub-agents are unavailable below data-sharing level "Schema + profiles + sample rows".',
        };
    }

    return { Allowed: true };
}

/** Returns availability status for all four Skip Local sub-agents under the current org settings. */
export function GetSkipLocalSubAgentStatuses(
    settings: Pick<ResolvedSkipClientSettings, 'EnableSkipLocal' | 'DataSharingLevel'>,
): readonly SkipLocalSubAgentStatus[] {
    return SKIP_LOCAL_SUB_AGENTS.map(agentName => {
        const decision = CanRunSkipLocalSubAgent(agentName, settings);
        return {
            AgentName: agentName,
            ReadsRows: IsRowReadingSkipLocalSubAgent(agentName),
            Allowed: decision.Allowed,
            ...(decision.Reason ? { Reason: decision.Reason } : {}),
        };
    });
}

/**
 * L3 + data-sharing level: evaluates whether a privileged Skip Local tool (`run-ad-hoc-query` or `execute-code`)
 * is permitted under the current org settings.
 */
export function CanUseSkipLocalTool(
    tool: SkipLocalToolName,
    settings: Pick<
        ResolvedSkipClientSettings,
        'EnableSkipLocal' | 'AllowRunAdHocQuery' | 'AllowExecuteCode' | 'DataSharingLevel'
    >,
): SkipLocalAvailabilityDecision {
    if (!IsSkipLocalEnabled(settings)) {
        return {
            Allowed: false,
            Reason: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
        };
    }

    const isRunAdHocQuery = tool === 'run-ad-hoc-query' || tool === SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery;
    if (isRunAdHocQuery) {
        if (!settings.AllowRunAdHocQuery) {
            return {
                Allowed: false,
                Reason: 'Run Ad-hoc Query is disabled in Skip Admin → Settings.',
            };
        }
        if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
            return {
                Allowed: false,
                Reason: 'Run Ad-hoc Query is unavailable below data-sharing level "Schema + profiles + sample rows".',
            };
        }
        return { Allowed: true };
    }

    if (!settings.AllowExecuteCode) {
        return {
            Allowed: false,
            Reason: 'Execute Code is disabled in Skip Admin → Settings.',
        };
    }
    if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
        return {
            Allowed: false,
            Reason: 'Execute Code is unavailable below data-sharing level "Schema + profiles + sample rows".',
        };
    }
    return { Allowed: true };
}

export interface SkipLocalExecutionOverrides {
    /** True when Skip Local is disabled and requests must route directly to Skip: Component Builder (Skip-Brain). */
    readonly RouteToSkipBrainOnly: boolean;
    /** Sub-agent names to remove via `subAgentChanges` for this run. */
    readonly SubAgentRemovals: readonly SkipLocalSubAgentName[];
    /** Action names to remove via `actionChanges` for this run. */
    readonly ActionRemovals: readonly string[];
    /** Code-enforced L4 query/result limits. */
    readonly QueryLimits: SkipLocalQueryLimits;
}

/**
 * Computes the exact per-run router overrides (`subAgentChanges`, `actionChanges`, L4 limits)
 * for `SkipLocalAgent.executeAgentInternal` from the current org settings (#67).
 */
export function BuildSkipLocalExecutionOverrides(
    settings: ResolvedSkipClientSettings,
): SkipLocalExecutionOverrides {
    const queryLimits = EnforceSkipLocalQueryLimits(undefined, settings);
    if (!IsSkipLocalEnabled(settings)) {
        return {
            RouteToSkipBrainOnly: true,
            SubAgentRemovals: [...SKIP_LOCAL_SUB_AGENTS],
            ActionRemovals: [
                SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery,
                SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode,
            ],
            QueryLimits: queryLimits,
        };
    }

    const subAgentRemovals = SKIP_LOCAL_SUB_AGENTS.filter(
        name => !CanRunSkipLocalSubAgent(name, settings).Allowed,
    );
    const actionRemovals: string[] = [];
    if (!CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery, settings).Allowed) {
        actionRemovals.push(SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery);
    }
    if (!CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode, settings).Allowed) {
        actionRemovals.push(SKIP_LOCAL_TOOL_ACTION_NAMES.ExecuteCode);
    }

    return {
        RouteToSkipBrainOnly: false,
        SubAgentRemovals: subAgentRemovals,
        ActionRemovals: actionRemovals,
        QueryLimits: queryLimits,
    };
}

/**
 * L4: Computes code-enforced `MaxRows` and `ColumnMaxLength` limits by clamping any caller-requested
 * values against both the org settings and the hard upper/lower bounds (MaxRows 1-500, ColumnMaxLength 50-250).
 */
export function EnforceSkipLocalQueryLimits(
    requested: { MaxRows?: number; ColumnMaxLength?: number } | undefined,
    settings: Pick<ResolvedSkipClientSettings, 'SkipLocalMaxRows' | 'SkipLocalColumnMaxLength'>,
): SkipLocalQueryLimits {
    const maxRowsCap = clampInteger(
        settings.SkipLocalMaxRows,
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Min,
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Max,
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Default,
    );
    const colLenCap = clampInteger(
        settings.SkipLocalColumnMaxLength,
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Min,
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Max,
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Default,
    );

    const maxRows = normalizeRequestedLimit(requested?.MaxRows, maxRowsCap);
    const columnMaxLength = normalizeRequestedLimit(requested?.ColumnMaxLength, colLenCap);

    return { MaxRows: maxRows, ColumnMaxLength: columnMaxLength };
}

/**
 * L4: Enforces `MaxRows` and `ColumnMaxLength` directly on returned query result rows in code
 * (does not mutate input row objects).
 */
export function EnforceSkipLocalResultLimits(
    rows: readonly Record<string, unknown>[],
    limits: SkipLocalQueryLimits,
): EnforceSkipLocalResultLimitsOutput {
    const maxRows = Math.max(0, Math.floor(limits.MaxRows));
    const maxColLen = Math.max(1, Math.floor(limits.ColumnMaxLength));
    const sliced = rows.slice(0, maxRows);
    const truncatedRowCount = Math.max(0, rows.length - sliced.length);

    let truncatedCellCount = 0;
    const resultRows: Array<Record<string, unknown>> = sliced.map(row => {
        const copy: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(row)) {
            if (typeof value === 'string' && value.length > maxColLen) {
                copy[key] = truncateString(value, maxColLen);
                truncatedCellCount++;
            } else {
                copy[key] = value;
            }
        }
        return copy;
    });

    return {
        Rows: resultRows,
        TruncatedRowCount: truncatedRowCount,
        TruncatedCellCount: truncatedCellCount,
    };
}

/**
 * L5: Groups existing `AI Prompt Model` records by Skip Local sub-agent so Skip Admin → Settings
 * can list each sub-agent's models and link directly to editing them (no separate vendor allow-list).
 */
export function BuildSkipLocalModelSummaries(
    records: readonly SkipLocalPromptModelRecord[],
): readonly SkipLocalSubAgentModelSummary[] {
    const grouped = new Map<SkipLocalSubAgentName, SkipLocalPromptModelRecord[]>(
        SKIP_LOCAL_SUB_AGENTS.map(name => [name, []]),
    );

    for (const record of records) {
        const canonical = SUB_AGENT_BY_LOWER.get(record.AgentName.trim().toLowerCase());
        const list = canonical ? grouped.get(canonical) : undefined;
        if (list) {
            list.push(record);
        }
    }

    return SKIP_LOCAL_SUB_AGENTS.map(agentName => {
        const promptModels = (grouped.get(agentName) ?? []).slice().sort((a, b) => {
            const pa = a.Priority ?? Number.MAX_SAFE_INTEGER;
            const pb = b.Priority ?? Number.MAX_SAFE_INTEGER;
            if (pa !== pb) return pa - pb;
            return a.ModelName.localeCompare(b.ModelName);
        });
        return {
            AgentName: agentName,
            ReadsRows: IsRowReadingSkipLocalSubAgent(agentName),
            PromptModels: promptModels,
        };
    });
}

function clampInteger(value: number, min: number, max: number, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(value)));
}

function normalizeRequestedLimit(requested: number | undefined, cap: number): number {
    if (requested === undefined || !Number.isFinite(requested) || requested <= 0) {
        return cap;
    }
    return Math.max(1, Math.min(cap, Math.floor(requested)));
}

function truncateString(value: string, maxLen: number): string {
    if (maxLen <= 1) return value.slice(0, maxLen);
    return `${value.slice(0, maxLen - 1)}…`;
}
