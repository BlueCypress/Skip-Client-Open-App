/**
 * Typed org-wide Skip Client settings stored in `skip_client.Setting` (#69).
 *
 * Read as the system user (non-admin users have no permissions on `skip_client` tables)
 * with a short TTL cache so admin updates take effect on the next Skip request without
 * restarting MJAPI.
 */
import { RunView, type UserInfo } from '@memberjunction/core';
import { SkipDataSharingLevel } from '@askskip/types';

export type SkipClientSettingType = 'enum' | 'boolean';

export interface SkipClientSettingDefinition<T = unknown> {
    readonly Key: string;
    readonly Type: SkipClientSettingType;
    readonly Default: T;
    readonly Description: string;
    readonly AllowedValues?: readonly string[];
}

export const SKIP_CLIENT_SETTING_KEYS = {
    DataSharingLevel: 'dataSharingLevel',
    IncludeCanon: 'includeCanon',
    IncludeAgentNotes: 'includeAgentNotes',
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
        Key: SKIP_CLIENT_SETTING_KEYS.IncludeCanon,
        Type: 'boolean',
        Default: true,
        Description: 'Whether to include MJ Canon context in Skip requests.',
    },
    {
        Key: SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
        Type: 'boolean',
        Default: true,
        Description: 'Whether to include organization agent notes in Skip requests.',
    },
] as const;

export interface ResolvedSkipClientSettings {
    readonly DataSharingLevel: SkipDataSharingLevel;
    readonly IncludeCanon: boolean;
    readonly IncludeAgentNotes: boolean;
}

export const DEFAULT_SKIP_CLIENT_SETTINGS: ResolvedSkipClientSettings = {
    DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
    IncludeCanon: true,
    IncludeAgentNotes: true,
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

/** Clears the in-memory settings cache so the next read queries `skip_client.Setting`. */
export function InvalidateSkipClientSettingsCache(): void {
    cachedSettings = null;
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
    const includeCanon = parseBoolean(byKey.get(SKIP_CLIENT_SETTING_KEYS.IncludeCanon.toLowerCase()), true);
    const includeAgentNotes = parseBoolean(byKey.get(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes.toLowerCase()), true);

    return {
        DataSharingLevel: dataSharingLevel,
        IncludeCanon: includeCanon,
        IncludeAgentNotes: includeAgentNotes,
    };
}

function parseDataSharingLevel(raw: string | undefined): SkipDataSharingLevel {
    if (!raw) return SkipDataSharingLevel.SchemaProfilesAndSampleRows;
    const lower = raw.toLowerCase();
    if (lower === SkipDataSharingLevel.Schema) return SkipDataSharingLevel.Schema;
    if (lower === SkipDataSharingLevel.SchemaAndProfiles) return SkipDataSharingLevel.SchemaAndProfiles;
    if (lower === SkipDataSharingLevel.SchemaProfilesAndSampleRows) return SkipDataSharingLevel.SchemaProfilesAndSampleRows;
    return SkipDataSharingLevel.SchemaProfilesAndSampleRows;
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
    if (raw === undefined) return fallback;
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes') return true;
    if (lower === 'false' || lower === '0' || lower === 'no') return false;
    return fallback;
}

export interface LoadSkipClientSettingsOptions {
    /** Override cache TTL in ms (set `0` to bypass cache). */
    CacheTtlMs?: number;
    /** Optional custom loader for testing. */
    RunViewFn?: (entityName: string, user: UserInfo) => Promise<Array<{ Key?: string | null; Value?: string | null }>>;
}

/**
 * Loads org-wide Skip Client settings as `systemUser` from `skip_client.Setting`.
 * Falls back gracefully to defaults if the entity is not yet installed or unreadable.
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

    if (!systemUser) {
        return DEFAULT_SKIP_CLIENT_SETTINGS;
    }

    try {
        const rows = options.RunViewFn
            ? await options.RunViewFn(SKIP_CLIENT_SETTING_ENTITY_NAME, systemUser)
            : await defaultRunViewLoader(systemUser);
        const parsed = ParseSkipClientSettings(rows);
        if (ttlMs > 0) {
            cachedSettings = { Value: parsed, ExpiresAt: now + ttlMs };
        }
        return parsed;
    } catch {
        // Table/entity may not be migrated yet on an existing client — return safe defaults.
        return DEFAULT_SKIP_CLIENT_SETTINGS;
    }
}

async function defaultRunViewLoader(systemUser: UserInfo): Promise<Array<{ Key?: string | null; Value?: string | null }>> {
    const rv = new RunView();
    const result = await rv.RunView<{ Key?: string | null; Value?: string | null }>({
        EntityName: SKIP_CLIENT_SETTING_ENTITY_NAME,
        Fields: ['Key', 'Value'],
        ResultType: 'simple',
    }, systemUser);
    return result.Success ? (result.Results ?? []) : [];
}
