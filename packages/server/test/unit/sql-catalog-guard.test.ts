import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    BuildCatalogExclusionIndex,
    CheckSQLAgainstSkipCatalogRules,
    PlatformToParserDialect,
    ValidateComposedSQLAgainstCatalogRules,
    ValidateRunViewAgainstCatalogRules,
    ValidateSQLAgainstCatalogRules,
    type CatalogExclusionIndex,
} from '../../src/sql-catalog-guard.js';
import { EMPTY_ENTITY_CATALOG_RULES, type EntityCatalogRuleSet } from '../../src/entity-catalog-rules.js';

const ENTITIES = [
    {
        ID: 'ent-employees',
        Name: 'Employees',
        SchemaName: 'hr',
        BaseView: 'vwEmployees',
        BaseTable: 'Employee',
        ScopeDefault: null,
        Fields: [
            { ID: 'fld-emp-id', Name: 'ID', ScopeDefault: null },
            { ID: 'fld-emp-name', Name: 'FullName', ScopeDefault: null },
            { ID: 'fld-emp-dept', Name: 'Department', ScopeDefault: null },
            { ID: 'fld-emp-salary', Name: 'Salary', ScopeDefault: null },
            { ID: 'fld-emp-ssn', Name: 'SSN', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-payroll',
        Name: 'PayrollRuns',
        SchemaName: 'hr',
        BaseView: 'vwPayrollRuns',
        BaseTable: 'PayrollRun',
        ScopeDefault: null,
        Fields: [
            { ID: 'fld-pay-id', Name: 'ID', ScopeDefault: null },
            { ID: 'fld-pay-emp', Name: 'EmployeeID', ScopeDefault: null },
            { ID: 'fld-pay-amt', Name: 'Amount', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-secret',
        Name: 'AuditSecrets',
        SchemaName: 'private_sec',
        BaseView: 'vwAuditSecrets',
        BaseTable: 'AuditSecret',
        ScopeDefault: null,
        Fields: [
            { ID: 'fld-sec-id', Name: 'ID', ScopeDefault: null },
            { ID: 'fld-sec-tok', Name: 'Token', ScopeDefault: null },
        ],
    },
    {
        ID: 'ent-departments',
        Name: 'Departments',
        SchemaName: 'hr',
        BaseView: 'vwDepartments',
        BaseTable: 'Department',
        ScopeDefault: null,
        Fields: [
            { ID: 'fld-dept-id', Name: 'ID', ScopeDefault: null },
            { ID: 'fld-dept-name', Name: 'Name', ScopeDefault: null },
        ],
    },
];

const RULES: EntityCatalogRuleSet = {
    SchemaRules: [{ SchemaName: 'private_sec', IsIncluded: false }],
    EntityRules: [{ EntityID: 'ent-payroll', IsIncluded: false }],
    FieldRules: [
        { EntityFieldID: 'fld-emp-salary', IsIncluded: false },
        { EntityFieldID: 'fld-emp-ssn', IsIncluded: false },
    ],
};

function buildIndex(rules: EntityCatalogRuleSet = RULES): CatalogExclusionIndex {
    return BuildCatalogExclusionIndex(ENTITIES, rules);
}

describe('SQL Catalog Exclusion Guard (#81)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('leaves behavior unchanged when no exclusion rules exist', () => {
        const index = buildIndex(EMPTY_ENTITY_CATALOG_RULES);
        expect(index.HasAnyExclusions).toBe(false);
        expect(ValidateSQLAgainstCatalogRules('SELECT * FROM [hr].[vwEmployees]', PlatformToParserDialect('sqlserver'), index).Allowed).toBe(true);
        expect(ValidateRunViewAgainstCatalogRules({ EntityName: 'Employees' }, index)).toEqual({ Allowed: true });
    });

    describe.each(['sqlserver', 'postgresql'] as const)('platform: %s', (platform) => {
        const dialect = PlatformToParserDialect(platform);
        const q = (s: string, t: string) => (platform === 'sqlserver' ? `[${s}].[${t}]` : `"${s}"."${t}"`);

        it('allows queries reading only included entities and included fields', () => {
            const index = buildIndex();
            const sql = `SELECT e.ID, e.FullName, d.Name FROM ${q('hr', 'vwEmployees')} e JOIN ${q('hr', 'vwDepartments')} d ON e.Department = d.Name`;
            const res = ValidateSQLAgainstCatalogRules(sql, dialect, index);
            expect(res.Allowed).toBe(true);
        });

        it('allows COUNT(*) on an entity that has excluded fields', () => {
            const index = buildIndex();
            const sql = `SELECT COUNT(*) AS Total FROM ${q('hr', 'vwEmployees')}`;
            const res = ValidateSQLAgainstCatalogRules(sql, dialect, index);
            expect(res.Allowed).toBe(true);
        });

        it('blocks SELECT * and SELECT alias.* on an entity with excluded fields and names them', () => {
            const index = buildIndex();
            const res1 = ValidateSQLAgainstCatalogRules(`SELECT * FROM ${q('hr', 'vwEmployees')}`, dialect, index);
            expect(res1.Allowed).toBe(false);
            expect(res1.ErrorMessage).toContain('Salary');
            expect(res1.ErrorMessage).toContain('SSN');

            const res2 = ValidateSQLAgainstCatalogRules(`SELECT e.* FROM ${q('hr', 'vwEmployees')} e`, dialect, index);
            expect(res2.Allowed).toBe(false);
            expect(res2.ErrorMessage).toContain('Salary');
        });

        it('blocks aliases, aggregates, and expressions reading an excluded field', () => {
            const index = buildIndex();

            const aliasRes = ValidateSQLAgainstCatalogRules(
                `SELECT Salary AS x FROM ${q('hr', 'vwEmployees')}`,
                dialect,
                index,
            );
            expect(aliasRes.Allowed).toBe(false);
            expect(aliasRes.ErrorMessage).toContain('Employees.Salary');

            const aggRes = ValidateSQLAgainstCatalogRules(
                `SELECT Department, SUM(e.Salary) AS TotalComp FROM ${q('hr', 'vwEmployees')} e GROUP BY Department`,
                dialect,
                index,
            );
            expect(aggRes.Allowed).toBe(false);
            expect(aggRes.ErrorMessage).toContain('Employees.Salary');

            const whereRes = ValidateSQLAgainstCatalogRules(
                `SELECT FullName FROM ${q('hr', 'vwEmployees')} WHERE Salary > 100000`,
                dialect,
                index,
            );
            expect(whereRes.Allowed).toBe(false);
            expect(whereRes.ErrorMessage).toContain('Employees.Salary');
        });

        it('blocks reading an excluded entity via its base view OR base table', () => {
            const index = buildIndex();

            const viewRes = ValidateSQLAgainstCatalogRules(`SELECT ID FROM ${q('hr', 'vwPayrollRuns')}`, dialect, index);
            expect(viewRes.Allowed).toBe(false);
            expect(viewRes.ErrorMessage).toContain('PayrollRuns');

            const tableRes = ValidateSQLAgainstCatalogRules(`SELECT ID FROM ${q('hr', 'PayrollRun')}`, dialect, index);
            expect(tableRes.Allowed).toBe(false);
            expect(tableRes.ErrorMessage).toContain('PayrollRuns');
        });

        it('blocks reading any entity in an excluded schema', () => {
            const index = buildIndex();
            const res = ValidateSQLAgainstCatalogRules(`SELECT Token FROM ${q('private_sec', 'vwAuditSecrets')}`, dialect, index);
            expect(res.Allowed).toBe(false);
            expect(res.ErrorMessage).toContain('AuditSecrets');
        });

        it('blocks excluded entities and fields inside JOINs, subqueries, and CTEs', () => {
            const index = buildIndex();

            const joinRes = ValidateSQLAgainstCatalogRules(
                `SELECT e.FullName FROM ${q('hr', 'vwEmployees')} e JOIN ${q('hr', 'vwPayrollRuns')} p ON e.ID = p.EmployeeID`,
                dialect,
                index,
            );
            expect(joinRes.Allowed).toBe(false);
            expect(joinRes.ErrorMessage).toContain('PayrollRuns');

            const subRes = ValidateSQLAgainstCatalogRules(
                `SELECT FullName FROM ${q('hr', 'vwEmployees')} WHERE ID IN (SELECT EmployeeID FROM ${q('hr', 'vwPayrollRuns')})`,
                dialect,
                index,
            );
            expect(subRes.Allowed).toBe(false);
            expect(subRes.ErrorMessage).toContain('PayrollRuns');

            const cteRes = ValidateSQLAgainstCatalogRules(
                `WITH EmpComp AS (SELECT ID, Salary FROM ${q('hr', 'vwEmployees')}) SELECT ID FROM EmpComp`,
                dialect,
                index,
            );
            expect(cteRes.Allowed).toBe(false);
            expect(cteRes.ErrorMessage).toContain('Employees.Salary');
        });

        it('blocks composed queries (both inline dependencies and saved {{query:"..."}} refs) that read excluded items', () => {
            const index = buildIndex();

            const inlineRes = ValidateComposedSQLAgainstCatalogRules(
                'SELECT * FROM {{query:"HR/BaseComp"}}',
                dialect,
                index,
                {
                    Dependencies: [
                        {
                            Name: 'BaseComp',
                            CategoryPath: 'HR',
                            SQL: `SELECT ID, Salary FROM ${q('hr', 'vwEmployees')}`,
                        },
                    ],
                },
            );
            expect(inlineRes.Allowed).toBe(false);
            expect(inlineRes.ErrorMessage).toContain('BaseComp');
            expect(inlineRes.ErrorMessage).toContain('Employees.Salary');

            const savedRes = ValidateComposedSQLAgainstCatalogRules(
                'SELECT * FROM {{query:"HR/SavedPayroll"}}',
                dialect,
                index,
                {
                    ResolveSavedQuery: (ref) =>
                        ref === 'HR/SavedPayroll'
                            ? { Name: 'SavedPayroll', SQL: `SELECT ID, Amount FROM ${q('hr', 'vwPayrollRuns')}` }
                            : null,
                },
            );
            expect(savedRes.Allowed).toBe(false);
            expect(savedRes.ErrorMessage).toContain('SavedPayroll');
            expect(savedRes.ErrorMessage).toContain('PayrollRuns');
        });

        it('fails closed on unparseable SQL when exclusions exist', () => {
            const index = buildIndex();
            const res = ValidateSQLAgainstCatalogRules('NOT VALID SQL @@@ %%% (((', dialect, index);
            expect(res.Allowed).toBe(false);
            expect(res.ErrorMessage).toContain('could not be parsed');
        });
    });

    describe('RunView callback enforcement', () => {
        it('rejects excluded entities and excluded fields in Fields, ExtraFilter, or OrderBy', () => {
            const index = buildIndex();

            const excludedEntity = ValidateRunViewAgainstCatalogRules({ EntityName: 'PayrollRuns' }, index);
            expect(excludedEntity.Allowed).toBe(false);
            expect(excludedEntity.ErrorMessage).toContain('PayrollRuns');

            const excludedField = ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID', 'Salary'] },
                index,
            );
            expect(excludedField.Allowed).toBe(false);
            expect(excludedField.ErrorMessage).toContain('Employees.Salary');

            const excludedFilter = ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], ExtraFilter: 'Salary > 100000' },
                index,
            );
            expect(excludedFilter.Allowed).toBe(false);
            expect(excludedFilter.ErrorMessage).toContain('Employees.Salary');

            const excludedOrder = ValidateRunViewAgainstCatalogRules(
                { EntityName: 'Employees', Fields: ['ID'], OrderBy: 'SSN DESC' },
                index,
            );
            expect(excludedOrder.Allowed).toBe(false);
            expect(excludedOrder.ErrorMessage).toContain('Employees.SSN');
        });

        it('constrains Fields to included fields when caller omits Fields on an entity with excluded fields', () => {
            const index = buildIndex();
            const res = ValidateRunViewAgainstCatalogRules({ EntityName: 'Employees' }, index);
            expect(res.Allowed).toBe(true);
            expect(res.ConstrainedFields).toEqual(['ID', 'FullName', 'Department']);
        });
    });

    it('fails closed when LoadEntityCatalogRules throws', async () => {
        const res = await CheckSQLAgainstSkipCatalogRules('SELECT 1', 'sqlserver');
        // In unit test without initialized Metadata.Provider / DB, loadExclusionIndex throws -> fail closed!
        expect(res.Allowed).toBe(false);
        expect(res.ErrorMessage).toContain('fail closed');
    });
});
