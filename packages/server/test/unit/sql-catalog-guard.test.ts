import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { EntityInfo, UserInfo } from '@memberjunction/core';
import {
    BuildCatalogExclusionIndex,
    CheckSQLAgainstSkipCatalogRules,
    EnforceSkipRunViewCatalogRules,
    PlatformToParserDialect,
    ResetCatalogExclusionIndexCache,
    ValidateRunViewAgainstCatalogRules,
    ValidateSQLAgainstCatalogRules,
} from '../../src/sql-catalog-guard.js';
import { EMPTY_ENTITY_CATALOG_RULES, type EntityCatalogRuleSet } from '../../src/entity-catalog-rules.js';
import { RunAsInternalSkipConfigRead, RunAsSkipRunViewRequest } from '../../src/internal-skip-read-context.js';
import { QueryEngine } from '@memberjunction/core-entities';
import * as catalogRulesModule from '../../src/entity-catalog-rules.js';
import * as serviceUserModule from '../../src/skip-service-user.js';
import { Metadata } from '@memberjunction/core';

type TestEntity = Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'BaseView' | 'BaseTable' | 'ScopeDefault'> & {
    readonly Fields: readonly { ID: string; Name: string; ScopeDefault?: string | null; IncludeInUserSearchAPI?: boolean }[];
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
            { ID: 'f-emp-id', Name: 'ID', ScopeDefault: null, IncludeInUserSearchAPI: false },
            { ID: 'f-emp-name', Name: 'Name', ScopeDefault: null, IncludeInUserSearchAPI: true },
            { ID: 'f-emp-dept', Name: 'Department', ScopeDefault: null, IncludeInUserSearchAPI: true },
            { ID: 'f-emp-salary', Name: 'Salary', ScopeDefault: null, IncludeInUserSearchAPI: true },
            { ID: 'f-emp-ssn', Name: 'SSN', ScopeDefault: null, IncludeInUserSearchAPI: false },
        ],
    },
    {
        ID: 'ent-payroll',
        Name: 'Payroll Runs',
        SchemaName: 'hr',
        BaseView: 'vwPayrollRuns',
        BaseTable: 'PayrollRun',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-pay-id', Name: 'ID', ScopeDefault: null },
            { ID: 'f-pay-name', Name: 'Name', ScopeDefault: null },
            { ID: 'f-pay-amt', Name: 'GrossAmount', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-dept',
        Name: 'Departments',
        SchemaName: 'hr',
        BaseView: 'vwDepartments',
        BaseTable: 'Department',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-dept-id', Name: 'ID', ScopeDefault: null, IncludeInUserSearchAPI: false },
            { ID: 'f-dept-name', Name: 'Name', ScopeDefault: null, IncludeInUserSearchAPI: true },
        ],
    },
    {
        ID: 'ent-notes',
        Name: 'Public Notes',
        SchemaName: 'hr',
        BaseView: 'vwPublicNotes',
        BaseTable: 'PublicNote',
        ScopeDefault: null,
        Fields: [
            { ID: 'f-note-id', Name: 'ID', ScopeDefault: null, IncludeInUserSearchAPI: false },
            { ID: 'f-note-title', Name: 'Title', ScopeDefault: null, IncludeInUserSearchAPI: true },
            { ID: 'f-note-secret', Name: 'InternalTag', ScopeDefault: null, IncludeInUserSearchAPI: false },
        ],
    },
];

const TEST_RULES: EntityCatalogRuleSet = {
    SchemaRules: [],
    EntityRules: [{ EntityID: 'ent-payroll', IsIncluded: false }],
    FieldRules: [
        { EntityFieldID: 'f-emp-salary', IsIncluded: false },
        { EntityFieldID: 'f-emp-ssn', IsIncluded: false },
        { EntityFieldID: 'f-note-secret', IsIncluded: false },
    ],
};

const TSQL = PlatformToParserDialect('sqlserver');
const PG = PlatformToParserDialect('postgresql');
const SERVICE_USER = { ID: 'svc-skip-1', Email: 'skip-service@skip.internal', Name: 'Skip Service' } as UserInfo;
const NORMAL_USER = { ID: 'user-normal-1', Email: 'alice@example.com', Name: 'Alice' } as UserInfo;

