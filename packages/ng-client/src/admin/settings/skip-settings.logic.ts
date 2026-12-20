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

import {
    ApplySkipLocalToolDependencies,
    DEFAULT_SKIP_CLIENT_SETTINGS,
    DoesDataSharingAllowRows,
    FindSkipClientSettingRow,
    ParseSkipClientSettingRows,
    SKIP_CLIENT_SETTING_DEFINITIONS,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    SkipDataSharingLevel,
    ToSkipClientSettingValues,
    ValidateSkipClientSettingRow,
    type ResolvedSkipClientSettings,
} from '@askskip/settings';
import type { EntityPermissionCheck } from '../access/skip-access.logic.js';

export interface DataSharingLevelOption {
    readonly Value: SkipDataSharingLevel;
    readonly Label: string;
    readonly Description: string;
    readonly AccuracyNotice: string | null;
    readonly AllowsRowReadingLocalSubAgents: boolean;
}

export const DATA_SHARING_LEVEL_OPTIONS: readonly DataSharingLevelOption[] = [
    {
        Value: SkipDataSharingLevel.Schema,
        Label: 'Schema only',
        Description: 'Entity and field metadata only.',
        AccuracyNotice:
            'Lower data-sharing levels make the Data Expert less accurate. Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: SkipDataSharingLevel.SchemaAndProfiles,
        Label: 'Schema + profiles',
        Description: 'Entity and field metadata plus aggregate statistics from entity profiling (including min/max).',
        AccuracyNotice:
            'Without sample rows, the Data Expert may be less accurate on ambiguous values or formatting. Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code are unavailable at this level.',
        AllowsRowReadingLocalSubAgents: false,
    },
    {
        Value: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        Label: 'Schema + profiles + sample rows',
        Description: 'Entity metadata, profile statistics, and sample rows (default).',
        AccuracyNotice: null,
        AllowsRowReadingLocalSubAgents: true,
    },
];

export interface SkipSettingRowRecord {
    readonly ID: string;
    readonly Key: string;
    readonly Value?: string | null;
}

/** The form holds the stored settings; the definitions, defaults and bounds come from `@askskip/settings`. */
export type SkipAdminSettingsFormState = ResolvedSkipClientSettings;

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
    /** Write `Key` as well as `Value`: a row stored in another letter case is rewritten to the defined key, which saving requires. */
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
            DisabledReason: `You do not have permission to view "${SKIP_CLIENT_SETTING_ENTITY_NAME}".`,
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
            DisabledReason: `Saving settings is disabled: missing ${missing.join(', ')} permission(s) on "${SKIP_CLIENT_SETTING_ENTITY_NAME}".`,
        };
    }

    return { CanView: true, CanSave: true, DisabledReason: null };
}

/**
 * Hydrates the Settings page form state from raw `skip_client.Setting` rows, with the parser the server uses,
 * so the page always shows what Skip does. Keys and level values match in any letter case.
 *
 * An unrecognized `dataSharingLevel` fails closed to `'schema'` and emits a warning so loading
 * and saving another field can never accidentally write full sharing.
 */
export function ParseSettingsFormState(rows: readonly SkipSettingRowRecord[]): ParsedSettingsFormResult {
    const parsed = ParseSkipClientSettingRows(rows);
    return { State: parsed.Settings, Warnings: parsed.Warnings };
}

/**
 * Normalizes dependent Skip Local toggles when turning Skip Local off or lowering data sharing:
 * disabling Skip Local or lowering data sharing below full sharing automatically turns off
 * `AllowRunAdHocQuery` and `AllowExecuteCode`.
 */
export function NormalizeSkipLocalDependencies(state: SkipAdminSettingsFormState): SkipAdminSettingsFormState {
    return ApplySkipLocalToolDependencies(state);
}

/** Validates form values before saving to `skip_client.Setting`, with the rules the server applies on save. */
export function ValidateSettingsFormState(state: SkipAdminSettingsFormState): SettingsValidationResult {
    const errors: string[] = [];

    const values = ToSkipClientSettingValues(state);
    for (const definition of SKIP_CLIENT_SETTING_DEFINITIONS) {
        const error = ValidateSkipClientSettingRow(definition.Key, values[definition.Key]);
        if (error) errors.push(error);
    }

    if (!state.EnableSkipLocal && (state.AllowRunAdHocQuery || state.AllowExecuteCode)) {
        errors.push('Run Ad-hoc Query and Execute Code cannot be enabled while Skip Local is off.');
    }

    if (!DoesDataSharingAllowRows(state.DataSharingLevel) && (state.AllowRunAdHocQuery || state.AllowExecuteCode)) {
        errors.push('Run Ad-hoc Query and Execute Code require data-sharing level "Schema + profiles + sample rows".');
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

    const currentValues = ToSkipClientSettingValues(ParseSettingsFormState(existingRows).State);
    const desiredValues = ToSkipClientSettingValues(nextState);
    const defaultValues = ToSkipClientSettingValues(DEFAULT_SKIP_CLIENT_SETTINGS);

    const toCreate: Array<{ Key: string; Value: string; Description: string }> = [];
    const toUpdate: Array<{ ID: string; Key: string; Value: string }> = [];
    const toDelete: string[] = [];

    for (const { Key: key, Description: description } of SKIP_CLIENT_SETTING_DEFINITIONS) {
        const desiredValue = desiredValues[key];
        // Untouched field: never rewrite (protects against rewriting unrecognized stored values).
        if (currentValues[key] === desiredValue) {
            continue;
        }
        const existing = FindSkipClientSettingRow(existingRows, key);
        if (desiredValue === defaultValues[key]) {
            if (existing) {
                toDelete.push(existing.ID);
            }
        } else if (existing) {
            toUpdate.push({ ID: existing.ID, Key: key, Value: desiredValue });
        } else {
            toCreate.push({ Key: key, Value: desiredValue, Description: description });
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
    if (DoesDataSharingAllowRows(state.DataSharingLevel)) {
        return null;
    }
    return state.EnableSkipLocal
        ? 'Skip Local is enabled, but because the data-sharing level is below "Schema + profiles + sample rows", row-reading sub-agents, Run Ad-hoc Query, and Execute Code are unavailable.'
        : 'Row-reading Skip Local sub-agents, Run Ad-hoc Query, and Execute Code require data-sharing level "Schema + profiles + sample rows".';
}

/**
 * Rebuilds the form after a reload, keeping the admin's unsaved edits: a setting whose form value differed from
 * what `previousRows` stored keeps the form value; every other setting takes its value from `nextRows`.
 * After a save, settings that saved now match the server and settings that failed or were not attempted keep
 * the admin's choice.
 */
export function ReconcileSettingsFormAfterReload(
    previousRows: readonly SkipSettingRowRecord[],
    desired: SkipAdminSettingsFormState,
    nextRows: readonly SkipSettingRowRecord[],
): SkipAdminSettingsFormState {
    const previousValues = ToSkipClientSettingValues(ParseSettingsFormState(previousRows).State);
    const desiredValues = ToSkipClientSettingValues(desired);
    const nextValues = ToSkipClientSettingValues(ParseSettingsFormState(nextRows).State);
    const mergedRows = SKIP_CLIENT_SETTING_DEFINITIONS.map(({ Key: key }): SkipSettingRowRecord => ({
        ID: '',
        Key: key,
        Value: desiredValues[key] !== previousValues[key] ? desiredValues[key] : nextValues[key],
    }));
    return ParseSettingsFormState(mergedRows).State;
}
