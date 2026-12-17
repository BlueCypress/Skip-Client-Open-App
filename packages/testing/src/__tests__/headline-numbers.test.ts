import { describe, it, expect } from 'vitest';
import {
    ComputeHeadlineNumbers,
    ParseHeadlineDeclarations,
    SummarizeHeadlineNumbers,
    type HeadlineNumberDeclaration,
    type HeadlineQueryRows,
} from '../headline-numbers.js';

const NOW = new Date('2026-11-17T12:00:00Z');

const byType: HeadlineQueryRows = {
    Name: 'Active Members By Membership Type', HasRequiredParameters: false,
    Rows: [
        { MembershipType: 'Individual', ActiveMemberCount: 985, AnnualDuesRunRate: 290575 },
        { MembershipType: 'Student', ActiveMemberCount: 479, AnnualDuesRunRate: 45505 },
        { MembershipType: 'Corporate', ActiveMemberCount: 175, AnnualDuesRunRate: 437500 },
    ],
};
const byYear: HeadlineQueryRows = {
    Name: 'Revenue By Year', HasRequiredParameters: false,
    Rows: [
        { Year: 2024, Revenue: '100.50' },
        { Year: 2025, Revenue: '200.25' },
        { Year: 2026, Revenue: '50' },
    ],
};
const kpi: HeadlineQueryRows = { Name: 'Active Member KPI', HasRequiredParameters: false, Rows: [{ ActiveMembers: 1639 }] };
const top: HeadlineQueryRows = {
    Name: 'Top Members', HasRequiredParameters: false,
    Rows: ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ MemberID: id, Score: 100 - i })),
};

const totalActive: HeadlineNumberDeclaration = {
    label: 'Total active members', query: 'Active Members By Membership Type',
    measure: { kind: 'total', column: 'ActiveMemberCount' }, tolerance: { relative: 0.01 },
};

function one(declaration: HeadlineNumberDeclaration, optimal: HeadlineQueryRows[], candidate: HeadlineQueryRows[]) {
    return ComputeHeadlineNumbers([declaration], optimal, candidate, NOW)[0];
}

describe('ComputeHeadlineNumbers: optimal values', () => {
    it('totals a column, counts rows and distinct values, reads a scalar', () => {
        expect(one(totalActive, [byType], []).Optimal).toBe(1639);
        expect(one({ label: 'types', query: byType.Name, measure: { kind: 'count' } }, [byType], []).Optimal).toBe(3);
        expect(one({ label: 'kpi', query: kpi.Name, measure: { kind: 'scalar', column: 'ActiveMembers' } }, [kpi], []).Optimal).toBe(1639);
    });

    it('reads a value at a key, including a relative year', () => {
        const student = one({ label: 's', query: byType.Name, measure: { kind: 'valueAt', column: 'ActiveMemberCount', at: [{ column: 'MembershipType', equals: 'student' }] } }, [byType], []);
        expect(student.Optimal).toBe(479);
        const lastYear = one({ label: 'y', query: byYear.Name, measure: { kind: 'valueAt', column: 'Revenue', at: [{ column: 'Year', yearsAgo: 1 }] } }, [byYear], []);
        expect(lastYear.Optimal).toBe(200.25);
        const latest = one({ label: 'y', query: byYear.Name, measure: { kind: 'valueAt', column: 'Revenue', at: [{ column: 'Year', extreme: 'max' }] } }, [byYear], []);
        expect(latest.Optimal).toBe(50);
    });

    it('reports an optimal problem as unchecked, not as the candidate failing', () => {
        const missing = one({ ...totalActive, query: 'No Such Query' }, [byType], [byType]);
        expect(missing.Status).toBe('unchecked');
        const capped = one(totalActive, [{ ...byType, Capped: true }], [byType]);
        expect(capped.Status).toBe('unchecked');
    });
});

