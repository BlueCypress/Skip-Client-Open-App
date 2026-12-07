/**
 * Typed org-wide Skip Client settings stored in `skip_client.Setting` (#69).
 *
 * Read as the system user (non-admin users have no permissions on `skip_client` tables)
 * with a short TTL cache so admin updates take effect on the next Skip request without
 * restarting MJAPI.
 *
 * Security / fail-closed semantics:
 * - Only when the `Skip Client: Settings` entity is not yet installed in MJ metadata do
 *   missing rows resolve to `DEFAULT_SKIP_CLIENT_SETTINGS` (full sharing, preserving
 *   backwards compatibility for clients that have not migrated yet).
 * - On any runtime read error (DB failure, permission denial, `!Result.Success`, or
 *   missing system user once installed), `LoadSkipClientSettings` logs the error and
 *   returns the last known good value or fails closed to `schema` — never failing open
 *   to full sharing.
 * - An unrecognized `dataSharingLevel` value in the table is logged and fails closed to
 *   `schema`.
 */
import { LogError, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { SkipDataSharingLevel } from '@askskip/types';
import { FindSkipServiceUser } from './skip-service-user.js';

export type SkipClientSettingType = 'enum' | 'boolean' | 'number';

export interface SkipClientSettingDefinition<T = unknown> {
    readonly Key: string;
    readonly Type: SkipClientSettingType;
    readonly Default: T;
    readonly Description: string;
    readonly AllowedValues?: readonly string[];
    readonly Min?: number;
    readonly Max?: number;
}

export const SKIP_LOCAL_MAX_ROWS_BOUNDS = {
    Min: 1,
    Max: 500,
    Default: 100,
} as const;

export const SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS = {
    Min: 50,
    Max: 250,
    Default: 250,
} as const;

export const SKIP_CLIENT_SETTING_KEYS = {
    DataSharingLevel: 'dataSharingLevel',
    IncludeAgentNotes: 'includeAgentNotes',
    EnableSkipLocal: 'enableSkipLocal',
    AllowRunAdHocQuery: 'allowRunAdHocQuery',
    AllowExecuteCode: 'allowExecuteCode',
    SkipLocalMaxRows: 'skipLocalMaxRows',
    SkipLocalColumnMaxLength: 'skipLocalColumnMaxLength',
} as const;

export const SKIP_CLIENT_SETTING_DEFINITIONS: readonly SkipClientSettingDefinition[] = [
    {
        Key: SKIP_CLIENT_SETTING_KEYS.DataSharingLevel,
        Type: 'enum',
        Default: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        AllowedValues: [
            SkipDataSharingLevel.Schema,
            SkipDataSharingLevel.SchemaAndProfiles,
            SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        ],
        Description: 'Controls what client data may reach Skip AI: schema only, schema + profiles, or schema + profiles + sample rows.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
        Type: 'boolean',
        Default: true,
        Description: 'Whether to include organization agent notes in Skip requests.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal,
        Type: 'boolean',
        Default: false,
        Description: 'Opt-in master toggle for Skip Local sub-agents (off by default on every install and upgrade).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery,
        Type: 'boolean',
        Default: false,
        Description: 'Allows Skip Local sub-agents to run ad-hoc SQL queries (off by default; enabling Skip Local does not enable this).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode,
        Type: 'boolean',
        Default: false,
        Description: 'Allows Skip Local sub-agents to execute code (off by default; enabling Skip Local does not enable this).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows,
        Type: 'number',
        Default: SKIP_LOCAL_MAX_ROWS_BOUNDS.Default,
        Min: SKIP_LOCAL_MAX_ROWS_BOUNDS.Min,
        Max: SKIP_LOCAL_MAX_ROWS_BOUNDS.Max,
        Description: 'Maximum number of rows returned to Skip Local sub-agents (enforced in code, 1-500).',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength,
        Type: 'number',
        Default: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Default,
        Min: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Min,
        Max: SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Max,
        Description: 'Maximum character length per column value returned to Skip Local sub-agents (enforced in code, 50-250).',
    },
] as const;

export interface ResolvedSkipClientSettings {
    readonly DataSharingLevel: SkipDataSharingLevel;
    readonly IncludeAgentNotes: boolean;
    readonly EnableSkipLocal: boolean;
    readonly AllowRunAdHocQuery: boolean;
    readonly AllowExecuteCode: boolean;
    readonly SkipLocalMaxRows: number;
    readonly SkipLocalColumnMaxLength: number;
}

function defaultFor<T>(key: string): T {
    const def = SKIP_CLIENT_SETTING_DEFINITIONS.find(d => d.Key === key);
    if (!def) {
        throw new Error(`Unknown Skip Client setting key: ${key}`);
    }
    return def.Default as T;
}

export const DEFAULT_SKIP_CLIENT_SETTINGS: ResolvedSkipClientSettings = {
    DataSharingLevel: defaultFor<SkipDataSharingLevel>(SKIP_CLIENT_SETTING_KEYS.DataSharingLevel),
    IncludeAgentNotes: defaultFor<boolean>(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes),
    EnableSkipLocal: defaultFor<boolean>(SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal),
    AllowRunAdHocQuery: defaultFor<boolean>(SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery),
    AllowExecuteCode: defaultFor<boolean>(SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode),
    SkipLocalMaxRows: defaultFor<number>(SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows),
    SkipLocalColumnMaxLength: defaultFor<number>(SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength),
};

/** Fail-closed settings returned when the settings entity is installed but cannot be read. */
export const FAIL_CLOSED_SKIP_CLIENT_SETTINGS: ResolvedSkipClientSettings = {
    ...DEFAULT_SKIP_CLIENT_SETTINGS,
    DataSharingLevel: SkipDataSharingLevel.Schema,
    EnableSkipLocal: false,
    AllowRunAdHocQuery: false,
    AllowExecuteCode: false,
};

/** Entity name for `skip_client.Setting` in MJ metadata. */
export const SKIP_CLIENT_SETTING_ENTITY_NAME = 'Skip Client: Settings';

/** Short cache TTL (5s) so admin changes take effect on the next request without an MJAPI restart. */
const DEFAULT_CACHE_TTL_MS = 5_000;

interface CachedSettings {
    Value: ResolvedSkipClientSettings;
    ExpiresAt: number;
}

let cachedSettings: CachedSettings | null = null;
let lastKnownGoodSettings: ResolvedSkipClientSettings | null = null;

/** Clears the in-memory settings TTL cache so the next read queries `skip_client.Setting`. */
export function InvalidateSkipClientSettingsCache(): void {
    cachedSettings = null;
}

/** Resets both the TTL cache and last-known-good state (for unit tests). */
export function ResetSkipClientSettingsForTests(): void {
    cachedSettings = null;
    lastKnownGoodSettings = null;
}

/**
 * Resolves the Skip Service Account (`skip-service@skip.internal`, Skip Service role) for
 * reading admin-only `skip_client` tables. Never falls back to the requesting user (#64, #69).
 */
export function ResolveSkipSystemUser(_unusedFallback?: UserInfo): UserInfo | undefined {
    try {
        return FindSkipServiceUser();
    } catch {
        return undefined;
    }
}

/** Parses raw `(Key, Value)` rows from `skip_client.Setting` into typed settings with defaults. */
export function ParseSkipClientSettings(rows: readonly { Key?: string | null; Value?: string | null }[]): ResolvedSkipClientSettings {
    const byKey = new Map<string, string>();
    for (const row of rows) {
        if (row.Key && typeof row.Value === 'string') {
            byKey.set(row.Key.trim().toLowerCase(), row.Value.trim());
        }
    }

    const rawLevel = byKey.get(SKIP_CLIENT_SETTING_KEYS.DataSharingLevel.toLowerCase());
    const dataSharingLevel = parseDataSharingLevel(rawLevel);
    const includeAgentNotes = parseBoolean(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes.toLowerCase()),
        DEFAULT_SKIP_CLIENT_SETTINGS.IncludeAgentNotes,
    );
    const enableSkipLocal = parseBoolean(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal.toLowerCase()),
        DEFAULT_SKIP_CLIENT_SETTINGS.EnableSkipLocal,
    );
    // Turning Skip Local off also forces privileged tools off (#67 L3).
    const allowRunAdHocQuery = enableSkipLocal && parseBoolean(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery.toLowerCase()),
        DEFAULT_SKIP_CLIENT_SETTINGS.AllowRunAdHocQuery,
    );
    const allowExecuteCode = enableSkipLocal && parseBoolean(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode.toLowerCase()),
        DEFAULT_SKIP_CLIENT_SETTINGS.AllowExecuteCode,
    );
    const skipLocalMaxRows = parseBoundedInteger(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows.toLowerCase()),
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Min,
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Max,
        SKIP_LOCAL_MAX_ROWS_BOUNDS.Default,
    );
    const skipLocalColumnMaxLength = parseBoundedInteger(
        byKey.get(SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength.toLowerCase()),
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Min,
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Max,
        SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS.Default,
    );

    return {
        DataSharingLevel: dataSharingLevel,
        IncludeAgentNotes: includeAgentNotes,
        EnableSkipLocal: enableSkipLocal,
        AllowRunAdHocQuery: allowRunAdHocQuery,
        AllowExecuteCode: allowExecuteCode,
        SkipLocalMaxRows: skipLocalMaxRows,
        SkipLocalColumnMaxLength: skipLocalColumnMaxLength,
    };
}

