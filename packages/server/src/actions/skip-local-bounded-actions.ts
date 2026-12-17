/**
 * Thin Skip-owned wrapper actions enforcing L4 (`skipLocalMaxRows`, `skipLocalColumnMaxLength`)
 * and L1/L3/data-sharing gates around MJ's core query/record actions (#67).
 *
 * Binding Skip Local sub-agents to these wrappers keeps the app compatible with MJ `^6.1.5`
 * without requiring MJ core changes, while guaranteeing that row counts and column lengths are
 * strictly clamped in code before results reach the LLM.
 */
import { ActionEngineServer, BaseAction } from '@memberjunction/actions';
import { type ActionParam, type ActionResultSimple, type RunActionParams } from '@memberjunction/actions-base';
import { RegisterClass } from '@memberjunction/global';
import { SKIP_LOCAL_WRAPPER_ACTION_NAMES } from '@askskip/core';
import { DoesDataSharingAllowRows } from '@askskip/settings';
import { FindSkipServiceUser } from '../skip-service-user.js';
import { LoadSkipClientSettings } from '../skip-settings.js';
import {
    CanUseSkipLocalTool,
    EnforceSkipLocalQueryLimits,
    EnforceSkipLocalResultLimits,
    IsSkipLocalEnabled,
    SKIP_LOCAL_TOOL_ACTION_NAMES,
    type SkipLocalQueryLimits,
} from '../skip-local-settings.js';

export { SKIP_LOCAL_WRAPPER_ACTION_NAMES };

const ROW_RESULT_PARAM_NAMES = new Set(['results', 'records', 'rows', 'data', 'queryresults']);

function extractNumericParam(params: readonly ActionParam[], names: readonly string[]): number | undefined {
    const lowerSet = new Set(names.map((n) => n.toLowerCase()));
    const match = params.find(
        (p) => p.Type !== 'Output' && lowerSet.has((p.Name ?? '').trim().toLowerCase()),
    );
    if (!match || match.Value == null || match.Value === '') return undefined;
    const n = Number(match.Value);
    return Number.isFinite(n) ? n : undefined;
}

interface ForwardedParamOptions {
    readonly enforceColumnMaxLength: boolean;
    readonly stripAnalysisParams: boolean;
}

function prepareForwardedParams(
    params: readonly ActionParam[],
    limits: SkipLocalQueryLimits,
    options: ForwardedParamOptions,
): ActionParam[] {
    let hasInputMaxRows = false;
    let hasInputColumnMaxLength = false;
    const next: ActionParam[] = [];

    for (const p of params) {
        const lower = (p.Name ?? '').trim().toLowerCase();

        if (options.stripAnalysisParams && (lower === 'analysisrequest' || lower === 'returntype')) {
            continue;
        }

        if (lower === 'maxrows') {
            if (p.Type === 'Input') {
                if (hasInputMaxRows) continue;
                hasInputMaxRows = true;
            }
            next.push({ ...p, Value: limits.MaxRows });
            continue;
        }

        if (lower === 'limit') {
            next.push({ ...p, Value: limits.MaxRows });
            continue;
        }

        if (options.enforceColumnMaxLength && lower === 'columnmaxlength') {
            if (p.Type === 'Input') {
                if (hasInputColumnMaxLength) continue;
                hasInputColumnMaxLength = true;
            }
            next.push({ ...p, Value: limits.ColumnMaxLength });
            continue;
        }

        if (options.enforceColumnMaxLength && lower === 'dataformat' && p.Type === 'Input') {
            const normalized = typeof p.Value === 'string' ? p.Value.trim().toLowerCase() : '';
            next.push({ ...p, Value: normalized === 'json' ? 'json' : 'csv' });
            continue;
        }

        next.push({ ...p });
    }

    if (!hasInputMaxRows) {
        next.push({ Name: 'MaxRows', Type: 'Input', Value: limits.MaxRows });
    }
    if (options.enforceColumnMaxLength && !hasInputColumnMaxLength) {
        next.push({ Name: 'ColumnMaxLength', Type: 'Input', Value: limits.ColumnMaxLength });
    }

    return next;
}

/**
 * Applies `EnforceSkipLocalResultLimits` to any row-array output params (array or JSON string)
 * returned by the underlying MJ action, without mutating original objects.
 */