describe('ValidateSQLAgainstCatalogRules — allow-list AST enforcement (#81)', () => {
    const index = BuildCatalogExclusionIndex(TEST_ENTITIES, TEST_RULES, { excludeSchemas: [] });

    it('allows queries on included entities and included fields on both SQL Server and PostgreSQL', () => {
        expect(
            ValidateSQLAgainstCatalogRules(
                'SELECT e.ID, e.Name, d.Name AS DeptName FROM hr.vwEmployees e JOIN hr.vwDepartments d ON e.Department = d.Name WHERE d.Name = \'Engineering\'',
                TSQL,
                index,
            ).Allowed,
        ).toBe(true);

        expect(
            ValidateSQLAgainstCatalogRules(
                'SELECT e."ID", e."Name", d."Name" FROM hr."vwEmployees" e JOIN hr."vwDepartments" d ON e."Department" = d."Name"',
                PG,
                index,
            ).Allowed,
        ).toBe(true);
    });

    it('allows COUNT(*), single-quoted string literals matching excluded field names, and SELECT * on fully-included entities', () => {
        expect(ValidateSQLAgainstCatalogRules('SELECT COUNT(*) AS Cnt FROM hr.vwEmployees', TSQL, index).Allowed).toBe(true);
        expect(ValidateSQLAgainstCatalogRules('SELECT COUNT(*) AS Cnt FROM hr."vwEmployees"', PG, index).Allowed).toBe(true);
        expect(ValidateSQLAgainstCatalogRules("SELECT ID, 'Salary' AS Label FROM hr.vwEmployees", TSQL, index).Allowed).toBe(true);
        expect(ValidateSQLAgainstCatalogRules('SELECT * FROM hr.vwDepartments', TSQL, index).Allowed).toBe(true);
    });

    it('blocks excluded entities and excluded fields in SELECT, WHERE, JOIN ON, GROUP BY, HAVING, ORDER BY, CTEs, derived tables, and UNION', () => {
        const blockedTSQL = [
            'SELECT ID, GrossAmount FROM hr.vwPayrollRuns',
            'SELECT ID, Salary FROM hr.vwEmployees',
            'SELECT * FROM hr.vwEmployees',
            'SELECT e.* FROM hr.vwEmployees e',
            'SELECT ID FROM hr.vwEmployees WHERE Salary > 100000',
            'SELECT e.ID FROM hr.vwEmployees e JOIN hr.vwDepartments d ON e.SSN = d.Name',
            'SELECT Department, COUNT(*) FROM hr.vwEmployees GROUP BY Department, Salary',
            'SELECT Department FROM hr.vwEmployees GROUP BY Department HAVING MAX(Salary) > 100000',
            'SELECT ID FROM hr.vwEmployees ORDER BY Salary DESC',
            'WITH emp AS (SELECT ID, Salary FROM hr.vwEmployees) SELECT ID FROM emp',
            'SELECT sub.ID FROM (SELECT ID, SSN FROM hr.vwEmployees) sub',
            'SELECT ID FROM hr.vwDepartments UNION ALL SELECT Salary FROM hr.vwEmployees',
        ];
        for (const sql of blockedTSQL) {
            const res = ValidateSQLAgainstCatalogRules(sql, TSQL, index);
            expect(res.Allowed, `Expected blocked (TSQL): ${sql}`).toBe(false);
        }
    });

    it('blocks SQL Server quoted identifiers, VALUES, correlated wildcards, table-valued functions, PIVOT, alias shadowing, and COUNT(*) OVER', () => {
        const cases = [
            'SELECT ID, "Salary", "SSN" FROM hr.vwEmployees',
            'SELECT ID FROM hr.vwEmployees WHERE "Salary" > 100000',
            'SELECT ID FROM hr.vwEmployees ORDER BY "Salary" DESC',
            'SELECT e.ID, v.s FROM hr.vwEmployees e CROSS APPLY (VALUES (e.SSN)) v(s)',
            'SELECT x.* FROM hr.vwEmployees e CROSS APPLY (SELECT e.*) x',
            'SELECT * FROM OPENJSON((SELECT * FROM hr.vwEmployees FOR JSON PATH))',
            'SELECT * FROM OPENJSON((SELECT * FROM hr.vwPayrollRuns FOR JSON PATH))',
            'SELECT p.[A], p.[B] FROM hr.vwEmployees PIVOT (MAX(Salary) FOR Department IN ([A],[B])) p',
            'SELECT vwDepartments.Salary, vwDepartments.SSN FROM hr.vwEmployees AS vwDepartments LEFT JOIN hr.vwDepartments AS d ON 1=0',
            'SELECT ID, COUNT(*) OVER (PARTITION BY Salary) FROM hr.vwEmployees',
        ];
        for (const sql of cases) {
            const res = ValidateSQLAgainstCatalogRules(sql, TSQL, index);
            expect(res.Allowed, `Expected blocked (TSQL): ${sql}`).toBe(false);
        }
    });

    it('blocks PostgreSQL whole-row references, LATERAL correlated wildcards, table functions, alias shadowing, COUNT(*) FILTER, and DISTINCT ON', () => {
        const cases = [
            'SELECT e FROM hr."vwEmployees" e',
            'SELECT row_to_json(e) FROM hr."vwEmployees" e',
            'SELECT to_jsonb(e) FROM hr."vwEmployees" e',
            'SELECT json_agg(e) FROM hr."vwEmployees" e',
            'SELECT e::text FROM hr."vwEmployees" e',
            'SELECT "vwEmployees" FROM hr."vwEmployees"',
            'SELECT x.* FROM hr."vwEmployees" e CROSS JOIN LATERAL (SELECT e.*) x',
            'SELECT * FROM json_to_recordset((SELECT json_agg(e) FROM hr."vwEmployees" e)) AS t("Salary" int, "SSN" text)',
            'SELECT * FROM unnest(ARRAY(SELECT "Salary" FROM hr."vwEmployees"))',
            'SELECT "vwDepartments"."Salary" FROM hr."vwEmployees" AS "vwDepartments" LEFT JOIN hr."vwDepartments" AS d ON false',
            'SELECT COUNT(*) FILTER (WHERE "Salary" > 100000) FROM hr."vwEmployees"',
            'SELECT DISTINCT ON ("Salary") "ID" FROM hr."vwEmployees"',
        ];
        for (const sql of cases) {
            const res = ValidateSQLAgainstCatalogRules(sql, PG, index);
            expect(res.Allowed, `Expected blocked (PG): ${sql}`).toBe(false);
        }
    });

    it('refuses unknown sources, system catalogs, synonyms, and three-part cross-database references (allow-list)', () => {
        const cases: Array<[string, typeof TSQL]> = [
            ['SELECT * FROM sys.tables', TSQL],
            ['SELECT * FROM INFORMATION_SCHEMA.TABLES', TSQL],
            ['SELECT * FROM hr.vwCustomReportingView', TSQL],
            ['SELECT * FROM otherdb.hr.vwEmployees', TSQL],
            ['SELECT * FROM pg_catalog.pg_tables', PG],
            ['SELECT * FROM public.unknown_synonym', PG],
        ];
        for (const [sql, dialect] of cases) {
            const res = ValidateSQLAgainstCatalogRules(sql, dialect, index);
            expect(res.Allowed, `Expected blocked (allow-list): ${sql}`).toBe(false);
        }
    });

    it('fails closed on unparseable SQL when exclusions exist, and allows clean queries when no exclusions exist', () => {
        const unparseable = ValidateSQLAgainstCatalogRules('SELECT ((( FROM ???', TSQL, index);
        expect(unparseable.Allowed).toBe(false);

        const openIndex = BuildCatalogExclusionIndex(TEST_ENTITIES, EMPTY_ENTITY_CATALOG_RULES, { excludeSchemas: [] });
        expect(openIndex.HasAnyExclusions).toBe(false);
        expect(ValidateSQLAgainstCatalogRules('SELECT * FROM hr.vwPayrollRuns', TSQL, openIndex).Allowed).toBe(true);
    });
});

