/**
 * @fileoverview Unit tests for `SkipAdmin.PromoteSkipQuery` (`PromoteSkipQueryOperationServer`):
 * verifies authorization (Skip Administrator role plus entity permissions), the Skip/* category
 * rules, checking every `RunViews` and `Save()` result, never copying `MJ: Query Parameters`,
 * creating copies in `Pending` status before approving, verifying the copy's extraction before
 * approving, warning about open copies, and rolling back cleanly (or naming an orphaned copy).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    BaseEntity,
    BaseEntityResult,
    BaseRemotableOperation,
    CompositeKey,
    EntityInfo,
    EntityUserPermissionInfo,
    UserInfo,
    type IMetadataProvider,
    type RunViewParams,
} from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import {
    HasSkipAdministratorRole,
    IsSkipGeneratedCategoryPath,
    PROMOTE_SKIP_QUERY_OPERATION_KEY,
    SKIP_ADMINISTRATOR_ROLE_ID,
    type PromoteSkipQueryInput,
} from '@askskip/core-entities';

const mocks = vi.hoisted(() => ({
    entityByName: vi.fn(),
    runView: vi.fn(),
    runViews: vi.fn(),
    logError: vi.fn(),
    findSkipServiceUser: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@memberjunction/core')>()),
    LogError: (...args: unknown[]) => mocks.logError(...args),
    Metadata: class {
        EntityByName(name: string) {
            return mocks.entityByName(name);
        }
    },
    RunView: class {
        RunView = mocks.runView;
        RunViews = mocks.runViews;
    },
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: () => mocks.findSkipServiceUser(),
}));

import { PromoteSkipQueryOperationServer } from '../../src/operations/PromoteSkipQueryOperationServer.js';

const SOURCE_QUERY_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_CATEGORY_ID = '22222222-2222-4222-8222-222222222222';
const PROMOTED_QUERY_ID = '33333333-3333-4333-8333-333333333333';
const ROLE_EXEC_ID = '44444444-4444-4444-8444-444444444444';
const ROLE_FIN_ID = '55555555-5555-4555-8555-555555555555';
const DIALECT_TSQL_ID = '66666666-6666-4666-8666-666666666666';
const DIALECT_PG_ID = '77777777-7777-4777-8777-777777777777';
const SKIP_ROOT_CATEGORY_ID = '88888888-8888-4888-8888-888888888888';
const SKIP_MEMBERS_CATEGORY_ID = '99999999-9999-4999-8999-999999999999';
const SKIP_OTHER_CATEGORY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UNKNOWN_CATEGORY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REPORTS_CATEGORY_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const ADMIN_ROLES = [{ RoleID: SKIP_ADMINISTRATOR_ROLE_ID, Role: 'Skip Administrator' }];
const OWNER_USER = new UserInfo(undefined, { ID: 'u-owner', Email: 'owner@example.org', Type: 'Owner', UserRoles: ADMIN_ROLES });
const NON_OWNER_USER = new UserInfo(undefined, { ID: 'u-dev', Email: 'dev@example.org', Type: 'User', UserRoles: ADMIN_ROLES });
const NON_ADMIN_OWNER = new UserInfo(undefined, { ID: 'u-dev2', Email: 'dev2@example.org', Type: 'Owner', UserRoles: [{ RoleID: 'r-dev', Role: 'Developer' }] });
const SERVICE_USER = new UserInfo(undefined, { ID: 'u-svc', Email: 'skip-service@skip.internal', Type: 'User' });

const CATEGORY_ROWS = [
    { ID: SKIP_ROOT_CATEGORY_ID, Name: 'Skip', ParentID: null },
    { ID: SKIP_MEMBERS_CATEGORY_ID, Name: 'Members', ParentID: SKIP_ROOT_CATEGORY_ID },
    { ID: SKIP_OTHER_CATEGORY_ID, Name: 'Other', ParentID: SKIP_ROOT_CATEGORY_ID },
    { ID: REPORTS_CATEGORY_ID, Name: 'Reports', ParentID: null },
    { ID: TARGET_CATEGORY_ID, Name: 'Curated', ParentID: REPORTS_CATEGORY_ID },
];

interface FakeEntityHooks {
    readonly load?: (entity: FakeEntity, id: string) => boolean;
    readonly save?: (entity: FakeEntity) => boolean;
    readonly delete?: (entity: FakeEntity) => boolean;
}

/** A BaseEntity whose persistence is scripted by the test, with the plain fields the operation reads and writes. */
class FakeEntity extends BaseEntity {
    ID = '';
    Name: string | null = null;
    CategoryID: string | null = null;
    SQL: string | null = null;
    SQLDialectID: string | null = null;
    Status: string | null = null;
    Reusable = false;
    Description: string | null = null;
    TechnicalDescription: string | null = null;
    UserQuestion: string | null = null;
    OriginalSQL: string | null = null;
    Feedback: string | null = null;
    QualityRank: number | null = null;
    ExecutionCostRank: number | null = null;
    UsesTemplate: boolean | null = null;
    AuditQueryRuns = false;
    CacheEnabled = false;
    CacheTTLMinutes: number | null = null;
    CacheMaxSize: number | null = null;
    CacheValidationSQL: string | null = null;
    ExternalDataSourceID: string | null = null;
    IsMaterialized = false;
    QueryID: string | null = null;
    RoleID: string | null = null;

