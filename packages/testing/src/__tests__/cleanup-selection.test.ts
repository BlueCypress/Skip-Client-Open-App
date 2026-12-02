import { describe, expect, it, vi } from 'vitest';
import type { CatalogQueryRecord, QueryExecutor } from '../mjapi-query-runner.js';
import { SelectQueriesForCleanup, SkipRunCleanupOracle } from '../oracles/skip-run-cleanup.js';

const STARTED_AT = new Date('2026-12-02T15:00:00.000Z');

const sampleCatalog: CatalogQueryRecord[] = [
    {
        ID: 'Q-DELETE-ME',
        Name: 'Active Members By Type',
        CategoryID: 'C1',
        CategoryPath: 'Skip/Membership',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T15:01:00.000Z',
        CreatedBy: 'Skip Service',
    },
    {
        ID: 'Q-GOLDEN',
        Name: 'Active Members By Type',
        CategoryID: 'C2',
        CategoryPath: 'Golden-Queries/Membership Analytics',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T15:01:00.000Z',
        CreatedBy: 'Skip Service',
    },
    {
        ID: 'Q-EXPOSED',
        Name: 'Active Members By Type',
        CategoryID: 'C3',
        CategoryPath: 'Curated/Finance/KPIs',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T15:01:00.000Z',
        CreatedBy: 'Skip Service',
    },
    {
        ID: 'Q-OLD',
        Name: 'Active Members By Type',
        CategoryID: 'C1',
        CategoryPath: 'Skip/Membership',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T14:59:59.000Z',
        CreatedBy: 'Skip Service',
    },
    {
        ID: 'Q-HUMAN',
        Name: 'Active Members By Type',
        CategoryID: 'C1',
        CategoryPath: 'Skip/Membership',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T15:02:00.000Z',
        CreatedBy: 'jordan@bluecypress.io',
    },
    {
        ID: 'Q-OTHER-NAME',
        Name: 'Unrelated Query',
        CategoryID: 'C1',
        CategoryPath: 'Skip/Membership',
        SQL: 'SELECT 1',
        Status: 'Approved',
        CreatedAt: '2026-12-02T15:02:00.000Z',
        CreatedBy: 'Skip Service',
    },
];

describe('skip-run-cleanup', () => {
    it('selects only queries matching spec name, Skip Service user, CreatedAt >= StartedAt, and outside curated categories', () => {
        const selected = SelectQueriesForCleanup({
            CatalogQueries: sampleCatalog,
            SpecQueryNames: ['Active Members By Type'],
            SkipServiceUsers: ['Skip Service'],
            RunStartedAt: STARTED_AT,
            CuratedCategories: ['Curated/Finance'],
        });

        expect(selected.map(q => q.ID)).toEqual(['Q-DELETE-ME']);
    });

    it('never selects anything if SpecQueryNames or SkipServiceUsers is empty', () => {
        expect(
            SelectQueriesForCleanup({
                CatalogQueries: sampleCatalog,
                SpecQueryNames: [],
                SkipServiceUsers: ['Skip Service'],
                RunStartedAt: STARTED_AT,
            })
        ).toEqual([]);

        expect(
            SelectQueriesForCleanup({
                CatalogQueries: sampleCatalog,
                SpecQueryNames: ['Active Members By Type'],
                SkipServiceUsers: [],
                RunStartedAt: STARTED_AT,
            })
        ).toEqual([]);
    });

    it('deletes matching queries, logs every deleted ID, and passes', async () => {
        const deleted: string[] = [];
        const logs: string[] = [];
        const fakeExecutor: QueryExecutor = {
            RunSQL: vi.fn(),
            LoadCatalogQueries: vi.fn().mockResolvedValue(sampleCatalog),
            DeleteQuery: vi.fn().mockImplementation(async (id: string) => {
                deleted.push(id);
                return true;
            }),
        };

        const oracle = new SkipRunCleanupOracle(() => fakeExecutor, msg => logs.push(msg));
        const res = await oracle.evaluate(
            {
                targetEntity: { ID: 'RUN-1', StartedAt: STARTED_AT.toISOString() },
                actualOutput: {
                    payload: {
                        name: 'MembersChart',
                        dataRequirements: { queries: [{ name: 'Active Members By Type', categoryPath: 'Skip/Membership' }] },
                    },
                },
            },
            { config: { exposedQueryCategories: ['Curated/Finance'] } }
        );

        expect(res.passed).toBe(true);
        expect(deleted).toEqual(['Q-DELETE-ME']);
        expect(res.details?.deletedIds).toEqual(['Q-DELETE-ME']);
        expect(logs.some(l => l.includes('Q-DELETE-ME'))).toBe(true);
    });
});