describe('ValidateSQLAgainstCatalogRules — SqlDocument regressions from the #86 review', () => {
    const index = BuildCatalogExclusionIndex(TEST_ENTITIES, TEST_RULES, { excludeSchemas: [] });
    const allowed = (sql: string, dialect = TSQL): boolean => ValidateSQLAgainstCatalogRules(sql, dialect, index).Allowed;

    it('blocks excluded columns written in brackets where the old parser renamed them (OPTION hints, bracketed CTE names)', () => {
        for (const sql of [
            'SELECT e.[Salary] FROM hr.vwEmployees e OPTION (RECOMPILE)',
            "SELECT e.ID FROM hr.vwEmployees e WHERE e.[SSN] LIKE '1%' OPTION (RECOMPILE)",
            'WITH [Pay Data] AS (SELECT e.[Salary] FROM hr.vwEmployees e) SELECT p.* FROM [Pay Data] p',
        ]) {
            expect(allowed(sql), `Expected blocked: ${sql}`).toBe(false);
        }
    });

    it('allows MJ composition output (a bracketed __cte_ name over included columns) and blocks it over excluded ones', () => {
        const composed = (column: string): string =>
            `WITH [__cte_Employee_Directory_abc123] AS (\nSELECT [e].[ID], [e].[${column}] FROM [hr].[vwEmployees] [e] WHERE 1=1\n)\n` +
            `SELECT x.ID, COUNT(*) AS N FROM [__cte_Employee_Directory_abc123] x GROUP BY x.ID`;
        expect(allowed(composed('Name'))).toBe(true);
        expect(allowed(composed('Salary'))).toBe(false);
    });

    it('reads T-SQL the old parser refused: STRING_AGG WITHIN GROUP, TRY_CAST, AT TIME ZONE, TOP WITH TIES, recursive CTEs, ORDER BY output aliases', () => {
        for (const sql of [
            "SELECT e.Department, STRING_AGG(e.Name, ', ') WITHIN GROUP (ORDER BY e.Name) AS Names FROM hr.vwEmployees e GROUP BY e.Department",
            'SELECT TRY_CAST(e.ID AS INT) AS N FROM hr.vwEmployees e',
            "SELECT GETDATE() AT TIME ZONE 'UTC' AS T, e.Name FROM hr.vwEmployees e",
            'SELECT TOP 5 WITH TIES e.Name FROM hr.vwEmployees e ORDER BY e.Name',
            'WITH Years AS (SELECT 2020 AS Y UNION ALL SELECT Y + 1 FROM Years WHERE Y < 2025) SELECT y.Y, COUNT(e.ID) AS N FROM Years y LEFT JOIN hr.vwEmployees e ON 1 = 1 GROUP BY y.Y',
            'SELECT e.Name AS Salary FROM hr.vwEmployees e ORDER BY Salary',
        ]) {
            expect(allowed(sql), `Expected allowed: ${sql}`).toBe(true);
        }
        expect(allowed("SELECT STRING_AGG(e.Name, ', ') WITHIN GROUP (ORDER BY e.Salary) FROM hr.vwEmployees e")).toBe(false);
        expect(allowed('SELECT TRY_CAST(e.SSN AS INT) FROM hr.vwEmployees e')).toBe(false);
    });

    it('blocks an unqualified column that resolves to the outer query, and CHECKSUM(*) whole-row reads', () => {
        expect(allowed('SELECT (SELECT TOP 1 Salary FROM hr.vwDepartments d) AS S FROM hr.vwEmployees e')).toBe(false);
        expect(allowed('SELECT (SELECT TOP 1 Name FROM hr.vwDepartments d) AS S FROM hr.vwEmployees e')).toBe(true);
        expect(allowed('SELECT CHECKSUM(*) FROM hr.vwEmployees')).toBe(false);
    });

    it('reads PostgreSQL ordered aggregates', () => {
        expect(allowed('SELECT json_agg(e."Name" ORDER BY e."Name") FROM hr."vwEmployees" e', PG)).toBe(true);
        expect(allowed('SELECT json_agg(e."Name" ORDER BY e."Salary") FROM hr."vwEmployees" e', PG)).toBe(false);
    });
});

