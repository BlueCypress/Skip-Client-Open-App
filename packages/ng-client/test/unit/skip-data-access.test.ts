import { describe, it, expect } from 'vitest';
import type { SkipCatalogItemResolution, SkipCatalogOverrideState } from '@askskip/core-entities';
import {
    BuildDataAccessSectionTabs,
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    ReconcileDesiredOverridesAfterReload,
} from '../../src/public-api.js';

function item(key: string, overrides: Partial<SkipCatalogItemResolution> = {}): SkipCatalogItemResolution {
    return {
        TargetKey: key,
        Name: key,
        SchemaName: null,
        EffectiveIncluded: true,
        InheritedIncluded: true,
        Source: 'default',
        OverrideState: 'inherit',
        OverrideRowID: null,
        ...overrides,
    };
}

describe('Skip Admin Data Access page domain logic (#24)', () => {
    it('creates, updates and deletes rows to match the chosen states', () => {
        const resolutions = [
            item('hr'),
            item('__mj', { EffectiveIncluded: false, InheritedIncluded: false, Source: 'config' }),
            item('dbo', { EffectiveIncluded: false, Source: 'schema-row', OverrideState: 'exclude', OverrideRowID: 'row-dbo' }),
            item('crm', { EffectiveIncluded: false, Source: 'schema-row', OverrideState: 'exclude', OverrideRowID: 'row-crm' }),
            item('untouched'),
        ];
        const desired = new Map<string, SkipCatalogOverrideState>([
            ['hr', 'exclude'],
            ['__mj', 'include'],
            ['dbo', 'inherit'],
            ['crm', 'include'],
        ]);

        expect(ComputeCatalogOverrideDiff(resolutions, desired)).toEqual({
            ToCreate: [
                { TargetKey: 'hr', IsIncluded: false },
                { TargetKey: '__mj', IsIncluded: true },
            ],
            ToUpdate: [{ ID: 'row-crm', TargetKey: 'crm', IsIncluded: true }],
            ToDelete: ['row-dbo'],
        });
    });

    it('stores an explicit choice even when it matches what the item inherits today', () => {
        // The admin excludes schema hr and, in the same save, keeps one of its entities included. The entity
        // inherits "included" until the schema row lands, so skipping its row would leave it excluded.
        const entity = item('entity-1', { SchemaName: 'hr' });
        const diff = ComputeCatalogOverrideDiff([entity], new Map<string, SkipCatalogOverrideState>([['entity-1', 'include']]));
        expect(diff.ToCreate).toEqual([{ TargetKey: 'entity-1', IsIncluded: true }]);
    });

    it('writes nothing for an unchanged state, or for inherit with no row', () => {
        const resolutions = [item('a', { OverrideState: 'exclude', OverrideRowID: 'row-a' }), item('b')];
        const desired = new Map<string, SkipCatalogOverrideState>([['a', 'exclude'], ['b', 'inherit']]);
        expect(ComputeCatalogOverrideDiff(resolutions, desired)).toEqual({ ToCreate: [], ToUpdate: [], ToDelete: [] });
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

    it('reconciles desired overrides after reload by preserving unsaved edits and adopting fresh server state for untouched items', () => {
        const previous = [
            item('e-edited', { OverrideState: 'inherit' }),
            item('e-untouched', { OverrideState: 'inherit' }),
            item('e-removed', { OverrideState: 'exclude', OverrideRowID: 'row-rem' }),
        ];
        const previousDesired = new Map<string, SkipCatalogOverrideState>([
            ['e-edited', 'exclude'],   // unsaved pending edit
            ['e-untouched', 'inherit'], // untouched
            ['e-removed', 'include'],  // removed from server snapshot
        ]);
        const next = [
            item('e-edited', { OverrideState: 'inherit' }),
            item('e-untouched', { OverrideState: 'exclude', OverrideRowID: 'row-u' }), // changed server-side
            item('e-new', { OverrideState: 'inherit' }),
        ];

        const reconciled = ReconcileDesiredOverridesAfterReload(previous, previousDesired, next);
        expect(reconciled.get('e-edited')).toBe('exclude');
        expect(reconciled.get('e-untouched')).toBe('exclude');
        expect(reconciled.get('e-new')).toBe('inherit');
        expect(reconciled.has('e-removed')).toBe(false);
    });
});

describe('Skip Admin Data Access section tabs', () => {
    it('shows schema and entity counts and adds the Fields tab once an entity is picked', () => {
        const before = BuildDataAccessSectionTabs({ SchemaCount: 4, EntityCount: 510, SelectedEntityName: null, ActiveSection: 'schemas' });
        expect(before).toEqual([
            { key: 'schemas', label: 'Schemas', badge: 4 },
            { key: 'entities', label: 'Entities', badge: 510 },
        ]);

        const picked = BuildDataAccessSectionTabs({ SchemaCount: 4, EntityCount: 510, SelectedEntityName: 'Members', ActiveSection: 'fields' });
        expect(picked.map((tab) => tab.key)).toEqual(['schemas', 'entities', 'fields']);
        expect(picked[2]?.label).toBe('Fields: Members');
    });

    it('keeps the Fields tab while it is active even if the picked entity is gone after a reload', () => {
        const tabs = BuildDataAccessSectionTabs({ SchemaCount: 0, EntityCount: 0, SelectedEntityName: null, ActiveSection: 'fields' });
        expect(tabs[2]).toEqual({ key: 'fields', label: 'Fields' });
    });
});
