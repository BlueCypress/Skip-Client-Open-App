import { SkipDataSharingLevel } from '@askskip/types';

// Re-exported so the Skip Admin pages need only this package for the level's values and type.
export { SkipDataSharingLevel };

/** Entity name for `skip_client.Setting` in MJ metadata. */
export const SKIP_CLIENT_SETTING_ENTITY_NAME = 'Skip Client: Settings';

export const SKIP_CLIENT_SETTING_KEYS = {
    DataSharingLevel: 'dataSharingLevel',
    IncludeAgentNotes: 'includeAgentNotes',
    AllowUploadedFileReads: 'allowUploadedFileReads',
    EnableSkipLocal: 'enableSkipLocal',
    AllowRunAdHocQuery: 'allowRunAdHocQuery',
    AllowExecuteCode: 'allowExecuteCode',
    SkipLocalMaxRows: 'skipLocalMaxRows',
    SkipLocalColumnMaxLength: 'skipLocalColumnMaxLength',
} as const;

export type SkipClientSettingKey = (typeof SKIP_CLIENT_SETTING_KEYS)[keyof typeof SKIP_CLIENT_SETTING_KEYS];

export interface SkipClientSettingBounds {
    readonly Min: number;
    readonly Max: number;
    readonly Default: number;
}

export const SKIP_LOCAL_MAX_ROWS_BOUNDS: SkipClientSettingBounds = { Min: 1, Max: 500, Default: 100 };

export const SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS: SkipClientSettingBounds = { Min: 50, Max: 250, Default: 250 };

export const SKIP_DATA_SHARING_LEVELS: readonly SkipDataSharingLevel[] = [
    SkipDataSharingLevel.Schema,
    SkipDataSharingLevel.SchemaAndProfiles,
    SkipDataSharingLevel.SchemaProfilesAndSampleRows,
];

export interface ResolvedSkipClientSettings {
    readonly DataSharingLevel: SkipDataSharingLevel;
    readonly IncludeAgentNotes: boolean;
    readonly AllowUploadedFileReads: boolean;
    readonly EnableSkipLocal: boolean;
    readonly AllowRunAdHocQuery: boolean;
    readonly AllowExecuteCode: boolean;
    readonly SkipLocalMaxRows: number;
    readonly SkipLocalColumnMaxLength: number;
}

/** What a missing row means. Skip Local and its two tools are off until an administrator turns them on. */
export const DEFAULT_SKIP_CLIENT_SETTINGS: ResolvedSkipClientSettings = {
    DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
    IncludeAgentNotes: true,
    AllowUploadedFileReads: true,
    EnableSkipLocal: false,
    AllowRunAdHocQuery: false,
    AllowExecuteCode: false,
    SkipLocalMaxRows: SKIP_LOCAL_MAX_ROWS_BOUNDS.Default,
    SkipLocalColumnMaxLength: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Default,
};

/** What the server uses when the settings table is installed but can't be read. */
export const FAIL_CLOSED_SKIP_CLIENT_SETTINGS: ResolvedSkipClientSettings = {
    ...DEFAULT_SKIP_CLIENT_SETTINGS,
    DataSharingLevel: SkipDataSharingLevel.Schema,
    AllowUploadedFileReads: false,
    EnableSkipLocal: false,
    AllowRunAdHocQuery: false,
    AllowExecuteCode: false,
};

interface SkipClientSettingDefinitionBase {
    readonly Key: SkipClientSettingKey;
    /** Written to the row's `Description` column when the Settings page creates the row. */
    readonly Description: string;
}

export interface SkipClientEnumSettingDefinition extends SkipClientSettingDefinitionBase {
    readonly Type: 'enum';
    readonly Default: string;
    readonly AllowedValues: readonly string[];
}

export interface SkipClientBooleanSettingDefinition extends SkipClientSettingDefinitionBase {
    readonly Type: 'boolean';
    readonly Default: boolean;
}

export interface SkipClientNumberSettingDefinition extends SkipClientSettingDefinitionBase {
    readonly Type: 'number';
    readonly Default: number;
    readonly Min: number;
    readonly Max: number;
}

export type SkipClientSettingDefinition =
    | SkipClientEnumSettingDefinition
    | SkipClientBooleanSettingDefinition
    | SkipClientNumberSettingDefinition;

export type SkipClientSettingType = SkipClientSettingDefinition['Type'];

export const SKIP_CLIENT_SETTING_DEFINITIONS: readonly SkipClientSettingDefinition[] = [
    {
        Key: SKIP_CLIENT_SETTING_KEYS.DataSharingLevel,
        Type: 'enum',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.DataSharingLevel,
        AllowedValues: SKIP_DATA_SHARING_LEVELS,
        Description: 'Controls what client data may reach Skip AI: schema, schema-and-profiles, or schema-profiles-and-sample-rows.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
        Type: 'boolean',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.IncludeAgentNotes,
        Description: 'Whether to include organization agent notes in Skip requests.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.AllowUploadedFileReads,
        Type: 'boolean',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.AllowUploadedFileReads,
        Description: 'Whether AI models may read the contents of files users attach to Skip conversations.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal,
        Type: 'boolean',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.EnableSkipLocal,
        Description: 'Master opt-in switch for Skip Local sub-agents (off by default on every install and upgrade).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery,
        Type: 'boolean',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.AllowRunAdHocQuery,
        Description: 'Allow Skip Local to run ad-hoc SQL queries (requires Skip Local on and full data sharing).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode,
        Type: 'boolean',
        Default: DEFAULT_SKIP_CLIENT_SETTINGS.AllowExecuteCode,
        Description: 'Allow Skip Local to execute code against query results (requires Skip Local on and full data sharing).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows,
        Type: 'number',
        Default: SKIP_LOCAL_MAX_ROWS_BOUNDS.Default,
        Min: SKIP_LOCAL_MAX_ROWS_BOUNDS.Min,
        Max: SKIP_LOCAL_MAX_ROWS_BOUNDS.Max,
        Description: 'Maximum rows returned to Skip Local sub-agents (1-500).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength,
        Type: 'number',
        Default: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Default,
        Min: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Min,
        Max: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Max,
        Description: 'Maximum character length per column value returned to Skip Local sub-agents (50-250).',
    },
];

/** Finds a setting's definition. Keys match in any letter case (see `FindSkipClientSettingRow`). */
export function FindSkipClientSettingDefinition(key: string): SkipClientSettingDefinition | undefined {
    const lower = key.trim().toLowerCase();
    return SKIP_CLIENT_SETTING_DEFINITIONS.find((d) => d.Key.toLowerCase() === lower);
}

/** True when the data-sharing level lets real rows reach an LLM. */
export function DoesDataSharingAllowRows(level: SkipDataSharingLevel): boolean {
    return level === SkipDataSharingLevel.SchemaProfilesAndSampleRows;
}

/**
 * Applies the rule that ties the two Skip Local tools to the other settings: Run Ad-hoc Query and Execute Code
 * are on only while Skip Local is on and the data-sharing level allows rows. The stored tool rows are left
 * alone; this is what is in effect.
 */
export function ApplySkipLocalToolDependencies<T extends Pick<ResolvedSkipClientSettings, 'DataSharingLevel' | 'EnableSkipLocal' | 'AllowRunAdHocQuery' | 'AllowExecuteCode'>>(
    settings: T,
): T {
    if (settings.EnableSkipLocal && DoesDataSharingAllowRows(settings.DataSharingLevel)) return settings;
    if (!settings.AllowRunAdHocQuery && !settings.AllowExecuteCode) return settings;
    return { ...settings, AllowRunAdHocQuery: false, AllowExecuteCode: false };
}
