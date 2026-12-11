/**
 * Skip Admin — Settings page domain logic (#69, #67).
 *
 * Powers the Settings tab in `@askskip/ng-client/admin`:
 *  - S1: Data-sharing level (`schema` | `schema-and-profiles` | `schema-profiles-and-sample-rows`)
 *    with explicit accuracy trade-off explanations; unrecognized stored values fail closed to `schema`
 *    with a warning (never accidentally widening to full sharing).
 *  - S2: Include Agent Notes toggle (default on). (`includeCanon` omitted until #50 needs it.)
 *  - L1/L3/L4: Opt-in Skip Local settings (`enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`
 *    all default off; `skipLocalMaxRows` 1-500; `skipLocalColumnMaxLength` 50-250). Turning Skip Local
 *    off also disables both tools, and both tools require full sharing (`schema-profiles-and-sample-rows`).
 *  - Diff computation compares against parsed state so untouched fields are never rewritten, validates
 *    before emitting writes, sets `Description` on creates, and deletes rows reverted to defaults.
 */

import type { EntityPermissionCheck } from '../access/skip-access.logic.js';

export const SKIP_SETTING_ENTITY_NAME = 'Skip Client: Settings';

export type SkipDataSharingLevelValue =
    | 'schema'
    | 'schema-and-profiles'
    | 'schema-profiles-and-sample-rows';

export interface DataSharingLevelOption {
    readonly Value: SkipDataSharingLevelValue;
    readonly Label: string;
    readonly Description: string;
    readonly AccuracyNotice: string | null;
    readonly AllowsRowReadingLocalSubAgents: boolean;
}

export const DATA_SHARING_LEVEL_OPTIONS: readonly DataSharingLevelOption[] = [
    {
        Value: 'schema',
        Label: 'Schema only',
        Description: 'Entity and field metadata only.',
        AccuracyNotice:
            'Lower data-sharing levels make the Data Expert less accurate. Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: 'schema-and-profiles',
        Label: 'Schema + profiles',
        Description: 'Entity and field metadata plus aggregate statistics from entity profiling (including min/max).',
        AccuracyNotice:
            'Without sample rows, the Data Expert may be less accurate on ambiguous values or formatting. Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: 'schema-profiles-and-sample-rows',
        Label: 'Schema + profiles + sample rows',
        Description: 'Entity metadata, profile statistics, and sample rows (default).',
        AccuracyNotice: null,
        AllowsRowReadingLocalSubAgents: true,
    },
];

export const SKIP_LOCAL_LIMIT_BOUNDS = {
    MaxRows: { Min: 1, Max: 500, Default: 100 },
    ColumnMaxLength: { Min: 50, Max: 250, Default: 250 },
} as const;

export const SKIP_SETTING_KEYS = {
    DataSharingLevel: 'dataSharingLevel',
    IncludeAgentNotes: 'includeAgentNotes',
    EnableSkipLocal: 'enableSkipLocal',
    AllowRunAdHocQuery: 'allowRunAdHocQuery',
    AllowExecuteCode: 'allowExecuteCode',
    SkipLocalMaxRows: 'skipLocalMaxRows',
    SkipLocalColumnMaxLength: 'skipLocalColumnMaxLength',
} as const;

export const SKIP_SETTING_DESCRIPTIONS: Readonly<Record<string, string>> = {
    [SKIP_SETTING_KEYS.DataSharingLevel]: 'Controls what client data may reach Skip AI: schema, schema-and-profiles, or schema-profiles-and-sample-rows.',
    [SKIP_SETTING_KEYS.IncludeAgentNotes]: 'Whether to include organization agent notes in Skip requests.',
    [SKIP_SETTING_KEYS.EnableSkipLocal]: 'Master opt-in switch for Skip Local routing (default off).',
    [SKIP_SETTING_KEYS.AllowRunAdHocQuery]: 'Allow Skip Local to execute ad-hoc SQL queries (requires Skip Local on and full data sharing).',
    [SKIP_SETTING_KEYS.AllowExecuteCode]: 'Allow Skip Local to execute code against query results (requires Skip Local on and full data sharing).',
    [SKIP_SETTING_KEYS.SkipLocalMaxRows]: 'Maximum rows returned by Skip Local ad-hoc queries (1-500).',
    [SKIP_SETTING_KEYS.SkipLocalColumnMaxLength]: 'Maximum character length per column value in Skip Local results (50-250).',
};

export interface SkipSettingRowRecord {
    readonly ID: string;
    readonly Key: string;
    readonly Value?: string | null;
}

