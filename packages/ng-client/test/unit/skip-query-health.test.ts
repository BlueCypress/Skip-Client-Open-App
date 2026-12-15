import { describe, expect, it } from 'vitest';
import {
    BuildIndexCopyPasteDdl,
    BuildSkipAdminQueryHealthView,
    BuildStatsRefreshDdl,
} from '../../src/admin/queries/skip-query-health.logic.js';

describe('Skip Admin Query Health & Optimizer Stats view model (Step 5D)', () => {
    it('builds copy-paste DBA DDL for both SQL Server and PostgreSQL and filters only Proposed indices', () => {
        const pgDdl = BuildIndexCopyPasteDdl('public', 'orders', 'IX_orders_cust', ['customer_id'], ['total'], 'postgresql');
        expect(pgDdl).toContain('CREATE INDEX CONCURRENTLY IF NOT EXISTS');
        expect(pgDdl).toContain('INCLUDE ("total")');

        const mssqlRefresh = BuildStatsRefreshDdl('dbo', 'Invoices', 750_000, 'sqlserver');
        expect(mssqlRefresh).toBe('UPDATE STATISTICS [dbo].[Invoices] WITH SAMPLE 25 PERCENT;');

        const view = BuildSkipAdminQueryHealthView({
            Dialect: 'sqlserver',
            ProposedIndices: [
                {
                    ID: 'ix-1',
                    Entity: 'Invoices',
                    SchemaName: 'dbo',
                    TableName: 'Invoices',
                    Name: 'IX_Invoices_MemberID',
                    KeyColumns: ['MemberID'],
                    IncludeColumns: ['TotalAmount'],
                    Source: 'SkipAdvisor',
                    Status: 'Proposed',
                },
                {
                    ID: 'ix-2',
                    Entity: 'Invoices',
                    Name: 'PK_Invoices',
                    Status: 'Active', // ignored
                },
            ],
            TableStats: [
                { SchemaName: '__mj', TableName: 'EntityField', RowCount: 5775, ModifiedRows: 7988, LastUpdated: '2026-11-05' },
                { SchemaName: 'dbo', TableName: 'Customers', RowCount: 10_000, ModifiedRows: 50, LastUpdated: '2026-12-14' },
            ],
            SlowQueries: [
                {
                    QueryName: 'Q_Slow',
                    SchemaName: 'dbo',
                    TableName: 'Invoices',
                    ExecutionMs: 6500,
                    EstimatedRows: 100,
                    ActualRows: 50_000,
                    HasActiveIndex: false,
                },
            ],
        });

        expect(view.ProposedIndices).toHaveLength(1);
        expect(view.ProposedIndices[0].DdlStatement).toContain('WITH (ONLINE = ON)');
        expect(view.StaleStatsTables).toHaveLength(1);
        expect(view.StaleStatsTables[0].TableName).toBe('EntityField');
        expect(view.SlowQueries[0].QError).toBe(500);
        expect(view.SlowQueries[0].RootCause).toBe('both-stats-and-index');
        expect(view.CriticalCount).toBe(2);
        expect(view.StatusLabel).toBe('Action Required');
    });
});
