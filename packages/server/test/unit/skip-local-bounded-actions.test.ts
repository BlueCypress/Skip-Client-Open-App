import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DEFAULT_SKIP_CLIENT_SETTINGS, SkipDataSharingLevel, type ResolvedSkipClientSettings } from '@askskip/settings';
import type { EntityInfo, UserInfo } from '@memberjunction/core';
import type { ActionParam, RunActionParams } from '@memberjunction/actions-base';
import type { EntityCatalogRuleSet } from '../../src/entity-catalog-rules.js';

let currentSettings: ResolvedSkipClientSettings = { ...DEFAULT_SKIP_CLIENT_SETTINGS };

const { mockRunAction, mockActions, mockQueryEngine, catalogMockState } = vi.hoisted(() => ({
    mockRunAction: vi.fn(),
    mockActions: [
        { ID: 'act-stored', Name: 'Run Stored Query' },
        { ID: 'act-records', Name: 'Get Records' },
        { ID: 'act-adhoc', Name: 'Run Ad-hoc Query' },
    ],
    mockQueryEngine: {
        Queries: [] as Array<{ ID: string; Name: string; CategoryID?: string | null; SQL?: string }>,
        QueryEntities: [] as Array<{ QueryID: string; EntityID?: string; Entity?: string }>,
        GetQueryFields: vi.fn((_queryId: string) => [] as Array<{ SourceEntityID?: string; SourceEntity?: string; SourceFieldName?: string }>),
    },
    catalogMockState: {
        rules: { SchemaRules: [], EntityRules: [], FieldRules: [] } as EntityCatalogRuleSet,
        error: null as Error | null,
        entities: [] as EntityInfo[],
    },
}));

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: vi.fn(async () => currentSettings),
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: vi.fn(() => ({ ID: 'svc-1' }) as unknown as UserInfo),
}));

vi.mock('../../src/entity-catalog-rules.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../src/entity-catalog-rules.js')>();
    return {
        ...actual,
        LoadEntityCatalogRules: vi.fn(async () => {
            if (catalogMockState.error) throw catalogMockState.error;
            return catalogMockState.rules;
        }),
    };
});

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    const MockMetadata = vi.fn();
    Object.defineProperty(MockMetadata, 'Provider', {
        get: () => ({ Entities: catalogMockState.entities }),
        configurable: true,
    });
    return {
        ...actual,
        Metadata: MockMetadata,
    };
});

vi.mock('@memberjunction/core-entities', () => ({
    QueryEngine: {
        Instance: mockQueryEngine,
    },
}));

vi.mock('@memberjunction/actions', () => ({
    BaseAction: class {
        async Run(params: RunActionParams) {
            return (this as unknown as { InternalRunAction: (p: RunActionParams) => Promise<unknown> }).InternalRunAction(params);
        }
    },
    ActionEngineServer: {
        Instance: {
            Config: vi.fn(async () => true),
            Actions: mockActions,
            RunAction: mockRunAction,
        },
    },
}));

import {
    ApplySkipLocalLimitsToActionParams,
    SkipLocalGetRecordsAction,
    SkipLocalRunAdHocQueryAction,
    SkipLocalRunStoredQueryAction,
} from '../../src/actions/skip-local-bounded-actions.js';

function makeParams(params: Array<{ Name: string; Type: 'Input' | 'Output' | 'Both'; Value: unknown }>): RunActionParams {
    return {
        Action: { ID: 'wrapper', Name: 'Wrapper' },
        Params: params,
        ContextUser: { ID: 'user-1' } as unknown as UserInfo,
        Filters: [],
    } as unknown as RunActionParams;
}

/**
 * Mirrors MJ 6.1.6 `RunStoredQueryAction` / `RunAdhocQueryAction` output shape:
 * reads Input `MaxRows` & `ColumnMaxLength` (treating `0` as no truncation),
 * renders CSV/JSON into `Message`, and returns no row-array output params.
 */
