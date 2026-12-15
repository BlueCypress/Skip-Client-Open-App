import { describe, expect, it } from 'vitest';
import type { EntityInfo } from '@memberjunction/core';
import {
    FindJoinPathsForSkip,
    UNAVAILABLE_JOIN_ENDPOINT_MESSAGE,
} from '../../src/join-path-lookup.js';

function makeMockEntity(opts: {
    ID: string;
    Name: string;
    BaseTable?: string;
    Status?: string;
    RowCount?: number;
    Fields: Array<{ Name: string; IsPrimaryKey?: boolean; RelatedEntityID?: string; RelatedEntityFieldName?: string }>;
    Indexes?: Array<{ Status?: string; Fields: Array<{ EntityField: string; Sequence: number; Role?: string }> }>;
}): EntityInfo {
    return {
        ID: opts.ID,
        Name: opts.Name,
        SchemaName: 'dbo',
        BaseTable: opts.BaseTable ?? opts.Name,
        BaseView: `vw${opts.Name}`,
        Status: opts.Status ?? 'Active',
        RowCount: opts.RowCount ?? 10_000,
        Fields: opts.Fields,
        Indexes: opts.Indexes ?? [],
    } as unknown as EntityInfo;
}

describe('FindJoinPathsForSkip (Step 5B fail-closed bounded join path lookup)', () => {
    const members = makeMockEntity({
        ID: 'e-members',
        Name: 'Members',
        RowCount: 50_000,
        Fields: [{ Name: 'ID', IsPrimaryKey: true }],
        Indexes: [{ Fields: [{ EntityField: 'ID', Sequence: 1 }] }],
    });
    const invoices = makeMockEntity({
        ID: 'e-invoices',
        Name: 'Invoices',
        RowCount: 2_500_000,
        Fields: [
            { Name: 'ID', IsPrimaryKey: true },
            { Name: 'MemberID', RelatedEntityID: 'e-members', RelatedEntityFieldName: 'ID' },
            { Name: 'CampaignID', RelatedEntityID: 'e-campaigns', RelatedEntityFieldName: 'ID' },
        ],
        Indexes: [
            { Fields: [{ EntityField: 'ID', Sequence: 1 }] },
            // MemberID deliberately unindexed -> TableScan on reverse traversal
        ],
    });
    const memberCampaigns = makeMockEntity({
        ID: 'e-mc',
        Name: 'MemberCampaigns',
        RowCount: 80_000,
        Fields: [
            { Name: 'ID', IsPrimaryKey: true },
            { Name: 'MemberID', RelatedEntityID: 'e-members', RelatedEntityFieldName: 'ID' },
            { Name: 'CampaignID', RelatedEntityID: 'e-campaigns', RelatedEntityFieldName: 'ID' },
        ],
        Indexes: [
            { Fields: [{ EntityField: 'ID', Sequence: 1 }] },
            { Fields: [{ EntityField: 'MemberID', Sequence: 1 }] },
        ],
    });
    const campaigns = makeMockEntity({
        ID: 'e-campaigns',
        Name: 'Campaigns',
        RowCount: 500,
        Fields: [{ Name: 'ID', IsPrimaryKey: true }],
        Indexes: [{ Fields: [{ EntityField: 'ID', Sequence: 1 }] }],
    });
    const secretBridge = makeMockEntity({
        ID: 'e-secret',
        Name: 'SecretSalaryBridge',
        RowCount: 500,
        Fields: [
            { Name: 'ID', IsPrimaryKey: true },
            { Name: 'MemberID', RelatedEntityID: 'e-members', RelatedEntityFieldName: 'ID' },
            { Name: 'CampaignID', RelatedEntityID: 'e-campaigns', RelatedEntityFieldName: 'ID' },
        ],
        Indexes: [{ Fields: [{ EntityField: 'MemberID', Sequence: 1 }] }],
    });

    const allEntities = [members, invoices, memberCampaigns, campaigns, secretBridge];

    it('ranks the indexed low-fanout route ahead of a 2.5M TableScan chasm-trap route and never traverses excluded entities', () => {
        const allowed = new Set(['e-members', 'e-invoices', 'e-mc', 'e-campaigns']); // e-secret excluded!
        const res = FindJoinPathsForSkip(
            { fromEntity: 'Members', toEntity: 'Campaigns', maxDepth: 3, maxPaths: 3 },
            { entities: allEntities, allowedEntityIds: allowed },
        );

        expect(res.found).toBe(true);
        expect(res.paths).toHaveLength(2);
        // Secret bridge must NEVER appear even though it is smaller & indexed
        expect(res.paths.every((p) => !p.entities.includes('SecretSalaryBridge'))).toBe(true);
        // Indexed MemberCampaigns beats unindexed 2.5M Invoices
        expect(res.paths[0].entities).toEqual(['Members', 'MemberCampaigns', 'Campaigns']);
        expect(res.paths[1].entities).toEqual(['Members', 'Invoices', 'Campaigns']);
        expect(res.paths[0].estimatedWork).toBeLessThan(res.paths[1].estimatedWork);
        expect(res.paths[1].markdownSummary).toContain('[1:N ~50x fan-out]');
    });

    it('fails closed with identical message for excluded or nonexistent endpoints', () => {
        const allowed = new Set(['e-members', 'e-campaigns']);
        const excluded = FindJoinPathsForSkip(
            { fromEntity: 'Members', toEntity: 'SecretSalaryBridge' },
            { entities: allEntities, allowedEntityIds: allowed },
        );
        const missing = FindJoinPathsForSkip(
            { fromEntity: 'Members', toEntity: 'DoesNotExist' },
            { entities: allEntities, allowedEntityIds: allowed },
        );
        expect(excluded.found).toBe(false);
        expect(excluded.endpointUnavailable).toBe(true);
        expect(excluded.message).toBe(UNAVAILABLE_JOIN_ENDPOINT_MESSAGE);
        expect(missing.message).toBe(excluded.message);
    });
});
