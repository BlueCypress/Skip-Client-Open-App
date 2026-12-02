import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SkipClientCapability, SkipResponsePhase, type SkipAPIRequest } from '@askskip/types';

const fakes = vi.hoisted(() => {
    const subscribers = new Set<(event: unknown) => void>();
    const stream = {
        subscribe(fn: (event: unknown) => void) {
            subscribers.add(fn);
            return { unsubscribe: () => subscribers.delete(fn) };
        },
    };
    const emit = (event: unknown) => {
        for (const fn of subscribers) fn(event);
    };
    const provider: {
        Entities: unknown[];
        AllMetadata: Record<string, unknown>;
        EntityIndexesLoaded: boolean;
        EnsureEntityIndexesLoaded: ReturnType<typeof vi.fn>;
    } = {
        Entities: [],
        AllMetadata: {},
        EntityIndexesLoaded: true,
        EnsureEntityIndexesLoaded: vi.fn().mockResolvedValue(true),
    };
    return { stream, emit, provider };
});

vi.mock('../../src/skip-callback-key-provisioner.js', () => ({
    getSkipCallbackKey: vi.fn().mockResolvedValue(null),
    resetCallbackKeyProvisioning: vi.fn().mockResolvedValue(undefined),
    confirmCallbackKeyDelivered: vi.fn(),
    discardUnconfirmedCallbackKey: vi.fn().mockResolvedValue(false),
}));

vi.mock('@askskip/core', () => ({
    getSkipConfig: () => ({
        skipURL: 'https://test.askskip.ai',
        apiKey: 'test-key',
        baseUrl: 'http://localhost',
        graphqlPort: 4000,
        graphqlRootPath: '/',
        entitiesToSend: { excludeSchemas: [], includeEntitiesFromExcludedSchemas: [] },
        exposedQueryCategories: [],
    }),
    getDbType: () => 'sqlserver',
    buildSkipCallbackURL: () => 'http://localhost:4000/graphql',
}));

vi.mock('@memberjunction/core', () => {
    class MockEntityInfo {
        [key: string]: unknown;
        constructor(init: Record<string, unknown>) {
            Object.assign(this, init);
        }
        toJSON() {
            const out: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(this)) {
                if (typeof v !== 'function') out[k] = v;
            }
            return out;
        }
    }
    return {
        Metadata: class {
            static get Provider() { return fakes.provider; }
        },
        EntityInfo: MockEntityInfo,
        BaseEntity: { BaseEventCode: 'BaseEntityEvent' },
        RunView: class { async RunView() { return { Success: true, Results: [] }; } },
        LogError: vi.fn(),
        LogStatus: vi.fn(),
        LogStatusEx: vi.fn(),
        IsVerboseLoggingEnabled: () => false,
    };
});

vi.mock('@memberjunction/aiengine', () => ({
    AIEngine: { Instance: { Config: vi.fn(), GetAgentByName: vi.fn().mockReturnValue(null) } },
}));

vi.mock('@memberjunction/global', async (importOriginal) => ({
    CopyScalarsAndArrays: <T>(x: T) => x,
    UUIDsEqual: (a: string, b: string) => a === b,
    IsValidUUID: (await importOriginal<typeof import('@memberjunction/global')>()).IsValidUUID,
    MJGlobal: { Instance: { GetEventListener: () => fakes.stream } },
    MJEventType: { ComponentEvent: 'ComponentEvent' },
}));

vi.mock('@memberjunction/server', () => ({
    configInfo: { baseUrl: 'http://localhost', publicUrl: '', graphqlPort: 4000, graphqlRootPath: '/' },
}));

vi.mock('mssql', () => ({}));

import { SkipSDK } from '../../src/skip-sdk.js';

function makeField(id: string, name: string, scopeDefault: string | null = 'All') {
    return {
        ID: id,
        Name: name,
        ScopeDefault: scopeDefault,
        EntityFieldValues: [],
        toJSON: () => ({ ID: id, Name: name, ScopeDefault: scopeDefault }),
    };
}

