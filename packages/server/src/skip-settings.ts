/**
 * Typed org-wide Skip Client settings stored in `skip_client.Setting` (#69).
 *
 * Read as the Skip service account (non-admin users have no permissions on `skip_client` tables)
 * with a short TTL cache so admin updates take effect on the next Skip request without
 * restarting MJAPI.
 *
 * Security / fail-closed semantics:
 * - Only when the `Skip Client: Settings` entity is not yet installed in MJ metadata do
 *   missing rows resolve to `DEFAULT_SKIP_CLIENT_SETTINGS` (full sharing, preserving
 *   backwards compatibility for clients that have not migrated yet).
 * - On any runtime read error (DB failure, permission denial, `!Result.Success`, or
 *   missing Skip service account once installed), `LoadSkipClientSettings` logs the error and
 *   returns the last known good value or fails closed to `schema` — never failing open
 *   to full sharing.
 * - An unrecognized `dataSharingLevel` value in the table is logged and fails closed to
 *   `schema`.
 */
import { LogError, Metadata, RunView, type UserInfo } from '@memberjunction/core';
import { RunAsInternalSkipConfigRead } from './internal-skip-read-context.js';
import { SkipDataSharingLevel } from '@askskip/types';
import {
    ApplySkipLocalToolDependencies,
    DEFAULT_SKIP_CLIENT_SETTINGS,
    FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
    ParseSkipClientSettingRows,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    type ResolvedSkipClientSettings,
    type SkipClientSettingRow,
} from '@askskip/settings';

// The definitions (keys, defaults, bounds) live in `@askskip/settings`, shared with the Skip Admin Settings page.
export {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
    SKIP_CLIENT_SETTING_DEFINITIONS,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    SKIP_CLIENT_SETTING_KEYS,
    SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS,
    SKIP_LOCAL_MAX_ROWS_BOUNDS,
    type ResolvedSkipClientSettings,
    type SkipClientSettingDefinition,
    type SkipClientSettingType,
} from '@askskip/settings';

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
 * Reads `skip_client.Setting` rows into the settings in effect.
 *
 * Reduced data-sharing modes are temporarily disabled until reduced-sharing quality parity and
 * full client-side enforcement are ready, so `DataSharingLevel` always resolves to
 * `SkipDataSharingLevel.SchemaProfilesAndSampleRows`. Rows that can't be read as written are logged.
 */
export function ParseSkipClientSettings(rows: readonly SkipClientSettingRow[]): ResolvedSkipClientSettings {
    const parsed = ParseSkipClientSettingRows(rows);
    for (const warning of parsed.Warnings) {
        LogError(`[SkipSettings] ${SKIP_CLIENT_SETTING_ENTITY_NAME}: ${warning}`);
    }
    return ApplySkipLocalToolDependencies({
        ...parsed.Settings,
        DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
    });
}

const EFFECTIVE_FAIL_CLOSED_SETTINGS: ResolvedSkipClientSettings = {
    ...FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
    DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
};

export interface LoadSkipClientSettingsOptions {
    /** Override cache TTL in ms (set `0` to bypass cache). */
    CacheTtlMs?: number;
    /** Optional custom loader for testing. */
    RunViewFn?: (entityName: string, user: UserInfo) => Promise<SkipClientSettingRow[]>;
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
 * Loads org-wide Skip Client settings from `skip_client.Setting`, reading as `serviceUser` (the Skip
 * service account from `FindSkipServiceUser()`, never the requesting user).
 *
 * Returns `DEFAULT_SKIP_CLIENT_SETTINGS` only when the entity is not yet installed in MJ
 * metadata. Once installed, any read error or missing service account is logged and returns the
 * last known good value or fails closed to `schema`.
 */
export async function LoadSkipClientSettings(
    serviceUser: UserInfo | undefined,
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

    if (!serviceUser) {
        LogError(
            `[SkipSettings] Cannot read ${SKIP_CLIENT_SETTING_ENTITY_NAME}: the Skip service account is unavailable; ` +
            `using ${lastKnownGoodSettings ? 'last known good settings' : 'fail-closed settings'}.`,
        );
        return lastKnownGoodSettings ?? EFFECTIVE_FAIL_CLOSED_SETTINGS;
    }

    try {
        const rows = options.RunViewFn
            ? await options.RunViewFn(SKIP_CLIENT_SETTING_ENTITY_NAME, serviceUser)
            : await defaultRunViewLoader(serviceUser);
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
            `using ${lastKnownGoodSettings ? 'last known good settings' : 'fail-closed settings'}.`,
        );
        return lastKnownGoodSettings ?? EFFECTIVE_FAIL_CLOSED_SETTINGS;
    }
}

async function defaultRunViewLoader(serviceUser: UserInfo): Promise<SkipClientSettingRow[]> {
    const rv = new RunView();
    const result = await RunAsInternalSkipConfigRead(() =>
        rv.RunView<SkipClientSettingRow>({
            EntityName: SKIP_CLIENT_SETTING_ENTITY_NAME,
            Fields: ['Key', 'Value'],
            ResultType: 'simple',
        }, serviceUser),
    );
    if (!result.Success) {
        throw new Error(result.ErrorMessage || `RunView for ${SKIP_CLIENT_SETTING_ENTITY_NAME} returned Success=false`);
    }
    return result.Results ?? [];
}