export interface SkipAdminSettingsFormState {
    readonly DataSharingLevel: SkipDataSharingLevelValue;
    readonly IncludeAgentNotes: boolean;
    readonly EnableSkipLocal: boolean;
    readonly AllowRunAdHocQuery: boolean;
    readonly AllowExecuteCode: boolean;
    readonly SkipLocalMaxRows: number;
    readonly SkipLocalColumnMaxLength: number;
}

export const DEFAULT_SKIP_ADMIN_SETTINGS_STATE: SkipAdminSettingsFormState = {
    DataSharingLevel: 'schema-profiles-and-sample-rows',
    IncludeAgentNotes: true,
    EnableSkipLocal: false,
    AllowRunAdHocQuery: false,
    AllowExecuteCode: false,
    SkipLocalMaxRows: SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Default,
    SkipLocalColumnMaxLength: SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Default,
};

export interface ParsedSettingsFormResult {
    readonly State: SkipAdminSettingsFormState;
    /** One entry per stored row whose value can't be read (an unknown level, a non-boolean, a non-number). */
    readonly Warnings: readonly string[];
}

export interface SettingsValidationResult {
    readonly Valid: boolean;
    readonly Errors: readonly string[];
}

export interface SettingsSaveDiff {
    readonly ToCreate: ReadonlyArray<{ readonly Key: string; readonly Value: string; readonly Description: string }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly Key: string; readonly Value: string }>;
    /** IDs of rows reverted back to their default value (deleted because a missing row means the default). */
    readonly ToDelete: readonly string[];
}

export interface SettingsPageCapabilities {
    readonly CanView: boolean;
    readonly CanSave: boolean;
    readonly DisabledReason: string | null;
}

/** Checks whether the signed-in user can view and save (create/update/delete) `skip_client.Setting` rows. */
export function CheckSettingsPageCapabilities(
    perms: EntityPermissionCheck | null | undefined,
): SettingsPageCapabilities {
    if (!perms || !perms.CanRead) {
        return {
            CanView: false,
            CanSave: false,
            DisabledReason: `You do not have permission to view "${SKIP_SETTING_ENTITY_NAME}".`,
        };
    }

    const missing: string[] = [];
    if (!perms.CanCreate) missing.push('Create');
    if (!perms.CanUpdate) missing.push('Update');
    if (!perms.CanDelete) missing.push('Delete');

    if (missing.length > 0) {
        return {
            CanView: true,
            CanSave: false,
            DisabledReason: `Saving settings is disabled: missing ${missing.join(', ')} permission(s) on "${SKIP_SETTING_ENTITY_NAME}".`,
        };
    }

    return { CanView: true, CanSave: true, DisabledReason: null };
}

/**
 * Hydrates the Settings page form state from raw `skip_client.Setting` rows (exact key matching,
 * matching PostgreSQL's case-sensitive unique constraint).
 *
 * An unrecognized `dataSharingLevel` fails closed to `'schema'` and emits a warning so loading
 * and saving another field can never accidentally write full sharing.
 */
export function ParseSettingsFormState(rows: readonly SkipSettingRowRecord[]): ParsedSettingsFormResult {
    const byKey = new Map<string, string>();
    for (const row of rows) {
        if (row.Key && typeof row.Value === 'string') {
            byKey.set(row.Key.trim(), row.Value.trim());
        }
    }

    const warnings: string[] = [];
    const rawLevel = byKey.get(SKIP_SETTING_KEYS.DataSharingLevel);
    const dataSharingLevel = parseDataSharingLevel(rawLevel, warnings);

    const state: SkipAdminSettingsFormState = {
        DataSharingLevel: dataSharingLevel,
        IncludeAgentNotes: parseBool(
            SKIP_SETTING_KEYS.IncludeAgentNotes,
            byKey.get(SKIP_SETTING_KEYS.IncludeAgentNotes),
            DEFAULT_SKIP_ADMIN_SETTINGS_STATE.IncludeAgentNotes,
            warnings,
        ),
        EnableSkipLocal: parseBool(
            SKIP_SETTING_KEYS.EnableSkipLocal,
            byKey.get(SKIP_SETTING_KEYS.EnableSkipLocal),
            DEFAULT_SKIP_ADMIN_SETTINGS_STATE.EnableSkipLocal,
            warnings,
        ),
        AllowRunAdHocQuery: parseBool(
            SKIP_SETTING_KEYS.AllowRunAdHocQuery,
            byKey.get(SKIP_SETTING_KEYS.AllowRunAdHocQuery),
            DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowRunAdHocQuery,
            warnings,
        ),
        AllowExecuteCode: parseBool(
            SKIP_SETTING_KEYS.AllowExecuteCode,
            byKey.get(SKIP_SETTING_KEYS.AllowExecuteCode),
            DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowExecuteCode,
            warnings,
        ),
        SkipLocalMaxRows: parseBoundedInt(
            SKIP_SETTING_KEYS.SkipLocalMaxRows,
            byKey.get(SKIP_SETTING_KEYS.SkipLocalMaxRows),
            SKIP_LOCAL_LIMIT_BOUNDS.MaxRows,
            warnings,
        ),
        SkipLocalColumnMaxLength: parseBoundedInt(
            SKIP_SETTING_KEYS.SkipLocalColumnMaxLength,
            byKey.get(SKIP_SETTING_KEYS.SkipLocalColumnMaxLength),
            SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength,
            warnings,
        ),
    };

    return { State: state, Warnings: warnings };
}