describe('ComputeHeadlineNumbers: finding the candidate number', () => {
    it('passes a candidate query with the same column and total within tolerance', () => {
        const candidate = { ...byType, Name: 'Members By Type', Rows: byType.Rows!.map(r => ({ ...r, ActiveMemberCount: Number(r.ActiveMemberCount) + 1 })) };
        const result = one(totalActive, [byType], [candidate]);
        expect(result.Status).toBe('pass');
        expect(result.Candidate).toBe(1642);
        expect(result.CandidateQuery).toBe('Members By Type');
    });

    it('fails a candidate whose total is outside tolerance', () => {
        const candidate = { ...byType, Rows: byType.Rows!.slice(0, 2) };
        const result = one(totalActive, [byType], [candidate]);
        expect(result.Status).toBe('fail');
        expect(result.Candidate).toBe(1464);
    });

    it('is not found when no candidate column matches by name, rather than guessing', () => {
        const candidate = { ...byType, Rows: byType.Rows!.map(r => ({ MembershipType: r.MembershipType, Members: r.ActiveMemberCount })) };
        expect(one(totalActive, [byType], [candidate]).Status).toBe('not-found');
    });

    it('matches names ignoring case and punctuation, and uses a declared column mapping', () => {
        const renamed = { ...byType, Rows: byType.Rows!.map(r => ({ membership_type: r.MembershipType, active_member_count: r.ActiveMemberCount })) };
        expect(one(totalActive, [byType], [renamed]).Status).toBe('pass');
        const other = { ...byType, Rows: byType.Rows!.map(r => ({ Members: r.ActiveMemberCount })) };
        const mapped = one({ ...totalActive, candidate: { columns: { ActiveMemberCount: '^members$' } } }, [byType], [other]);
        expect(mapped.Status).toBe('pass');
    });

    it('skips candidate queries with required parameters unless the case names the query', () => {
        const drill = { ...byType, Name: 'Drill', HasRequiredParameters: true };
        expect(one(totalActive, [byType], [drill]).Status).toBe('not-found');
        expect(one({ ...totalActive, candidate: { query: '^drill$' } }, [byType], [drill]).Status).toBe('pass');
    });

    it('requires the declared grain columns before searching a query', () => {
        const byState = { Name: 'By State', HasRequiredParameters: false, Rows: [{ State: 'CA', ActiveMemberCount: 10 }] };
        const declaration = { ...totalActive, candidate: { withColumns: ['MembershipType'] } };
        expect(one(declaration, [byType], [byState]).Status).toBe('not-found');
        expect(one(declaration, [byType], [byState, byType]).Status).toBe('pass');
    });

    it('fails when the candidate queries that carry the number disagree, listing each', () => {
        const wrong = { ...byType, Name: 'Wrong', Rows: byType.Rows!.slice(0, 1) };
        const result = one(totalActive, [byType], [byType, wrong]);
        expect(result.Status).toBe('fail');
        expect(result.Matches.map(m => m.Query)).toEqual(['Active Members By Membership Type', 'Wrong']);
        expect(result.Matches.map(m => m.WithinTolerance)).toEqual([true, false]);
    });

    it('reads a scalar only from a single-row candidate', () => {
        const declaration: HeadlineNumberDeclaration = { label: 'kpi', query: kpi.Name, measure: { kind: 'scalar', column: 'ActiveMembers' } };
        const many = { ...kpi, Rows: [{ ActiveMembers: 1639 }, { ActiveMembers: 2 }] };
        expect(one(declaration, [kpi], [many]).Status).toBe('not-found');
        expect(one(declaration, [kpi], [kpi]).Status).toBe('pass');
    });

    it('finds the value at a key in the candidate, by its own matching key column', () => {
        const declaration: HeadlineNumberDeclaration = { label: '2025 revenue', query: byYear.Name, measure: { kind: 'valueAt', column: 'Revenue', at: [{ column: 'Year', yearsAgo: 1 }] }, tolerance: { absolute: 1 } };
        const candidate = { ...byYear, Rows: [{ year: '2025', revenue: 200 }, { year: '2026', revenue: 50 }] };
        expect(one(declaration, [byYear], [candidate]).Status).toBe('pass');
        const noRow = { ...byYear, Rows: [{ Year: 2026, Revenue: 50 }] };
        expect(one(declaration, [byYear], [noRow]).Status).toBe('not-found');
    });

    it('compares top-N key sets by overlap', () => {
        const declaration: HeadlineNumberDeclaration = { label: 'top 3', query: top.Name, measure: { kind: 'topKeys', key: 'MemberID', orderBy: 'Score', n: 3 }, tolerance: { minOverlap: 2 } };
        const close = { ...top, Rows: [{ MemberID: 'a', Score: 9 }, { MemberID: 'b', Score: 8 }, { MemberID: 'z', Score: 7 }] };
        const result = one(declaration, [top], [close]);
        expect(result.Optimal).toEqual(['a', 'b', 'c']);
        expect(result.Status).toBe('pass');
        const far = { ...top, Rows: [{ MemberID: 'a', Score: 9 }, { MemberID: 'y', Score: 8 }, { MemberID: 'z', Score: 7 }] };
        expect(one(declaration, [top], [far]).Status).toBe('fail');
        // No ranking column of the same name: a query of at most n rows is its own top-N; a longer one cannot be ranked.
        const ordered = { ...top, Rows: [{ MemberID: 'c' }, { MemberID: 'b' }, { MemberID: 'a' }] };
        expect(one(declaration, [top], [ordered]).Status).toBe('pass');
        const unranked = { ...top, Rows: [{ MemberID: 'q' }, { MemberID: 'r' }, { MemberID: 'a' }, { MemberID: 'b' }] };
        expect(one(declaration, [top], [unranked]).Status).toBe('not-found');
    });

    it('accepts keys tied with the optimal n-th key, whatever the tie-break', () => {
        const tied: HeadlineQueryRows = { Name: 'Tied', HasRequiredParameters: false, Rows: [
            { MemberID: 'a', Score: 9 }, { MemberID: 'b', Score: 7 }, { MemberID: 'c', Score: 7 }, { MemberID: 'd', Score: 7 }, { MemberID: 'e', Score: 1 },
        ] };
        const declaration: HeadlineNumberDeclaration = { label: 'top 2', query: 'Tied', measure: { kind: 'topKeys', key: 'MemberID', orderBy: 'Score', n: 2 } };
        const candidate = { ...tied, Name: 'Mine', Rows: [{ MemberID: 'a', Score: 9 }, { MemberID: 'd', Score: 7 }] };
        const result = one(declaration, [tied], [candidate]);
        expect(result.Optimal).toEqual(['a', 'b', 'c', 'd']);
        expect(result.Status).toBe('pass');
        expect(result.Detail).toContain('2 of 2 keys');
        const outside = { ...candidate, Rows: [{ MemberID: 'a', Score: 9 }, { MemberID: 'e', Score: 7 }] };
        expect(one(declaration, [tied], [outside]).Status).toBe('fail');
    });

    it('treats a capped or failed candidate query as not searchable', () => {
        expect(one(totalActive, [byType], [{ ...byType, Capped: true }]).Status).toBe('not-found');
        expect(one(totalActive, [byType], [{ Name: 'x', HasRequiredParameters: false, Rows: null, Error: 'boom' }]).Status).toBe('not-found');
    });
});

