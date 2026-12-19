import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LogError, type UserInfo } from '@memberjunction/core';
import { SkipDataSharingLevel } from '@askskip/types';
import {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
    InvalidateSkipClientSettingsCache,
    LoadSkipClientSettings,
    ParseSkipClientSettings,
    ResetSkipClientSettingsForTests,
    SKIP_CLIENT_SETTING_DEFINITIONS,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    SKIP_CLIENT_SETTING_KEYS,
} from '../../src/skip-settings.js';

const FAKE_SYSTEM_USER = { ID: 'sys-1', Email: 'system@mj.local' } as unknown as UserInfo;

describe('skip-settings (#69)', () => {
    beforeEach(() => {
        ResetSkipClientSettingsForTests();
        vi.restoreAllMocks();
    });

    it('defines typed metadata for core and Skip Local settings and derives defaults from definitions', () => {
        const keys = SKIP_CLIENT_SETTING_DEFINITIONS.map(d => d.Key);
        expect(keys).toEqual([
            SKIP_CLIENT_SETTING_KEYS.DataSharingLevel,
            SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
            SKIP_CLIENT_SETTING_KEYS.AllowUploadedFileReads,
            SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal,
            SKIP_CLIENT_SETTING_KEYS.AllowRunAdHocQuery,
            SKIP_CLIENT_SETTING_KEYS.AllowExecuteCode,
            SKIP_CLIENT_SETTING_KEYS.SkipLocalMaxRows,
            SKIP_CLIENT_SETTING_KEYS.SkipLocalColumnMaxLength,
        ]);

        const levelDef = SKIP_CLIENT_SETTING_DEFINITIONS.find(d => d.Key === SKIP_CLIENT_SETTING_KEYS.DataSharingLevel);
        const notesDef = SKIP_CLIENT_SETTING_DEFINITIONS.find(d => d.Key === SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes);
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.DataSharingLevel).toBe(levelDef?.Default);
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.IncludeAgentNotes).toBe(notesDef?.Default);
    });

    it('parses valid setting rows and fails closed to schema on unrecognized dataSharingLevel', () => {
        const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        expect(ParseSkipClientSettings([])).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);

        expect(ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'schema-profiles-and-sample-rows' },
            { Key: 'includeAgentNotes', Value: '0' },
            { Key: 'allowUploadedFileReads', Value: 'false' },
            { Key: 'enableSkipLocal', Value: 'true' },
            { Key: 'allowRunAdHocQuery', Value: '1' },
            { Key: 'allowExecuteCode', Value: 'yes' },
            { Key: 'skipLocalMaxRows', Value: '125' },
            { Key: 'skipLocalColumnMaxLength', Value: '120' },
        ])).toEqual({
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            IncludeAgentNotes: false,
            AllowUploadedFileReads: false,
            EnableSkipLocal: true,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
            SkipLocalMaxRows: 125,
            SkipLocalColumnMaxLength: 120,
        });

        expect(ParseSkipClientSettings([
            { Key: 'DataSharingLevel', Value: 'schema-and-profiles' },
            { Key: 'IncludeAgentNotes', Value: 'yes' },
        ])).toEqual({
            DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles,
            IncludeAgentNotes: true,
            AllowUploadedFileReads: true,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
            SkipLocalMaxRows: 100,
            SkipLocalColumnMaxLength: 250,
        });

        // Below full sharing, both tools are off in the loaded settings whatever their rows say (#67 L3)
        const belowFullSharing = ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'schema-and-profiles' },
            { Key: 'enableSkipLocal', Value: 'true' },
            { Key: 'allowRunAdHocQuery', Value: 'true' },
            { Key: 'allowExecuteCode', Value: 'true' },
        ]);
        expect(belowFullSharing.EnableSkipLocal).toBe(true);
        expect(belowFullSharing.AllowRunAdHocQuery).toBe(false);
        expect(belowFullSharing.AllowExecuteCode).toBe(false);

        // Out-of-range numeric settings are clamped to hard bounds (L4)
        expect(ParseSkipClientSettings([
            { Key: 'skipLocalMaxRows', Value: '9999' },
            { Key: 'skipLocalColumnMaxLength', Value: '10' },
        ])).toEqual({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            SkipLocalMaxRows: 500,
            SkipLocalColumnMaxLength: 50,
        });

        // Unknown dataSharingLevel must fail closed to 'schema' (never full sharing)
        expect(ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'bogus' },
            { Key: 'includeAgentNotes', Value: 'maybe' },
            { Key: 'enableSkipLocal', Value: 'sometimes' },
            { Key: 'allowRunAdHocQuery', Value: 'true' },
            { Key: 'allowExecuteCode', Value: 'true' },
            { Key: 'skipLocalMaxRows', Value: 'abc' },
            { Key: 'skipLocalColumnMaxLength', Value: '12.5' },
        ])).toEqual({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            DataSharingLevel: SkipDataSharingLevel.Schema,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        });

        logSpy.mockRestore();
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

    it('returns defaults ONLY when the entity is not installed in metadata yet', async () => {
        const result = await LoadSkipClientSettings(undefined, {
            IsEntityInstalledFn: () => false,
        });
        expect(result).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);
    });

    it('fails closed to schema when installed and systemUser is missing or read throws with no prior value', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const noUser = await LoadSkipClientSettings(undefined, {
            IsEntityInstalledFn: () => true,
        });
        expect(noUser).toEqual(FAIL_CLOSED_SKIP_CLIENT_SETTINGS);

        const failingLoader = vi.fn(async () => {
            throw new Error('Permission denied on skip_client.Setting');
        });
        const onError = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            IsEntityInstalledFn: () => true,
            RunViewFn: failingLoader,
            CacheTtlMs: 0,
        });
        expect(onError).toEqual(FAIL_CLOSED_SKIP_CLIENT_SETTINGS);

        errSpy.mockRestore();
    });

    it('keeps the last known good value on transient read error after a successful read', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const okLoader = vi.fn(async () => [{ Key: 'dataSharingLevel', Value: 'schema-and-profiles' }]);
        const initial = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            RunViewFn: okLoader,
            CacheTtlMs: 0,
        });
        expect(initial.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaAndProfiles);

        const failingLoader = vi.fn(async () => {
            throw new Error('Transient DB timeout');
        });
        const afterTransientFailure = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            RunViewFn: failingLoader,
            CacheTtlMs: 0,
        });
        expect(afterTransientFailure.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaAndProfiles);

        void LogError;
        errSpy.mockRestore();
    });
});
