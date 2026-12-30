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
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            IncludeAgentNotes: true,
            AllowUploadedFileReads: true,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
            SkipLocalMaxRows: 100,
            SkipLocalColumnMaxLength: 250,
        });

        // Reduced data-sharing modes are temporarily disabled: DataSharingLevel resolves to full sharing
        const resolvedFull = ParseSkipClientSettings([
            { Key: 'dataSharingLevel', Value: 'schema-and-profiles' },
            { Key: 'enableSkipLocal', Value: 'true' },
            { Key: 'allowRunAdHocQuery', Value: 'true' },
            { Key: 'allowExecuteCode', Value: 'true' },
        ]);
        expect(resolvedFull.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaProfilesAndSampleRows);
        expect(resolvedFull.EnableSkipLocal).toBe(true);
        expect(resolvedFull.AllowRunAdHocQuery).toBe(true);
        expect(resolvedFull.AllowExecuteCode).toBe(true);

        // Out-of-range numeric settings are clamped to hard bounds (L4)
        expect(ParseSkipClientSettings([
            { Key: 'skipLocalMaxRows', Value: '9999' },
            { Key: 'skipLocalColumnMaxLength', Value: '10' },
        ])).toEqual({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            SkipLocalMaxRows: 500,
            SkipLocalColumnMaxLength: 50,
        });

        // Unknown values still warn and disable Skip Local, while DataSharingLevel resolves to full sharing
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
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
        });

        logSpy.mockRestore();
    });

    it('caches reads across requests and refreshes immediately after invalidation', async () => {
        let includeNotes = 'false';
        const loader = vi.fn(async (entityName: string, user: UserInfo) => {
            expect(entityName).toBe(SKIP_CLIENT_SETTING_ENTITY_NAME);
            expect(user).toBe(FAKE_SYSTEM_USER);
            return [{ Key: 'includeAgentNotes', Value: includeNotes }];
        });

        const first = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(first.IncludeAgentNotes).toBe(false);
        expect(first.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaProfilesAndSampleRows);
        expect(loader).toHaveBeenCalledTimes(1);

        // Cached hit
        includeNotes = 'true';
        const second = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(second.IncludeAgentNotes).toBe(false);
        expect(loader).toHaveBeenCalledTimes(1);

        // Invalidated -> picks up new value without restart
        InvalidateSkipClientSettingsCache();
        const third = await LoadSkipClientSettings(FAKE_SYSTEM_USER, { RunViewFn: loader, CacheTtlMs: 60_000 });
        expect(third.IncludeAgentNotes).toBe(true);
        expect(loader).toHaveBeenCalledTimes(2);
    });

    it('returns defaults ONLY when the entity is not installed in metadata yet', async () => {
        const result = await LoadSkipClientSettings(undefined, {
            IsEntityInstalledFn: () => false,
        });
        expect(result).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);
    });

    it('fails closed on Skip Local tools when installed and systemUser is missing or read throws, while DataSharingLevel stays full', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const expectedFailClosed = {
            ...FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        };

        const noUser = await LoadSkipClientSettings(undefined, {
            IsEntityInstalledFn: () => true,
        });
        expect(noUser).toEqual(expectedFailClosed);

        const failingLoader = vi.fn(async () => {
            throw new Error('Permission denied on skip_client.Setting');
        });
        const onError = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            IsEntityInstalledFn: () => true,
            RunViewFn: failingLoader,
            CacheTtlMs: 0,
        });
        expect(onError).toEqual(expectedFailClosed);

        errSpy.mockRestore();
    });

    it('keeps the last known good value on transient read error after a successful read', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const okLoader = vi.fn(async () => [{ Key: 'includeAgentNotes', Value: 'false' }]);
        const initial = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            RunViewFn: okLoader,
            CacheTtlMs: 0,
        });
        expect(initial.IncludeAgentNotes).toBe(false);
        expect(initial.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaProfilesAndSampleRows);

        const failingLoader = vi.fn(async () => {
            throw new Error('Transient DB timeout');
        });
        const afterTransientFailure = await LoadSkipClientSettings(FAKE_SYSTEM_USER, {
            RunViewFn: failingLoader,
            CacheTtlMs: 0,
        });
        expect(afterTransientFailure.IncludeAgentNotes).toBe(false);

        void LogError;
        errSpy.mockRestore();
    });
});
