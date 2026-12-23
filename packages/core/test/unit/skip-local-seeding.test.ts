/**
 * @fileoverview Unit tests for Skip Local wrapper action seeding, partial seed param
 * reconciliation, and agent-action binding updates in `@askskip/core`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';

const { runViewMock, runViewsMock, logErrorMock } = vi.hoisted(() => ({
    runViewMock: vi.fn(),
    runViewsMock: vi.fn(),
    logErrorMock: vi.fn(),
}));

vi.mock('@memberjunction/core', () => ({
    LogError: logErrorMock,
    RunView: class {
        RunView = runViewMock;
        RunViews = runViewsMock;
    },
}));

vi.mock('@memberjunction/credentials', () => ({
    CredentialEngine: {
        Instance: {
            Config: vi.fn(),
            getCredentialByName: vi.fn(),
            storeCredential: vi.fn(),
            getCredential: vi.fn(),
            updateCredential: vi.fn(),
        },
    },
}));

import {
    ensureSkipRecords,
    SKIP_AGENT_ID,
    SKIP_AGENT_PROMPT_SPECS,
    SKIP_ANALYST_TEMPLATE_TEXT,
    SKIP_COMPONENT_BUILDER_AGENT_ID,
    SKIP_DATA_ANSWERER_AGENT_ID,
    SKIP_DATA_ANSWERER_TEMPLATE_TEXT,
    SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS,
    SKIP_LOCAL_WRAPPER_ACTION_NAMES,
    SKIP_LOCAL_WRAPPER_ACTION_SPECS,
    SKIP_SUB_AGENTS,
} from '../../src/index.js';

const USER = { ID: '00000000-0000-0000-0000-000000000001' } as unknown as UserInfo;

const WRAPPER_ID_STORED = SKIP_LOCAL_WRAPPER_ACTION_SPECS[0].id;
const WRAPPER_ID_RECORDS = SKIP_LOCAL_WRAPPER_ACTION_SPECS[1].id;
const WRAPPER_ID_ADHOC = SKIP_LOCAL_WRAPPER_ACTION_SPECS[2].id;

const RAW_ACTION_IDS: Record<string, string> = {
    'Run Stored Query': '10000000-0000-0000-0000-000000000001',
    'Get Records': '10000000-0000-0000-0000-000000000002',
    'Run Ad-hoc Query': '10000000-0000-0000-0000-000000000003',
    'Get Graph Context': '10000000-0000-0000-0000-000000000004',
    'Search Query Catalog': '10000000-0000-0000-0000-000000000005',
    'Get Entity Details': '10000000-0000-0000-0000-000000000006',
    'Execute Code': '10000000-0000-0000-0000-000000000007',
    'Explore Database Schema': '10000000-0000-0000-0000-000000000008',
    'Get Entity List': '10000000-0000-0000-0000-000000000009',
    'Create SVG Chart': '10000000-0000-0000-0000-000000000010',
    'Create SVG Infographic': '10000000-0000-0000-0000-000000000011',
    'Create Mermaid Diagram': '10000000-0000-0000-0000-000000000012',
};

const UNDERLYING_ACTIONS = [
    { ID: RAW_ACTION_IDS['Run Stored Query'], Name: 'Run Stored Query', CategoryID: 'cat-data' },
    { ID: RAW_ACTION_IDS['Get Records'], Name: 'Get Records', CategoryID: 'cat-crud' },
    { ID: RAW_ACTION_IDS['Run Ad-hoc Query'], Name: 'Run Ad-hoc Query', CategoryID: 'cat-data' },
];

const UNDERLYING_PARAMS = [
    {
        ActionID: RAW_ACTION_IDS['Run Stored Query'],
        Name: 'QueryName',
        DefaultValue: null,
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'Stored query name',
        IsRequired: false,
    },
    {
        ActionID: RAW_ACTION_IDS['Run Stored Query'],
        Name: 'MaxRows',
        DefaultValue: '100',
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'Row limit',
        IsRequired: false,
    },
    {
        ActionID: RAW_ACTION_IDS['Run Stored Query'],
        Name: 'ColumnMaxLength',
        DefaultValue: '50',
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'Column max length',
        IsRequired: false,
    },
    {
        ActionID: RAW_ACTION_IDS['Get Records'],
        Name: 'EntityName',
        DefaultValue: null,
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'Entity name',
        IsRequired: true,
    },
    {
        ActionID: RAW_ACTION_IDS['Get Records'],
        Name: 'MaxRows',
        DefaultValue: '100',
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'Row limit',
        IsRequired: false,
    },
    {
        ActionID: RAW_ACTION_IDS['Run Ad-hoc Query'],
        Name: 'Query',
        DefaultValue: null,
        Type: 'Input',
        ValueType: 'Scalar',
        IsArray: false,
        Description: 'SQL query',
        IsRequired: true,
    },
];

interface MockEntity {
    NewRecord: ReturnType<typeof vi.fn>;
    Save: ReturnType<typeof vi.fn>;
    LatestResult?: { Message?: string };
    [key: string]: unknown;
}

function makeProvider(options?: {
    onSave?: (entityName: string, entity: MockEntity) => boolean;
}): {
    provider: IMetadataProvider;
    createdByEntity: Map<string, MockEntity[]>;
} {
    const createdByEntity = new Map<string, MockEntity[]>();
    const provider = {
        GetEntityObject: vi.fn().mockImplementation(async (entityName: string) => {
            // Deliberately omits `.Set()` so code must use typed property accessors.
            const entity: MockEntity = {
                NewRecord: vi.fn(),
                Save: vi.fn().mockImplementation(async () => {
                    if (options?.onSave) {
                        return options.onSave(entityName, entity);
                    }
                    return true;
                }),
            };
            const list = createdByEntity.get(entityName) ?? [];
            list.push(entity);
            createdByEntity.set(entityName, list);
            return entity;
        }),
    } as unknown as IMetadataProvider;

    return { provider, createdByEntity };
}

function resolveActionIdByFilter(extraFilter: string, wrapperActions: Map<string, string>): string | undefined {
    const match = extraFilter.match(/Name='([^']+)'/);
    if (!match) return undefined;
    const name = match[1].replace(/''/g, "'");
    return wrapperActions.get(name) ?? RAW_ACTION_IDS[name];
}

function setupBaseRunViewMock(options?: {
    existingAgentActions?: Map<string, MockEntity>;
    wrapperActionIds?: Map<string, string>;
}): void {
    const wrapperActionIds =
        options?.wrapperActionIds ??
        new Map<string, string>([
            [SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery, WRAPPER_ID_STORED],
            [SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords, WRAPPER_ID_RECORDS],
            [SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery, WRAPPER_ID_ADHOC],
        ]);

    runViewMock.mockImplementation(async (params: { EntityName: string; ExtraFilter?: string }) => {
        const filter = params.ExtraFilter ?? '';
        switch (params.EntityName) {
            case 'MJ: AI Agent Types':
                return { Success: true, Results: [{ ID: 'loop-type-id' }] };
            case 'MJ: AI Agent Categories':
                return { Success: true, Results: [{ ID: 'assistant-cat-id' }] };
            case 'MJ: Artifact Types':
                return { Success: true, Results: [{ ID: 'artifact-type-id' }] };
            case 'MJ: AI Prompt Types':
                return { Success: true, Results: [{ ID: 'chat-prompt-type-id' }] };
            case 'MJ: AI Prompt Categories':
                return { Success: true, Results: [{ ID: 'sys-prompt-cat-id' }] };
            case 'MJ: Template Content Types':
                return { Success: true, Results: [{ ID: 'text-content-type-id' }] };
            case 'MJ: AI Models':
                return { Success: true, Results: [{ ID: 'model-id' }] };
            case 'MJ: AI Vendors':
                return { Success: true, Results: [{ ID: 'vendor-id' }] };
            case 'MJ: Actions': {
                const id = resolveActionIdByFilter(filter, wrapperActionIds);
                return { Success: true, Results: id ? [{ ID: id }] : [] };
            }
            case 'MJ: AI Agent Actions': {
                if (options?.existingAgentActions) {
                    const idMatch = filter.match(/ID='([^']+)'/);
                    const existing = idMatch ? options.existingAgentActions.get(idMatch[1]) : undefined;
                    if (existing) {
                        return { Success: true, Results: [existing] };
                    }
                }
                return { Success: true, Results: [] };
            }
            default:
                return { Success: true, Results: [] };
        }
    });
}

describe('Skip Local wrapper seeding and binding reconciliation (@askskip/core)', () => {
    beforeEach(() => {
        runViewMock.mockReset();
        runViewsMock.mockReset();
        logErrorMock.mockReset();
    });

    it('creates all 3 wrapper actions via batched RunViews and typed setters, clones params, and binds sub-agents to wrapper IDs', async () => {
        const { provider, createdByEntity } = makeProvider();
        setupBaseRunViewMock();

        runViewsMock.mockImplementation(async (views: Array<{ EntityName: string; ExtraFilter?: string }>) => {
            if (views[0]?.EntityName === 'MJ: Actions') {
                return [
                    { Success: true, Results: [] },
                    { Success: true, Results: UNDERLYING_ACTIONS },
                ];
            }
            if (views[0]?.EntityName === 'MJ: Action Params') {
                return [
                    { Success: true, Results: [] },
                    { Success: true, Results: UNDERLYING_PARAMS },
                ];
            }
            return views.map(() => ({ Success: true, Results: [] }));
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        // Batched RunViews used twice: once for actions, once for action params (never per-item RunView in a loop)
        expect(runViewsMock).toHaveBeenCalledTimes(2);
        expect(runViewsMock.mock.calls[0][0]).toHaveLength(2);
        expect(runViewsMock.mock.calls[1][0]).toHaveLength(2);

        // All 3 wrapper actions were created with typed property accessors
        const createdActions = createdByEntity.get('MJ: Actions') ?? [];
        expect(createdActions).toHaveLength(3);
        expect(createdActions.map((a) => ({ ID: a.ID, Name: a.Name, DriverClass: a.DriverClass, Type: a.Type, Status: a.Status, CategoryID: a.CategoryID }))).toEqual([
            {
                ID: WRAPPER_ID_STORED,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery,
                DriverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery,
                Type: 'Custom',
                Status: 'Active',
                CategoryID: 'cat-data',
            },
            {
                ID: WRAPPER_ID_RECORDS,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords,
                DriverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords,
                Type: 'Custom',
                Status: 'Active',
                CategoryID: 'cat-crud',
            },
            {
                ID: WRAPPER_ID_ADHOC,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
                DriverClass: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
                Type: 'Custom',
                Status: 'Active',
                CategoryID: 'cat-data',
            },
        ]);

        // All 6 underlying action params were cloned onto the corresponding wrapper actions
        const createdParams = createdByEntity.get('MJ: Action Params') ?? [];
        expect(createdParams).toHaveLength(UNDERLYING_PARAMS.length);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_STORED).map((p) => p.Name)).toEqual([
            'QueryName',
            'MaxRows',
            'ColumnMaxLength',
        ]);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_RECORDS).map((p) => p.Name)).toEqual([
            'EntityName',
            'MaxRows',
        ]);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_ADHOC).map((p) => p.Name)).toEqual(['Query']);

        // Agent action bindings point to the wrapper action IDs (not raw core action IDs)
        const createdBindings = createdByEntity.get('MJ: AI Agent Actions') ?? [];
        const dataAnswererStored = createdBindings.find((b) => b.ID === 'F2101111-1111-4111-8111-111111111103');
        const dataAnswererRecords = createdBindings.find((b) => b.ID === 'F2101111-1111-4111-8111-111111111105');
        const dataAnswererAdHoc = createdBindings.find((b) => b.ID === 'F2101111-1111-4111-8111-111111111106');
        const analystStored = createdBindings.find((b) => b.ID === 'F3101111-1111-4111-8111-111111111102');
        const analystRecords = createdBindings.find((b) => b.ID === 'F3101111-1111-4111-8111-111111111103');

        expect(dataAnswererStored?.ActionID).toBe(WRAPPER_ID_STORED);
        expect(dataAnswererRecords?.ActionID).toBe(WRAPPER_ID_RECORDS);
        expect(dataAnswererAdHoc?.ActionID).toBe(WRAPPER_ID_ADHOC);
        expect(analystStored?.ActionID).toBe(WRAPPER_ID_STORED);
        expect(analystRecords?.ActionID).toBe(WRAPPER_ID_RECORDS);
    });

    it('updates stale raw ActionID bindings to wrapper action IDs when re-seeding an existing database', async () => {
        const makeExistingBinding = (id: string, actionID: string): MockEntity => ({
            ID: id,
            ActionID: actionID,
            Status: 'Active',
            NewRecord: vi.fn(),
            Save: vi.fn().mockResolvedValue(true),
        });

        const staleBindings = new Map<string, MockEntity>([
            // Data Answerer stale bindings pointing to raw core actions from an earlier seed
            ['F2101111-1111-4111-8111-111111111103', makeExistingBinding('F2101111-1111-4111-8111-111111111103', RAW_ACTION_IDS['Run Stored Query'])],
            ['F2101111-1111-4111-8111-111111111105', makeExistingBinding('F2101111-1111-4111-8111-111111111105', RAW_ACTION_IDS['Get Records'])],
            ['F2101111-1111-4111-8111-111111111106', makeExistingBinding('F2101111-1111-4111-8111-111111111106', RAW_ACTION_IDS['Run Ad-hoc Query'])],
            // Analyst stale bindings pointing to raw core actions
            ['F3101111-1111-4111-8111-111111111102', makeExistingBinding('F3101111-1111-4111-8111-111111111102', RAW_ACTION_IDS['Run Stored Query'])],
            ['F3101111-1111-4111-8111-111111111103', makeExistingBinding('F3101111-1111-4111-8111-111111111103', RAW_ACTION_IDS['Get Records'])],
            // Already up-to-date binding (case-insensitive UUID match) should NOT be re-saved
            ['F2101111-1111-4111-8111-111111111101', makeExistingBinding('F2101111-1111-4111-8111-111111111101', RAW_ACTION_IDS['Get Graph Context'].toLowerCase())],
        ]);

        const { provider } = makeProvider();
        setupBaseRunViewMock({ existingAgentActions: staleBindings });

        runViewsMock.mockImplementation(async (views: Array<{ EntityName: string }>) => {
            if (views[0]?.EntityName === 'MJ: Actions') {
                return [
                    {
                        Success: true,
                        Results: SKIP_LOCAL_WRAPPER_ACTION_SPECS.map((s) => ({
                            ID: s.id,
                            Name: s.name,
                            Save: vi.fn().mockResolvedValue(true),
                        })),
                    },
                    { Success: true, Results: UNDERLYING_ACTIONS },
                ];
            }
            return [
                { Success: true, Results: [] },
                { Success: true, Results: [] },
            ];
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        // Every stale binding was updated in-place to the wrapper action ID and saved
        expect(staleBindings.get('F2101111-1111-4111-8111-111111111103')?.ActionID).toBe(WRAPPER_ID_STORED);
        expect(staleBindings.get('F2101111-1111-4111-8111-111111111103')?.Save).toHaveBeenCalledTimes(1);

        expect(staleBindings.get('F2101111-1111-4111-8111-111111111105')?.ActionID).toBe(WRAPPER_ID_RECORDS);
        expect(staleBindings.get('F2101111-1111-4111-8111-111111111105')?.Save).toHaveBeenCalledTimes(1);

        expect(staleBindings.get('F2101111-1111-4111-8111-111111111106')?.ActionID).toBe(WRAPPER_ID_ADHOC);
        expect(staleBindings.get('F2101111-1111-4111-8111-111111111106')?.Save).toHaveBeenCalledTimes(1);

        expect(staleBindings.get('F3101111-1111-4111-8111-111111111102')?.ActionID).toBe(WRAPPER_ID_STORED);
        expect(staleBindings.get('F3101111-1111-4111-8111-111111111102')?.Save).toHaveBeenCalledTimes(1);

        expect(staleBindings.get('F3101111-1111-4111-8111-111111111103')?.ActionID).toBe(WRAPPER_ID_RECORDS);
        expect(staleBindings.get('F3101111-1111-4111-8111-111111111103')?.Save).toHaveBeenCalledTimes(1);

        // Already matching binding was untouched
        expect(staleBindings.get('F2101111-1111-4111-8111-111111111101')?.Save).not.toHaveBeenCalled();
    });

    it('repairs missing Action Params on existing wrapper actions without overwriting customized action fields', async () => {
        const existingWrapperSave = vi.fn().mockResolvedValue(true);
        const existingWrappers = [
            {
                ID: WRAPPER_ID_STORED,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery,
                Description: 'Admin-customized description',
                Save: existingWrapperSave,
            },
            {
                ID: WRAPPER_ID_RECORDS,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords,
                Description: 'Existing Get Records wrapper',
                Save: existingWrapperSave,
            },
            {
                ID: WRAPPER_ID_ADHOC,
                Name: SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery,
                Description: 'Existing Run Ad-hoc Query wrapper',
                Save: existingWrapperSave,
            },
        ];

        // Partial seed: only QueryName exists on Run Stored Query wrapper, and EntityName on Get Records wrapper
        const existingWrapperParams = [
            { ActionID: WRAPPER_ID_STORED, Name: 'QueryName' },
            { ActionID: WRAPPER_ID_RECORDS, Name: 'entityname' }, // case-insensitive match
        ];

        const { provider, createdByEntity } = makeProvider();
        setupBaseRunViewMock();

        runViewsMock.mockImplementation(async (views: Array<{ EntityName: string }>) => {
            if (views[0]?.EntityName === 'MJ: Actions') {
                return [
                    { Success: true, Results: existingWrappers },
                    { Success: true, Results: UNDERLYING_ACTIONS },
                ];
            }
            if (views[0]?.EntityName === 'MJ: Action Params') {
                return [
                    { Success: true, Results: existingWrapperParams },
                    { Success: true, Results: UNDERLYING_PARAMS },
                ];
            }
            return views.map(() => ({ Success: true, Results: [] }));
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        // Existing wrapper actions were NOT re-created or modified
        expect(createdByEntity.get('MJ: Actions')).toBeUndefined();
        expect(existingWrapperSave).not.toHaveBeenCalled();
        expect(existingWrappers[0].Description).toBe('Admin-customized description');

        // Only the 4 missing params were inserted (2 already existed)
        const createdParams = createdByEntity.get('MJ: Action Params') ?? [];
        expect(createdParams).toHaveLength(4);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_STORED).map((p) => p.Name)).toEqual([
            'MaxRows',
            'ColumnMaxLength',
        ]);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_RECORDS).map((p) => p.Name)).toEqual(['MaxRows']);
        expect(createdParams.filter((p) => p.ActionID === WRAPPER_ID_ADHOC).map((p) => p.Name)).toEqual(['Query']);
    });

    it('logs failures when Save() returns false on wrapper actions or action params and continues cleanly', async () => {
        const { provider, createdByEntity } = makeProvider({
            onSave: (entityName, entity) => {
                if (entityName === 'MJ: Actions' && entity.ID === WRAPPER_ID_ADHOC) {
                    entity.LatestResult = { Message: 'unique constraint violation' };
                    return false;
                }
                if (entityName === 'MJ: Action Params' && entity.Name === 'ColumnMaxLength') {
                    entity.LatestResult = { Message: 'param save rejected' };
                    return false;
                }
                return true;
            },
        });
        setupBaseRunViewMock();

        runViewsMock.mockImplementation(async (views: Array<{ EntityName: string }>) => {
            if (views[0]?.EntityName === 'MJ: Actions') {
                return [
                    { Success: true, Results: [] },
                    { Success: true, Results: UNDERLYING_ACTIONS },
                ];
            }
            if (views[0]?.EntityName === 'MJ: Action Params') {
                return [
                    { Success: true, Results: [] },
                    { Success: true, Results: UNDERLYING_PARAMS },
                ];
            }
            return views.map(() => ({ Success: true, Results: [] }));
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        // Failed wrapper action did not receive params; the other 2 did
        const createdParams = createdByEntity.get('MJ: Action Params') ?? [];
        expect(createdParams.some((p) => p.ActionID === WRAPPER_ID_ADHOC)).toBe(false);
        expect(createdParams.some((p) => p.ActionID === WRAPPER_ID_STORED)).toBe(true);
        expect(createdParams.some((p) => p.ActionID === WRAPPER_ID_RECORDS)).toBe(true);

        const loggedErrors = logErrorMock.mock.calls.map((c) => String(c[0]));
        expect(loggedErrors.some((m) => m.includes('unique constraint violation'))).toBe(true);
        expect(loggedErrors.some((m) => m.includes('param save rejected'))).toBe(true);
    });

    it('logs and skips wrapper seeding gracefully when RunViews returns Success=false', async () => {
        const { provider, createdByEntity } = makeProvider();
        setupBaseRunViewMock();

        runViewsMock.mockResolvedValueOnce([
            { Success: false, ErrorMessage: 'connection timeout' },
            { Success: true, Results: UNDERLYING_ACTIONS },
        ]);

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        expect(createdByEntity.get('MJ: Actions')).toBeUndefined();
        expect(createdByEntity.get('MJ: Action Params')).toBeUndefined();
        expect(logErrorMock).toHaveBeenCalledWith(expect.stringContaining('connection timeout'));
    });

    it('logs an error and revokes an active stale binding when a wrapper action cannot be resolved during seeding', async () => {
        const staleAdHocBinding: MockEntity = {
            ID: 'F2101111-1111-4111-8111-111111111106',
            ActionID: RAW_ACTION_IDS['Run Ad-hoc Query'],
            Status: 'Active',
            NewRecord: vi.fn(),
            Save: vi.fn().mockResolvedValue(true),
        };
        const existingAgentActions = new Map<string, MockEntity>([
            [staleAdHocBinding.ID as string, staleAdHocBinding],
        ]);
        // Omit Skip Local: Run Ad-hoc Query from resolvable MJ: Actions
        const partialWrapperIds = new Map<string, string>([
            [SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery, WRAPPER_ID_STORED],
            [SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords, WRAPPER_ID_RECORDS],
        ]);

        const { provider } = makeProvider();
        setupBaseRunViewMock({
            existingAgentActions,
            wrapperActionIds: partialWrapperIds,
        });

        runViewsMock.mockImplementation(async (views: Array<{ EntityName: string }>) => {
            if (views[0]?.EntityName === 'MJ: Actions') {
                return [
                    { Success: true, Results: [] },
                    { Success: true, Results: UNDERLYING_ACTIONS },
                ];
            }
            return [
                { Success: true, Results: [] },
                { Success: true, Results: [] },
            ];
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        // Stale raw binding was revoked rather than silently left Active
        expect(staleAdHocBinding.Status).toBe('Revoked');
        expect(staleAdHocBinding.Save).toHaveBeenCalledTimes(1);

        const loggedErrors = logErrorMock.mock.calls.map((c) => String(c[0]));
        expect(
            loggedErrors.some(
                (m) =>
                    m.includes(SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery) &&
                    m.includes('F2101111-1111-4111-8111-111111111106'),
            ),
        ).toBe(true);
    });

    it('references bound wrapper action names and template limit variables in local sub-agent prompts', () => {
        expect(SKIP_DATA_ANSWERER_TEMPLATE_TEXT).toContain(SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery);
        expect(SKIP_DATA_ANSWERER_TEMPLATE_TEXT).toContain(SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords);
        expect(SKIP_DATA_ANSWERER_TEMPLATE_TEXT).toContain(SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunAdHocQuery);
        expect(SKIP_DATA_ANSWERER_TEMPLATE_TEXT).toContain('skipLocalLimits.maxRows');
        expect(SKIP_DATA_ANSWERER_TEMPLATE_TEXT).toContain('skipLocalLimits.columnMaxLength');

        expect(SKIP_ANALYST_TEMPLATE_TEXT).toContain(SKIP_LOCAL_WRAPPER_ACTION_NAMES.RunStoredQuery);
        expect(SKIP_ANALYST_TEMPLATE_TEXT).toContain(SKIP_LOCAL_WRAPPER_ACTION_NAMES.GetRecords);
        expect(SKIP_ANALYST_TEMPLATE_TEXT).toContain('skipLocalLimits.maxRows');
        expect(SKIP_ANALYST_TEMPLATE_TEXT).toContain('skipLocalLimits.columnMaxLength');

        const routerSpec = SKIP_AGENT_PROMPT_SPECS.find((s) => s.agentId === SKIP_AGENT_ID);
        expect(routerSpec).toBeDefined();
    });

    it('assigns SkipLocalSubAgent to the 4 Skip Local sub-agents and reconciles existing null DriverClass rows on upgrade', async () => {
        const componentBuilder = SKIP_SUB_AGENTS.find((s) => s.id === SKIP_COMPONENT_BUILDER_AGENT_ID);
        expect(componentBuilder?.driverClass).toBe('SkipProxyAgent');

        const localSubAgents = SKIP_SUB_AGENTS.filter((s) => s.id !== SKIP_COMPONENT_BUILDER_AGENT_ID);
        expect(localSubAgents).toHaveLength(4);
        for (const spec of localSubAgents) {
            expect(spec.driverClass).toBe(SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS);
        }

        const existingDataAnswerer: MockEntity = {
            ID: SKIP_DATA_ANSWERER_AGENT_ID,
            Name: 'Skip: Data Answerer',
            Status: 'Active',
            ParentID: SKIP_AGENT_ID,
            ExposeAsAction: false,
            InvocationMode: 'Sub-Agent',
            MessageMode: 'All',
            ModelSelectionMode: 'Agent',
            ChatHandlingOption: null,
            DriverClass: null,
            TypeID: 'loop-type-id',
            DefaultArtifactTypeID: 'artifact-type-id',
            InjectNotes: true,
            MaxNotesToInject: 10,
            NoteInjectionStrategy: 'Recent',
            NewRecord: vi.fn(),
            Save: vi.fn().mockResolvedValue(true),
        };

        const { provider } = makeProvider();
        runViewMock.mockImplementation(async (params: { EntityName: string; ExtraFilter?: string }) => {
            const filter = params.ExtraFilter ?? '';
            if (params.EntityName === 'MJ: AI Agents' && filter.includes(SKIP_DATA_ANSWERER_AGENT_ID)) {
                return { Success: true, Results: [existingDataAnswerer] };
            }
            if (params.EntityName === 'MJ: AI Agent Types') {
                return { Success: true, Results: [{ ID: 'loop-type-id' }] };
            }
            if (params.EntityName === 'MJ: AI Agent Categories') {
                return { Success: true, Results: [{ ID: 'assistant-cat-id' }] };
            }
            if (params.EntityName === 'MJ: Artifact Types') {
                return { Success: true, Results: [{ ID: 'artifact-type-id' }] };
            }
            // Omit Prompt Types so ensureSkipPromptsAndActions exits cleanly after agent reconciliation
            return { Success: true, Results: [] };
        });

        await ensureSkipRecords(provider, USER, () => {}, undefined);

        expect(existingDataAnswerer.DriverClass).toBe(SKIP_LOCAL_SUB_AGENT_DRIVER_CLASS);
        expect(existingDataAnswerer.Save).toHaveBeenCalledTimes(1);
    });
});
