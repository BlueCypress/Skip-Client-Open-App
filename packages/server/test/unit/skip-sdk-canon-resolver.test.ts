/**
 * @fileoverview Unit tests for SkipSDK CanonContextResolver integration (Decision D40 / Wave 8 Slice 8.3).
 *
 * Verifies that `SkipSDK`:
 * 1. Routes per-question Canon lookup strictly through `BuildSkipCanonContextPayload`
 *    (`@memberjunction/ai-agents`), preserving explicit status labels (`[Approved Canon]`,
 *    `[Provisional Canon — Unratified]`, `[Proposed — Not Canon]`) and `citationToken`.
 * 2. Surfaces explicit `NO_MATCH`, `AMBIGUOUS_CONCEPT`, and `ACCESS_DENIED` outcomes.
 * 3. Never caches caller- or question-scoped resolver payloads across distinct requests.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    buildSkipCanonContextPayload: vi.fn(),
    runView: vi.fn().mockResolvedValue({ Success: true, Results: [] }),
}));

vi.mock('../../src/skip-callback-key-provisioner.js', () => ({
    getSkipCallbackKey: vi.fn().mockResolvedValue(null),
    resetCallbackKeyProvisioning: vi.fn().mockResolvedValue(undefined),
    confirmCallbackKeyDelivered: vi.fn(),
    discardUnconfirmedCallbackKey: vi.fn().mockResolvedValue(false),
}));

vi.mock('@askskip/core', () => ({
    getSkipConfig: () => ({
        skipURL: 'https://test.askskip.ai',
        apiKey: 'test-api-key',
        baseUrl: 'http://localhost',
        graphqlPort: 4000,
        graphqlRootPath: '/',
        entitiesToSend: { excludeSchemas: [], includeEntitiesFromExcludedSchemas: [] },
    }),
    getDbType: () => 'sqlserver',
    resolveSkipApiKey: vi.fn().mockResolvedValue('test-api-key'),
    buildSkipCallbackURL: () => 'http://localhost:4000/',
    DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS: 30000,
}));

vi.mock('@memberjunction/core', () => ({
    LogStatus: vi.fn(),
    LogError: vi.fn(),
    Metadata: Object.assign(vi.fn(), { Provider: { Entities: [], AllMetadata: {} } }),
    BaseEntity: { BaseEventCode: 'BaseEntityEvent' },
    RunView: class MockRunView {
        RunView = mocks.runView;
        RunViews = vi.fn().mockResolvedValue([]);
    },
    RunQuery: vi.fn(),
    EntityInfo: class MockEntityInfo {
        constructor(init: object) {
            Object.assign(this, init);
        }
    },
}));

vi.mock('@memberjunction/core-entities', () => ({
    QueryEngine: {
        Instance: {
            Queries: [],
            Categories: [],
            QueryEntities: [],
            GetQueryFields: () => [],
            GetQueryParameters: () => [],
        },
    },
}));

vi.mock('@memberjunction/ai-agents', () => ({
    BuildSkipCanonContextPayload: mocks.buildSkipCanonContextPayload,
}));

vi.mock('@memberjunction/aiengine', () => ({
    AIEngine: { Instance: { Config: vi.fn(), GetAgentByName: vi.fn().mockReturnValue(null) } },
}));

vi.mock('@memberjunction/global', () => ({
    CopyScalarsAndArrays: <T>(x: T) => x,
    UUIDsEqual: (a: string, b: string) => a === b,
    MJGlobal: {
        Instance: {
            GetEventListener: () => ({ subscribe: () => ({ unsubscribe: () => undefined }) }),
        },
    },
    MJEventType: { ComponentEvent: 'ComponentEvent' },
}));

vi.mock('@memberjunction/server', () => ({
    configInfo: { baseUrl: 'http://localhost', publicUrl: '', graphqlPort: 4000, graphqlRootPath: '/' },
}));

vi.mock('mssql', () => ({}));

import type { EntityInfo, UserInfo } from '@memberjunction/core';
import type { SkipCanonMetadata } from '@askskip/types';
import { FilterCanonMetadataByCatalogRules, SkipSDK } from '../../src/skip-sdk.js';

interface CanonInternals {
    buildCanon(contextUser: UserInfo, forceRefresh?: boolean, userQuestion?: string): Promise<SkipCanonMetadata | undefined>;
    extractLatestUserQuestion(messages: Array<{ role: string; content: string }>): string;
}

const userA = { ID: 'user-a', Email: 'a@example.com' } as UserInfo;
const userB = { ID: 'user-b', Email: 'b@example.com' } as UserInfo;

describe('SkipSDK CanonContextResolver integration (D40 / Slice 8.3)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        SkipSDK.InvalidateCanonCache();
    });

    it('extracts the latest non-empty user message as the Canon resolver question', () => {
        const sdk = new SkipSDK() as unknown as CanonInternals;
        expect(
            sdk.extractLatestUserQuestion([
                { role: 'user', content: 'First question' },
                { role: 'assistant', content: 'Answer' },
                { role: 'user', content: '   How is Net Revenue Retention calculated?  ' },
            ]),
        ).toBe('How is Net Revenue Retention calculated?');
    });

    it('routes through BuildSkipCanonContextPayload with explicit status labels and does not cache across callers', async () => {
        mocks.buildSkipCanonContextPayload
            .mockResolvedValueOnce({
                ResolutionStatus: 'Matched',
                Concepts: [
                    {
                        ConceptID: 'c-1',
                        CitationToken: '[[MJ: Graph Concepts|c-1|Net Revenue Retention]]',
                        Name: 'Net Revenue Retention',
                        ConceptType: 'Metric',
                        Status: 'Approved',
                        StatusLabel: '[Approved Canon]',
                        GraphID: 'g-1',
                        GraphName: 'Finance Canon',
                        Description: 'Retained + expansion revenue / starting ARR.',
                        Specification: null,
                        Synonyms: ['NRR'],
                        AuthorityTier: 'Board Policy',
                    },
                    {
                        ConceptID: 'c-2',
                        CitationToken: '[[MJ: Graph Concepts|c-2|Expansion ARR]]',
                        Name: 'Expansion ARR',
                        ConceptType: 'Metric',
                        Status: 'Provisional',
                        StatusLabel: '[Provisional Canon — Unratified]',
                        GraphID: 'g-1',
                        GraphName: 'Finance Canon',
                        Description: 'Upsell ARR.',
                        Specification: null,
                        Synonyms: [],
                        AuthorityTier: null,
                    },
                ],
                AmbiguousCandidates: [],
                DisambiguationPrompt: null,
                NoMatchGuidance: null,
                RenderedPromptNote: '## MJ Canon Context (Authoritative Definitions)\n- **Net Revenue Retention** [Approved Canon]',
            })
            .mockResolvedValueOnce({
                ResolutionStatus: 'ACCESS_DENIED',
                Concepts: [],
                AmbiguousCandidates: [],
                DisambiguationPrompt: null,
                NoMatchGuidance: null,
                RenderedPromptNote: '## MJ Canon Context (Access Denied)',
            });

        const sdk = new SkipSDK() as unknown as CanonInternals;

        const first = await sdk.buildCanon(userA, false, 'How is NRR calculated?');
        expect(first?.resolvedViaContextResolver).toBe(true);
        expect(first?.resolutionStatus).toBe('Matched');
        expect(first?.concepts).toHaveLength(2);
        expect(first?.concepts[0].statusLabel).toBe('[Approved Canon]');
        expect(first?.concepts[0].citationToken).toBe('[[MJ: Graph Concepts|c-1|Net Revenue Retention]]');
        expect(first?.concepts[1].statusLabel).toBe('[Provisional Canon — Unratified]');
        expect(first?.renderedPromptNote).toContain('[Approved Canon]');

        // Second call for a different caller must NOT receive userA's cached payload
        const second = await sdk.buildCanon(userB, false, 'How is NRR calculated?');
        expect(second?.resolutionStatus).toBe('ACCESS_DENIED');
        expect(second?.concepts).toHaveLength(0);
        expect(mocks.buildSkipCanonContextPayload).toHaveBeenCalledTimes(2);
    });

    it('surfaces AMBIGUOUS_CONCEPT and NO_MATCH explicitly', async () => {
        mocks.buildSkipCanonContextPayload
            .mockResolvedValueOnce({
                ResolutionStatus: 'AMBIGUOUS_CONCEPT',
                Concepts: [],
                AmbiguousCandidates: [
                    {
                        Term: 'active member',
                        ConceptID: 'c-fin',
                        Name: 'Active Member (Finance)',
                        GraphID: 'g-fin',
                        GraphName: 'Finance Canon',
                        Status: 'Approved',
                        Score: 0.91,
                        CitationToken: '[[MJ: Graph Concepts|c-fin|Active Member (Finance)]]',
                    },
                    {
                        Term: 'active member',
                        ConceptID: 'c-mem',
                        Name: 'Active Member (Membership)',
                        GraphID: 'g-mem',
                        GraphName: 'Membership Canon',
                        Status: 'Provisional',
                        Score: 0.89,
                        CitationToken: '[[MJ: Graph Concepts|c-mem|Active Member (Membership)]]',
                    },
                ],
                DisambiguationPrompt: 'Multiple Canon concepts matched your question. Which concept did you mean?',
                NoMatchGuidance: null,
                RenderedPromptNote: '## MJ Canon Context — AMBIGUOUS_CONCEPT',
            })
            .mockResolvedValueOnce({
                ResolutionStatus: 'NO_MATCH',
                Concepts: [],
                AmbiguousCandidates: [],
                DisambiguationPrompt: null,
                NoMatchGuidance: 'No matching Canon concepts were found for this question.',
                RenderedPromptNote: '## MJ Canon Context — NO_MATCH',
            });

        const sdk = new SkipSDK() as unknown as CanonInternals;

        const ambiguous = await sdk.buildCanon(userA, false, 'How many active members?');
        expect(ambiguous?.resolutionStatus).toBe('AMBIGUOUS_CONCEPT');
        expect(ambiguous?.ambiguousCandidates).toHaveLength(2);
        expect(ambiguous?.ambiguousCandidates?.[0].statusLabel).toBe('[Approved Canon]');
        expect(ambiguous?.ambiguousCandidates?.[1].statusLabel).toBe('[Provisional Canon — Unratified]');
        expect(ambiguous?.disambiguationPrompt).toContain('Which concept did you mean?');

        const noMatch = await sdk.buildCanon(userA, false, 'What is Foobarbaz?');
        expect(noMatch?.resolutionStatus).toBe('NO_MATCH');
        expect(noMatch?.noMatchGuidance).toContain('No matching Canon concepts');
    });

    it('filters excluded entities out of Canon concepts, edges, alternate base views, and prose (#24)', () => {
        const entities = [
            { ID: 'ent-mem', Name: 'Members', SchemaName: 'dbo', BaseTable: 'Member', BaseView: 'vwMembers', ScopeDefault: 'All' },
            { ID: 'ent-pay', Name: 'Payroll Runs', SchemaName: 'hr', BaseTable: 'PayrollRun', BaseView: 'vwPayrollRuns', ScopeDefault: 'All' },
        ] as unknown as EntityInfo[];

        const rules = {
            SchemaRules: [],
            EntityRules: [{ EntityID: 'ent-pay', IsIncluded: false }],
            FieldRules: [],
        };

        const rawCanon: SkipCanonMetadata = {
            concepts: [
                {
                    id: 'c-mem',
                    name: 'Active Member',
                    displayName: 'Active Member',
                    conceptType: 'Term',
                    status: 'Approved',
                    definition: 'Member with active status.',
                    ownerEntityName: 'Members',
                    precedenceRank: 1,
                },
                {
                    id: 'c-pay',
                    name: 'Gross Payroll',
                    displayName: 'Gross Payroll',
                    conceptType: 'Metric',
                    status: 'Approved',
                    definition: 'Total gross run amount from vwPayrollRuns.',
                    ownerEntityName: 'Payroll Runs',
                    precedenceRank: 2,
                },
            ],
            edges: [
                {
                    id: 'e-1',
                    edgeType: 'RelatedTo',
                    sourceEntityName: 'Members',
                    sourceRecordID: 'c-mem',
                    targetEntityName: 'Payroll Runs',
                    targetRecordID: 'c-pay',
                    direction: 'Directed',
                    weight: 1,
                    status: 'Approved',
                    origin: 'Curated',
                },
            ],
            alternateBaseViews: [
                {
                    id: 'abv-mem',
                    entityID: 'ent-mem',
                    entityName: 'Members',
                    name: 'Active Members View',
                    viewName: 'vwActiveMembers',
                    viewSchema: 'dbo',
                    filterSummary: 'Status = Active',
                    priority: 1,
                    isDefaultForAI: true,
                    status: 'Active',
                },
                {
                    id: 'abv-pay',
                    entityID: 'ent-pay',
                    entityName: 'Payroll Runs',
                    name: 'Approved Payroll',
                    viewName: 'vwApprovedPayrollRuns',
                    viewSchema: 'hr',
                    filterSummary: 'Approved = 1',
                    priority: 1,
                    isDefaultForAI: true,
                    status: 'Active',
                },
            ],
            domainDocument: 'Domain summary referencing Members and Payroll Runs.',
            renderedPromptNote: '## Canon\n- Active Member: active status\n- Gross Payroll: from vwPayrollRuns',
            resolutionStatus: 'Matched',
            resolvedViaContextResolver: true,
        };

        const filtered = FilterCanonMetadataByCatalogRules(rawCanon, entities, rules);
        expect(filtered).toBeDefined();
        expect(filtered!.concepts.map((c) => c.id)).toEqual(['c-mem']);
        expect(filtered!.edges).toEqual([]);
        expect(filtered!.alternateBaseViews?.map((a) => a.id)).toEqual(['abv-mem']);
        expect(filtered!.domainDocument).toBeUndefined();
        expect(filtered!.renderedPromptNote).toContain('Active Member');
        expect(filtered!.renderedPromptNote).not.toContain('vwPayrollRuns');
        expect(filtered!.resolutionStatus).toBe('Matched');

        // When all resolved concepts are excluded, resolutionStatus degrades to NO_MATCH
        const onlyExcluded: SkipCanonMetadata = {
            concepts: [rawCanon.concepts[1]],
            edges: [],
            resolutionStatus: 'Matched',
            resolvedViaContextResolver: true,
        };
        const degraded = FilterCanonMetadataByCatalogRules(onlyExcluded, entities, rules);
        expect(degraded?.concepts).toEqual([]);
        expect(degraded?.resolutionStatus).toBe('NO_MATCH');
    });

    it('fails closed when entity metadata is empty and exclusion rules are configured (#24)', () => {
        const sampleCanon: SkipCanonMetadata = {
            concepts: [
                {
                    id: 'c-1',
                    name: 'Active Member',
                    displayName: 'Active Member',
                    conceptType: 'Term',
                    status: 'Approved',
                    definition: 'Member with active status.',
                    ownerEntityName: 'Members',
                    precedenceRank: 1,
                },
            ],
            edges: [],
            renderedPromptNote: '## Canon\n- Active Member',
            resolutionStatus: 'Matched',
            resolvedViaContextResolver: true,
        };

        // Empty entities + no exclusions configured -> passes through
        expect(
            FilterCanonMetadataByCatalogRules(
                sampleCanon,
                [],
                { SchemaRules: [], EntityRules: [], FieldRules: [] },
                { excludeSchemas: [], includeEntitiesFromExcludedSchemas: [] },
            ),
        ).toEqual(sampleCanon);

        // Empty entities + entity exclusion rule -> fails closed (returns undefined)
        expect(
            FilterCanonMetadataByCatalogRules(
                sampleCanon,
                [],
                { SchemaRules: [], EntityRules: [{ EntityID: 'ent-pay', IsIncluded: false }], FieldRules: [] },
            ),
        ).toBeUndefined();

        // Empty entities + field exclusion rule -> fails closed (returns undefined)
        expect(
            FilterCanonMetadataByCatalogRules(
                sampleCanon,
                [],
                { SchemaRules: [], EntityRules: [], FieldRules: [{ EntityFieldID: 'fld-salary', IsIncluded: false }] },
            ),
        ).toBeUndefined();

        // Empty entities + schema exclusion rule -> fails closed (returns undefined)
        expect(
            FilterCanonMetadataByCatalogRules(
                sampleCanon,
                [],
                { SchemaRules: [{ SchemaName: 'hr', IsIncluded: false }], EntityRules: [], FieldRules: [] },
            ),
        ).toBeUndefined();

        // Empty entities + entitiesToSend.excludeSchemas -> fails closed (returns undefined)
        expect(
            FilterCanonMetadataByCatalogRules(
                sampleCanon,
                [],
                { SchemaRules: [], EntityRules: [], FieldRules: [] },
                { excludeSchemas: ['__mj'], includeEntitiesFromExcludedSchemas: [] },
            ),
        ).toBeUndefined();
    });

    it('filters excluded field references out of Canon concepts, edges, ABVs, ambiguous candidates, and prose (#24)', () => {
        const entities = [
            {
                ID: 'ent-emp',
                Name: 'Employees',
                SchemaName: 'hr',
                BaseTable: 'Employee',
                BaseView: 'vwEmployees',
                ScopeDefault: 'All',
                Fields: [
                    { ID: 'fld-id', Name: 'ID', ScopeDefault: 'All' },
                    { ID: 'fld-name', Name: 'FullName', ScopeDefault: 'All' },
                    { ID: 'fld-salary', Name: 'Salary', ScopeDefault: 'All' },
                ],
            },
        ] as unknown as EntityInfo[];

        const rules = {
            SchemaRules: [],
            EntityRules: [],
            FieldRules: [{ EntityFieldID: 'fld-salary', IsIncluded: false }],
        };

        const rawCanon: SkipCanonMetadata = {
            concepts: [
                {
                    id: 'c-headcount',
                    name: 'Active Headcount',
                    displayName: 'Active Headcount',
                    conceptType: 'Metric',
                    status: 'Approved',
                    definition: 'Count of distinct Employees by ID and FullName.',
                    ownerEntityName: 'Employees',
                    precedenceRank: 1,
                },
                {
                    id: 'c-comp',
                    name: 'Total Compensation',
                    displayName: 'Total Compensation',
                    conceptType: 'Metric',
                    status: 'Approved',
                    definition: 'Sum of Employees.Salary across active staff.',
                    ownerEntityName: 'Employees',
                    precedenceRank: 2,
                },
                {
                    id: 'c-band',
                    name: 'Pay Band',
                    displayName: 'Pay Band',
                    conceptType: 'Term',
                    status: 'Approved',
                    definition: 'Compensation tier.',
                    synonyms: ['Annual Salary Bracket'],
                    ownerEntityName: 'Employees',
                    precedenceRank: 3,
                },
            ],
            edges: [
                {
                    id: 'e-safe',
                    edgeType: 'RelatedTo',
                    sourceEntityName: 'Employees',
                    sourceRecordID: 'c-headcount',
                    targetEntityName: 'Employees',
                    targetRecordID: 'c-other',
                    direction: 'Directed',
                    weight: 1,
                    status: 'Approved',
                    rationale: 'Headcount relates to active directory.',
                    origin: 'Curated',
                },
                {
                    id: 'e-field',
                    edgeType: 'DerivedFrom',
                    sourceEntityName: 'Employees',
                    sourceRecordID: 'c-headcount',
                    targetEntityName: 'Employees',
                    targetRecordID: 'c-other',
                    direction: 'Directed',
                    weight: 1,
                    status: 'Approved',
                    rationale: 'Weighted by Salary band.',
                    origin: 'Curated',
                },
                {
                    id: 'e-dropped-concept',
                    edgeType: 'RelatedTo',
                    sourceEntityName: 'Employees',
                    sourceRecordID: 'c-headcount',
                    targetEntityName: 'Employees',
                    targetRecordID: 'c-comp',
                    direction: 'Directed',
                    weight: 1,
                    status: 'Approved',
                    origin: 'Curated',
                },
            ],
            alternateBaseViews: [
                {
                    id: 'abv-active',
                    entityID: 'ent-emp',
                    entityName: 'Employees',
                    name: 'Active Employees',
                    viewName: 'vwActiveEmployees',
                    viewSchema: 'hr',
                    filterSummary: 'Status = Active',
                    priority: 1,
                    isDefaultForAI: true,
                    status: 'Active',
                },
                {
                    id: 'abv-high-earners',
                    entityID: 'ent-emp',
                    entityName: 'Employees',
                    name: 'Executive Cohort',
                    viewName: 'vwExecEmployees',
                    viewSchema: 'hr',
                    filterSummary: 'Salary >= 200000',
                    priority: 2,
                    isDefaultForAI: false,
                    status: 'Active',
                },
            ],
            ambiguousCandidates: [
                {
                    term: 'comp',
                    conceptId: 'c-comp',
                    name: 'Total Compensation',
                    graphId: 'g-1',
                    graphName: 'HR Canon',
                    status: 'Approved',
                    score: 0.9,
                    citationToken: '[[MJ: Graph Concepts|c-comp|Total Compensation]]',
                },
                {
                    term: 'comp',
                    conceptId: 'c-headcount',
                    name: 'Active Headcount',
                    graphId: 'g-1',
                    graphName: 'HR Canon',
                    status: 'Approved',
                    score: 0.8,
                    citationToken: '[[MJ: Graph Concepts|c-headcount|Active Headcount]]',
                },
            ],
            domainDocument: 'Employees domain including Salary metrics.',
            renderedPromptNote:
                '## Canon\n- Active Headcount: count of Employees\n- Total Compensation: sum of Salary\n- Pay Band: compensation tier',
            resolutionStatus: 'Matched',
            resolvedViaContextResolver: true,
        };

        const filtered = FilterCanonMetadataByCatalogRules(rawCanon, entities, rules);
        expect(filtered).toBeDefined();
        expect(filtered!.concepts.map((c) => c.id)).toEqual(['c-headcount']);
        expect(filtered!.edges.map((e) => e.id)).toEqual(['e-safe']);
        expect(filtered!.alternateBaseViews?.map((a) => a.id)).toEqual(['abv-active']);
        expect(filtered!.ambiguousCandidates?.map((c) => c.conceptId)).toEqual(['c-headcount']);
        expect(filtered!.domainDocument).toBeUndefined();
        expect(filtered!.renderedPromptNote).toContain('Active Headcount');
        expect(filtered!.renderedPromptNote).not.toContain('Salary');
        expect(filtered!.renderedPromptNote).not.toContain('Pay Band');
    });
});
