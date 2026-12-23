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
import { RunAsInternalSkipConfigRead } from '../../src/internal-skip-read-context.js';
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

    it('EnforceSkipRunViewCatalogRules enforces for Skip Service Account, skips normal users and internal config reads', async () => {
        // Normal user passes untouched even for excluded entity
        const normalParams = { EntityName: 'Payroll Runs' };
        expect(await EnforceSkipRunViewCatalogRules(normalParams, NORMAL_USER)).toBe(normalParams);

        // Internal server config read passes untouched (prevents recursion)
        const internalResult = await RunAsInternalSkipConfigRead(() =>
            EnforceSkipRunViewCatalogRules({ EntityName: 'Payroll Runs' }, SERVICE_USER),
        );
        expect(internalResult.EntityName).toBe('Payroll Runs');

        // External Skip Service Account call is blocked on excluded entity
        await expect(EnforceSkipRunViewCatalogRules({ EntityName: 'Payroll Runs' }, SERVICE_USER)).rejects.toThrow(
            /excluded from Skip Data Access/i,
        );

        // Omitted Fields on Employees are constrained
        const constrained = await EnforceSkipRunViewCatalogRules({ EntityName: 'Employees' }, SERVICE_USER);
        expect(constrained.Fields).toEqual(['ID', 'Name', 'Department']);
    });

    it('restores parser fallback identifier aliases before enforcing excluded field and relation rules', () => {
        const index = BuildCatalogExclusionIndex(TEST_ENTITIES, TEST_RULES);

        const directAllowed = ValidateSQLAgainstCatalogRules(
            'SELECT e.[ID], e.[Name] FROM [hr].[vwEmployees] e',
            TSQL,
            index,
        );
        expect(directAllowed.Allowed).toBe(true);

        const fallbackAllowed = ValidateSQLAgainstCatalogRules(
            'SELECT e.[ID], e.[Name] FROM hr.vwEmployees e OPTION (RECOMPILE)',
            TSQL,
            index,
        );
        expect(fallbackAllowed.Allowed).toBe(true);

        const fallbackBlocked = [
            'SELECT e.[Salary] FROM hr.vwEmployees e OPTION (RECOMPILE)',
            'SELECT TOP 5 e.[Salary] FROM hr.vwEmployees e ORDER BY e.[ID] OPTION (RECOMPILE)',
            'SELECT x.[Salary] FROM (SELECT e.[Salary] FROM hr.vwEmployees e) x OPTION (MAXDOP 1)',
            'WITH [x] AS (SELECT [Salary] FROM hr.vwEmployees) SELECT * FROM [x]',
            'SELECT e.[Salary] AS Pay FROM hr.vwEmployees e OPTION (RECOMPILE)',
            'SELECT p.[ID] FROM [hr].[vwPayrollRuns] p OPTION (RECOMPILE)',
        ];
        for (const sql of fallbackBlocked) {
            const result = ValidateSQLAgainstCatalogRules(sql, TSQL, index);
            expect(result.Allowed, `Expected query with excluded field/entity to be blocked: ${sql}`).toBe(false);
        }
    });
});
