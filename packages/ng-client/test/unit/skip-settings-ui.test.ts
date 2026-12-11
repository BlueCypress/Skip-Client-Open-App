import { describe, it, expect } from 'vitest';
import {
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    GetSkipLocalDataSharingNotice,
    NormalizeSkipLocalDependencies,
    ParseSettingsFormState,
    ValidateSettingsFormState,
    type SkipSettingRowRecord,
} from '../../src/public-api.js';
import { DEFAULT_SKIP_CLIENT_SETTINGS, FindSkipClientSettingDefinition, SKIP_CLIENT_SETTING_KEYS } from '@askskip/settings';

describe('Skip Admin Settings page domain logic (#69, #67)', () => {
    it('fails closed to schema with a warning on unrecognized stored dataSharingLevel and never rewrites untouched fields', () => {
        const rows: SkipSettingRowRecord[] = [
            { ID: 'row-1', Key: 'dataSharingLevel', Value: 'schema-only' },
        ];
        const parsed = ParseSettingsFormState(rows);
        expect(parsed.State.DataSharingLevel).toBe('schema');
        expect(parsed.Warnings).toHaveLength(1);
        expect(parsed.Warnings[0]).toContain('schema-only');

        // Loading and saving with no edits writes NOTHING
        const noOpDiff = ComputeSettingsDiff(rows, parsed.State);
        expect(noOpDiff).toEqual({ ToCreate: [], ToUpdate: [], ToDelete: [] });

        // Changing only IncludeAgentNotes must NOT touch the dataSharingLevel row
        const notesOnlyDiff = ComputeSettingsDiff(rows, { ...parsed.State, IncludeAgentNotes: false });
        expect(notesOnlyDiff.ToUpdate).toEqual([]);
        expect(notesOnlyDiff.ToDelete).toEqual([]);
        expect(notesOnlyDiff.ToCreate).toEqual([
            {
                Key: SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes,
                Value: 'false',
                Description: FindSkipClientSettingDefinition(SKIP_CLIENT_SETTING_KEYS.IncludeAgentNotes)?.Description,
            },
        ]);
    });

    it('reads a stored level in any letter case, as the server does, and writes nothing for it', () => {
        const rows: SkipSettingRowRecord[] = [
            { ID: 'row-1', Key: 'dataSharingLevel', Value: 'Schema-And-Profiles' },
        ];
        const parsed = ParseSettingsFormState(rows);
        expect(parsed.State.DataSharingLevel).toBe('schema-and-profiles');
        expect(parsed.Warnings).toEqual([]);
        expect(ComputeSettingsDiff(rows, parsed.State)).toEqual({ ToCreate: [], ToUpdate: [], ToDelete: [] });
    });

    it('warns about stored booleans and numbers it cannot read and shows their defaults', () => {
        const parsed = ParseSettingsFormState([
            { ID: 'row-1', Key: 'enableSkipLocal', Value: 'maybe' },
            { ID: 'row-2', Key: 'skipLocalMaxRows', Value: 'lots' },
            { ID: 'row-3', Key: 'skipLocalColumnMaxLength', Value: '9999' },
        ]);
        expect(parsed.State.EnableSkipLocal).toBe(false);
        expect(parsed.State.SkipLocalMaxRows).toBe(DEFAULT_SKIP_CLIENT_SETTINGS.SkipLocalMaxRows);
        expect(parsed.State.SkipLocalColumnMaxLength).toBe(250);
        expect(parsed.Warnings).toHaveLength(2);
        expect(parsed.Warnings[0]).toContain('enableSkipLocal');
        expect(parsed.Warnings[1]).toContain('skipLocalMaxRows');
    });

    it('deletes rows when saving a setting back to its default value', () => {
        const rows: SkipSettingRowRecord[] = [
            { ID: 'row-1', Key: 'dataSharingLevel', Value: 'schema' },
            { ID: 'row-2', Key: 'includeAgentNotes', Value: 'false' },
        ];
        const diff = ComputeSettingsDiff(rows, DEFAULT_SKIP_CLIENT_SETTINGS);
        expect(diff.ToCreate).toEqual([]);
        expect(diff.ToUpdate).toEqual([]);
        expect(diff.ToDelete.sort()).toEqual(['row-1', 'row-2']);
    });

    it('rejects tools on while Skip Local is off, rejects tools below full sharing, and rejects NaN on save', () => {
        const toolsWhileOff = ValidateSettingsFormState({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: true,
        });
        expect(toolsWhileOff.Valid).toBe(false);

        const toolsAtSchema = ValidateSettingsFormState({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            DataSharingLevel: 'schema-and-profiles',
            EnableSkipLocal: true,
            AllowExecuteCode: true,
        });
        expect(toolsAtSchema.Valid).toBe(false);

        expect(() =>
            ComputeSettingsDiff([], { ...DEFAULT_SKIP_CLIENT_SETTINGS, SkipLocalMaxRows: Number.NaN }),
        ).toThrow(/skipLocalMaxRows must be a whole number/);

        // NormalizeSkipLocalDependencies turns both tools off when Skip Local is toggled off
        const normalized = NormalizeSkipLocalDependencies({
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: false,
            AllowRunAdHocQuery: true,
            AllowExecuteCode: true,
        });
        expect(normalized.AllowRunAdHocQuery).toBe(false);
        expect(normalized.AllowExecuteCode).toBe(false);
    });

    it('checks Read, Create, Update, and Delete permissions for Settings page capabilities', () => {
        const noDelete = CheckSettingsPageCapabilities({ CanRead: true, CanCreate: true, CanUpdate: true, CanDelete: false });
        expect(noDelete.CanView).toBe(true);
        expect(noDelete.CanSave).toBe(false);
        expect(noDelete.DisabledReason).toContain('Delete');

        const full = CheckSettingsPageCapabilities({ CanRead: true, CanCreate: true, CanUpdate: true, CanDelete: true });
        expect(full.CanView).toBe(true);
        expect(full.CanSave).toBe(true);
        expect(full.DisabledReason).toBeNull();
    });

    it('returns Skip Local data-sharing notice below full sharing and null at full sharing', () => {
        expect(GetSkipLocalDataSharingNotice({ DataSharingLevel: 'schema-profiles-and-sample-rows', EnableSkipLocal: true })).toBeNull();
        expect(GetSkipLocalDataSharingNotice({ DataSharingLevel: 'schema', EnableSkipLocal: true })).toContain('Execute Code');
    });
});