describe('CheckSQLAgainstSkipCatalogRules — rendered templates, inline deps, and fail-closed (#81)', () => {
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

    it('allows parameterized queries and {% if %} blocks on both SQL Server and PostgreSQL after rendering', async () => {
        const tsqlRes = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT ID, Name FROM hr.vwEmployees WHERE 1=1 {% if dept %} AND Department = {{ dept | sqlString }} {% endif %}',
                Parameters: { dept: 'Engineering' },
                UsesTemplate: true,
            },
            'sqlserver',
            SERVICE_USER,
        );
        expect(tsqlRes.Allowed).toBe(true);

        const pgRes = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT "ID", "Name" FROM hr."vwEmployees" WHERE 1=1 {% if dept %} AND "Department" = {{ dept | sqlString }} {% endif %}',
                Parameters: { dept: 'Sales' },
                UsesTemplate: true,
            },
            'postgresql',
            SERVICE_USER,
        );
        expect(pgRes.Allowed).toBe(true);
    });

    it('blocks templated SQL that renders an excluded field (including Nunjucks expression assembly)', async () => {
        const assembled = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT ID, {{ "Sal" + "ary" }} FROM hr.vwEmployees',
                Parameters: {},
                UsesTemplate: true,
            },
            'sqlserver',
            SERVICE_USER,
        );
        expect(assembled.Allowed).toBe(false);

        const conditionalPG = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT "ID" FROM hr."vwEmployees" WHERE 1=1 {% if minSal %} AND "Salary" > {{ minSal | sqlNumber }} {% endif %}',
                Parameters: { minSal: '100000' },
                UsesTemplate: true,
            },
            'postgresql',
            SERVICE_USER,
        );
        expect(conditionalPG.Allowed).toBe(false);
    });

    it('validates templated inline dependencies on both platforms and blocks excluded columns inside them', async () => {
        const cleanDep = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT ID, Name FROM {{query:"Inline/EmpBase(dept=dept)"}}',
                Parameters: { dept: 'Engineering' },
                UsesTemplate: true,
                Dependencies: [
                    {
                        Name: 'EmpBase',
                        CategoryPath: 'Inline',
                        SQL: 'SELECT ID, Name FROM hr.vwEmployees WHERE Department = {{ dept | sqlString }}',
                        UsesTemplate: true,
                    },
                ],
            },
            'sqlserver',
            SERVICE_USER,
        );
        expect(cleanDep.Allowed).toBe(true);

        const blockedDepPG = await CheckSQLAgainstSkipCatalogRules(
            {
                SQL: 'SELECT "ID" FROM {{query:"Inline/EmpBase(dept=dept)"}}',
                Parameters: { dept: 'Engineering' },
                UsesTemplate: true,
                Dependencies: [
                    {
                        Name: 'EmpBase',
                        CategoryPath: 'Inline',
                        SQL: 'SELECT "ID", "Salary" FROM hr."vwEmployees" WHERE "Department" = {{ dept | sqlString }}',
                        UsesTemplate: true,
                    },
                ],
            },
            'postgresql',
            SERVICE_USER,
        );
        expect(blockedDepPG.Allowed).toBe(false);
    });

    it('fails closed on unresolved {{query:"..."}} references and when LoadEntityCatalogRules throws', async () => {
        const missingRef = await CheckSQLAgainstSkipCatalogRules(
            { SQL: 'SELECT * FROM {{query:"Reports/DoesNotExist"}}' },
            'sqlserver',
            SERVICE_USER,
        );
        expect(missingRef.Allowed).toBe(false);

        ResetCatalogExclusionIndexCache();
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockRejectedValue(new Error('DB connection lost'));
        const loadFailed = await CheckSQLAgainstSkipCatalogRules(
            { SQL: 'SELECT ID FROM hr.vwDepartments' },
            'sqlserver',
            SERVICE_USER,
        );
        expect(loadFailed.Allowed).toBe(false);
        expect(loadFailed.ErrorMessage).toContain('DB connection lost');
    });
});