function parseDataSharingLevel(raw: string | undefined): SkipDataSharingLevel {
    if (!raw) return DEFAULT_SKIP_CLIENT_SETTINGS.DataSharingLevel;
    const lower = raw.toLowerCase();
    if (lower === SkipDataSharingLevel.Schema) return SkipDataSharingLevel.Schema;
    if (lower === SkipDataSharingLevel.SchemaAndProfiles) return SkipDataSharingLevel.SchemaAndProfiles;
    if (lower === SkipDataSharingLevel.SchemaProfilesAndSampleRows) return SkipDataSharingLevel.SchemaProfilesAndSampleRows;
    LogError(
        `[SkipSettings] Unrecognized dataSharingLevel "${raw}" in ${SKIP_CLIENT_SETTING_ENTITY_NAME}; failing closed to "${SkipDataSharingLevel.Schema}".`,
    );
    return SkipDataSharingLevel.Schema;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    return fallback;
}

function parseBoundedInteger(raw: string | undefined, min: number, max: number, fallback: number): number {
    if (raw === undefined || !/^-?\d+$/.test(raw)) return fallback;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

export interface LoadSkipClientSettingsOptions {
    /** Override cache TTL in ms (set `0` to bypass cache). */
    CacheTtlMs?: number;
    /** Optional custom loader for testing. */
    RunViewFn?: (entityName: string, user: UserInfo) => Promise<Array<{ Key?: string | null; Value?: string | null }>>;
    /** Optional override for whether the `Skip Client: Settings` entity is installed in metadata (for testing). */
    IsEntityInstalledFn?: () => boolean;
}

function defaultIsEntityInstalled(): boolean {
    try {
        return Boolean(new Metadata().EntityByName(SKIP_CLIENT_SETTING_ENTITY_NAME));
    } catch {
        return false;
    }
}

/**
 * Loads org-wide Skip Client settings as `systemUser` from `skip_client.Setting`.
 *
 * Returns `DEFAULT_SKIP_CLIENT_SETTINGS` only when the entity is not yet installed in MJ
 * metadata. Once installed, any read error or missing system user is logged and returns the
 * last known good value or fails closed to `schema`.
 */
export async function LoadSkipClientSettings(
    systemUser: UserInfo | undefined,
    options: LoadSkipClientSettingsOptions = {},
): Promise<ResolvedSkipClientSettings> {
    const ttlMs = options.CacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    const now = Date.now();
    if (ttlMs > 0 && cachedSettings && cachedSettings.ExpiresAt > now) {
        return cachedSettings.Value;
    }

    const isInstalled = options.IsEntityInstalledFn
        ? options.IsEntityInstalledFn()
        : options.RunViewFn
            ? true
            : defaultIsEntityInstalled();

    if (!isInstalled) {
        return DEFAULT_SKIP_CLIENT_SETTINGS;
    }

    if (!systemUser) {
        LogError(
            `[SkipSettings] Cannot read ${SKIP_CLIENT_SETTING_ENTITY_NAME}: system user is unavailable; ` +
            `using ${lastKnownGoodSettings ? 'last known good settings' : `fail-closed level "${SkipDataSharingLevel.Schema}"`}.`,
        );
        return lastKnownGoodSettings ?? FAIL_CLOSED_SKIP_CLIENT_SETTINGS;
    }

    try {
        const rows = options.RunViewFn
            ? await options.RunViewFn(SKIP_CLIENT_SETTING_ENTITY_NAME, systemUser)
            : await defaultRunViewLoader(systemUser);
        const parsed = ParseSkipClientSettings(rows);
        lastKnownGoodSettings = parsed;
        if (ttlMs > 0) {
            cachedSettings = { Value: parsed, ExpiresAt: now + ttlMs };
        }
        return parsed;
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        LogError(
            `[SkipSettings] Failed to load ${SKIP_CLIENT_SETTING_ENTITY_NAME}: ${message}; ` +
            `using ${lastKnownGoodSettings ? 'last known good settings' : `fail-closed level "${SkipDataSharingLevel.Schema}"`}.`,
        );
        return lastKnownGoodSettings ?? FAIL_CLOSED_SKIP_CLIENT_SETTINGS;
    }
}

async function defaultRunViewLoader(systemUser: UserInfo): Promise<Array<{ Key?: string | null; Value?: string | null }>> {
    const rv = new RunView();
    const result = await rv.RunView<{ Key?: string | null; Value?: string | null }>({
        EntityName: SKIP_CLIENT_SETTING_ENTITY_NAME,
        Fields: ['Key', 'Value'],
        ResultType: 'simple',
    }, systemUser);
    if (!result.Success) {
        throw new Error(result.ErrorMessage || `RunView for ${SKIP_CLIENT_SETTING_ENTITY_NAME} returned Success=false`);
    }
    return result.Results ?? [];
}
