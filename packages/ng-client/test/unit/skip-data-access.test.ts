import { describe, it, expect } from 'vitest';
import {
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    type CatalogItemResolution,
} from '../../src/public-api.js';

describe('Skip Admin Data Access page domain logic (#24)', () => {
    it('writes only overrides that differ from inherited inclusion and deletes rows on reset/inherit', () => {
        const resolutions: CatalogItemResolution[] = [
            { TargetKey: 'hr', EffectiveIncluded: true, InheritedIncluded: true, Source: 'default', OverrideState: 'inherit', OverrideRowID: null },
            { TargetKey: '__mj', EffectiveIncluded: false, InheritedIncluded: false, Source: 'config', OverrideState: 'inherit', OverrideRowID: null },
            { TargetKey: 'dbo', EffectiveIncluded: false, InheritedIncluded: true, Source: 'schema-row', OverrideState: 'exclude', OverrideRowID: 'row-dbo' },
        ];

        const desired = new Map<string, 'inherit' | 'include' | 'exclude'>([
            ['hr', 'exclude'],   // differs from inherited true -> create IsIncluded=false
            ['__mj', 'include'], // differs from inherited false -> create IsIncluded=true
            ['dbo', 'inherit'],  // reset existing row -> delete row-dbo
        ]);

        expect(ComputeCatalogOverrideDiff(resolutions, desired)).toEqual({
            ToCreate: [
                { TargetKey: 'hr', IsIncluded: false },
                { TargetKey: '__mj', IsIncluded: true },
            ],
            ToUpdate: [],
            ToDelete: ['row-dbo'],
        });
    });

    it('separates load-blocking Read checks from edit-blocking Create/Update/Delete checks', () => {
        const noRead = CheckDataAccessCapabilities({ CanRead: false, CanCreate: false, CanUpdate: false, CanDelete: false });
        expect(noRead.CanLoad).toBe(false);
        expect(noRead.CanEdit).toBe(false);

        const readOnly = CheckDataAccessCapabilities({ CanRead: true, CanCreate: true, CanUpdate: true, CanDelete: false });
        expect(readOnly.CanLoad).toBe(true);
        expect(readOnly.CanEdit).toBe(false);
        expect(readOnly.DisabledReason).toContain('Delete');
    });
});