    constructor(
        public readonly EntityName: string,
        public readonly ContextUser: UserInfo | undefined,
        private readonly hooks: FakeEntityHooks = {},
    ) {
        super(new EntityInfo({ Name: EntityName }));
    }

    public override NewRecord(): boolean {
        return true;
    }

    public async Load(id: string): Promise<boolean> {
        return this.hooks.load ? this.hooks.load(this, id) : true;
    }

    public override async Save(): Promise<boolean> {
        return this.hooks.save ? this.hooks.save(this) : true;
    }

    public override async Delete(): Promise<boolean> {
        return this.hooks.delete ? this.hooks.delete(this) : true;
    }

    /** Records a failed result, as MJ does, so `LatestResult.CompleteMessage` carries `message`. */
    public Fail(message: string): false {
        this.RegisterResultHistoryEntry(new BaseEntityResult(false, message));
        return false;
    }
}

interface EntityRights {
    CanRead?: boolean;
    CanCreate?: boolean;
    CanUpdate?: boolean;
    CanDelete?: boolean;
}

/** EntityInfo whose permission check answers from the test's rights table. */
class FakeEntityInfo extends EntityInfo {
    constructor(name: string, private readonly rights: Required<EntityRights>) {
        super({ Name: name });
    }

    public override GetUserPermisions(): EntityUserPermissionInfo {
        const info = new EntityUserPermissionInfo();
        Object.assign(info, this.rights);
        return info;
    }
}

/** A provider with only the two members the operation uses; the one place a fake becomes an IMetadataProvider. */
function buildProvider(
    create: (entityName: string, contextUser?: UserInfo) => FakeEntity,
    rightsOf: (entityName: string) => Required<EntityRights>,
): { Provider: IMetadataProvider; Requested: string[] } {
    const requested: string[] = [];
    const parts: Pick<IMetadataProvider, 'EntityByName' | 'GetEntityObject'> = {
        EntityByName: (name: string) => new FakeEntityInfo(name, rightsOf(name)),
        GetEntityObject: async <T extends BaseEntity>(entityName: string, keyOrUser?: CompositeKey | UserInfo, contextUser?: UserInfo): Promise<T> => {
            requested.push(entityName);
            const entity: BaseEntity = create(entityName, keyOrUser instanceof UserInfo ? keyOrUser : contextUser);
            return entity as T;
        },
    };
    return { Provider: parts as IMetadataProvider, Requested: requested };
}

interface HarnessOptions {
    sourceSQL?: string | null;
    sourceLoadOk?: boolean;
    sourceCategoryID?: string | null;
    sourceUsesTemplate?: boolean;
    sourceParameterCount?: number;
    copyUsesTemplateAfterReload?: boolean;
    copyParameterCount?: number;
    copyParameterReadFails?: boolean;
    querySaveStatuses?: string[];
    failPermSaveAtIndex?: number;
    failSQLSaveAtIndex?: number;
    failPermDelete?: boolean;
    failUserRollbackDelete?: boolean;
    failServiceRollbackDelete?: boolean;
    existingAutoGeneratedSQL?: Array<{ ID: string; SQLDialectID: string }>;
    entityPerms?: Record<string, EntityRights>;
}

