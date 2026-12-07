/**
 * Skip Admin — Settings page domain logic (#69, #67).
 *
 * Powers the Settings tab in `@askskip/ng-client/admin`:
 *  - S1: Data-sharing level (`schema` | `schema-and-profiles` | `schema-profiles-and-sample-rows`)
 *    with explicit accuracy trade-off explanations and Skip Local row-reading impact notice.
 *  - S2: Include MJ Canon and Include Agent Notes toggles (default on).
 *  - L1/L3/L4: Opt-in Skip Local settings (`enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`
 *    all default off; `skipLocalMaxRows` 1-500; `skipLocalColumnMaxLength` 50-250).
 *  - Diff computation for `skip_client.Setting` rows so admin saves apply on the next Skip request
 *    without an MJAPI restart.
 */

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
            'Lower data-sharing levels make the Data Expert less accurate. Row-reading Skip Local sub-agents (Skip: Data Answerer, Skip: Analyst) and Run Ad-hoc Query are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: 'schema-and-profiles',
        Label: 'Schema + profiles',
        Description: 'Entity and field metadata plus aggregate statistics from entity profiling (including min/max).',
        AccuracyNotice:
            'Without sample rows, the Data Expert may be less accurate on ambiguous values or formatting. Row-reading Skip Local sub-agents (Skip: Data Answerer, Skip: Analyst) and Run Ad-hoc Query are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: 'schema-profiles-and-sample-rows',
        Label: 'Schema + profiles + sample rows',
        Description: 'Entity metadata, profile statistics, and sample rows (default).',
        AccuracyNotice: null,
        AllowsRowReadingLocalSubAgents: true,
    },
] as const;

export const SKIP_LOCAL_LIMIT_BOUNDS = {
    MaxRows: { Min: 1, Max: 500, Default: 500 },
    ColumnMaxLength: { Min: 50, Max: 250, Default: 250 },
} as const;

export const SKIP_SETTING_KEYS = {
    DataSharingLevel: 'dataSharingLevel',
    IncludeCanon: 'includeCanon',
    IncludeAgentNotes: 'includeAgentNotes',
    EnableSkipLocal: 'enableSkipLocal',
    AllowRunAdHocQuery: 'allowRunAdHocQuery',
    AllowExecuteCode: 'allowExecuteCode',
    SkipLocalMaxRows: 'skipLocalMaxRows',
    SkipLocalColumnMaxLength: 'skipLocalColumnMaxLength',
} as const;

export interface SkipSettingRowRecord {
    readonly ID: string;
    readonly Key: string;
    readonly Value?: string | null;
}

export interface SkipAdminSettingsFormState {
    readonly DataSharingLevel: SkipDataSharingLevelValue;
    readonly IncludeCanon: boolean;
    readonly IncludeAgentNotes: boolean;
    readonly EnableSkipLocal: boolean;
    readonly AllowRunAdHocQuery: boolean;
    readonly AllowExecuteCode: boolean;
    readonly SkipLocalMaxRows: number;
    readonly SkipLocalColumnMaxLength: number;
}

export const DEFAULT_SKIP_ADMIN_SETTINGS_STATE: SkipAdminSettingsFormState = {
    DataSharingLevel: 'schema-profiles-and-sample-rows',
    IncludeCanon: true,
    IncludeAgentNotes: true,
    EnableSkipLocal: false,
    AllowRunAdHocQuery: false,
    AllowExecuteCode: false,
    SkipLocalMaxRows: SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Default,
    SkipLocalColumnMaxLength: SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Default,
};

export interface SettingsValidationResult {
    readonly Valid: boolean;
    readonly Errors: readonly string[];
}

export interface SettingsSaveDiff {
    readonly ToCreate: ReadonlyArray<{ readonly Key: string; readonly Value: string }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly Key: string; readonly Value: string }>;
}

export interface SettingsEntityPermissions {
    readonly CanCreate: boolean;
    readonly CanRead: boolean;
    readonly CanUpdate: boolean;
}

export interface SettingsPageCapabilities {
    readonly CanView: boolean;
    readonly CanSave: boolean;
    readonly DisabledReason: string | null;
}

/** Checks whether the signed-in user can view and save `skip_client.Setting` rows. */
export function CheckSettingsPageCapabilities(
    perms: SettingsEntityPermissions | null | undefined,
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

    if (missing.length > 0) {
        return {
            CanView: true,
            CanSave: false,
            DisabledReason: `Saving settings is disabled: missing ${missing.join(', ')} permission(s) on "${SKIP_SETTING_ENTITY_NAME}".`,
        };
    }

    return { CanView: true, CanSave: true, DisabledReason: null };
}

/** Hydrates the Settings page form state from raw `skip_client.Setting` rows with safe defaults. */
export function ParseSettingsFormState(rows: readonly SkipSettingRowRecord[]): SkipAdminSettingsFormState {
    const byKey = new Map<string, string>();
    for (const row of rows) {
        if (row.Key && typeof row.Value === 'string') {
            byKey.set(row.Key.trim().toLowerCase(), row.Value.trim());
        }
    }

    return {
        DataSharingLevel: parseDataSharingLevel(byKey.get(SKIP_SETTING_KEYS.DataSharingLevel.toLowerCase())),
        IncludeCanon: parseBool(byKey.get(SKIP_SETTING_KEYS.IncludeCanon.toLowerCase()), true),
        IncludeAgentNotes: parseBool(byKey.get(SKIP_SETTING_KEYS.IncludeAgentNotes.toLowerCase()), true),
        EnableSkipLocal: parseBool(byKey.get(SKIP_SETTING_KEYS.EnableSkipLocal.toLowerCase()), false),
        AllowRunAdHocQuery: parseBool(byKey.get(SKIP_SETTING_KEYS.AllowRunAdHocQuery.toLowerCase()), false),
        AllowExecuteCode: parseBool(byKey.get(SKIP_SETTING_KEYS.AllowExecuteCode.toLowerCase()), false),
        SkipLocalMaxRows: parseBoundedInt(
            byKey.get(SKIP_SETTING_KEYS.SkipLocalMaxRows.toLowerCase()),
            SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Min,
            SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Max,
            SKIP_LOCAL_LIMIT_BOUNDS.MaxRows.Default,
        ),
        SkipLocalColumnMaxLength: parseBoundedInt(
            byKey.get(SKIP_SETTING_KEYS.SkipLocalColumnMaxLength.toLowerCase()),
            SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Min,
            SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Max,
            SKIP_LOCAL_LIMIT_BOUNDS.ColumnMaxLength.Default,
        ),
    };
}

