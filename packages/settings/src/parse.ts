import { SkipDataSharingLevel } from '@askskip/types';
import {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    SKIP_CLIENT_SETTING_KEYS,
    SKIP_DATA_SHARING_LEVELS,
    SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS,
    SKIP_LOCAL_MAX_ROWS_BOUNDS,
    type ResolvedSkipClientSettings,
    type SkipClientSettingBounds,
    type SkipClientSettingKey,
} from './definitions.js';

/** The two columns of a `skip_client.Setting` row that carry a setting. */
export interface SkipClientSettingRow {
    readonly Key?: string | null;
    readonly Value?: string | null;
}

export interface ParsedSkipClientSettings {
    /** The stored values, with the default wherever a row is missing or unreadable. */
    readonly Settings: ResolvedSkipClientSettings;
    /** One sentence per stored row that can't be read as written, worded for an administrator. */
    readonly Warnings: readonly string[];
}

/**
 * Finds the row that holds a setting. Keys match in any letter case, because SQL Server's unique constraint on
 * `Key` treats `DataSharingLevel` and `dataSharingLevel` as the same key. PostgreSQL's does not, so two rows can
 * differ only by case there: the row written exactly as the key wins, otherwise the first one.
 */
export function FindSkipClientSettingRow<T extends SkipClientSettingRow>(rows: readonly T[], key: SkipClientSettingKey): T | undefined {
    const matches = findRowsForKey(rows, key);
    return matches.find((row) => row.Key?.trim() === key) ?? matches[0];
}

/** Reads `skip_client.Setting` rows into typed settings. Unknown keys are ignored. */
export function ParseSkipClientSettingRows(rows: readonly SkipClientSettingRow[]): ParsedSkipClientSettings {
    const warnings: string[] = [];
    const read = (key: SkipClientSettingKey): string | undefined => readStoredValue(rows, key, warnings);

    const settings: ResolvedSkipClientSettings = {
        DataSharingLevel: parseDataSharingLevel(read(SKIP_CLIENT_SETTING_KEYS.DataSharingLevel), warnings),
        IncludeAgentNotes: parseBoolean(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes, read(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes), DEFAULT_SKIP_CLIENT_SETTINGS.IncludeAgentNotes, warnings),
        AllowUploadedFileReads: parseBoolean(SKIP_CLIENT_SETTING_KEYS.AllowUploadedFileReads, read(SKIP_CLIENT_SETTING_KEYS.AllowUploadedFileReads), DEFAULT_SKIP_CLIENT_SETTINGS.AllowUploadedFileReads, warnings),
        EnableSkipLocal: parseBoolean(SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal, read(SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal), DEFAULT_SKIP_CLIENT_SETTINGS.EnableSkipLocal, warnings),
        AllowRunAdHocQuery: parseBoolean(SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery, read(SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery), DEFAULT_SKIP_CLIENT_SETTINGS.AllowRunAdHocQuery, warnings),
        AllowExecuteCode: parseBoolean(SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode, read(SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode), DEFAULT_SKIP_CLIENT_SETTINGS.AllowExecuteCode, warnings),
        SkipLocalMaxRows: parseBoundedInteger(SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows, read(SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows), SKIP_LOCAL_MAX_ROWS_BOUNDS, warnings),
        SkipLocalColumnMaxLength: parseBoundedInteger(SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength, read(SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength), SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS, warnings),
    };

    return { Settings: settings, Warnings: warnings };
}

/** The value each setting is stored as, by key: the form `ValidateSkipClientSettingRow` accepts. */
export function ToSkipClientSettingValues(settings: ResolvedSkipClientSettings): Readonly<Record<SkipClientSettingKey, string>> {
    return {
        [SKIP_CLIENT_SETTING_KEYS.DataSharingLevel]: settings.DataSharingLevel,
        [SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes]: String(settings.IncludeAgentNotes),
        [SKIP_CLIENT_SETTING_KEYS.AllowUploadedFileReads]: String(settings.AllowUploadedFileReads),
        [SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal]: String(settings.EnableSkipLocal),
        [SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery]: String(settings.AllowRunAdHocQuery),
        [SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode]: String(settings.AllowExecuteCode),
        [SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows]: String(settings.SkipLocalMaxRows),
        [SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength]: String(settings.SkipLocalColumnMaxLength),
    };
}

function findRowsForKey<T extends SkipClientSettingRow>(rows: readonly T[], key: SkipClientSettingKey): T[] {
    const lower = key.toLowerCase();
    return rows.filter((row) => row.Key?.trim().toLowerCase() === lower);
}

/** A row with a null `Value` means the default, the same as no row. */
function readStoredValue(rows: readonly SkipClientSettingRow[], key: SkipClientSettingKey, warnings: string[]): string | undefined {
    if (findRowsForKey(rows, key).length > 1) {
        warnings.push(`Setting ${key} is stored in more than one row; Skip uses the row whose key is written exactly "${key}", or the first one.`);
    }
    const value = FindSkipClientSettingRow(rows, key)?.Value;
    return typeof value === 'string' ? value.trim() : undefined;
}

/** An unreadable level fails closed to schema only, so a bad row can never widen what is shared. */
function parseDataSharingLevel(raw: string | undefined, warnings: string[]): SkipDataSharingLevel {
    if (!raw) return DEFAULT_SKIP_CLIENT_SETTINGS.DataSharingLevel;
    const lower = raw.toLowerCase();
    const match = SKIP_DATA_SHARING_LEVELS.find((level) => level === lower);
    if (match) return match;
    warnings.push(`Stored ${SKIP_CLIENT_SETTING_KEYS.DataSharingLevel} "${raw}" is not valid; Skip treats it as "Schema only".`);
    return SkipDataSharingLevel.Schema;
}

function parseBoolean(key: SkipClientSettingKey, raw: string | undefined, fallback: boolean, warnings: string[]): boolean {
    if (raw === undefined) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    warnings.push(`Stored ${key} "${raw}" is not valid; Skip uses the default (${fallback}).`);
    return fallback;
}

/** A whole number outside the bounds is brought to the nearest bound; anything else reads as the default. */
function parseBoundedInteger(key: SkipClientSettingKey, raw: string | undefined, bounds: SkipClientSettingBounds, warnings: string[]): number {
    if (raw === undefined) return bounds.Default;
    if (!/^-?\d+$/.test(raw)) {
        warnings.push(`Stored ${key} "${raw}" is not a whole number; Skip uses the default (${bounds.Default}).`);
        return bounds.Default;
    }
    return Math.min(bounds.Max, Math.max(bounds.Min, Number.parseInt(raw, 10)));
}