export function ApplySkipLocalLimitsToActionParams(
    outputParams: readonly ActionParam[] | undefined,
    limits: SkipLocalQueryLimits,
): { Params: ActionParam[]; TruncatedRowCount: number; TruncatedCellCount: number } {
    if (!outputParams?.length) {
        return { Params: [], TruncatedRowCount: 0, TruncatedCellCount: 0 };
    }

    let totalTruncatedRows = 0;
    let totalTruncatedCells = 0;

    const clamped = outputParams.map((param) => {
        const nameLower = (param.Name ?? '').trim().toLowerCase();
        if (!ROW_RESULT_PARAM_NAMES.has(nameLower) || param.Value == null) {
            return param;
        }

        if (Array.isArray(param.Value)) {
            const limited = EnforceSkipLocalResultLimits(param.Value as Record<string, unknown>[], limits);
            totalTruncatedRows += limited.TruncatedRowCount;
            totalTruncatedCells += limited.TruncatedCellCount;
            return { ...param, Value: limited.Rows };
        }

        if (typeof param.Value === 'string') {
            const trimmed = param.Value.trim();
            if (trimmed.startsWith('[')) {
                try {
                    const parsed: unknown = JSON.parse(trimmed);
                    if (Array.isArray(parsed)) {
                        const limited = EnforceSkipLocalResultLimits(parsed as Record<string, unknown>[], limits);
                        totalTruncatedRows += limited.TruncatedRowCount;
                        totalTruncatedCells += limited.TruncatedCellCount;
                        return { ...param, Value: JSON.stringify(limited.Rows) };
                    }
                } catch {
                    // Not a JSON array — leave unchanged
                }
            }
        }

        return param;
    });

    return {
        Params: clamped,
        TruncatedRowCount: totalTruncatedRows,
        TruncatedCellCount: totalTruncatedCells,
    };
}

abstract class SkipLocalBoundedActionBase extends BaseAction {
    protected abstract readonly UnderlyingActionName: string;
    protected readonly RequiresAdHocQueryPermission: boolean = false;
    protected readonly SupportsColumnMaxLengthParam: boolean = false;
    protected readonly StripAnalysisParams: boolean = false;

    protected override async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const settings = await LoadSkipClientSettings(FindSkipServiceUser());

        if (!IsSkipLocalEnabled(settings)) {
            return {
                Success: false,
                ResultCode: 'SKIP_LOCAL_DISABLED',
                Message: 'Skip Local is disabled. Enable it in Skip Admin → Settings.',
            };
        }

        if (!DoesDataSharingAllowRows(settings.DataSharingLevel)) {
            return {
                Success: false,
                ResultCode: 'DATA_SHARING_RESTRICTED',
                Message: `${this.UnderlyingActionName} is unavailable below data-sharing level "Schema + profiles + sample rows".`,
            };
        }

        if (this.RequiresAdHocQueryPermission) {
            const decision = CanUseSkipLocalTool(SKIP_LOCAL_TOOL_ACTION_NAMES.RunAdHocQuery, settings);
            if (!decision.Allowed) {
                return {
                    Success: false,
                    ResultCode: 'TOOL_DISABLED',
                    Message: decision.Reason || 'Run Ad-hoc Query is disabled in Skip Admin → Settings.',
                };
            }
        }

        const requestedMaxRows = extractNumericParam(params.Params ?? [], ['MaxRows', 'Limit']);
        const requestedColLen = extractNumericParam(params.Params ?? [], ['ColumnMaxLength']);
        const limits = EnforceSkipLocalQueryLimits(
            { MaxRows: requestedMaxRows, ColumnMaxLength: requestedColLen },
            settings,
        );

        await ActionEngineServer.Instance.Config(false, params.ContextUser);
        const underlying = ActionEngineServer.Instance.Actions.find(
            (a) => a.Name.trim().toLowerCase() === this.UnderlyingActionName.toLowerCase(),
        );
        if (!underlying) {
            return {
                Success: false,
                ResultCode: 'ACTION_NOT_FOUND',
                Message: `Underlying MJ action "${this.UnderlyingActionName}" was not found.`,
            };
        }

        const forwardedParams = prepareForwardedParams(params.Params ?? [], limits, {
            enforceColumnMaxLength: this.SupportsColumnMaxLengthParam,
            stripAnalysisParams: this.StripAnalysisParams,
        });
        const result = await ActionEngineServer.Instance.RunAction({
            Action: underlying,
            Params: forwardedParams,
            ContextUser: params.ContextUser,
            Filters: params.Filters ?? [],
            SkipActionLog: params.SkipActionLog,
        });

        const limited = ApplySkipLocalLimitsToActionParams(result.Params, limits);

        return {
            Success: result.Success,
            ResultCode: result.Result?.ResultCode ?? (result.Success ? 'SUCCESS' : 'FAILED'),
            Message: result.Message,
            Params: limited.Params,
            ...(result.AIDirectives ? { AIDirectives: result.AIDirectives } : {}),
        };
    }
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery)
export class SkipLocalRunStoredQueryAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Run Stored Query';
    protected override readonly SupportsColumnMaxLengthParam = true;
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords)
export class SkipLocalGetRecordsAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Get Records';
}

@RegisterClass(BaseAction, SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery)
export class SkipLocalRunAdHocQueryAction extends SkipLocalBoundedActionBase {
    protected override readonly UnderlyingActionName = 'Run Ad-hoc Query';
    protected override readonly RequiresAdHocQueryPermission = true;
    protected override readonly SupportsColumnMaxLengthParam = true;
    protected override readonly StripAnalysisParams = true;
}
