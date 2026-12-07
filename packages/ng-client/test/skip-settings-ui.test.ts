import { describe, it, expect } from 'vitest';
import {
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    DATA_SHARING_LEVEL_OPTIONS,
    DEFAULT_SKIP_ADMIN_SETTINGS_STATE,
    GetSkipLocalDataSharingNotice,
    ParseSettingsFormState,
    ValidateSettingsFormState,
} from '../src/admin/index.js';

describe('Skip Admin Settings page domain logic (#69, #67)', () => {
    it('defines all three data-sharing level options with accuracy notices on lower levels', () => {
        expect(DATA_SHARING_LEVEL_OPTIONS.map(o => o.Value)).toEqual([
            'schema',
            'schema-and-profiles',
            'schema-profiles-and-sample-rows',
        ]);
        expect(DATA_SHARING_LEVEL_OPTIONS[0].AccuracyNotice).toContain('less accurate');
        expect(DATA_SHARING_LEVEL_OPTIONS[0].AllowsRowReadingLocalSubAgents).toBe(false);
        expect(DATA_SHARING_LEVEL_OPTIONS[1].AccuracyNotice).toContain('less accurate');
        expect(DATA_SHARING_LEVEL_OPTIONS[1].AllowsRowReadingLocalSubAgents).toBe(false);
        expect(DATA_SHARING_LEVEL_OPTIONS[2].AccuracyNotice).toBeNull();
        expect(DATA_SHARING_LEVEL_OPTIONS[2].AllowsRowReadingLocalSubAgents).toBe(true);
    });

    it('hydrates defaults safely (Skip Local, Run Ad-hoc Query, Execute Code all off; Canon & Notes on)', () => {
        expect(ParseSettingsFormState([])).toEqual(DEFAULT_SKIP_ADMIN_SETTINGS_STATE);

        expect(ParseSettingsFormState([
            { ID: '1', Key: 'dataSharingLevel', Value: 'schema' },
            { ID: '2', Key: 'includeCanon', Value: 'false' },
            { ID: '3', Key: 'enableSkipLocal', Value: 'true' },
            { ID: '4', Key: 'skipLocalMaxRows', Value: '200' },
            { ID: '5', Key: 'skipLocalColumnMaxLength', Value: '100' },
        ])).toEqual({
            DataSharingLevel: 'schema',
            IncludeCanon: false,
            IncludeAgentNotes: true,
            EnableSkipLocal: true,
            AllowRunAdHocQuery: false,
            AllowExecuteCode: false,
            SkipLocalMaxRows: 200,
            SkipLocalColumnMaxLength: 100,
        });
    });

    it('validates bounds for MaxRows (1-500) and ColumnMaxLength (50-250)', () => {
        expect(ValidateSettingsFormState(DEFAULT_SKIP_ADMIN_SETTINGS_STATE)).toEqual({
            Valid: true,
            Errors: [],
        });

        const invalid = ValidateSettingsFormState({
            ...DEFAULT_SKIP_ADMIN_SETTINGS_STATE,
            SkipLocalMaxRows: 501,
            SkipLocalColumnMaxLength: 25,
        });
        expect(invalid.Valid).toBe(false);
        expect(invalid.Errors).toHaveLength(2);
    });

    it('computes minimal create/update diffs against skip_client.Setting rows', () => {
        const existing = [
            { ID: 'row-1', Key: 'dataSharingLevel', Value: 'schema-profiles-and-sample-rows' },
            { ID: 'row-2', Key: 'includeCanon', Value: 'true' },
        ];

        const diff = ComputeSettingsDiff(existing, {
            ...DEFAULT_SKIP_ADMIN_SETTINGS_STATE,
            DataSharingLevel: 'schema-and-profiles',
            EnableSkipLocal: true,
            SkipLocalMaxRows: 250,
        });

        expect(diff).toEqual({
            ToCreate: [
                { Key: 'enableSkipLocal', Value: 'true' },
                { Key: 'skipLocalMaxRows', Value: '250' },
            ],
            ToUpdate: [
                { ID: 'row-1', Key: 'dataSharingLevel', Value: 'schema-and-profiles' },
            ],
        });
    });

    it('surfaces Skip Local data-sharing impact notice below the top level', () => {
        expect(
            GetSkipLocalDataSharingNotice({
                DataSharingLevel: 'schema-profiles-and-sample-rows',
                EnableSkipLocal: true,
            }),
        ).toBeNull();

        const notice = GetSkipLocalDataSharingNotice({
            DataSharingLevel: 'schema',
            EnableSkipLocal: true,
        });
        expect(notice).toContain('Skip: Data Answerer');
        expect(notice).toContain('Skip: Analyst');
    });

    it('checks view and save capabilities on Skip Client: Settings', () => {
        expect(CheckSettingsPageCapabilities(null)).toMatchObject({ CanView: false, CanSave: false });
        expect(CheckSettingsPageCapabilities({ CanRead: true, CanCreate: false, CanUpdate: true })).toMatchObject({
            CanView: true,
            CanSave: false,
        });
        expect(CheckSettingsPageCapabilities({ CanRead: true, CanCreate: true, CanUpdate: true })).toEqual({
            CanView: true,
            CanSave: true,
            DisabledReason: null,
        });
    });
});
