/**
 * Skip Admin — Query Health & Optimizer Stats domain logic (Project Scale Step 5D).
 *
 * Pure-TS view model builder backing the "Query Health & Optimizer Stats" tab inside
 * `SkipAdminQueriesResourceComponent`:
 * - Surfaces slow / timed-out queries with Q-Error discrepancy root-cause attribution.
 * - Surfaces stale database statistics tables with copy-paste `UPDATE STATISTICS` / `ANALYZE` DDL.
 * - Surfaces `MJ: Entity Indices` rows with `Status='Proposed'` and `Source='SkipAdvisor'` (MJ #7129)
 *   with DBA-reviewable, online-safe copy-paste DDL (`DryRun=true`, never auto-executed).
 */

export const ENTITY_INDICES_ENTITY_NAME = 'MJ: Entity Indices';

export type QueryHealthSeverity = 'healthy' | 'warning' | 'critical';

export interface ProposedIndexRow {
    readonly ID: string;
    readonly EntityName: string;
    readonly SchemaName: string;
    readonly TableName: string;
    readonly IndexName: string;
    readonly KeyColumns: readonly string[];
    readonly IncludeColumns: readonly string[];
    readonly Source: string;
    readonly Status: string;
    readonly DdlStatement: string;
}

export interface StaleStatsTableRow {
    readonly SchemaName: string;
    readonly TableName: string;
    readonly RowCount: number;
    readonly ModifiedRows: number;
    readonly ModificationRatioPct: number;
    readonly LastUpdated: string | null;
    readonly Severity: QueryHealthSeverity;
    readonly RecommendedDdl: string;
}

export interface SlowQueryHealthRow {
    readonly QueryName: string;
    readonly QualifiedTable: string;
    readonly ExecutionMs: number;
    readonly EstimatedRows: number;
    readonly ActualRows: number;
    readonly QError: number;
    readonly RootCause: 'healthy' | 'stale-statistics' | 'missing-index' | 'both-stats-and-index';
    readonly Severity: QueryHealthSeverity;
}

export interface SkipAdminQueryHealthView {
    readonly Dialect: 'sqlserver' | 'postgresql';
    readonly OverallScore: number;
    readonly StatusLabel: 'Healthy' | 'Attention Needed' | 'Action Required';
    readonly CriticalCount: number;
    readonly WarningCount: number;
    readonly SlowQueries: readonly SlowQueryHealthRow[];
    readonly StaleStatsTables: readonly StaleStatsTableRow[];
    readonly ProposedIndices: readonly ProposedIndexRow[];
}

export interface RawProposedIndexInput {
    readonly ID?: string;
    readonly Entity?: string | null;
    readonly SchemaName?: string | null;
    readonly TableName?: string | null;
    readonly Name?: string | null;
    readonly KeyColumns?: readonly string[];
    readonly IncludeColumns?: readonly string[];
    readonly Source?: string | null;
    readonly Status?: string | null;
}

export interface RawTableStatsInput {
    readonly SchemaName: string;
    readonly TableName: string;
    readonly RowCount: number;
    readonly ModifiedRows: number;
    readonly LastUpdated?: string | Date | null;
}

export interface RawSlowQueryInput {
    readonly QueryName: string;
    readonly SchemaName: string;
    readonly TableName: string;
    readonly ExecutionMs: number;
    readonly EstimatedRows: number;
    readonly ActualRows: number;
    readonly HasActiveIndex?: boolean;
}

function sanitizeIdent(raw: string): string {
    return raw.replace(/[^A-Za-z0-9_]/g, '').trim() || 'unknown';
}

export function BuildIndexCopyPasteDdl(
    schemaName: string,
    tableName: string,
    indexName: string,
    keyColumns: readonly string[],
    includeColumns: readonly string[],
    dialect: 'sqlserver' | 'postgresql',
): string {
    const s = sanitizeIdent(schemaName);
    const t = sanitizeIdent(tableName);
    const ix = sanitizeIdent(indexName);
    const keys = keyColumns.map(sanitizeIdent).filter(Boolean);
    const incs = includeColumns.map(sanitizeIdent).filter(Boolean);
    if (dialect === 'postgresql') {
        const kSql = keys.map((c) => `"${c}"`).join(', ');
        const iSql = incs.length > 0 ? ` INCLUDE (${incs.map((c) => `"${c}"`).join(', ')})` : '';
        return `CREATE INDEX CONCURRENTLY IF NOT EXISTS "${ix}" ON "${s}"."${t}" (${kSql})${iSql};`;
    }
    const kSql = keys.map((c) => `[${c}]`).join(', ');
    const iSql = incs.length > 0 ? ` INCLUDE (${incs.map((c) => `[${c}]`).join(', ')})` : '';
    return `CREATE NONCLUSTERED INDEX [${ix}] ON [${s}].[${t}] (${kSql})${iSql} WITH (ONLINE = ON);`;
}

