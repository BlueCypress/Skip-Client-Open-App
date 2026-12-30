import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    graphql,
    GraphQLBoolean,
    GraphQLInputObjectType,
    GraphQLInt,
    GraphQLList,
    GraphQLNonNull,
    GraphQLObjectType,
    GraphQLSchema,
    GraphQLString,
} from 'graphql';
import { Metadata, type DatabasePlatform, type EntityInfo, type UserInfo } from '@memberjunction/core';
import { QueryEngine, ViewInfo, type MJQueryEntityExtended, type MJUserViewEntityExtended } from '@memberjunction/core-entities';
import {
    CheckSavedQueryAgainstSkipCatalogRules,
    CreateSkipCatalogEnforcementSchemaTransformer,
    IsSkipServiceUser,
    ResetCatalogExclusionIndexCache,
} from '../../src/sql-catalog-guard.js';
import {
    IsSkipRunViewRequest,
    RunAsInternalSkipConfigRead,
    RunAsSkipRunViewRequest,
} from '../../src/internal-skip-read-context.js';
import * as catalogRulesModule from '../../src/entity-catalog-rules.js';
import * as serviceUserModule from '../../src/skip-service-user.js';
import { SkipMiddleware } from '../../src/skip-middleware.js';
import { GetSkipCatalogItemsResolver } from '../../src/resolvers/GetSkipCatalogItemsResolver.js';
import { TestAndProfileQuerySQLResolver } from '../../src/resolvers/TestAndProfileQuerySQLResolver.js';
import { TestQuerySQLBatchResolver } from '../../src/resolvers/TestQuerySQLBatchResolver.js';
import type { EntityCatalogRuleSet } from '../../src/entity-catalog-rules.js';

const SERVICE_USER = { ID: 'svc-100', Email: 'skip-service@skip.internal', Name: 'Skip Service' } as UserInfo;
const NORMAL_USER = { ID: 'usr-200', Email: 'bob@example.com', Name: 'Bob' } as UserInfo;

type TestEntity = Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'BaseView' | 'BaseTable' | 'ScopeDefault'> & {
    readonly Fields: readonly { ID: string; Name: string; ScopeDefault?: string | null }[];
};

const TEST_ENTITIES: readonly TestEntity[] = [
    {
        ID: 'ent-emp',
        Name: 'Employees',
        SchemaName: 'hr',
        BaseView: 'vwEmployees',
        BaseTable: 'Employee',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-emp-id', Name: 'ID', ScopeDefault: null },
            { ID: 'f-emp-name', Name: 'Name', ScopeDefault: null },
            { ID: 'f-emp-salary', Name: 'Salary', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-payroll',
        Name: 'Payroll Runs',
        SchemaName: 'hr',
        BaseView: 'vwPayrollRuns',
        BaseTable: 'PayrollRun',
        ScopeDefault: null,
        Fields: [{ ID: 'f-pay-id', Name: 'ID', ScopeDefault: null }],
    },
    {
        ID: 'ent-mj-queries',
        Name: 'MJ: Queries',
        SchemaName: '__mj',
        BaseView: 'vwQueries',
        BaseTable: 'Query',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-q-id', Name: 'ID', ScopeDefault: null },
            { ID: 'f-q-name', Name: 'Name', ScopeDefault: null },
            { ID: 'f-q-sql', Name: 'SQL', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-mj-users',
        Name: 'MJ: Users',
        SchemaName: '__mj',
        BaseView: 'vwUsers',
        BaseTable: 'User',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-u-id', Name: 'ID', ScopeDefault: null },
            { ID: 'f-u-email', Name: 'Email', ScopeDefault: null },
        ],
    },
];

const TEST_RULES: EntityCatalogRuleSet = {
    SchemaRules: [],
    EntityRules: [{ EntityID: 'ent-payroll', IsIncluded: false }],
    FieldRules: [{ EntityFieldID: 'f-emp-salary', IsIncluded: false }],
};

interface TestSavedQueryStub {
    ID: string;
    Name: string;
    CategoryID: string;
    CategoryPath: string;
    SQL: string;
    UsesTemplate: boolean;
    QueryParameters: MJQueryEntityExtended['QueryParameters'];
    GetPlatformSQL: (platform: DatabasePlatform) => string;
}

function makeSavedQuery(overrides: Partial<TestSavedQueryStub>): MJQueryEntityExtended {
    const defaultSQL = overrides.SQL ?? 'SELECT ID, Name FROM hr.vwEmployees';
    const stub: TestSavedQueryStub = {
        ID: 'q-default',
        Name: 'Default Query',
        CategoryID: 'cat-1',
        CategoryPath: 'Reports/HR',
        SQL: defaultSQL,
        UsesTemplate: false,
        QueryParameters: [],
        GetPlatformSQL: () => defaultSQL,
        ...overrides,
    };
    return stub as MJQueryEntityExtended;
}

describe('IsSkipServiceUser (#81)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(serviceUserModule, 'FindSkipServiceUser').mockReturnValue(SERVICE_USER);
    });

    it('matches by service user ID or canonical service email and rejects other users', () => {
        expect(IsSkipServiceUser(SERVICE_USER)).toBe(true);
        expect(IsSkipServiceUser({ ID: 'SVC-100', Email: 'other@example.com' } as UserInfo)).toBe(true);
        expect(IsSkipServiceUser({ ID: 'different', Email: 'SKIP-SERVICE@SKIP.INTERNAL' } as UserInfo)).toBe(true);
        expect(IsSkipServiceUser(NORMAL_USER)).toBe(false);
        expect(IsSkipServiceUser(null)).toBe(false);
        expect(IsSkipServiceUser(undefined)).toBe(false);
    });
});