const FULL_RIGHTS: Required<EntityRights> = { CanRead: true, CanCreate: true, CanUpdate: true, CanDelete: true };
const DEFAULT_RIGHTS: Record<string, Required<EntityRights>> = {
    'Skip Client: Exposed Query Categories': FULL_RIGHTS,
    'MJ: Queries': FULL_RIGHTS,
    'MJ: Query Permissions': FULL_RIGHTS,
    'MJ: Query SQLs': FULL_RIGHTS,
    'MJ: Query Parameters': FULL_RIGHTS,
    'MJ: Query Fields': FULL_RIGHTS,
    'MJ: Query Entities': FULL_RIGHTS,
    'MJ: Query Dependencies': FULL_RIGHTS,
};

function createSourceQuery(options: HarnessOptions, contextUser: UserInfo | undefined): FakeEntity {
    const source = new FakeEntity('MJ: Queries', contextUser, { load: () => options.sourceLoadOk ?? true });
    Object.assign(source, {
        ID: SOURCE_QUERY_ID,
        Name: 'Active Members',
        CategoryID: options.sourceCategoryID !== undefined ? options.sourceCategoryID : SKIP_MEMBERS_CATEGORY_ID,
        SQL: options.sourceSQL !== undefined ? options.sourceSQL : 'SELECT * FROM vwMembers WHERE Status = {{ status }}',
        SQLDialectID: DIALECT_TSQL_ID,
        Status: 'Approved',
        Reusable: true,
        Description: 'Active members report',
        TechnicalDescription: 'Tech notes',
        UserQuestion: 'Who are active members?',
        QualityRank: 5,
        ExecutionCostRank: 2,
        UsesTemplate: options.sourceUsesTemplate ?? true,
        AuditQueryRuns: true,
    });
    return source;
}

function createHarness(options: HarnessOptions = {}) {
    const events: string[] = [];
    const createdEntities: FakeEntity[] = [];
    let queryGetCount = 0;
    let permCreateCount = 0;
    let sqlCreateCount = 0;

    const rightsOf = (name: string): Required<EntityRights> => ({
        ...(DEFAULT_RIGHTS[name] ?? { CanRead: false, CanCreate: false, CanUpdate: false, CanDelete: false }),
        ...options.entityPerms?.[name],
    });
    mocks.entityByName.mockImplementation((name: string) => new FakeEntityInfo(name, rightsOf(name)));

    const createQuery = (contextUser?: UserInfo): FakeEntity => {
        queryGetCount++;
        if (queryGetCount === 1) return createSourceQuery(options, contextUser);
        if (contextUser === SERVICE_USER) {
            return new FakeEntity('MJ: Queries', contextUser, {
                delete: (e) => {
                    events.push('service-delete-query');
                    return options.failServiceRollbackDelete ? e.Fail('Service delete refused') : true;
                },
            });
        }
        const copy = new FakeEntity('MJ: Queries', contextUser, {
            load: (e, id) => {
                events.push(`reload-query:${id}`);
                e.UsesTemplate = options.copyUsesTemplateAfterReload ?? options.sourceUsesTemplate ?? true;
                return true;
            },
            save: (e) => {
                if (!e.ID) e.ID = PROMOTED_QUERY_ID;
                events.push(`save-query:${e.Status}`);
                options.querySaveStatuses?.push(e.Status ?? '');
                return true;
            },
            delete: (e) => {
                events.push('delete-query');
                return options.failUserRollbackDelete ? e.Fail('Delete permission denied') : true;
            },
        });
        return copy;
    };

    const createPermission = (contextUser?: UserInfo): FakeEntity => {
        const idx = permCreateCount++;
        return new FakeEntity('MJ: Query Permissions', contextUser, {
            save: (e) => {
                events.push(`save-perm:${e.RoleID}`);
                return options.failPermSaveAtIndex === idx ? e.Fail(`Permission save failed for ${e.RoleID}`) : true;
            },
            delete: (e) => {
                events.push(`delete-perm:${e.RoleID}`);
                return options.failPermDelete ? e.Fail(`Permission delete refused for ${e.RoleID}`) : true;
            },
        });
    };

    const createQuerySQL = (contextUser?: UserInfo): FakeEntity => {
        const idx = sqlCreateCount++;
        return new FakeEntity('MJ: Query SQLs', contextUser, {
            load: (e, id) => {
                e.ID = id;
                events.push(`load-sql:${id}`);
                return true;
            },
            save: (e) => {
                events.push(`save-sql:${e.SQLDialectID ?? e.ID}`);
                return options.failSQLSaveAtIndex === idx ? e.Fail('QuerySQL constraint violation') : true;
            },
            delete: (e) => {
                events.push(`delete-sql:${e.ID}`);
                return true;
            },
        });
    };

    const create = (entityName: string, contextUser?: UserInfo): FakeEntity => {
        let entity: FakeEntity;
        if (entityName === 'MJ: Queries') entity = createQuery(contextUser);
        else if (entityName === 'MJ: Query Permissions') entity = createPermission(contextUser);
        else if (entityName === 'MJ: Query SQLs') entity = createQuerySQL(contextUser);
        else throw new Error(`Unexpected entity requested: ${entityName}`);
        createdEntities.push(entity);
        return entity;
    };

    const { Provider, Requested } = buildProvider(create, rightsOf);

    mocks.runView.mockImplementation(async (params: RunViewParams) => {
        if (params.EntityName === 'MJ: Query Parameters') {
            if (options.copyParameterReadFails) return { Success: false, ErrorMessage: 'Read denied on MJ: Query Parameters' };
            const count = options.copyParameterCount ?? options.sourceParameterCount ?? 1;
            return { Success: true, Results: Array.from({ length: count }, (_, i) => ({ ID: `copy-param-${i}` })) };
        }
        return { Success: true, Results: options.existingAutoGeneratedSQL ?? [] };
    });

    return { provider: Provider, requested: Requested, events, createdEntities, sourceParameterCount: options.sourceParameterCount ?? 1 };
}