/**
 * Normalizes dependent Skip Local toggles when turning Skip Local off or lowering data sharing:
 * disabling Skip Local or lowering data sharing below full sharing automatically turns off
 * `AllowRunAdHocQuery` and `AllowExecuteCode`.
 */
export function NormalizeSkipLocalDependencies(state: SkipAdminSettingsFormState): SkipAdminSettingsFormState {
    const allowsTools = state.EnableSkipLocal && state.DataSharingLevel === 'schema-profiles-and-sample-rows';
    if (allowsTools) return state;
    return {
        ...state,
        AllowRunAdHocQuery: false,
        AllowExecuteCode: false,
    };
}

/** Validates form values before saving to `skip_client.Setting`. */
export function ValidateSettingsFormState(state: SkipAdminSettingsFormState): SettingsValidationResult {
    const errors: string[] = [];

    const validLevels = new Set(DATA_SHARING_LEVEL_OPTIONS.map((o) => o.Value));
    if (!validLevels.has(state.DataSharingLevel)) {
        errors.push(`Invalid data-sharing level "${String(state.DataSharingLevel)}".`);
    }

    if (!state.EnableSkipLocal && (state.AllowRunAdHocQuery || state.AllowExecuteCode)) {
        errors.push('Run Ad-hoc Query and Execute Code cannot be enabled while Skip Local is off.');
    }

    if (state.DataSharingLevel !== 'schema-profiles-and-sample-rows' && (state.AllowRunAdHocQuery || state.AllowExecuteCode)) {
        errors.push('Run Ad-hoc Query and Execute Code require data-sharing level "Schema + profiles + sample rows".');
    }

    if (
        !Number.isInteger(state.SkipLocalMaxRows) ||
        state.SkipLocalMaxRows < SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Min ||
        state.SkipLocalMaxRows > SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Max
    ) {
        errors.push(
            `Max rows must be an integer between ${SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Min} and ${SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Max}.`,
        );
    }

    if (
        !Number.isInteger(state.SkipLocalColumnMaxLength) ||
        state.SkipLocalColumnMaxLength < SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Min ||
        state.SkipLocalColumnMaxLength > SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Max
    ) {
        errors.push(
            `Max column length must be an integer between ${SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Min} and ${SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Max}.`,
        );
    }

    return { Valid: errors.length === 0, Errors: errors };
}

/**
 * Computes the minimal create/update/delete operations on `skip_client.Setting` to persist `nextState`.
 * - Validates `nextState` first (throws on invalid values such as `NaN` or tool/level mismatches).
 * - Diffs against `ParseSettingsFormState(existingRows).State` so untouched fields are NEVER rewritten
 *   (loading and saving with no edits produces an empty diff).
 * - Reverting a setting to its default value deletes its row (missing row = default).
 */