/** Validates form values before saving to `skip_client.Setting`. */
export function ValidateSettingsFormState(state: SkipAdminSettingsFormState): SettingsValidationResult {
    const errors: string[] = [];

    const validLevels = new Set(DATA_SHARING_LEVEL_OPTIONS.map(o => o.Value));
    if (!validLevels.has(state.DataSharingLevel)) {
        errors.push(`Invalid data-sharing level "${String(state.DataSharingLevel)}".`);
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
 * Computes the minimal create/update operations on `skip_client.Setting` to persist `nextState`.
 * Only writes rows whose serialized value differs from the current DB state (or creates rows that
 * differ from defaults and do not yet exist).
 */
export function ComputeSettingsDiff(
    existingRows: readonly SkipSettingRowRecord[],
    nextState: SkipAdminSettingsFormState,
): SettingsSaveDiff {
    const existingByLower = new Map<string, SkipSettingRowRecord>();
    for (const row of existingRows) {
        if (row.Key) existingByLower.set(row.Key.trim().toLowerCase(), row);
    }

    const serializedEntries: ReadonlyArray<readonly [string, string, string]> = [
        [SKIP_SETTING_KEYS.DataSharingLevel, nextState.DataSharingLevel, DEFAULT_SKIP_ADMIN_SETTINGS_STATE.DataSharingLevel],
        [SKIP_SETTING_KEYS.IncludeCanon, String(nextState.IncludeCanon), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.IncludeCanon)],
        [SKIP_SETTING_KEYS.IncludeAgentNotes, String(nextState.IncludeAgentNotes), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.IncludeAgentNotes)],
        [SKIP_SETTING_KEYS.EnableSkipLocal, String(nextState.EnableSkipLocal), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.EnableSkipLocal)],
        [SKIP_SETTING_KEYS.AllowRunAdHocQuery, String(nextState.AllowRunAdHocQuery), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowRunAdHocQuery)],
        [SKIP_SETTING_KEYS.AllowExecuteCode, String(nextState.AllowExecuteCode), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.AllowExecuteCode)],
        [SKIP_SETTING_KEYS.SkipLocalMaxRows, String(nextState.SkipLocalMaxRows), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.SkipLocalMaxRows)],
        [SKIP_SETTING_KEYS.SkipLocalColumnMaxLength, String(nextState.SkipLocalColumnMaxLength), String(DEFAULT_SKIP_ADMIN_SETTINGS_STATE.SkipLocalColumnMaxLength)],
    ];

    const toCreate: Array<{ Key: string; Value: string }> = [];
    const toUpdate: Array<{ ID: string; Key: string; Value: string }> = [];

    for (const [key, desiredValue, defaultValue] of serializedEntries) {
        const existing = existingByLower.get(key.toLowerCase());
        if (existing) {
            const currentValue = (existing.Value ?? '').trim().toLowerCase();
            if (currentValue !== desiredValue.toLowerCase()) {
                toUpdate.push({ ID: existing.ID, Key: key, Value: desiredValue });
            }
        } else if (desiredValue.toLowerCase() !== defaultValue.toLowerCase()) {
            toCreate.push({ Key: key, Value: desiredValue });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate };
}

/**
 * Returns an informational notice when the chosen data-sharing level disables row-reading
 * Skip Local sub-agents (`Skip: Data Answerer`, `Skip: Analyst`) and `Run Ad-hoc Query` (#67, #69).
 */
export function GetSkipLocalDataSharingNotice(
    state: Pick<SkipAdminSettingsFormState, 'DataSharingLevel' | 'EnableSkipLocal'>,
): string | null {
    if (state.DataSharingLevel === 'schema-profiles-and-sample-rows') {
        return null;
    }
    return state.EnableSkipLocal
        ? 'Skip Local is enabled, but because the data-sharing level is below "Schema + profiles + sample rows", row-reading sub-agents (Skip: Data Answerer, Skip: Analyst) and Run Ad-hoc Query are unavailable.'
        : 'Row-reading Skip Local sub-agents (Skip: Data Answerer, Skip: Analyst) and Run Ad-hoc Query require data-sharing level "Schema + profiles + sample rows".';
}

function parseDataSharingLevel(raw: string | undefined): SkipDataSharingLevelValue {
    if (!raw) return DEFAULT_SKIP_ADMIN_SETTINGS_STATE.DataSharingLevel;
    const lower = raw.toLowerCase();
    if (lower === 'schema') return 'schema';
    if (lower === 'schema-and-profiles') return 'schema-and-profiles';
    if (lower === 'schema-profiles-and-sample-rows') return 'schema-profiles-and-sample-rows';
    return DEFAULT_SKIP_ADMIN_SETTINGS_STATE.DataSharingLevel;
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    return fallback;
}

function parseBoundedInt(raw: string | undefined, min: number, max: number, fallback: number): number {
    if (raw === undefined || !/^-?\d+$/.test(raw)) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}