interface BatchRows {
    permissions?: Array<{ RoleID: string }>;
    querySQLs?: Array<{ SQLDialectID: string; SQL: string }>;
    targetQueries?: Array<{ ID: string; Name: string }>;
    sourceParameterCount?: number;
}

/** The five reads the promotion batches, in order: permissions, SQLs, target names, categories, source parameters. */
function mockBatch(rows: BatchRows = {}): void {
    const paramCount = rows.sourceParameterCount ?? 1;
    mocks.runViews.mockResolvedValueOnce([
        { Success: true, Results: rows.permissions ?? [{ RoleID: ROLE_EXEC_ID }] },
        { Success: true, Results: rows.querySQLs ?? [] },
        { Success: true, Results: rows.targetQueries ?? [] },
        { Success: true, Results: CATEGORY_ROWS },
        { Success: true, Results: Array.from({ length: paramCount }, (_, i) => ({ ID: `src-param-${i}` })) },
    ]);
}

function execute(provider: IMetadataProvider, input: PromoteSkipQueryInput, user: UserInfo = OWNER_USER) {
    return new PromoteSkipQueryOperationServer().ExecuteServer(input, {
        provider,
        user,
        emitProgress: () => undefined,
    });
}

function promoteInput(overrides: Partial<PromoteSkipQueryInput> = {}): PromoteSkipQueryInput {
    return { SourceQueryID: SOURCE_QUERY_ID, TargetCategoryID: TARGET_CATEGORY_ID, Name: 'Curated Active Members', ...overrides };
}