export function ComputeSettingsDiff(
    existingRows: readonly SkipSettingRowRecord[],
    nextState: SkipAdminSettingsFormState,
): SettingsSaveDiff {
    const validation = ValidateSettingsFormState(nextState);
    if (!validation.Valid) {
        throw new Error(`Invalid Skip Admin settings: ${validation.Errors.join(' ')}`);
    }

    const parsedCurrent = ParseSettingsFormState(existingRows).State;
    const existingByKey = new Map<string, SkipSettingRowRecord>();
    for (const row of existingRows) {
        if (row.Key) existingByKey.set(row.Key.trim(), row);
    }

    const entries: ReadonlyArray<readonly [string, string, string, string]> = [
        [SKIP_SETTING_KEYS.DataSharingLevel, parsedCurrent.DataSharingLevel, nextState.DataSharingLevel, DEFAULT_SKIP_ADMIN_SETTINGS_STATE.DataSharingLevel],
        [SKIP_SETTING_KEYS.IncludeAgentNotes, String(parsedCurrent.IncludeAgentNotes), String(nextState.IncludeAgentNotes), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.IncludeAgentNotes)],
        [SKIP_SETTING_KEYS.EnableSkipLocal, String(parsedCurrent.EnableSkipLocal), String(nextState.EnableSkipLocal), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.EnableSkipLocal)],
        [SKIP_SETTING_KEYS.AllowRunAdHocQuery, String(parsedCurrent.AllowRunAdHocQuery), String(nextState.AllowRunAdHocQuery), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowRunAdHocQuery)],
        [SKIP_SETTING_KEYS.AllowExecuteCode, String(parsedCurrent.AllowExecuteCode), String(nextState.AllowExecuteCode), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowExecuteCode)],
        [SKIP_SETTING_KEYS.SkipLocalMaxRows, String(parsedCurrent.SkipLocalMaxRows), String(nextState.SkipLocalMaxRows), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.SkipLocalMaxRows)],
        [SKIP_SETTING_KEYS.SkipLocalColumnMaxLength, String(parsedCurrent.SkipLocalColumnMaxLength), String(nextState.SkipLocalColumnMaxLength), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.SkipLocalColumnMaxLength)],
    ];

    const toCreate: Array<{ Key: string; Value: string; Description: string }> = [];
    const toUpdate: Array<{ ID: string; Key: string; Value: string }> = [];
    const toDelete: string[] = [];

    for (const [key, currentParsedValue, desiredValue, defaultValue] of entries) {
        // Untouched field: never rewrite (protects against rewriting unrecognized stored values).
        if (currentParsedValue === desiredValue) {
            continue;
        }
        const existing = existingByKey.get(key);
        if (desiredValue === defaultValue) {
            if (existing) {
                toDelete.push(existing.ID);
            }
        } else if (existing) {
            toUpdate.push({ ID: existing.ID, Key: key, Value: desiredValue });
        } else {
            toCreate.push({
                Key: key,
                Value: desiredValue,
                Description: SKIP_SETTING_DESCRIPTIONS[key] ?? '',
            });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate, ToDelete: toDelete };
}

/**
 * Returns an informational notice when the chosen data-sharing level disables row-reading
 * Skip Local sub-agents, `Run Ad-hoc Query`, and `Execute Code` (#67, #69).
 */
export function GetSkipLocalDataSharingNotice(
    state: Pick<SkipAdminSettingsFormState, 'DataSharingLevel' | 'EnableSkipLocal'>,
): string | null {
    if (state.DataSharingLevel === 'schema-profiles-and-sample-rows') {
        return null;
    }
    return state.EnableSkipLocal
        ? 'Skip Local is enabled, but because the data-sharing level is below "Schema + profiles + sample rows", row-reading sub-agents, Run Ad-hoc Query, and Execute Code are unavailable.'
        : 'Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code require data-sharing level "Schema + profiles + sample rows".';
}

/** Level values match in any letter case, as the server reads them (SQL Server's CHECK constraint accepts any case). */
function parseDataSharingLevel(raw: string | undefined, warnings: string[]): SkipDataSharingLevelValue {
    if (!raw) return DEFAULT_SKIP_ADMIN_SETTINGS_STATE.DataSharingLevel;
    const lower = raw.toLowerCase();
    const match = DATA_SHARING_LEVEL_OPTIONS.find((o) => o.Value === lower);
    if (match) return match.Value;
    warnings.push(
        `Stored dataSharingLevel "${raw}" is not valid; Skip treats it as "Schema only", so that is what is shown.`,
    );
    return 'schema';
}

function parseBool(key: string, raw: string | undefined, fallback: boolean, warnings: string[]): boolean {
    if (raw === undefined) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    warnings.push(`Stored ${key} "${raw}" is not valid; showing the default (${fallback}).`);
    return fallback;
}

function parseBoundedInt(
    key: string,
    raw: string | undefined,
    bounds: { readonly Min: number; readonly Max: number; readonly Default: number },
    warnings: string[],
): number {
    if (raw === undefined) return bounds.Default;
    if (!/^-?\d+$/.test(raw)) {
        warnings.push(`Stored ${key} "${raw}" is not a whole number; showing the default (${bounds.Default}).`);
        return bounds.Default;
    }
    return Math.min(bounds.Max, Math.max(bounds.Min, Number.parseInt(raw, 10)));
}
