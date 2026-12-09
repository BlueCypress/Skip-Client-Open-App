import { describe, expect, it } from 'vitest';
import {
    BuildComponentSpecDigest,
    ExtractComponentSpec,
    WalkSpecQueries,
    type ComponentSpecLike,
} from '../spec-walker.js';

describe('spec-walker', () => {
    it('walks dataRequirements.queries across nested dependencies and deduplicates by categoryPath/name', () => {
        const spec: ComponentSpecLike = {
            name: 'ParentDashboard',
            description: 'Top-level dashboard',
            functionalRequirements: 'Show active members and drill down',
            code: 'export default function SecretCode() { return <div>SHOULD_NOT_APPEAR</div>; }',
            dataRequirements: {
                mode: 'queries',
                queries: [
                    { name: 'Active Members', categoryPath: 'Skip/Membership', newQuerySQL: 'SELECT 1' },
                ],
            },
            dependencies: [
                {
                    name: 'ChildRoster',
                    dataRequirements: {
                        queries: [
                            // Duplicate of parent (case-insensitive)
                            { name: 'active members', categoryPath: 'skip/membership', newQuerySQL: 'SELECT 1' },
                            { name: 'Member Roster', categoryPath: 'Skip/Membership', sql: 'SELECT 2' },
                        ],
                    },
                    dependencies: [
                        {
                            name: 'GrandChildDetail',
                            dataRequirements: {
                                queries: [{ name: 'Member Detail', categoryPath: 'Skip/Detail', newQuerySQL: 'SELECT 3' }],
                            },
                        },
                    ],
                },
            ],
        };

        const queries = WalkSpecQueries(spec);
        expect(queries.map(q => q.name)).toEqual(['Active Members', 'Member Roster', 'Member Detail']);

        const digest = BuildComponentSpecDigest(spec);
        expect(digest).not.toBeNull();
        expect(digest?.name).toBe('ParentDashboard');
        expect(digest?.queries).toHaveLength(3);
        expect(JSON.stringify(digest)).not.toContain('SHOULD_NOT_APPEAR');
    });

    it('handles cyclic dependencies without infinite recursion', () => {
        const a: ComponentSpecLike = {
            name: 'A',
            dataRequirements: { queries: [{ name: 'QA', categoryPath: 'Skip' }] },
            dependencies: [],
        };
        const b: ComponentSpecLike = {
            name: 'B',
            dataRequirements: { queries: [{ name: 'QB', categoryPath: 'Skip' }] },
            dependencies: [a],
        };
        a.dependencies = [b];

        expect(WalkSpecQueries(a).map(q => q.name)).toEqual(['QA', 'QB']);
    });

    it('extracts ComponentSpec from actualOutput.payload', () => {
        const spec = ExtractComponentSpec({
            payload: {
                name: 'RevenueChart',
                description: 'YTD revenue',
                dataRequirements: { queries: [{ name: 'YTD Revenue', categoryPath: 'Skip/Rev' }] },
            },
        });
        expect(spec?.name).toBe('RevenueChart');
        expect(WalkSpecQueries(spec)).toHaveLength(1);
    });
});