describe('SkipAdmin.PromoteSkipQuery (server)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.findSkipServiceUser.mockReturnValue(SERVICE_USER);
    });

    it('is registered in MJGlobal ClassFactory under SkipAdmin.PromoteSkipQuery', () => {
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(
            BaseRemotableOperation,
            PROMOTE_SKIP_QUERY_OPERATION_KEY,
        );
        expect(reg?.SubClass).toBe(PromoteSkipQueryOperationServer);
    });

    it('rejects callers missing Read on Exposed Query Categories or Create on MJ: Queries', async () => {
        const { provider } = createHarness({
            entityPerms: { 'MJ: Queries': { CanRead: true, CanCreate: false } },
        });
        const res = await execute(provider, promoteInput({ Name: 'Curated Members' }));
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('FORBIDDEN');
        expect(mocks.runViews).not.toHaveBeenCalled();
    });

    it('rejects callers without the Skip Administrator role even when they hold every entity permission', async () => {
        const { provider, events } = createHarness();
        const res = await execute(provider, promoteInput(), NON_ADMIN_OWNER);
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('FORBIDDEN');
        expect(mocks.runViews).not.toHaveBeenCalled();
        expect(events).toEqual([]);
    });

    it('copies query fields, permissions, and SQL variants without copying parameters, approving only after permissions succeed', async () => {
        const querySaveStatuses: string[] = [];
        const { provider, requested, events, createdEntities } = createHarness({ querySaveStatuses });
        mockBatch({
            permissions: [{ RoleID: ROLE_EXEC_ID }, { RoleID: ROLE_FIN_ID }],
            querySQLs: [{ SQLDialectID: DIALECT_PG_ID, SQL: 'SELECT * FROM "vwMembers"' }],
            targetQueries: [{ ID: 'existing-1', Name: 'Different Query' }],
        });

        const res = await execute(provider, promoteInput({ ApproveImmediately: true }));

        expect(res.Success).toBe(true);
        expect(res.Output).toEqual({
            PromotedQueryID: PROMOTED_QUERY_ID,
            Name: 'Curated Active Members',
            TargetCategoryID: TARGET_CATEGORY_ID,
            Status: 'Approved',
            CopiedPermissionCount: 2,
            CopiedQuerySQLCount: 1,
            Warnings: [],
        });

        // Exact ordering: create Pending -> write permissions -> write SQL variants -> reload -> approve
        expect(events).toEqual([
            'save-query:Pending',
            `save-perm:${ROLE_EXEC_ID}`,
            `save-perm:${ROLE_FIN_ID}`,
            `save-sql:${DIALECT_PG_ID}`,
            `reload-query:${PROMOTED_QUERY_ID}`,
            'save-query:Approved',
        ]);
        expect(querySaveStatuses).toEqual(['Pending', 'Approved']);

        // Never creates MJ: Query Parameters rows (MJ's extraction pipeline populates them)
        expect(requested).not.toContain('MJ: Query Parameters');

        const copy = createdEntities.filter((e) => e.EntityName === 'MJ: Queries')[1];
        expect(copy.Description).toBe('Active members report');
        expect(copy.SQLDialectID).toBe(DIALECT_TSQL_ID);
        expect(copy.Reusable).toBe(true);
        expect(copy.CategoryID).toBe(TARGET_CATEGORY_ID);
    });

    it('updates an auto-generated QuerySQL row instead of colliding on the same dialect', async () => {
        const { provider, events } = createHarness({
            existingAutoGeneratedSQL: [{ ID: 'auto-pg-1', SQLDialectID: DIALECT_PG_ID }],
        });
        mockBatch({ querySQLs: [{ SQLDialectID: DIALECT_PG_ID, SQL: 'SELECT * FROM "vwMembers" -- curated' }] });

        const res = await execute(provider, promoteInput({ Name: 'Curated PG', ApproveImmediately: false }));

        expect(res.Success).toBe(true);
        expect(res.Output?.Status).toBe('Pending');
        expect(events).toEqual([
            'save-query:Pending',
            `save-perm:${ROLE_EXEC_ID}`,
            'load-sql:auto-pg-1',
            'save-sql:auto-pg-1',
            `reload-query:${PROMOTED_QUERY_ID}`,
        ]);
    });

    it('aborts BEFORE creating any copy when reading MJ: Query Permissions fails', async () => {
        const { provider, events } = createHarness();
        mocks.runViews.mockResolvedValueOnce([
            { Success: false, ErrorMessage: 'Read denied on MJ: Query Permissions' },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: CATEGORY_ROWS },
            { Success: true, Results: [] },
        ]);

        const res = await execute(provider, promoteInput({ ApproveImmediately: true }));

        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain('Read denied on MJ: Query Permissions');
        expect(events).toEqual([]);
    });

    describe('category rules', () => {
        it('reads MJ: Query Categories in the same batch as the other source reads', async () => {
            const { provider } = createHarness();
            mockBatch();
            await execute(provider, promoteInput());
            const batch: RunViewParams[] = mocks.runViews.mock.calls[0][0];
            const views = batch.map((v) => v.EntityName);
            expect(views).toContain('MJ: Query Categories');
        });

        it('refuses a source query outside Skip/* before writing anything', async () => {
            const { provider, events } = createHarness({ sourceCategoryID: REPORTS_CATEGORY_ID });
            mockBatch();
            const res = await execute(provider, promoteInput());
            expect(res.Success).toBe(false);
            expect(res.ErrorMessage).toContain('only Skip-generated queries');
            expect(res.ErrorMessage).toContain('"Reports"');
            expect(events).toEqual([]);
        });

        it('refuses a source query with no category', async () => {
            const { provider, events } = createHarness({ sourceCategoryID: null });
            mockBatch();
            const res = await execute(provider, promoteInput());
            expect(res.ErrorMessage).toContain('(no category)');
            expect(events).toEqual([]);
        });

        it('refuses a target category inside Skip/*', async () => {
            const { provider, events } = createHarness();
            mockBatch();
            const res = await execute(provider, promoteInput({ TargetCategoryID: SKIP_OTHER_CATEGORY_ID }));
            expect(res.Success).toBe(false);
            expect(res.ErrorMessage).toContain('"Skip/Other"');
            expect(res.ErrorMessage).toContain('outside Skip/*');
            expect(events).toEqual([]);
        });

        it('refuses promoting into the source query\'s own category', async () => {
            const { provider, events } = createHarness();
            mockBatch();
            const res = await execute(provider, promoteInput({ TargetCategoryID: SKIP_MEMBERS_CATEGORY_ID }));
            expect(res.Success).toBe(false);
            expect(res.ErrorMessage).toContain('into its own category');
            expect(events).toEqual([]);
        });

        it('refuses a target category that does not exist', async () => {
            const { provider, events } = createHarness();
            mockBatch();
            const res = await execute(provider, promoteInput({ TargetCategoryID: UNKNOWN_CATEGORY_ID }));
            expect(res.Success).toBe(false);
            expect(res.ErrorMessage).toContain('was not found in MJ: Query Categories');
            expect(events).toEqual([]);
        });
    });

    describe('extraction permissions and verification', () => {
        it.each(['MJ: Query Parameters', 'MJ: Query Fields', 'MJ: Query Entities', 'MJ: Query Dependencies'])(
            'pre-checks Create on %s before creating the copy',
            async (entityName) => {
                const { provider, events } = createHarness({ entityPerms: { [entityName]: { CanCreate: false } } });
                mockBatch();
                const res = await execute(provider, promoteInput());
                expect(res.Success).toBe(false);
                expect(res.ErrorMessage).toContain(`Create permission on "${entityName}"`);
                expect(events).toEqual([]);
            },
        );

        it('pre-checks Update on MJ: Queries before creating the copy', async () => {
            const { provider, events } = createHarness({ entityPerms: { 'MJ: Queries': { CanUpdate: false } } });
            mockBatch();
            const res = await execute(provider, promoteInput());
            expect(res.Success).toBe(false);
            expect(res.ErrorMessage).toContain('Update permission on "MJ: Queries"');
            expect(events).toEqual([]);
        });

        it('leaves the copy Pending with a warning when a templated source produced a non-templated copy', async () => {
            const querySaveStatuses: string[] = [];
            const { provider, events } = createHarness({ querySaveStatuses, copyUsesTemplateAfterReload: false });
            mockBatch();

            const res = await execute(provider, promoteInput({ ApproveImmediately: true }));

            expect(res.Success).toBe(true);
            expect(res.Output?.Status).toBe('Pending');
            expect(res.Output?.Warnings).toHaveLength(1);
            expect(res.Output?.Warnings[0]).toContain('UsesTemplate is false');
            expect(res.Output?.Warnings[0]).toContain('left Pending instead of approved');
            expect(querySaveStatuses).toEqual(['Pending']);
            expect(events).not.toContain('delete-query');
        });

        it('leaves the copy Pending with a warning when the parameter counts differ', async () => {
            const { provider, events } = createHarness({ sourceParameterCount: 2, copyParameterCount: 1 });
            mockBatch({ sourceParameterCount: 2 });

            const res = await execute(provider, promoteInput({ ApproveImmediately: true }));

            expect(res.Output?.Status).toBe('Pending');
            expect(res.Output?.Warnings[0]).toContain('The copy has 1 parameter(s) but the source query has 2.');
            expect(events).not.toContain('save-query:Approved');
        });

        it('leaves the copy Pending when the copy\'s parameters cannot be read', async () => {
            const { provider } = createHarness({ copyParameterReadFails: true });
            mockBatch();
            const res = await execute(provider, promoteInput({ ApproveImmediately: true }));
            expect(res.Output?.Status).toBe('Pending');
            expect(res.Output?.Warnings[0]).toContain('Read denied on MJ: Query Parameters');
        });

        it('warns without approving when the caller did not ask to approve', async () => {
            const { provider } = createHarness({ copyUsesTemplateAfterReload: false });
            mockBatch();
            const res = await execute(provider, promoteInput());
            expect(res.Output?.Status).toBe('Pending');
            expect(res.Output?.Warnings[0]).toContain('The copy is Pending.');
        });

        it('approves a non-templated source without counting parameters', async () => {
            const { provider } = createHarness({ sourceUsesTemplate: false });
            mockBatch({ sourceParameterCount: 0 });
            const res = await execute(provider, promoteInput({ ApproveImmediately: true }));
            expect(res.Output?.Status).toBe('Approved');
            expect(res.Output?.Warnings).toEqual([]);
            const readEntities = mocks.runView.mock.calls.map((c): string | undefined => {
                const params: RunViewParams = c[0];
                return params.EntityName;
            });
            const paramReads = readEntities.filter((name) => name === 'MJ: Query Parameters');
            expect(paramReads).toHaveLength(0);
        });
    });

    it('warns that the copy is open to every user when the source has no Query Permissions', async () => {
        const { provider } = createHarness();
        mockBatch({ permissions: [] });
        const res = await execute(provider, promoteInput({ ApproveImmediately: true }));
        expect(res.Success).toBe(true);
        expect(res.Output?.Status).toBe('Approved');
        expect(res.Output?.CopiedPermissionCount).toBe(0);
        expect(res.Output?.Warnings).toEqual([expect.stringContaining('can be run by every user')]);
    });

    it('aborts cleanly and rolls back without ever approving when a permission Save() fails', async () => {
        const querySaveStatuses: string[] = [];
        const { provider, events } = createHarness({ querySaveStatuses, failPermSaveAtIndex: 1 });
        mockBatch({
            permissions: [{ RoleID: ROLE_EXEC_ID }, { RoleID: ROLE_FIN_ID }],
            querySQLs: [{ SQLDialectID: DIALECT_PG_ID, SQL: 'SELECT 1' }],
        });

        const res = await execute(provider, promoteInput({ Name: 'Restricted Copy', ApproveImmediately: true }));

        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain(`Permission save failed for ${ROLE_FIN_ID}`);
        // Must NEVER save as Approved, and must delete first created perm + Pending query copy
        expect(querySaveStatuses).toEqual(['Pending']);
        expect(events).toEqual([
            'save-query:Pending',
            `save-perm:${ROLE_EXEC_ID}`,
            `save-perm:${ROLE_FIN_ID}`,
            `delete-perm:${ROLE_EXEC_ID}`,
            'delete-query',
        ]);
    });

    it('logs a child row whose rollback Delete() returns false', async () => {
        const { provider } = createHarness({ failPermSaveAtIndex: 1, failPermDelete: true });
        mockBatch({ permissions: [{ RoleID: ROLE_EXEC_ID }, { RoleID: ROLE_FIN_ID }] });

        const res = await execute(provider, promoteInput({ ApproveImmediately: true }));

        expect(res.Success).toBe(false);
        expect(mocks.logError).toHaveBeenCalledWith(expect.stringContaining(`Permission delete refused for ${ROLE_EXEC_ID}`));
    });

    it('falls back to Skip Service account cleanup if acting user cannot Delete the freshly-created orphan copy', async () => {
        const { provider, events } = createHarness({ failPermSaveAtIndex: 0, failUserRollbackDelete: true });
        mockBatch();

        const res = await execute(provider, promoteInput({ Name: 'Restricted Copy', ApproveImmediately: true }));

        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain(`Permission save failed for ${ROLE_EXEC_ID}`);
        expect(res.ErrorMessage).not.toContain('could not be deleted');
        expect(events).toContain('delete-query');
        expect(events).toContain('service-delete-query');
    });

    it('names the orphaned copy when neither the caller nor the Skip Service account can delete it', async () => {
        const { provider, events } = createHarness({
            failPermSaveAtIndex: 0,
            failUserRollbackDelete: true,
            failServiceRollbackDelete: true,
        });
        mockBatch();

        const res = await execute(provider, promoteInput({ Name: 'Restricted Copy', ApproveImmediately: true }));

        expect(res.Success).toBe(false);
        expect(events).toContain('service-delete-query');
        expect(res.ErrorMessage).toContain(`Permission save failed for ${ROLE_EXEC_ID}`);
        expect(res.ErrorMessage).toContain(`"Restricted Copy" (ID ${PROMOTED_QUERY_ID}) could not be deleted`);
        expect(res.ErrorMessage).toContain('Delete it in MJ: Queries');
    });

    it('names the orphaned copy when the Skip Service account is unavailable', async () => {
        mocks.findSkipServiceUser.mockReturnValue(undefined);
        const { provider } = createHarness({ failPermSaveAtIndex: 0, failUserRollbackDelete: true });
        mockBatch();

        const res = await execute(provider, promoteInput({ Name: 'Restricted Copy' }));

        expect(res.ErrorMessage).toContain(`(ID ${PROMOTED_QUERY_ID}) could not be deleted`);
    });

    it('rejects ApproveImmediately for non-Owner users and rejects target-category name collisions before writing', async () => {
        const { provider, events } = createHarness();
        const nonOwnerRes = await execute(provider, promoteInput({ Name: 'Curated', ApproveImmediately: true }), NON_OWNER_USER);
        expect(nonOwnerRes.Success).toBe(false);
        expect(nonOwnerRes.ErrorMessage).toContain('approve');
        expect(events).toEqual([]);

        mockBatch({ permissions: [], targetQueries: [{ ID: 'dup-1', Name: 'curated' }] });
        const dupRes = await execute(provider, promoteInput({ Name: 'Curated', ApproveImmediately: false }));
        expect(dupRes.Success).toBe(false);
        expect(dupRes.ErrorMessage).toContain('already exists');
        expect(events).toEqual([]);
    });

    it('pre-checks Create permission on MJ: Query Permissions when source query has permissions', async () => {
        const { provider, events } = createHarness({
            entityPerms: { 'MJ: Query Permissions': { CanRead: true, CanCreate: false } },
        });
        mockBatch();

        const res = await execute(provider, promoteInput({ Name: 'Curated' }));
        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain('MJ: Query Permissions');
        expect(events).toEqual([]);
    });
});

describe('Skip Admin shared rules (@askskip/core-entities)', () => {
    it.each([
        ['Skip', true],
        ['skip/Members', true],
        ['/Skip/Members/', true],
        [' SKIP/x ', true],
        ['Skipper', false],
        ['Reports/Skip', false],
        ['', false],
        [null, false],
        [undefined, false],
    ])('IsSkipGeneratedCategoryPath(%j) is %s', (path, expected) => {
        expect(IsSkipGeneratedCategoryPath(path)).toBe(expected);
    });

    it('HasSkipAdministratorRole matches the role ID, falling back to the name only when a row has no RoleID', () => {
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: SKIP_ADMINISTRATOR_ROLE_ID.toLowerCase() }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: null, Role: 'skip administrator' }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: 'other-role', Role: 'Skip Administrator' }] })).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [] })).toBe(false);
        expect(HasSkipAdministratorRole(null)).toBe(false);
    });
});