export function BuildStatsRefreshDdl(
    schemaName: string,
    tableName: string,
    rowCount: number,
    dialect: 'sqlserver' | 'postgresql',
): string {
    const s = sanitizeIdent(schemaName);
    const t = sanitizeIdent(tableName);
    if (dialect === 'postgresql') {
        return `ANALYZE "${s}"."${t}";`;
    }
    return rowCount >= 500_000
        ? `UPDATE STATISTICS [${s}].[${t}] WITH SAMPLE 25 PERCENT;`
        : `UPDATE STATISTICS [${s}].[${t}] WITH FULLSCAN;`;
}

export function BuildSkipAdminQueryHealthView(input: {
    Dialect: 'sqlserver' | 'postgresql';
    ProposedIndices: readonly RawProposedIndexInput[];
    TableStats?: readonly RawTableStatsInput[];
    SlowQueries?: readonly RawSlowQueryInput[];
}): SkipAdminQueryHealthView {
    const proposed: ProposedIndexRow[] = input.ProposedIndices
        .filter((row) => (row.Status ?? '') === 'Proposed')
        .map((row) => {
            const schema = row.SchemaName || 'dbo';
            const table = row.TableName || row.Entity || 'UnknownTable';
            const keys = row.KeyColumns && row.KeyColumns.length > 0 ? [...row.KeyColumns] : ['ID'];
            const incs = row.IncludeColumns ? [...row.IncludeColumns] : [];
            const name = row.Name || `IX_${sanitizeIdent(table)}_${keys.map(sanitizeIdent).join('_')}`;
            return {
                ID: row.ID || name,
                EntityName: row.Entity || table,
                SchemaName: schema,
                TableName: table,
                IndexName: name,
                KeyColumns: keys,
                IncludeColumns: incs,
                Source: row.Source || 'SkipAdvisor',
                Status: 'Proposed',
                DdlStatement: BuildIndexCopyPasteDdl(schema, table, name, keys, incs, input.Dialect),
            };
        });

    const staleStats: StaleStatsTableRow[] = [];
    for (const st of input.TableStats ?? []) {
        const rows = Math.max(0, st.RowCount);
        const mod = Math.max(0, st.ModifiedRows);
        const ratio = rows > 0 ? mod / rows : mod > 0 ? 1 : 0;
        const neverUpdated = !st.LastUpdated && rows >= 1_000;
        if (rows >= 1_000 && (ratio >= 0.2 || neverUpdated)) {
            const severity: QueryHealthSeverity =
                ratio >= 0.5 || (ratio >= 0.2 && rows >= 100_000) || (neverUpdated && rows >= 50_000)
                    ? 'critical'
                    : 'warning';
            staleStats.push({
                SchemaName: st.SchemaName,
                TableName: st.TableName,
                RowCount: rows,
                ModifiedRows: mod,
                ModificationRatioPct: Number((ratio * 100).toFixed(1)),
                LastUpdated: st.LastUpdated ? String(st.LastUpdated) : null,
                Severity: severity,
                RecommendedDdl: BuildStatsRefreshDdl(st.SchemaName, st.TableName, rows, input.Dialect),
            });
        }
    }

    const slowQueries: SlowQueryHealthRow[] = (input.SlowQueries ?? []).map((q) => {
        const est = Math.max(1, q.EstimatedRows);
        const act = Math.max(1, q.ActualRows);
        const qErr = Math.max(est / act, act / est);
        const severity: QueryHealthSeverity =
            qErr >= 100 || (qErr >= 10 && q.ExecutionMs >= 3000)
                ? 'critical'
                : qErr >= 10 || q.ExecutionMs >= 5000
                  ? 'warning'
                  : 'healthy';
        const rootCause: SlowQueryHealthRow['RootCause'] =
            qErr >= 10 && q.HasActiveIndex === false
                ? 'both-stats-and-index'
                : qErr >= 10
                  ? 'stale-statistics'
                  : q.HasActiveIndex === false && q.ExecutionMs >= 2000
                    ? 'missing-index'
                    : 'healthy';
        return {
            QueryName: q.QueryName,
            QualifiedTable: `${q.SchemaName}.${q.TableName}`,
            ExecutionMs: q.ExecutionMs,
            EstimatedRows: q.EstimatedRows,
            ActualRows: q.ActualRows,
            QError: Number(qErr.toFixed(1)),
            RootCause: rootCause,
            Severity: severity,
        };
    });

    const criticalCount =
        staleStats.filter((s) => s.Severity === 'critical').length +
        slowQueries.filter((q) => q.Severity === 'critical').length;
    const warningCount =
        staleStats.filter((s) => s.Severity === 'warning').length +
        slowQueries.filter((q) => q.Severity === 'warning').length;
    const score = Math.max(0, Math.min(100, 100 - criticalCount * 18 - warningCount * 7 - proposed.length * 4));
    const statusLabel: SkipAdminQueryHealthView['StatusLabel'] =
        criticalCount > 0 || score < 65 ? 'Action Required' : warningCount > 0 || proposed.length > 0 ? 'Attention Needed' : 'Healthy';

    return {
        Dialect: input.Dialect,
        OverallScore: score,
        StatusLabel: statusLabel,
        CriticalCount: criticalCount,
        WarningCount: warningCount,
        SlowQueries: slowQueries,
        StaleStatsTables: staleStats,
        ProposedIndices: proposed,
    };
}