function simulateMJQueryActionResult(
    call: { Params: ActionParam[] },
    rows: Array<Record<string, unknown>>,
    header = '# Stored Query Results',
): { Success: boolean; Result: { ResultCode: string }; Message: string; Params: ActionParam[] } {
    const getInputNum = (name: string, fallback: number): number => {
        const match = call.Params.find((p) => p.Name.toLowerCase() === name && p.Type === 'Input');
        if (match?.Value != null) {
            const n = Number(match.Value);
            return Number.isNaN(n) ? fallback : n;
        }
        return fallback;
    };
    const getInputStr = (name: string, fallback: string): string => {
        const match = call.Params.find((p) => p.Name.toLowerCase() === name && p.Type === 'Input');
        return match?.Value ? String(match.Value) : fallback;
    };

    const maxRows = getInputNum('maxrows', 1000);
    const columnMaxLength = getInputNum('columnmaxlength', 50);
    const dataFormat = getInputStr('dataformat', 'csv');

    const sliced = rows.slice(0, maxRows);
    let body: string;
    if (dataFormat === 'csv') {
        const headers = Object.keys(sliced[0] ?? {});
        const csvLines = [headers.map((h) => `"${h}"`).join(',')];
        for (const row of sliced) {
            const vals = headers.map((h) => {
                let v = row[h];
                if (columnMaxLength > 0 && v != null) {
                    const s = String(v);
                    if (s.length > columnMaxLength) {
                        v = `${s.substring(0, columnMaxLength)}...`;
                    }
                }
                return `"${String(v ?? '').replace(/"/g, '""')}"`;
            });
            csvLines.push(vals.join(','));
        }
        body = csvLines.join('\n');
    } else if (dataFormat === 'json') {
        const trimmed = sliced.map((row) => {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(row)) {
                out[k] =
                    columnMaxLength > 0 && typeof v === 'string' && v.length > columnMaxLength
                        ? `${v.substring(0, columnMaxLength)}...`
                        : v;
            }
            return out;
        });
        body = JSON.stringify(trimmed, null, 2);
    } else {
        // Matches MJ 6.1.6 RunAdhocQueryAction fallback when DataFormat is neither 'csv' nor 'json'
        body = JSON.stringify(sliced, null, 2);
    }

    return {
        Success: true,
        Result: { ResultCode: 'SUCCESS' },
        Message: `${header}\n\n**Rows Returned:** ${sliced.length}\n\n\`\`\`\n${body}\n\`\`\``,
        // ActionEngine.InternalRunAction falls back to input Params when action sets no output Params
        Params: call.Params,
    };
}