describe('CheckSavedQueryAgainstSkipCatalogRules (#81)', () => {
    let queriesList: MJQueryEntityExtended[];

    beforeEach(() => {
        vi.restoreAllMocks();
        ResetCatalogExclusionIndexCache();
        queriesList = [
            makeSavedQuery({ ID: 'q-safe', Name: 'Shared Name', CategoryID: 'cat-safe', CategoryPath: 'Safe', SQL: 'SELECT ID, Name FROM hr.vwEmployees' }),
            makeSavedQuery({ ID: 'q-blocked', Name: 'Shared Name', CategoryID: 'cat-secret', CategoryPath: 'Secret', SQL: 'SELECT ID, Salary FROM hr.vwEmployees' }),
            makeSavedQuery({
                ID: 'q-tmpl',
                Name: 'Filtered Employees',
                CategoryID: 'cat-safe',
                CategoryPath: 'Safe',
                SQL: 'SELECT ID, Name FROM hr.vwEmployees WHERE Name = {{ empName | sqlString }}',
                UsesTemplate: true,
            }),
        ];
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue(TEST_RULES);
        Object.defineProperty(Metadata, 'Provider', {
            configurable: true,
            get: () => ({ Entities: TEST_ENTITIES, PlatformKey: 'sqlserver' }),
        });
        Object.defineProperty(QueryEngine.Instance, 'Queries', {
            configurable: true,
            get: () => queriesList,
        });
        vi.spyOn(QueryEngine.Instance, 'Config').mockResolvedValue(undefined);
    });

    it('disambiguates duplicate query names using CategoryID and validates templated saved queries', async () => {
        const safeRes = await CheckSavedQueryAgainstSkipCatalogRules(
            { QueryName: 'Shared Name', CategoryID: 'cat-safe' },
            'sqlserver',
            SERVICE_USER,
        );
        expect(safeRes.Allowed).toBe(true);

        const blockedRes = await CheckSavedQueryAgainstSkipCatalogRules(
            { QueryName: 'Shared Name', CategoryID: 'cat-secret' },
            'sqlserver',
            SERVICE_USER,
        );
        expect(blockedRes.Allowed).toBe(false);

        const tmplRes = await CheckSavedQueryAgainstSkipCatalogRules(
            { QueryID: 'q-tmpl', Parameters: { empName: 'Alice' } },
            'sqlserver',
            SERVICE_USER,
        );
        expect(tmplRes.Allowed).toBe(true);
    });

    it('force-refreshes QueryEngine once on a cache miss and fails closed if still not found', async () => {
        const configSpy = vi.spyOn(QueryEngine.Instance, 'Config').mockImplementation(async (forceRefresh?: boolean) => {
            if (forceRefresh) {
                queriesList.push(
                    makeSavedQuery({ ID: 'q-fresh', Name: 'Newly Created', SQL: 'SELECT ID, Salary FROM hr.vwEmployees' }),
                );
            }
        });

        const freshBlocked = await CheckSavedQueryAgainstSkipCatalogRules({ QueryID: 'q-fresh' }, 'sqlserver', SERVICE_USER);
        expect(configSpy).toHaveBeenCalledWith(true, SERVICE_USER);
        expect(freshBlocked.Allowed).toBe(false);

        const missingFailClosed = await CheckSavedQueryAgainstSkipCatalogRules({ QueryID: 'q-nonexistent' }, 'sqlserver', SERVICE_USER);
        expect(missingFailClosed.Allowed).toBe(false);
    });
    it('evaluates platform-specific saved query SQL via GetPlatformSQL', async () => {
        queriesList.push(
            makeSavedQuery({
                ID: 'q-pg-override',
                Name: 'Platform Specific',
                SQL: 'SELECT ID, Name FROM hr.vwEmployees',
                GetPlatformSQL: (platform) =>
                    platform === 'postgresql'
                        ? 'SELECT id, salary FROM hr."vwEmployees"'
                        : 'SELECT ID, Name FROM hr.vwEmployees',
            }),
        );

        const mssqlRes = await CheckSavedQueryAgainstSkipCatalogRules({ QueryID: 'q-pg-override' }, 'sqlserver', SERVICE_USER);
        expect(mssqlRes.Allowed).toBe(true);

        const pgRes = await CheckSavedQueryAgainstSkipCatalogRules({ QueryID: 'q-pg-override' }, 'postgresql', SERVICE_USER);
        expect(pgRes.Allowed).toBe(false);
        expect(pgRes.ErrorMessage).toContain('Salary');
    });
});

