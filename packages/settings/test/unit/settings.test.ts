import { describe, expect, it } from 'vitest';
import {
    ApplySkipLocalToolDependencies,
    DEFAULT_SKIP_CLIENT_SETTINGS,
    FAIL_CLOSED_SKIP_CLIENT_SETTINGS,
    FindSkipClientSettingRow,
    ParseSkipClientSettingRows,
    SKIP_CLIENT_SETTING_DEFINITIONS,
    SKIP_CLIENT_SETTING_KEYS,
    SkipDataSharingLevel,
    ToSkipClientSettingValues,
    ValidateSkipClientSettingRow,
} from '../../src/index.js';

describe('definitions', () => {
    it('has exactly one definition per key, and each default is a value the validator accepts', () => {
        const keys = Object.values(SKIP_CLIENT_SETTING_KEYS);
        expect(SKIP_CLIENT_SETTING_DEFINITIONS.map((d) => d.Key).sort()).toEqual([...keys].sort());

        const defaults = ToSkipClientSettingValues(DEFAULT_SKIP_CLIENT_SETTINGS);
        for (const definition of SKIP_CLIENT_SETTING_DEFINITIONS) {
            expect(String(definition.Default)).toBe(defaults[definition.Key]);
            expect(ValidateSkipClientSettingRow(definition.Key, defaults[definition.Key])).toBeNull();
        }
    });

    it('keeps Skip Local and both tools off by default and when failing closed', () => {
        for (const settings of [DEFAULT_SKIP_CLIENT_SETTINGS, FAIL_CLOSED_SKIP_CLIENT_SETTINGS]) {
            expect(settings.EnableSkipLocal).toBe(false);
            expect(settings.AllowRunAdHocQuery).toBe(false);
            expect(settings.AllowExecuteCode).toBe(false);
        }
        expect(DEFAULT_SKIP_CLIENT_SETTINGS.SkipLocalMaxRows).toBe(100);
        expect(FAIL_CLOSED_SKIP_CLIENT_SETTINGS.DataSharingLevel).toBe(SkipDataSharingLevel.Schema);
    });
});

describe('ParseSkipClientSettingRows', () => {
    it('returns the defaults for no rows and for rows with a null value', () => {
        expect(ParseSkipClientSettingRows([])).toEqual({ Settings: DEFAULT_SKIP_CLIENT_SETTINGS, Warnings: [] });
        expect(ParseSkipClientSettingRows([{ Key: 'enableSkipLocal', Value: null }]).Settings).toEqual(DEFAULT_SKIP_CLIENT_SETTINGS);
    });

    it('matches keys and level values in any letter case and ignores unknown keys', () => {
        const parsed = ParseSkipClientSettingRows([
            { Key: 'DATASHARINGLEVEL', Value: ' Schema-And-Profiles ' },
            { Key: 'EnableSkipLocal', Value: 'TRUE' },
            { Key: 'somethingElse', Value: 'x' },
        ]);
        expect(parsed.Settings.DataSharingLevel).toBe(SkipDataSharingLevel.SchemaAndProfiles);
        expect(parsed.Settings.EnableSkipLocal).toBe(true);
        expect(parsed.Warnings).toEqual([]);
    });

    it('fails closed to schema on an unreadable level, and warns about every unreadable value', () => {
        const parsed = ParseSkipClientSettingRows([
            { Key: 'dataSharingLevel', Value: 'everything' },
            { Key: 'includeAgentNotes', Value: 'maybe' },
            { Key: 'skipLocalMaxRows', Value: '12.5' },
        ]);
        expect(parsed.Settings.DataSharingLevel).toBe(SkipDataSharingLevel.Schema);
        expect(parsed.Settings.IncludeAgentNotes).toBe(true);
        expect(parsed.Settings.SkipLocalMaxRows).toBe(100);
        expect(parsed.Warnings).toHaveLength(3);
    });

    it('brings whole numbers outside the bounds to the nearest bound', () => {
        const parsed = ParseSkipClientSettingRows([
            { Key: 'skipLocalMaxRows', Value: '100000' },
            { Key: 'skipLocalColumnMaxLength', Value: '-3' },
        ]);
        expect(parsed.Settings.SkipLocalMaxRows).toBe(500);
        expect(parsed.Settings.SkipLocalColumnMaxLength).toBe(50);
    });

    it('prefers the exactly-written key when two rows differ only by case, and warns', () => {
        const rows = [
            { ID: 'a', Key: 'EnableSkipLocal', Value: 'false' },
            { ID: 'b', Key: 'enableSkipLocal', Value: 'true' },
        ];
        expect(FindSkipClientSettingRow(rows, SKIP_CLIENT_SETTING_KEYS.EnableSkipLocal)?.ID).toBe('b');
        const parsed = ParseSkipClientSettingRows(rows);
        expect(parsed.Settings.EnableSkipLocal).toBe(true);
        expect(parsed.Warnings).toHaveLength(1);
    });

    it('leaves the stored tool switches as they are; ApplySkipLocalToolDependencies gives what is in effect', () => {
        const stored = ParseSkipClientSettingRows([
            { Key: 'enableSkipLocal', Value: 'true' },
            { Key: 'allowRunAdHocQuery', Value: 'true' },
            { Key: 'allowExecuteCode', Value: 'true' },
            { Key: 'dataSharingLevel', Value: 'schema-and-profiles' },
        ]).Settings;
        expect(stored.AllowRunAdHocQuery).toBe(true);

        const belowFullSharing = ApplySkipLocalToolDependencies(stored);
        expect(belowFullSharing.AllowRunAdHocQuery).toBe(false);
        expect(belowFullSharing.AllowExecuteCode).toBe(false);

        const skipLocalOff = ApplySkipLocalToolDependencies({ ...stored, DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows, EnableSkipLocal: false });
        expect(skipLocalOff.AllowRunAdHocQuery).toBe(false);

        const allOn = { ...stored, DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows };
        expect(ApplySkipLocalToolDependencies(allOn)).toBe(allOn);
    });
});

describe('ValidateSkipClientSettingRow', () => {
    it('accepts the exact stored forms and a null value', () => {
        expect(ValidateSkipClientSettingRow('dataSharingLevel', 'schema')).toBeNull();
        expect(ValidateSkipClientSettingRow('enableSkipLocal', 'true')).toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', '500')).toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', null)).toBeNull();
    });

    it('rejects unknown keys and keys in another letter case', () => {
        expect(ValidateSkipClientSettingRow('skipLocalMaxRow', '5')).toContain('not a Skip Client setting');
        expect(ValidateSkipClientSettingRow('EnableSkipLocal', 'true')).toContain('exactly as "enableSkipLocal"');
        expect(ValidateSkipClientSettingRow(null, 'true')).not.toBeNull();
    });

    it('rejects values the Settings page would not write', () => {
        expect(ValidateSkipClientSettingRow('dataSharingLevel', 'Schema')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('enableSkipLocal', 'yes')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', '501')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', '0')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalColumnMaxLength', '49')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', 'NaN')).not.toBeNull();
        expect(ValidateSkipClientSettingRow('skipLocalMaxRows', '')).not.toBeNull();
    });
});