describe('Skip Local thin bounded wrapper actions (#67 L4)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        catalogMockState.rules = { SchemaRules: [], EntityRules: [], FieldRules: [] };
        catalogMockState.error = null;
        catalogMockState.entities = [];
        mockQueryEngine.Queries = [];
        mockQueryEngine.QueryEntities = [];
        mockQueryEngine.GetQueryFields.mockReturnValue([]);
        currentSettings = {
            ...DEFAULT_SKIP_CLIENT_SETTINGS,
            EnableSkipLocal: true,
            DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
            AllowRunAdHocQuery: true,
            SkipLocalMaxRows: 2,
            SkipLocalColumnMaxLength: 50,
        };
    });

    it('blocks all 3 wrapper actions when Skip Local is disabled (L1)', async () => {
        currentSettings = { ...currentSettings, EnableSkipLocal: false };
        for (const action of [
            new SkipLocalRunStoredQueryAction(),
            new SkipLocalGetRecordsAction(),
            new SkipLocalRunAdHocQueryAction(),
        ]) {
            const res = await action.Run(makeParams([]));
            expect(res.Success).toBe(false);
            expect(res.ResultCode).toBe('SKIP_LOCAL_DISABLED');
            expect(mockRunAction).not.toHaveBeenCalled();
        }
    });

    it('blocks all 3 wrapper actions below full data-sharing level', async () => {
        currentSettings = { ...currentSettings, DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles };
        for (const action of [
            new SkipLocalRunStoredQueryAction(),
            new SkipLocalGetRecordsAction(),
            new SkipLocalRunAdHocQueryAction(),
        ]) {
            const res = await action.Run(makeParams([]));
            expect(res.Success).toBe(false);
            expect(res.ResultCode).toBe('DATA_SHARING_RESTRICTED');
            expect(mockRunAction).not.toHaveBeenCalled();
        }
    });

    it('blocks Skip Local: Run Ad-hoc Query when AllowRunAdHocQuery is off (L3)', async () => {
        currentSettings = { ...currentSettings, AllowRunAdHocQuery: false };
        const res = await new SkipLocalRunAdHocQueryAction().Run(
            makeParams([{ Name: 'Query', Type: 'Input', Value: 'SELECT 1' }]),
        );
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('TOOL_DISABLED');
        expect(mockRunAction).not.toHaveBeenCalled();
    });

    describe('Run Stored Query (MJ 6.1.6 Message-based CSV/JSON result shape)', () => {
        const longCell = 'S'.repeat(400);
        const sampleRows = [
            { ID: 1, Notes: longCell },
            { ID: 2, Notes: 'short' },
            { ID: 3, Notes: 'third row exceeds limit' },
        ];

        it('adds MaxRows and ColumnMaxLength when omitted by caller and enforces both on Message output', async () => {
            mockRunAction.mockImplementation(async (call: { Params: ActionParam[] }) =>
                simulateMJQueryActionResult(call, sampleRows),
            );

            const res = await new SkipLocalRunStoredQueryAction().Run(
                makeParams([{ Name: 'QueryName', Type: 'Input', Value: 'ActiveMembers' }]),
            );

            expect(res.Success).toBe(true);
            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);
            expect(forwarded.find((p) => p.Name === 'ColumnMaxLength' && p.Type === 'Input')?.Value).toBe(50);

            expect(res.Message).toContain('**Rows Returned:** 2');
            expect(res.Message).not.toContain(longCell);
            expect(res.Message).toContain(`${'S'.repeat(50)}...`);
        });

        it('overrides ColumnMaxLength=0, negative, non-numeric, and oversized values to the configured cap', async () => {
            mockRunAction.mockImplementation(async (call: { Params: ActionParam[] }) =>
                simulateMJQueryActionResult(call, sampleRows),
            );

            for (const requestedColLen of [0, -25, 'unlimited', 100000]) {
                mockRunAction.mockClear();
                const res = await new SkipLocalRunStoredQueryAction().Run(
                    makeParams([
                        { Name: 'QueryName', Type: 'Input', Value: 'ActiveMembers' },
                        { Name: 'MaxRows', Type: 'Input', Value: 999 },
                        { Name: 'ColumnMaxLength', Type: 'Input', Value: requestedColLen },
                    ]),
                );

                expect(res.Success).toBe(true);
                const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
                expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);
                expect(forwarded.find((p) => p.Name === 'ColumnMaxLength' && p.Type === 'Input')?.Value).toBe(50);
                expect(res.Message).not.toContain(longCell);
                expect(res.Message).toContain(`${'S'.repeat(50)}...`);
            }
        });

        it('respects a smaller positive caller-requested ColumnMaxLength and MaxRows', async () => {
            currentSettings = { ...currentSettings, SkipLocalMaxRows: 100, SkipLocalColumnMaxLength: 200 };
            mockRunAction.mockImplementation(async (call: { Params: ActionParam[] }) =>
                simulateMJQueryActionResult(call, sampleRows),
            );

            const res = await new SkipLocalRunStoredQueryAction().Run(
                makeParams([
                    { Name: 'QueryName', Type: 'Input', Value: 'ActiveMembers' },
                    { Name: 'MaxRows', Type: 'Input', Value: 1 },
                    { Name: 'ColumnMaxLength', Type: 'Input', Value: 30 },
                ]),
            );

            expect(res.Success).toBe(true);
            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(1);
            expect(forwarded.find((p) => p.Name === 'ColumnMaxLength' && p.Type === 'Input')?.Value).toBe(30);
            expect(res.Message).toContain(`${'S'.repeat(30)}...`);
            expect(res.Message).not.toContain('S'.repeat(31));
        });
    });

    describe('Run Ad-hoc Query (MJ 6.1.6 Message-based result shape + AnalysisRequest stripping)', () => {
        const longCell = 'Q'.repeat(400);
        const sampleRows = [
            { ID: 1, Description: longCell },
            { ID: 2, Description: 'ok' },
            { ID: 3, Description: 'extra row' },
        ];

        it('clamps ColumnMaxLength=0 and oversized values, strips AnalysisRequest/ReturnType, and normalizes DataFormat', async () => {
            mockRunAction.mockImplementation(async (call: { Params: ActionParam[] }) =>
                simulateMJQueryActionResult(call, sampleRows, '# Query Results'),
            );

            const res = await new SkipLocalRunAdHocQueryAction().Run(
                makeParams([
                    { Name: 'Query', Type: 'Input', Value: 'SELECT ID, Description FROM vwMembers' },
                    { Name: 'MaxRows', Type: 'Input', Value: 500 },
                    { Name: 'ColumnMaxLength', Type: 'Input', Value: 0 },
                    { Name: 'DataFormat', Type: 'Input', Value: 'RAW' },
                    { Name: 'AnalysisRequest', Type: 'Input', Value: 'Summarize every row' },
                    { Name: 'ReturnType', Type: 'Input', Value: 'analysis only' },
                ]),
            );

            expect(res.Success).toBe(true);
            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);
            expect(forwarded.find((p) => p.Name === 'ColumnMaxLength' && p.Type === 'Input')?.Value).toBe(50);
            expect(forwarded.find((p) => p.Name === 'DataFormat' && p.Type === 'Input')?.Value).toBe('csv');
            expect(forwarded.some((p) => p.Name.toLowerCase() === 'analysisrequest')).toBe(false);
            expect(forwarded.some((p) => p.Name.toLowerCase() === 'returntype')).toBe(false);

            expect(res.Message).toContain('**Rows Returned:** 2');
            expect(res.Message).not.toContain(longCell);
            expect(res.Message).toContain(`${'Q'.repeat(50)}...`);
        });

        it('adds MaxRows and ColumnMaxLength when omitted and preserves JSON DataFormat case-insensitively', async () => {
            mockRunAction.mockImplementation(async (call: { Params: ActionParam[] }) =>
                simulateMJQueryActionResult(call, sampleRows, '# Query Results'),
            );

            const res = await new SkipLocalRunAdHocQueryAction().Run(
                makeParams([
                    { Name: 'Query', Type: 'Input', Value: 'SELECT ID, Description FROM vwMembers' },
                    { Name: 'DataFormat', Type: 'Input', Value: 'JSON' },
                ]),
            );

            expect(res.Success).toBe(true);
            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);
            expect(forwarded.find((p) => p.Name === 'ColumnMaxLength' && p.Type === 'Input')?.Value).toBe(50);
            expect(forwarded.find((p) => p.Name === 'DataFormat' && p.Type === 'Input')?.Value).toBe('json');
            expect(res.Message).not.toContain(longCell);
        });
    });

    describe('Get Records (MJ 6.1.6 Records output param shape)', () => {
        it('adds MaxRows when omitted by caller and truncates returned Records array param', async () => {
            const longText = 'A'.repeat(120);
            const originalRecords = [
                { ID: 1, Notes: longText },
                { ID: 2, Notes: 'short' },
                { ID: 3, Notes: 'should be sliced off' },
            ];
            mockRunAction.mockResolvedValue({
                Success: true,
                Result: { ResultCode: 'SUCCESS' },
                Message: 'Successfully retrieved 3 records',
                Params: [
                    { Name: 'Records', Type: 'Output', Value: originalRecords },
                    { Name: 'TotalCount', Type: 'Output', Value: 3 },
                    { Name: 'EntityName', Type: 'Output', Value: 'Members' },
                ],
            });

            const res = await new SkipLocalGetRecordsAction().Run(
                makeParams([{ Name: 'EntityName', Type: 'Input', Value: 'Members' }]),
            );

            expect(res.Success).toBe(true);
            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);

            const recordsParam = res.Params?.find((p) => p.Name === 'Records');
            const outRows = recordsParam?.Value as Array<{ ID: number; Notes: string }>;
            expect(outRows).toHaveLength(2);
            expect(outRows[0].Notes.length).toBe(50);
            expect(outRows[0].Notes.endsWith('…')).toBe(true);
            expect(originalRecords[0].Notes.length).toBe(120);
            expect(res.Params?.find((p) => p.Name === 'TotalCount')?.Value).toBe(3);
            expect(res.Params?.find((p) => p.Name === 'EntityName')?.Value).toBe('Members');
        });

        it('clamps oversized MaxRows and adds MaxRows when only Limit is provided', async () => {
            mockRunAction.mockResolvedValue({
                Success: true,
                Result: { ResultCode: 'SUCCESS' },
                Message: 'Successfully retrieved 1 records',
                Params: [{ Name: 'Records', Type: 'Output', Value: [{ ID: 1, Notes: 'ok' }] }],
            });

            await new SkipLocalGetRecordsAction().Run(
                makeParams([
                    { Name: 'EntityName', Type: 'Input', Value: 'Members' },
                    { Name: 'Limit', Type: 'Input', Value: 999 },
                ]),
            );

            const forwarded = mockRunAction.mock.calls[0][0].Params as ActionParam[];
            expect(forwarded.find((p) => p.Name === 'Limit')?.Value).toBe(2);
            expect(forwarded.find((p) => p.Name === 'MaxRows' && p.Type === 'Input')?.Value).toBe(2);
        });
    });

    it('truncates raw array and JSON-string result params without mutating originals', () => {
        const original = [{ A: 'X'.repeat(80) }, { A: 'Y' }];
        const { Params, TruncatedRowCount, TruncatedCellCount } = ApplySkipLocalLimitsToActionParams(
            [
                { Name: 'Records', Type: 'Output', Value: original },
                { Name: 'Results', Type: 'Output', Value: JSON.stringify(original) },
            ],
            { MaxRows: 1, ColumnMaxLength: 50 },
        );
        expect(TruncatedRowCount).toBe(2);
        expect(TruncatedCellCount).toBe(2);
        expect((Params[0].Value as Array<{ A: string }>)[0].A.length).toBe(50);
        expect((JSON.parse(String(Params[1].Value)) as Array<{ A: string }>)[0].A.length).toBe(50);
        expect(original[0].A.length).toBe(80);
    });

    describe('Catalog exclusion enforcement in Skip Local wrapper actions (#24 / #67)', () => {
        const mockEmployees = {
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
        } as unknown as EntityInfo;

        const mockPayroll = {
            ID: 'ent-pay',
            Name: 'Payroll Runs',
            SchemaName: 'hr',
            BaseTable: 'PayrollRun',
            BaseView: 'vwPayrollRuns',
            ScopeDefault: 'All',
            Fields: [{ ID: 'fld-pid', Name: 'ID', ScopeDefault: 'All' }],
        } as unknown as EntityInfo;

        beforeEach(() => {
            catalogMockState.entities = [mockEmployees, mockPayroll];
            catalogMockState.rules = {
                SchemaRules: [],
                EntityRules: [{ EntityID: 'ent-pay', IsIncluded: false }],
                FieldRules: [{ EntityFieldID: 'fld-salary', IsIncluded: false }],
            };
        });

        it('fails closed when catalog rules cannot be loaded', async () => {
            catalogMockState.error = new Error('DB read error');
            const res = await new SkipLocalGetRecordsAction().Run(
                makeParams([{ Name: 'EntityName', Type: 'Input', Value: 'Employees' }]),
            );
            expect(res.Success).toBe(false);
            expect(res.ResultCode).toBe('CATALOG_RULES_UNAVAILABLE');
            expect(mockRunAction).not.toHaveBeenCalled();
        });

        it('refuses Get Records on an excluded entity', async () => {
            const res = await new SkipLocalGetRecordsAction().Run(
                makeParams([{ Name: 'EntityName', Type: 'Input', Value: 'Payroll Runs' }]),
            );
            expect(res.Success).toBe(false);
            expect(res.ResultCode).toBe('ENTITY_EXCLUDED');
            expect(mockRunAction).not.toHaveBeenCalled();
        });

        it('refuses Get Records when Filter or OrderBy references an excluded field or excluded relation', async () => {
            const byField = await new SkipLocalGetRecordsAction().Run(
                makeParams([
                    { Name: 'EntityName', Type: 'Input', Value: 'Employees' },
                    { Name: 'Filter', Type: 'Input', Value: 'Salary > 100000' },
                ]),
            );
            expect(byField.Success).toBe(false);
            expect(byField.ResultCode).toBe('FIELD_EXCLUDED');

            const byRel = await new SkipLocalGetRecordsAction().Run(
                makeParams([
                    { Name: 'EntityName', Type: 'Input', Value: 'Employees' },
                    { Name: 'Filter', Type: 'Input', Value: 'ID IN (SELECT ID FROM hr.vwPayrollRuns)' },
                ]),
            );
            expect(byRel.Success).toBe(false);
            expect(byRel.ResultCode).toBe('ENTITY_EXCLUDED');
            expect(mockRunAction).not.toHaveBeenCalled();
        });

        it('strips excluded fields from returned Get Records rows without mutating originals', async () => {
            const rawRows = [{ ID: 1, FullName: 'Ada', Salary: 250000 }];
            mockRunAction.mockResolvedValue({
                Success: true,
                Result: { ResultCode: 'SUCCESS' },
                Message: 'Retrieved 1 record',
                Params: [{ Name: 'Records', Type: 'Output', Value: rawRows }],
            });

            const res = await new SkipLocalGetRecordsAction().Run(
                makeParams([{ Name: 'EntityName', Type: 'Input', Value: 'Employees' }]),
            );
            expect(res.Success).toBe(true);
            const outRows = res.Params?.find((p) => p.Name === 'Records')?.Value as Array<Record<string, unknown>>;
            expect(outRows).toEqual([{ ID: 1, FullName: 'Ada' }]);
            expect('Salary' in outRows[0]).toBe(false);
            expect(rawRows[0].Salary).toBe(250000);
        });

        it('refuses Run Stored Query when the stored query references an excluded entity or field', async () => {
            mockQueryEngine.Queries = [
                { ID: 'q-pay', Name: 'PayrollSummary', SQL: 'SELECT * FROM hr.vwPayrollRuns' },
                { ID: 'q-sal', Name: 'EmpComp', SQL: 'SELECT ID, Salary FROM hr.vwEmployees' },
            ];
            mockQueryEngine.QueryEntities = [
                { QueryID: 'q-pay', EntityID: 'ent-pay', Entity: 'Payroll Runs' },
                { QueryID: 'q-sal', EntityID: 'ent-emp', Entity: 'Employees' },
            ];
            mockQueryEngine.GetQueryFields.mockImplementation((id: string) =>
                id === 'q-sal' ? [{ SourceEntityID: 'ent-emp', SourceEntity: 'Employees', SourceFieldName: 'Salary' }] : [],
            );

            const payRes = await new SkipLocalRunStoredQueryAction().Run(
                makeParams([{ Name: 'QueryName', Type: 'Input', Value: 'PayrollSummary' }]),
            );
            expect(payRes.Success).toBe(false);
            expect(payRes.ResultCode).toBe('ENTITY_EXCLUDED');

            const salRes = await new SkipLocalRunStoredQueryAction().Run(
                makeParams([{ Name: 'QueryName', Type: 'Input', Value: 'EmpComp' }]),
            );
            expect(salRes.Success).toBe(false);
            expect(salRes.ResultCode).toBe('FIELD_EXCLUDED');
            expect(mockRunAction).not.toHaveBeenCalled();
        });

        it('refuses Run Ad-hoc Query when SQL references an excluded relation or excluded field', async () => {
            const relRes = await new SkipLocalRunAdHocQueryAction().Run(
                makeParams([{ Name: 'Query', Type: 'Input', Value: 'SELECT ID FROM hr.vwPayrollRuns' }]),
            );
            expect(relRes.Success).toBe(false);
            expect(relRes.ResultCode).toBe('ENTITY_EXCLUDED');

            const fieldRes = await new SkipLocalRunAdHocQueryAction().Run(
                makeParams([{ Name: 'Query', Type: 'Input', Value: 'SELECT ID, Salary FROM hr.vwEmployees' }]),
            );
            expect(fieldRes.Success).toBe(false);
            expect(fieldRes.ResultCode).toBe('FIELD_EXCLUDED');
            expect(mockRunAction).not.toHaveBeenCalled();
        });
    });
});