describe('CreateSkipCatalogEnforcementSchemaTransformer — GraphQL schema wiring & deny-by-default (#81)', () => {
    const resolverHits: Record<string, number> = {};
    let queriesList: MJQueryEntityExtended[];

    function buildTestSchema(): GraphQLSchema {
        const RunQueryResultType = new GraphQLObjectType({
            name: 'RunQueryResult',
            fields: {
                QueryID: { type: new GraphQLNonNull(GraphQLString) },
                QueryName: { type: new GraphQLNonNull(GraphQLString) },
                Success: { type: new GraphQLNonNull(GraphQLBoolean) },
                Results: { type: new GraphQLNonNull(GraphQLString) },
                RowCount: { type: new GraphQLNonNull(GraphQLInt) },
                TotalRowCount: { type: new GraphQLNonNull(GraphQLInt) },
                ExecutionTime: { type: new GraphQLNonNull(GraphQLInt) },
                ErrorMessage: { type: GraphQLString },
            },
        });

        const TestSQLResultType = new GraphQLObjectType({
            name: 'TestSQLResult',
            fields: {
                Success: { type: new GraphQLNonNull(GraphQLBoolean) },
                RowCount: { type: new GraphQLNonNull(GraphQLInt) },
                ExecutionTime: { type: new GraphQLNonNull(GraphQLInt) },
                ErrorMessage: { type: GraphQLString },
            },
        });

        const AdhocInput = new GraphQLInputObjectType({
            name: 'AdhocInput',
            fields: { SQL: { type: new GraphQLNonNull(GraphQLString) } },
        });

        const SavedQueryInput = new GraphQLInputObjectType({
            name: 'SavedQueryInput',
            fields: { QueryID: { type: GraphQLString }, QueryName: { type: GraphQLString } },
        });

        const CacheCheckQueryInput = new GraphQLInputObjectType({
            name: 'CacheCheckQueryInput',
            fields: { params: { type: SavedQueryInput } },
        });

        const baseSchema = new GraphQLSchema({
            query: new GraphQLObjectType({
                name: 'Query',
                fields: {
                    ExecuteAdhocQuery: {
                        type: RunQueryResultType,
                        args: { input: { type: new GraphQLNonNull(AdhocInput) } },
                        resolve: () => {
                            resolverHits['ExecuteAdhocQuery'] = (resolverHits['ExecuteAdhocQuery'] ?? 0) + 1;
                            return {
                                QueryID: '',
                                QueryName: '',
                                Success: true,
                                Results: '[{"ID":"1"}]',
                                RowCount: 1,
                                TotalRowCount: 1,
                                ExecutionTime: 2,
                            };
                        },
                    },
                    TestQuerySQL: {
                        type: TestSQLResultType,
                        args: { input: { type: new GraphQLNonNull(AdhocInput) } },
                        resolve: () => {
                            resolverHits['TestQuerySQL'] = (resolverHits['TestQuerySQL'] ?? 0) + 1;
                            return { Success: true, RowCount: 1, ExecutionTime: 2 };
                        },
                    },
                    GetQueryData: {
                        type: RunQueryResultType,
                        args: { QueryID: { type: new GraphQLNonNull(GraphQLString) } },
                        resolve: () => {
                            resolverHits['GetQueryData'] = (resolverHits['GetQueryData'] ?? 0) + 1;
                            return {
                                QueryID: 'q-safe',
                                QueryName: 'Safe',
                                Success: true,
                                Results: '[]',
                                RowCount: 0,
                                TotalRowCount: 0,
                                ExecutionTime: 1,
                            };
                        },
                    },
                    RunQueriesWithCacheCheck: {
                        type: GraphQLString,
                        args: { input: { type: new GraphQLList(CacheCheckQueryInput) } },
                        resolve: () => {
                            resolverHits['RunQueriesWithCacheCheck'] = (resolverHits['RunQueriesWithCacheCheck'] ?? 0) + 1;
                            return 'ok';
                        },
                    },
                    Employee: {
                        type: GraphQLString,
                        args: { ID: { type: new GraphQLNonNull(GraphQLString) } },
                        resolve: () => {
                            resolverHits['Employee'] = (resolverHits['Employee'] ?? 0) + 1;
                            return 'sensitive-row';
                        },
                    },
                    RunDynamicView: {
                        type: GraphQLString,
                        resolve: () => {
                            resolverHits['RunDynamicView'] = (resolverHits['RunDynamicView'] ?? 0) + 1;
                            return IsSkipRunViewRequest() ? 'in-skip-request' : 'not-in-skip-request';
                        },
                    },
                    GetSkipArtifactContent: {
                        type: GraphQLString,
                        resolve: () => {
                            resolverHits['GetSkipArtifactContent'] = (resolverHits['GetSkipArtifactContent'] ?? 0) + 1;
                            return 'artifact';
                        },
                    },
                    CurrentUser: {
                        type: GraphQLString,
                        resolve: () => {
                            resolverHits['CurrentUser'] = (resolverHits['CurrentUser'] ?? 0) + 1;
                            return 'svc';
                        },
                    },
                },
            }),
        });

        return CreateSkipCatalogEnforcementSchemaTransformer()(baseSchema);
    }

    beforeEach(() => {
        vi.restoreAllMocks();
        ResetCatalogExclusionIndexCache();
        for (const k of Object.keys(resolverHits)) delete resolverHits[k];
        queriesList = [
            makeSavedQuery({ ID: 'q-safe', Name: 'Safe', SQL: 'SELECT ID, Name FROM hr.vwEmployees' }),
            makeSavedQuery({ ID: 'q-blocked', Name: 'Blocked', SQL: 'SELECT ID, Salary FROM hr.vwEmployees' }),
        ];
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue(TEST_RULES);
        vi.spyOn(serviceUserModule, 'FindSkipServiceUser').mockReturnValue(SERVICE_USER);
        Object.defineProperty(Metadata, 'Provider', {
            configurable: true,
            get: () => ({ Entities: TEST_ENTITIES, PlatformKey: 'sqlserver' }),
        });
        Object.defineProperty(QueryEngine.Instance, 'Queries', {
            configurable: true,
            get: () => queriesList,
        });
        vi.spyOn(QueryEngine.Instance, 'Config').mockResolvedValue(undefined);
    });

    it('returns complete non-null RunQueryResult fields when ExecuteAdhocQuery or GetQueryData is blocked', async () => {
        const schema = buildTestSchema();
        const svcCtx = { userPayload: { userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };

        const adhocBlocked = await graphql({
            schema,
            contextValue: svcCtx,
            source: `query { ExecuteAdhocQuery(input: { SQL: "SELECT ID, Salary FROM hr.vwEmployees" }) { QueryID QueryName Success Results RowCount TotalRowCount ExecutionTime ErrorMessage } }`,
        });
        expect(adhocBlocked.errors).toBeUndefined();
        const adhocData = (adhocBlocked.data as Record<string, Record<string, unknown>>)['ExecuteAdhocQuery'];
        expect(adhocData['Success']).toBe(false);
        expect(adhocData['ErrorMessage']).toContain('Salary');
        expect(resolverHits['ExecuteAdhocQuery']).toBeUndefined();

        const savedBlocked = await graphql({
            schema,
            contextValue: svcCtx,
            source: `query { GetQueryData(QueryID: "q-blocked") { QueryID QueryName Success Results RowCount TotalRowCount ExecutionTime ErrorMessage } }`,
        });
        expect(savedBlocked.errors).toBeUndefined();
        const savedData = (savedBlocked.data as Record<string, Record<string, unknown>>)['GetQueryData'];
        expect(savedData['Success']).toBe(false);
        expect(savedData['QueryID']).toBe('q-blocked');
        expect(savedData['ErrorMessage']).toContain('Salary');
        expect(resolverHits['GetQueryData']).toBeUndefined();
    });

    it('unwraps RunQueriesWithCacheCheck { params } items and denies non-allow-listed Query fields for Skip Service Account only', async () => {
        const schema = buildTestSchema();
        const svcCtx = { userPayload: { userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };
        const normalCtx = { userPayload: { userRecord: NORMAL_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };

        // RunQueriesWithCacheCheck blocks excluded query inside { params }
        const cacheBlocked = await graphql({
            schema,
            contextValue: svcCtx,
            source: `query { RunQueriesWithCacheCheck(input: [{ params: { QueryID: "q-blocked" } }]) }`,
        });
        expect(cacheBlocked.errors?.[0]?.message).toContain('Salary');
        expect(resolverHits['RunQueriesWithCacheCheck']).toBeUndefined();

        // Generated per-entity resolver Employee(ID) is denied for Skip Service Account
        const empDenied = await graphql({
            schema,
            contextValue: svcCtx,
            source: `query { Employee(ID: "1") }`,
        });
        expect(empDenied.errors?.[0]?.message).toContain('not permitted for the Skip Service Account');
        expect(resolverHits['Employee']).toBeUndefined();

        // Same generated resolver works normally for regular MJ Explorer users
        const empAllowedForUser = await graphql({
            schema,
            contextValue: normalCtx,
            source: `query { Employee(ID: "1") }`,
        });
        expect(empAllowedForUser.errors).toBeUndefined();
        expect(empAllowedForUser.data?.['Employee']).toBe('sensitive-row');

        // Allow-listed CurrentUser succeeds for Skip Service Account
        const currentUserOk = await graphql({
            schema,
            contextValue: svcCtx,
            source: `query { CurrentUser }`,
        });
        expect(currentUserOk.errors).toBeUndefined();
        expect(currentUserOk.data?.['CurrentUser']).toBe('svc');
    });

    it('reuses the cached exclusion index when LoadEntityCatalogRules returns the same rule object', async () => {
        const schema = buildTestSchema();
        const svcCtx = { userPayload: { userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };

        const loadSpy = vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue(TEST_RULES);
        await graphql({ schema, contextValue: svcCtx, source: `query { TestQuerySQL(input: { SQL: "SELECT ID FROM hr.vwEmployees" }) { Success } }` });
        await graphql({ schema, contextValue: svcCtx, source: `query { TestQuerySQL(input: { SQL: "SELECT Name FROM hr.vwEmployees" }) { Success } }` });
        expect(loadSpy).toHaveBeenCalledTimes(2);
        expect(resolverHits['TestQuerySQL']).toBe(2);
    });

    it('wires SkipMiddleware.PreRunView to EnforceSkipRunViewCatalogRules inside Skip RunView requests and skips internal config reads', async () => {
        const mw = new SkipMiddleware();
        await expect(
            RunAsSkipRunViewRequest(() => mw.PreRunView({ EntityName: 'Payroll Runs' }, SERVICE_USER)),
        ).rejects.toThrow(/excluded from Skip Data Access/i);
        const constrained = await RunAsSkipRunViewRequest(() => mw.PreRunView({ EntityName: 'Employees' }, SERVICE_USER));
        expect(constrained.Fields).toEqual(['ID', 'Name']);

        // Reads MJ makes as the Skip user outside a Skip RunView request (CreateQueryExtended's category lookup) are not checked
        const mjBookkeeping = await mw.PreRunView({ EntityName: 'Payroll Runs' }, SERVICE_USER);
        expect(mjBookkeeping.EntityName).toBe('Payroll Runs');

        // Internal Skip config reads skip RunView enforcement so rule loaders do not recurse
        const internalResult = await RunAsSkipRunViewRequest(() =>
            RunAsInternalSkipConfigRead(() => mw.PreRunView({ EntityName: 'Payroll Runs' }, SERVICE_USER)),
        );
        expect(internalResult.EntityName).toBe('Payroll Runs');
    });

    it('runs RunView fields inside the Skip RunView request scope for the Skip Service Account only, and permits GetSkipArtifactContent', async () => {
        const schema = buildTestSchema();
        const svcCtx = { userPayload: { userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };
        const userCtx = { userPayload: { userRecord: NORMAL_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };

        const svc = await graphql({ schema, contextValue: svcCtx, source: `query { RunDynamicView GetSkipArtifactContent }` });
        expect(svc.errors).toBeUndefined();
        expect(svc.data?.['RunDynamicView']).toBe('in-skip-request');
        expect(svc.data?.['GetSkipArtifactContent']).toBe('artifact');

        const user = await graphql({ schema, contextValue: userCtx, source: `query { RunDynamicView }` });
        expect(user.data?.['RunDynamicView']).toBe('not-in-skip-request');
    });

    it('lets the Skip Service Account read MJ: Queries despite the default __mj exclusion, but not other __mj entities, explicitly excluded MJ: Queries, or other entities through its filter', async () => {
        const mw = new SkipMiddleware();
        const inSkip = <T>(fn: () => Promise<T>): Promise<T> => RunAsSkipRunViewRequest(fn);

        const landedSave = await inSkip(() =>
            mw.PreRunView({ EntityName: 'MJ: Queries', ExtraFilter: "Name IN ('Top Members')", Fields: ['ID', 'Name', 'SQL'] }, SERVICE_USER),
        );
        expect(landedSave.EntityName).toBe('MJ: Queries');

        await expect(inSkip(() => mw.PreRunView({ EntityName: 'MJ: Users', Fields: ['ID'] }, SERVICE_USER))).rejects.toThrow(
            /excluded from Skip Data Access/i,
        );
        await expect(
            inSkip(() => mw.PreRunView({ EntityName: 'MJ: Queries', ExtraFilter: 'Name IN (SELECT Salary FROM hr.vwEmployees)' }, SERVICE_USER)),
        ).rejects.toThrow(/Salary/i);

        ResetCatalogExclusionIndexCache();
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue({
            ...TEST_RULES,
            EntityRules: [...TEST_RULES.EntityRules, { EntityID: 'ent-mj-queries', IsIncluded: false }],
        });
        await expect(inSkip(() => mw.PreRunView({ EntityName: 'MJ: Queries', Fields: ['ID'] }, SERVICE_USER))).rejects.toThrow(
            /excluded from Skip Data Access/i,
        );
    });

    it('wires SkipMiddleware.PostRunView to strip excluded fields from Skip RunView rows without touching frozen rows or other callers', async () => {
        const mw = new SkipMiddleware();
        const frozenRow = Object.freeze({ ID: 'e1', Name: 'Alice', Salary: 100 });
        const result = { Success: true, Results: [frozenRow], RowCount: 1, TotalRowCount: 1, ExecutionTime: 1, ErrorMessage: '', UserViewRunID: '' };

        const stripped = await RunAsSkipRunViewRequest(() => mw.PostRunView({ EntityName: 'Employees' }, result, SERVICE_USER));
        expect(stripped.Results).toEqual([{ ID: 'e1', Name: 'Alice' }]);
        expect(frozenRow.Salary).toBe(100);

        expect(await mw.PostRunView({ EntityName: 'Employees' }, result, SERVICE_USER)).toBe(result);
        expect(await RunAsSkipRunViewRequest(() => mw.PostRunView({ EntityName: 'Employees' }, result, NORMAL_USER))).toBe(result);

        const entityRow = { ID: 'e1', Salary: 100, GetAll: () => ({}) };
        await expect(
            RunAsSkipRunViewRequest(() => mw.PostRunView({ EntityName: 'Employees' }, { ...result, Results: [entityRow] }, SERVICE_USER)),
        ).rejects.toThrow(/entity-object rows/i);
    });

    it('resolves saved UserView EntityID and validates stored view clauses in SkipMiddleware.PreRunView', async () => {
        const mw = new SkipMiddleware();
        vi.spyOn(ViewInfo, 'GetViewEntity').mockImplementation(async (viewId: string) => {
            if (viewId === 'view-payroll') {
                return { ID: 'view-payroll', EntityID: 'ent-payroll', WhereClause: null, SmartFilterWhereClause: null, OrderByClause: '' } as MJUserViewEntityExtended;
            }
            if (viewId === 'view-emp-salary-filter') {
                return { ID: 'view-emp-salary-filter', EntityID: 'ent-emp', WhereClause: 'Salary > 100000', SmartFilterWhereClause: null, OrderByClause: '' } as MJUserViewEntityExtended;
            }
            if (viewId === 'view-emp-safe') {
                return { ID: 'view-emp-safe', EntityID: 'ent-emp', WhereClause: "Name = 'Alice'", SmartFilterWhereClause: null, OrderByClause: 'Name ASC' } as MJUserViewEntityExtended;
            }
            throw new Error(`View ${viewId} not found`);
        });

        // Excluded entity referenced by ViewID is blocked even if a different EntityName is supplied
        await expect(
            RunAsSkipRunViewRequest(() => mw.PreRunView({ EntityName: 'Employees', ViewID: 'view-payroll' }, SERVICE_USER)),
        ).rejects.toThrow(/excluded from Skip Data Access/i);

        // Saved view whose stored WhereClause references an excluded field is blocked
        await expect(
            RunAsSkipRunViewRequest(() => mw.PreRunView({ ViewID: 'view-emp-salary-filter' }, SERVICE_USER)),
        ).rejects.toThrow(/Salary/i);

        // Unresolvable ViewID fails closed
        await expect(
            RunAsSkipRunViewRequest(() => mw.PreRunView({ ViewID: 'view-missing' }, SERVICE_USER)),
        ).rejects.toThrow(/fail closed/i);

        // Safe saved view on allowed entity succeeds and constrains omitted Fields
        const safeView = await RunAsSkipRunViewRequest(() => mw.PreRunView({ ViewID: 'view-emp-safe' }, SERVICE_USER));
        expect(safeView.Fields).toEqual(['ID', 'Name']);
    });
});

describe('Resolver call-site enforcement without mocking the catalog guard (#81)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        ResetCatalogExclusionIndexCache();
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue(TEST_RULES);
        Object.defineProperty(Metadata, 'Provider', {
            configurable: true,
            get: () => ({ Entities: TEST_ENTITIES, PlatformKey: 'sqlserver' }),
        });
        vi.spyOn(QueryEngine.Instance, 'Config').mockResolvedValue(undefined);
        Object.defineProperty(QueryEngine.Instance, 'Queries', {
            configurable: true,
            get: () => [],
        });
    });

    it('TestAndProfileQuerySQLResolver blocks excluded SQL before running the query', async () => {
        const resolver = new TestAndProfileQuerySQLResolver();
        vi.spyOn(
            resolver as unknown as { CheckAPIKeyScopeAuthorization: () => Promise<boolean> },
            'CheckAPIKeyScopeAuthorization',
        ).mockResolvedValue(true);

        const provider = { PlatformKey: 'sqlserver' };
        const fakeCtx = {
            userPayload: { apiKeyHash: 'svc-key-hash', userRecord: SERVICE_USER },
            providers: [{ type: 'Read-Only', provider }],
        };

        const res = await resolver.TestAndProfileQuerySQL(
            { SQL: 'SELECT ID, Salary FROM hr.vwEmployees' },
            fakeCtx as never,
        );
        expect(res.Success).toBe(false);
        expect(res.ErrorMessage).toContain('Salary');
    });

    it('TestQuerySQLBatchResolver blocks excluded SQL items before invoking TestQuerySQLResolver', async () => {
        const resolver = new TestQuerySQLBatchResolver();
        vi.spyOn(
            resolver as unknown as { CheckAPIKeyScopeAuthorization: () => Promise<boolean> },
            'CheckAPIKeyScopeAuthorization',
        ).mockResolvedValue(true);

        const innerMock = vi.fn().mockResolvedValue({ Success: true, RowCount: 1, ExecutionTime: 1 });
        (resolver as unknown as { testQuerySQL: { TestQuerySQL: typeof innerMock } }).testQuerySQL = {
            TestQuerySQL: innerMock,
        };

        const provider = { PlatformKey: 'sqlserver' };
        const fakeCtx = {
            userPayload: { apiKeyHash: 'svc-key-hash', userRecord: SERVICE_USER },
            providers: [{ type: 'Read-Only', provider }],
        };

        const batch = await resolver.TestQuerySQLBatch(
            {
                Items: [
                    { SQL: 'SELECT ID, Name FROM hr.vwEmployees' },
                    { SQL: 'SELECT ID, Salary FROM hr.vwEmployees' },
                ],
            },
            fakeCtx as never,
        );
        expect(batch.Success).toBe(true);
        expect(batch.Results[0].Success).toBe(true);
        expect(batch.Results[1].Success).toBe(false);
        expect(batch.Results[1].ErrorMessage).toContain('Salary');
        expect(innerMock).toHaveBeenCalledTimes(1);
    });

    it('blocks non-read-only, cross-database, and TVF SQL, denies per-entity Query fields, and enforces Mutation allowlist even with no exclusions', async () => {
        ResetCatalogExclusionIndexCache();
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue({
            SchemaRules: [],
            EntityRules: [],
            FieldRules: [],
        });

        const schema = CreateSkipCatalogEnforcementSchemaTransformer()(
            new GraphQLSchema({
                query: new GraphQLObjectType({
                    name: 'Query',
                    fields: {
                        AllEmployees: { type: GraphQLString, resolve: () => 'ok' },
                        TestQuerySQL: {
                            type: new GraphQLObjectType({
                                name: 'TRes',
                                fields: {
                                    Success: { type: GraphQLBoolean },
                                    RowCount: { type: GraphQLInt },
                                    ExecutionTime: { type: GraphQLInt },
                                    ErrorMessage: { type: GraphQLString },
                                },
                            }),
                            args: {
                                input: {
                                    type: new GraphQLInputObjectType({
                                        name: 'TIn',
                                        fields: { SQL: { type: new GraphQLNonNull(GraphQLString) } },
                                    }),
                                },
                            },
                            resolve: () => ({ Success: true, RowCount: 1, ExecutionTime: 1 }),
                        },
                    },
                }),
                mutation: new GraphQLObjectType({
                    name: 'Mutation',
                    fields: {
                        CreateQueryExtended: { type: GraphQLString, resolve: () => 'created' },
                        CreateMJUser: { type: GraphQLString, resolve: () => 'user-created' },
                    },
                }),
            }),
        );

        const svcCtx = { userPayload: { apiKeyHash: 'h', userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };
        const userCtx = { userPayload: { userRecord: NORMAL_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] };

        // Per-entity Query field denied for Skip service account even with zero exclusions
        const deniedQuery = await graphql({ schema, source: '{ AllEmployees }', contextValue: svcCtx });
        expect(deniedQuery.errors?.[0]?.message).toContain('not permitted for the Skip Service Account');

        // Structural SQL check (cross-database ref) blocked even with zero exclusions
        const crossDb = await graphql({
            schema,
            source: '{ TestQuerySQL(input: { SQL: "SELECT * FROM OtherDB.dbo.Users" }) { Success ErrorMessage } }',
            contextValue: svcCtx,
        });
        expect((crossDb.data?.TestQuerySQL as { Success: boolean }).Success).toBe(false);
        expect((crossDb.data?.TestQuerySQL as { ErrorMessage: string }).ErrorMessage).toContain('Cross-database');

        // Mutation allowlist: CreateQueryExtended allowed, CreateMJUser denied for Skip service account; normal user unaffected
        const allowedMut = await graphql({ schema, source: 'mutation { CreateQueryExtended }', contextValue: svcCtx });
        expect(allowedMut.errors).toBeUndefined();
        expect(allowedMut.data?.CreateQueryExtended).toBe('created');

        const deniedMut = await graphql({ schema, source: 'mutation { CreateMJUser }', contextValue: svcCtx });
        expect(deniedMut.errors?.[0]?.message).toContain('not permitted for the Skip Service Account');

        const normalUserMut = await graphql({ schema, source: 'mutation { CreateMJUser }', contextValue: userCtx });
        expect(normalUserMut.errors).toBeUndefined();
        expect(normalUserMut.data?.CreateMJUser).toBe('user-created');
    });

    it('GetSkipCatalogItems omits queries whose SQL references excluded entities or fields', async () => {
        Object.defineProperty(QueryEngine.Instance, 'Queries', {
            configurable: true,
            get: () => [
                makeSavedQuery({ ID: 'q-safe', Name: 'Safe', CategoryID: 'cat-1', CategoryPath: 'Safe', SQL: 'SELECT ID, Name FROM hr.vwEmployees' }),
                makeSavedQuery({ ID: 'q-secret', Name: 'Secret', CategoryID: 'cat-1', CategoryPath: 'Safe', SQL: 'SELECT ID, Salary FROM hr.vwEmployees' }),
            ],
        });
        Object.defineProperty(QueryEngine.Instance, 'Categories', {
            configurable: true,
            get: () => [{ ID: 'cat-1', Name: 'Safe', ParentID: null }],
        });
        vi.spyOn(QueryEngine.Instance, 'GetQueryFields').mockReturnValue([]);
        vi.spyOn(QueryEngine.Instance, 'GetQueryParameters').mockReturnValue([]);

        const resolver = new GetSkipCatalogItemsResolver();
        vi.spyOn(
            resolver as unknown as { CheckAPIKeyScopeAuthorization: () => Promise<boolean> },
            'CheckAPIKeyScopeAuthorization',
        ).mockResolvedValue(true);

        const res = await resolver.GetSkipCatalogItems(
            { Requests: [{ ID: 'q-safe' }, { ID: 'q-secret' }] },
            { userPayload: { apiKeyHash: 'h', userRecord: SERVICE_USER }, providers: [{ provider: { PlatformKey: 'sqlserver' } }] } as never,
        );
        expect(res.Success).toBe(true);
        const items = JSON.parse(res.Items ?? '[]') as Array<{ id: string }>;
        const notFound = JSON.parse(res.NotFound ?? '[]') as Array<{ ID?: string }>;
        expect(items.map((i) => i.id)).toEqual(['q-safe']);
        expect(notFound).toContainEqual({ ID: 'q-secret' });
    });
});