function makeSourceEntity(fields: ReturnType<typeof makeField>[], indexes: unknown[]) {
    return {
        ID: 'ent-orders',
        Name: 'Orders',
        SchemaName: 'sales',
        ScopeDefault: 'All',
        Fields: fields,
        OrganicKeys: [],
        Indexes: indexes,
        toJSON: () => ({
            ID: 'ent-orders',
            Name: 'Orders',
            SchemaName: 'sales',
            ScopeDefault: 'All',
        }),
    };
}

async function sendChatAndCaptureRequest(sdk: SkipSDK): Promise<SkipAPIRequest> {
    const sendChatRequest = vi.fn().mockResolvedValue([{
        type: 'complete',
        value: { success: true, responsePhase: SkipResponsePhase.analysis_complete, messages: [] },
    }]);
    (sdk as unknown as Record<string, unknown>)['sendChatRequest'] = sendChatRequest;

    await sdk.chat({
        messages: [{ role: 'user', content: 'show orders', conversationDetailID: 'cd-1' }],
        conversationId: 'conv-1',
        contextUser: { ID: 'user-1', Email: 'u@test.com' } as never,
        dataSource: {} as never,
    });

    return sendChatRequest.mock.calls[0][1] as SkipAPIRequest;
}

describe('#60 SkipSDK SQL index metadata (U1–U7)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        SkipSDK.InvalidateEntitiesCache();
        fakes.provider.Entities = [];
        fakes.provider.AllMetadata = {};
        fakes.provider.EntityIndexesLoaded = true;
        fakes.provider.EnsureEntityIndexesLoaded = vi.fn().mockResolvedValue(true);
    });

    it('U1: sends Active indexes only (drops Proposed and Rejected)', async () => {
        const fields = [makeField('f-1', 'ID'), makeField('f-2', 'CustomerID')];
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                { Name: 'IX_Active', Status: 'Active', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-2', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
                { Name: 'IX_Proposed', Status: 'Proposed', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-2', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
                { Name: 'IX_Rejected', Status: 'Rejected', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-2', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
            ]),
        ];

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);
        const serialized = JSON.parse(JSON.stringify(req));
        const sentIndexes = serialized.entities[0].Indexes;

        expect(sentIndexes).toHaveLength(1);
        expect(sentIndexes[0].Name).toBe('IX_Active');
    });

    it('U2: drops any index that references a field hidden by AI-scope filter', async () => {
        const fields = [
            makeField('f-1', 'ID', 'All'),
            makeField('f-secret', 'SSN', 'None'),
        ];
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                { Name: 'IX_Visible', Status: 'Active', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-1', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
                { Name: 'IX_Secret_SSN', Status: 'Active', IsUnique: true, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-secret', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
            ]),
        ];

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);
        const json = JSON.stringify(req);
        const sentIndexes = JSON.parse(json).entities[0].Indexes;

        expect(sentIndexes).toHaveLength(1);
        expect(sentIndexes[0].Name).toBe('IX_Visible');
        expect(json).not.toContain('IX_Secret_SSN');
        expect(json).not.toContain('SSN');
    });

    it('U3: drops expression and filter text when any field of the entity is hidden, keeping flags', async () => {
        const fields = [
            makeField('f-1', 'Email', 'All'),
            makeField('f-secret', 'InternalFlag', 'None'),
        ];
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                {
                    Name: 'IX_Email_Filtered',
                    Status: 'Active',
                    IsUnique: true,
                    IsPrimaryKey: false,
                    IsClustered: false,
                    FilterDefinition: '([InternalFlag] = 0)',
                    HasExpressions: true,
                    Fields: [
                        { EntityFieldID: 'f-1', Sequence: 1, Role: 'Key', SortDirection: 'ASC' },
                        { EntityFieldID: null, Expression: 'LOWER([InternalFlag])', Sequence: 2, Role: 'Key', SortDirection: 'ASC' },
                    ],
                },
            ]),
        ];

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);
        const json = JSON.stringify(req);
        const [idx] = JSON.parse(json).entities[0].Indexes;

        expect(idx.FilterDefinition).toBeNull();
        expect(idx.HasFilter).toBe(true);
        expect(idx.HasExpressions).toBe(true);
        expect(idx.Fields[1].Expression).toBeNull();
        expect(json).not.toContain('InternalFlag');
    });

    it('U4: keeps expression and filter text when every field of the entity is visible', async () => {
        const fields = [
            makeField('f-1', 'Email', 'All'),
            makeField('f-2', 'Status', 'All'),
        ];
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                {
                    Name: 'IX_Email_Active',
                    Status: 'Active',
                    IsUnique: true,
                    IsPrimaryKey: false,
                    IsClustered: false,
                    FilterDefinition: "([Status] = 'Active')",
                    HasExpressions: true,
                    Fields: [
                        { EntityFieldID: null, Expression: 'LOWER([Email])', Sequence: 1, Role: 'Key', SortDirection: 'ASC' },
                    ],
                },
            ]),
        ];

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);
        const [idx] = JSON.parse(JSON.stringify(req)).entities[0].Indexes;

        expect(idx.FilterDefinition).toBe("([Status] = 'Active')");
        expect(idx.HasFilter).toBe(true);
        expect(idx.HasExpressions).toBe(true);
        expect(idx.Fields[0].Expression).toBe('LOWER([Email])');
    });

    it('U5: sends entityIndexes in clientCapabilities when index load succeeds', async () => {
        fakes.provider.Entities = [makeSourceEntity([makeField('f-1', 'ID')], [])];
        fakes.provider.EntityIndexesLoaded = true;
        fakes.provider.EnsureEntityIndexesLoaded = vi.fn().mockResolvedValue(true);

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);

        expect(fakes.provider.EnsureEntityIndexesLoaded).toHaveBeenCalledTimes(1);
        expect(req.clientCapabilities).toContain((SkipClientCapability as Record<string, string>).EntityIndexes);
        expect(req.clientCapabilities).toContain('entityIndexes');
    });

    it('U6: omits entityIndexes capability and still succeeds when index load fails', async () => {
        fakes.provider.Entities = [makeSourceEntity([makeField('f-1', 'ID')], [])];
        fakes.provider.EntityIndexesLoaded = false;
        fakes.provider.EnsureEntityIndexesLoaded = vi.fn().mockResolvedValue(false);

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req = await sendChatAndCaptureRequest(sdk);

        expect(req.clientCapabilities).not.toContain('entityIndexes');
        expect(req.clientCapabilities).toContain(SkipClientCapability.ArtifactDirective);
        expect(req.entities).toHaveLength(1);
    });

    it('U7: rebuilds entity cache when MJ: Entity Indices or MJ: Entity Index Fields changes', async () => {
        const fields = [makeField('f-1', 'ID')];
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                { Name: 'IX_Initial', Status: 'Active', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-1', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
            ]),
        ];

        const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' });
        const req1 = await sendChatAndCaptureRequest(sdk);
        expect(JSON.parse(JSON.stringify(req1)).entities[0].Indexes[0].Name).toBe('IX_Initial');

        // Mutate provider indexes and emit BaseEntity save on MJ: Entity Indices
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                { Name: 'IX_Updated', Status: 'Active', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-1', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
            ]),
        ];
        fakes.emit({ event: 'ComponentEvent', eventCode: 'BaseEntityEvent', args: { type: 'save', entityName: 'MJ: Entity Indices' } });

        const req2 = await sendChatAndCaptureRequest(sdk);
        expect(JSON.parse(JSON.stringify(req2)).entities[0].Indexes[0].Name).toBe('IX_Updated');

        // Also verify MJ: Entity Index Fields triggers rebuild
        fakes.provider.Entities = [
            makeSourceEntity(fields, [
                { Name: 'IX_Updated_Fields', Status: 'Active', IsUnique: false, IsPrimaryKey: false, IsClustered: false, HasExpressions: false, Fields: [{ EntityFieldID: 'f-1', Sequence: 1, Role: 'Key', SortDirection: 'ASC' }] },
            ]),
        ];
        fakes.emit({ event: 'ComponentEvent', eventCode: 'BaseEntityEvent', args: { type: 'save', entityName: 'MJ: Entity Index Fields' } });

        const req3 = await sendChatAndCaptureRequest(sdk);
        expect(JSON.parse(JSON.stringify(req3)).entities[0].Indexes[0].Name).toBe('IX_Updated_Fields');
    });
});
