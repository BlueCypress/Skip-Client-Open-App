import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { UserInfo } from '@memberjunction/core';
import { SkipDataSharingLevel } from '@askskip/types';
import {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    InvalidateSkipClientSettingsCache,
    LoadSkipClientSettings,
    ParseSkipClientSettings,
    SKIP_CLIENT_SETTING_DEFINITIONS,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    SKIP_CLIENT_SETTING_KEYS,
} from '../../src/skip-settings.js';

const FAKE_SYSTEM_USER = { ID: 'sys-1', Email: 'system@mj.local' } as unknown as UserInfo;

describe('skip-settings (#69)', () => {
    beforeEach(() => {
        InvalidateSkipClientSettingsCache();
    });

    it('defines typed metadata for dataSharingLevel, includeCanon, and includeAgentNotes', () => {
        const keys = SKIP_CLIENT_SETTING_DEFINITIONS.map(d => d.Key);
        expect(keys).toEqual([
            SKIP_CLIENT_SETTING_KEYS.DataSharingLevel,
            SKIP_CLIENT_SETTING_KEYS.IncludeCanon,
            SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
        ]);
    });

    it('parses setting rows with safe defaults for missing or invalid values', () => {
        expect(ParseSkipClientSettings([])).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);

        expect(ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'schema' },
            { Key: 'includeCanon', Value: 'false' },
            { Key: 'includeAgentNotes', Value: '0' },
        ])).toEqual({
            DataSharingLevel: SkipDataSharingLevel.Schema,
            IncludeCanon: false,
            IncludeAgentNotes: false,
        });

        expect(ParseSkipClientSettings([
            { Key: 'DataSharingLevel', Value: 'schema-and-profiles' },
            { Key: 'IncludeCanon', Value: 'true' },
            { Key: 'IncludeAgentNotes', Value: 'yes' },
        ])).toEqual({
            DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles,
            IncludeCanon: true,
            IncludeAgentNotes: true,
        });

        // Unknown values fall back to safe defaults
        expect(ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'bogus' },
            { Key: 'includeCanon', Value: 'maybe' },
        ])).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);
    });

    it('caches reads across requests and refreshes immediately after invalidation', async () => {
        let currentLevel = 'schema';
        const loader = vi.fn(async (entityName: string, user: UserInfo) => {
            expect(entityName).toBe(SKIP_CLIENT_SETTING_ENTITY_NAME);
            expect(user).toBe(FAKE_SYSTEM_USER);
            return [{ Key: 'dataSharingLevel', Value: currentLevel }];
        });

        const first = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(first.DataSharingLevel).toBe(SkipDataSharingLevel.Schema);
        expect(loader).toHaveBeenCalledTimes(1);

        // Cached hit
        currentLevel = 'schema-and-profiles';
        const second = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(second.DataSharingLevel).toBe(SkipDataSharingLevel.Schema);
        expect(loader).toHaveBeenCalledTimes(1);

        // Invalidated -> picks up new value without restart
        InvalidateSkipClientSettingsCache();
        const third = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(third.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaAndProfiles);
        expect(loader).toHaveBeenCalledTimes(2);
    });

    it('falls back to defaults gracefully when system user is missing or the table is not migrated yet', async () => {
        expect(await LoadSkipClientSettings(undefined)).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);

        const failingLoader = vi.fn(async () => {
            throw new Error('Invalid object name skip_client.Setting');
        });
        expect(await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: failingLoader })).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);
    });
});
