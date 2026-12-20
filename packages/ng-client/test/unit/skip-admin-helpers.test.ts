/**
 * @fileoverview Tests for the shared Skip Admin save/reload helpers in `skip-admin.helpers.ts`:
 * - `ApplyEntityDiff`: writes creates, then updates, then deletes; stops at the first failure and reports
 *   every row's outcome (applied / failed / not-attempted)
 * - `FormatEntityDiffFailure`: says exactly what was saved and what was not
 * - `ReconcilePendingEdits`: keeps unsaved edits across a reload
 * - `ParseSectionKey` / `SectionTabsCache`: section tab keys and stable `<mj-tab-nav>` tab arrays
 */
import { describe, it, expect, vi } from 'vitest';
import {
    ApplyEntityDiff,
    FormatEntityDiffFailure,
    ParseSectionKey,
    ReconcilePendingEdits,
    SectionTabsCache,
    type EntityDiffWriters,
    type LoadableEntity,
} from '../../src/public-api.js';

interface FakeRuleEntity {
    Name: string;
    IsIncluded: boolean;
    NewRecord: () => void;
    Load: (id: string) => Promise<boolean>;
    Save: () => Promise<boolean>;
    Delete: () => Promise<boolean>;
    LatestResult: { CompleteMessage: string } | null;
}

interface RuleCreate {
    readonly Name: string;
    readonly IsIncluded: boolean;
}
interface RuleUpdate {
    readonly ID: string;
    readonly Name: string;
    readonly IsIncluded: boolean;
}

/** Records every write; `failOn` makes Save/Delete fail for that row name or ID. */
function createWriters(failOn: string | null, log: string[]) {
    const createEntity = vi.fn(async () => {
        const entity: FakeRuleEntity = {
            Name: '',
            IsIncluded: false,
            NewRecord: vi.fn(),
            Load: vi.fn(async (id: string) => {
                entity.Name = id;
                return true;
            }),
            Save: vi.fn(async () => {
                if (entity.Name === failOn) {
                    entity.LatestResult = { CompleteMessage: `${entity.Name} rejected by server` };
                    return false;
                }
                log.push(`save:${entity.Name}`);
                return true;
            }),
            Delete: vi.fn(async () => {
                if (entity.Name === failOn) throw new Error(`${entity.Name} could not be deleted`);
                log.push(`delete:${entity.Name}`);
                return true;
            }),
            LatestResult: null,
        };
        // The helper only calls the LoadableEntity members the fake provides.
        return entity as FakeRuleEntity & LoadableEntity;
    });

    const writers: EntityDiffWriters<FakeRuleEntity & LoadableEntity, RuleCreate, RuleUpdate> = {
        CreateEntity: createEntity,
        SetCreateFields: (entity, item) => {
            entity.Name = item.Name;
            entity.IsIncluded = item.IsIncluded;
        },
        GetUpdateID: (item) => item.ID,
        SetUpdateFields: (entity, item) => {
            entity.IsIncluded = item.IsIncluded;
        },
        DescribeCreate: (item) => item.Name,
        DescribeUpdate: (item) => item.Name,
        DescribeDelete: (id) => id,
    };
    return writers;
}

describe('ApplyEntityDiff', () => {
    const diff = {
        ToCreate: [
            { Name: 'Developer', IsIncluded: true },
            { Name: 'UI', IsIncluded: true },
        ],
        ToUpdate: [{ ID: 'row-exec', Name: 'row-exec', IsIncluded: false }],
        ToDelete: ['row-old'],
    };

    it('writes creates, then updates, then deletes and reports each row as applied', async () => {
        const log: string[] = [];
        const result = await ApplyEntityDiff(diff, createWriters(null, log));

        expect(result.Success).toBe(true);
        expect(result.ErrorMessage).toBeNull();
        expect(log).toEqual(['save:Developer', 'save:UI', 'save:row-exec', 'delete:row-old']);
        expect(result.Outcomes.map((o) => `${o.Operation}:${o.Label}:${o.Status}`)).toEqual([
            'create:Developer:applied',
            'create:UI:applied',
            'update:row-exec:applied',
            'delete:row-old:applied',
        ]);
    });

    it('stops at the first failure, keeps the server message, and marks the rest not-attempted', async () => {
        const log: string[] = [];
        const result = await ApplyEntityDiff(diff, createWriters('UI', log));

        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toBe('UI rejected by server');
        // Nothing after the failed create ran — in particular the delete never happened.
        expect(log).toEqual(['save:Developer']);
        expect(result.Outcomes.map((o) => o.Status)).toEqual(['applied', 'failed', 'not-attempted', 'not-attempted']);
        expect(FormatEntityDiffFailure(result)).toBe(
            'Saved Developer; failed on UI: UI rejected by server. Not saved: row-exec, row-old.',
        );
    });

    it('turns a thrown error into a failed row and says nothing was saved when the first row fails', async () => {
        const log: string[] = [];
        const result = await ApplyEntityDiff(
            { ToCreate: [], ToUpdate: [], ToDelete: ['row-old', 'row-older'] },
            createWriters('row-old', log),
        );

        expect(result.Success).toBe(false);
        expect(result.Outcomes[0]).toMatchObject({ Status: 'failed', ErrorMessage: 'row-old could not be deleted' });
        expect(FormatEntityDiffFailure(result)).toBe(
            'Failed on row-old: row-old could not be deleted. Not saved: row-older. Nothing was saved.',
        );
    });
});

describe('ReconcilePendingEdits', () => {
    interface Item {
        readonly Key: string;
        readonly State: 'inherit' | 'include' | 'exclude';
    }
    const accessors = { Key: (i: Item) => i.Key, ServerState: (i: Item) => i.State };

    it('keeps edits that differed from the previous server state; everything else takes the fresh state', () => {
        const previous: Item[] = [
            { Key: 'saved', State: 'inherit' },
            { Key: 'failed', State: 'inherit' },
            { Key: 'untouched', State: 'inherit' },
        ];
        const desired = new Map<string, Item['State']>([
            ['saved', 'exclude'],
            ['failed', 'include'],
            ['untouched', 'inherit'],
        ]);
        // After a partly failed save: "saved" was written, "failed" was not, someone else changed "untouched".
        const next: Item[] = [
            { Key: 'saved', State: 'exclude' },
            { Key: 'failed', State: 'inherit' },
            { Key: 'untouched', State: 'include' },
        ];

        const reconciled = ReconcilePendingEdits(previous, desired, next, accessors);
        expect(Object.fromEntries(reconciled)).toEqual({ saved: 'exclude', failed: 'include', untouched: 'include' });
    });
});

describe('section tabs', () => {
    it('parses only the known section keys', () => {
        const sections = ['schemas', 'entities'] as const;
        expect(ParseSectionKey(sections, 'entities')).toBe('entities');
        expect(ParseSectionKey(sections, 'fields')).toBeNull();
    });

    it('returns the same tab array until the input changes', () => {
        const build = vi.fn((count: number) => [{ key: 'a', label: 'A', badge: count }]);
        const cache = new SectionTabsCache(build);
        const first = cache.Get(1);
        expect(cache.Get(1)).toBe(first);
        expect(build).toHaveBeenCalledTimes(1);
        const second = cache.Get(2);
        expect(second).not.toBe(first);
        expect(second[0]?.badge).toBe(2);
    });
});