describe('ValidateRunViewAgainstCatalogRules & EnforceSkipRunViewCatalogRules (#81)', () => {
    const index = BuildCatalogExclusionIndex(TEST_ENTITIES, TEST_RULES, { excludeSchemas: [] });

    beforeEach(() => {
        vi.restoreAllMocks();
        ResetCatalogExclusionIndexCache();
        vi.spyOn(catalogRulesModule, 'LoadEntityCatalogRules').mockResolvedValue(TEST_RULES);
        vi.spyOn(serviceUserModule, 'FindSkipServiceUser').mockReturnValue(SERVICE_USER);
        Object.defineProperty(Metadata, 'Provider', {
            configurable: true,
            get: () => ({ Entities: TEST_ENTITIES, PlatformKey: 'sqlserver' }),
        });
    });

    it('fails closed on missing or unknown EntityName and blocks excluded entities', () => {
        expect(ValidateRunViewAgainstCatalogRules({ ViewID: 'v-1' }, index, TSQL).Allowed).toBe(false);
        expect(ValidateRunViewAgainstCatalogRules({ EntityName: 'UnknownEntity' }, index, TSQL).Allowed).toBe(false);
        expect(ValidateRunViewAgainstCatalogRules({ EntityName: 'Payroll Runs' }, index, TSQL).Allowed).toBe(false);
    });

    it('blocks excluded Fields, ExtraFilter/OverrideExcludeFilter subqueries, OrderBy, Aggregates, and searchable UserSearchString', () => {
        expect(ValidateRunViewAgainstCatalogRules({ EntityName: 'Employees', Fields: ['ID', 'Salary'] }, index, TSQL).Allowed).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Departments', ExtraFilter: 'Name IN (SELECT Department FROM hr.vwEmployees WHERE Salary > 100000)' },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Departments', ExtraFilter: 'Name IN (SELECT Name FROM hr.vwPayrollRuns)' },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], OverrideExcludeFilter: 'Salary > 50000' },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], OrderBy: 'Salary DESC' },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], Aggregates: [{ expression: 'MAX(Salary)' }] },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
        expect(
            ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], UserSearchString: '100000' },
                index,
                TSQL,
            ).Allowed,
        ).toBe(false);
    });

    it('allows clean clauses, COUNT(*) aggregate, UserSearchString when excluded fields are not searchable, and constrains omitted Fields', () => {
        const empClean = ValidateRunViewAgainstCatalogRules(
            {
                EntityName: 'Employees',
                ExtraFilter: "Department = 'Engineering'",
                OrderBy: 'Name ASC',
                Aggregates: [{ expression: 'COUNT(*)' }],
            },
            index,
            TSQL,
        );
        expect(empClean.Allowed).toBe(true);
        expect(empClean.ConstrainedFields).toEqual(['ID', 'Name', 'Department']);

        // Public Notes has InternalTag excluded with IncludeInUserSearchAPI: false -> UserSearchString allowed
        const notesSearch = ValidateRunViewAgainstCatalogRules(
            { EntityName: 'Public Notes', Fields: ['ID', 'Title'], UserSearchString: 'hello' },
            index,
            TSQL,
        );
        expect(notesSearch.Allowed).toBe(true);
    });

    it('EnforceSkipRunViewCatalogRules enforces for Skip Service Account RunView requests only, skipping normal users, internal config reads, and MJ reads outside a Skip RunView request', async () => {
        const inSkipRequest = <T>(fn: () => Promise<T>): Promise<T> => RunAsSkipRunViewRequest(fn);

        // Normal user passes untouched even for excluded entity
        const normalParams = { EntityName: 'Payroll Runs' };
        expect(await inSkipRequest(() => EnforceSkipRunViewCatalogRules(normalParams, NORMAL_USER))).toBe(normalParams);

        // A read MJ makes as the Skip user outside a Skip RunView request (a query save's category lookup) passes untouched
        const mjInternal = { EntityName: 'Payroll Runs' };
        expect(await EnforceSkipRunViewCatalogRules(mjInternal, SERVICE_USER)).toBe(mjInternal);

        // Internal server config read passes untouched (prevents recursion)
        const internalResult = await inSkipRequest(() =>
            RunAsInternalSkipConfigRead(() => EnforceSkipRunViewCatalogRules({ EntityName: 'Payroll Runs' }, SERVICE_USER)),
        );
        expect(internalResult.EntityName).toBe('Payroll Runs');

        // Skip Service Account RunView request is blocked on excluded entity
        await expect(
            inSkipRequest(() => EnforceSkipRunViewCatalogRules({ EntityName: 'Payroll Runs' }, SERVICE_USER)),
        ).rejects.toThrow(/excluded from Skip Data Access/i);

        // Omitted Fields on Employees are constrained on the params object MJ runs the query with
        const params: { EntityName: string; Fields?: string[] } = { EntityName: 'Employees' };
        const constrained = await inSkipRequest(() => EnforceSkipRunViewCatalogRules(params, SERVICE_USER));
        expect(constrained).toBe(params);
        expect(params.Fields).toEqual(['ID', 'Name', 'Department']);
    });
});