describe('ComputeHeadlineNumbers: key patterns and views-mode candidates', () => {
    it('selects a row by a regular expression on its key, so differently worded labels match', () => {
        const declaration: HeadlineNumberDeclaration = { label: 'events', query: byType.Name, measure: { kind: 'valueAt', column: 'ActiveMemberCount', at: [{ column: 'MembershipType', matches: '^corp' }] } };
        const candidate = { ...byType, Rows: [{ MembershipType: 'Corporate Members', ActiveMemberCount: 175 }] };
        expect(one(declaration, [byType], [candidate]).Status).toBe('pass');
    });

    it('leaves every number unchecked when the candidate delivers views and no queries (computed in the browser)', () => {
        const results = ComputeHeadlineNumbers([totalActive], [byType], [], NOW, { CandidateDeliversViewsOnly: true });
        expect(results[0].Status).toBe('unchecked');
        expect(results[0].Detail).toMatch(/views/);
        expect(results[0].Optimal).toBe(1639);
    });
});

describe('ComputeHeadlineNumbers: accepted variants', () => {
    it('passes a candidate that matches an accepted variant and names it; still fails one matching neither', () => {
        const allMembers: HeadlineQueryRows = { Name: 'All members', HasRequiredParameters: false, Rows: [{ MembershipType: 'Student', ActiveMemberCount: 2000 }] };
        const declaration: HeadlineNumberDeclaration = { ...totalActive, alternatives: [{ label: 'All members', sql: 'SELECT 1' }] };
        const variant = { ...byType, Rows: [{ MembershipType: 'Student', ActiveMemberCount: 2000 }] };
        const result = one(declaration, [byType, allMembers], [variant]);
        expect(result.Status).toBe('pass');
        expect(result.Matches[0].MatchedVariant).toBe('All members');
        expect(result.Detail).toContain('accepted variant "All members"');
        expect(result.Variants).toEqual([{ Label: 'All members', Value: 2000 }]);
        const neither = { ...byType, Rows: [{ MembershipType: 'Student', ActiveMemberCount: 1800 }] };
        expect(one(declaration, [byType, allMembers], [neither]).Status).toBe('fail');
    });
});

describe('SummarizeHeadlineNumbers', () => {
    it('counts each status and the share within tolerance over the checked numbers', () => {
        const results = ComputeHeadlineNumbers([
            totalActive,
            { ...totalActive, label: 'missing', query: 'Nope' },
            { label: 'kpi', query: kpi.Name, measure: { kind: 'scalar', column: 'ActiveMembers' } },
        ], [byType, kpi], [byType], NOW);
        expect(SummarizeHeadlineNumbers(results)).toEqual({ Declared: 3, Pass: 1, Fail: 0, NotFound: 1, Unchecked: 1, Share: 0.5 });
    });
});

describe('ParseHeadlineDeclarations', () => {
    it('accepts a valid list and rejects a malformed one with the reason', () => {
        expect(ParseHeadlineDeclarations([totalActive])).toEqual([totalActive]);
        expect(ParseHeadlineDeclarations(undefined)).toEqual([]);
        expect(() => ParseHeadlineDeclarations([{ label: 'x', query: 'q', measure: { kind: 'median', column: 'c' } }])).toThrow(/kind/);
        expect(() => ParseHeadlineDeclarations([{ label: 'x', measure: { kind: 'count' } }])).toThrow(/query/);
        expect(() => ParseHeadlineDeclarations([{ label: 'x', query: 'q', measure: { kind: 'topKeys', key: 'k', orderBy: 'o' } }])).toThrow(/n/);
        expect(() => ParseHeadlineDeclarations([{ ...totalActive, sql: 42 }])).toThrow(/sql/);
        expect(() => ParseHeadlineDeclarations([{ ...totalActive, alternatives: [{ label: 'x' }] }])).toThrow(/sql/);
        const withSQL = { ...totalActive, sql: 'SELECT 1 AS ActiveMemberCount' };
        expect(ParseHeadlineDeclarations([withSQL])).toEqual([withSQL]);
    });
});
