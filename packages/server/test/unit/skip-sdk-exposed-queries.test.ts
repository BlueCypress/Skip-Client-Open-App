/**
 * @fileoverview How SkipSDK is wired to the exposed-query resolution: the catalog's queries come from
 * `ResolveExposedQueries` with the configured roots, and a write to an override row clears the override cache.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

/** The BaseEntity event shape the SDK reads off the MJGlobal stream. */
interface FakeEntityEvent { type: string; entityName: string }
interface FakeMJEvent { event: string; eventCode: string; args: FakeEntityEvent }
type FakeListener = (event: FakeMJEvent) => void;

const fakes = vi.hoisted(() => {
    const listeners: FakeListener[] = [];
    const stream = {
        subscribe: (listener: FakeListener) => {
            listeners.push(listener);
            return { unsubscribe: () => listeners.splice(listeners.indexOf(listener), 1) };
        },
    };
    return {
        stream,
        emit: (event: FakeMJEvent) => listeners.forEach((listener) => listener(event)),
        queryEngine: { Queries: [], Categories: [] },
        exposedQueryCategories: ['Golden-Queries', 'Reports'],
        resolveExposedQueries: vi.fn(),
        invalidateExposedQueryCategories: vi.fn(),
        invalidateSettings: vi.fn(),
    };
});

vi.mock('../../src/skip-callback-key-provisioner.js', () => ({
    getSkipCallbackKey: vi.fn().mockResolvedValue(null),
    resetCallbackKeyProvisioning: vi.fn().mockResolvedValue(undefined),
    confirmCallbackKeyDelivered: vi.fn(),
    discardUnconfirmedCallbackKey: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../src/query-catalog.js', () => ({
    SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME: 'Skip Client: Exposed Query Categories',
    ResolveExposedQueries: fakes.resolveExposedQueries,
    InvalidateExposedQueryCategoriesCache: fakes.invalidateExposedQueryCategories,
}));

vi.mock('../../src/skip-settings.js', () => ({
    SKIP_CLIENT_SETTING_ENTITY_NAME: 'Skip Client: Settings',
    LoadSkipClientSettings: vi.fn(),
    InvalidateSkipClientSettingsCache: fakes.invalidateSettings,
}));

vi.mock('../../src/skip-service-user.js', () => ({ FindSkipServiceUser: vi.fn() }));

vi.mock('@askskip/core', () => ({
    getSkipConfig: () => ({
        skipURL: 'https://test.askskip.ai',
        apiKey: 'test-api-key',
        baseUrl: 'http://localhost',
        graphqlPort: 4000,
        graphqlRootPath: '/',
        entitiesToSend: { excludeSchemas: [], includeEntitiesFromExcludedSchemas: [] },
        exposedQueryCategories: fakes.exposedQueryCategories,
    }),
    getDbType: () => 'sqlserver',
    resolveSkipApiKey: vi.fn().mockResolvedValue('test-api-key'),
}));

vi.mock('@memberjunction/core', () => ({
    LogStatus: vi.fn(),
    LogError: vi.fn(),
    Metadata: Object.assign(vi.fn(), { Provider: { Entities: [], AllMetadata: {} } }),
    BaseEntity: { BaseEventCode: 'BaseEntityEvent' },
    RunView: vi.fn(),
    RunQuery: vi.fn(),
    EntityInfo: class MockEntityInfo {},
}));

vi.mock('@memberjunction/core-entities', () => ({ QueryEngine: { Instance: fakes.queryEngine } }));
vi.mock('@memberjunction/ai', () => ({ GetAIAPIKey: vi.fn().mockReturnValue('') }));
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

import { SKIP_EXPOSED_QUERY_CATEGORIES, type SkipQueryInfo } from '@askskip/types';
import { SkipSDK } from '../../src/skip-sdk.js';

/** The private member these tests drive. */
interface ExposedQueryInternals {
    buildQueries(): Promise<SkipQueryInfo[]>;
}

function buildQueries(): Promise<SkipQueryInfo[]> {
    const sdk = new SkipSDK({ apiUrl: 'https://test.askskip.ai', apiKey: 'test-key' }) as unknown as ExposedQueryInternals;
    return sdk.buildQueries();
}

/** Raises a BaseEntity event on the MJGlobal stream, as BaseEntity does after a write. */
function emitWrite(entityName: string, type: string): void {
    fakes.emit({ event: 'ComponentEvent', eventCode: 'BaseEntityEvent', args: { type, entityName } });
}

describe('SkipSDK exposed queries', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        fakes.resolveExposedQueries.mockResolvedValue([]);
    });

    it('builds the catalog queries from the configured roots, with the shipped defaults as the fallback', async () => {
        const resolved = [{ ID: 'q-1', Name: 'Revenue by Month' }] as SkipQueryInfo[];
        fakes.resolveExposedQueries.mockResolvedValue(resolved);

        expect(await buildQueries()).toBe(resolved);
        expect(fakes.resolveExposedQueries).toHaveBeenCalledWith(fakes.queryEngine, ['Golden-Queries', 'Reports'], SKIP_EXPOSED_QUERY_CATEGORIES);
    });

    it.each(['save', 'delete', 'remote-invalidate'])('clears the override cache on a %s of an override row', async (type) => {
        await buildQueries();
        emitWrite('Skip Client: Exposed Query Categories', type);

        expect(fakes.invalidateExposedQueryCategories).toHaveBeenCalledTimes(1);
        expect(fakes.invalidateSettings).not.toHaveBeenCalled();
    });

    it('matches the entity name whatever its case, and ignores other entities and event types', async () => {
        await buildQueries();
        emitWrite('MJ: Query Categories', 'save');
        emitWrite('Skip Client: Exposed Query Categories', 'load');
        expect(fakes.invalidateExposedQueryCategories).not.toHaveBeenCalled();

        emitWrite('skip client: exposed query categories', 'save');
        expect(fakes.invalidateExposedQueryCategories).toHaveBeenCalledTimes(1);
    });
});
