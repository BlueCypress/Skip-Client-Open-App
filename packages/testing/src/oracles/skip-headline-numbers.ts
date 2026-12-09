/**
 * `skip-headline-numbers` oracle (plans/demo-client-eval-gate.md §6.1).
 *
 * Runs the optimal queries from `ExpectedOutcomes.skip.optimalQueries` and the candidate's
 * delivered queries (walked from ComponentSpec + dependencies, resolved against `MJ: Queries`),
 * computes headline numbers via `ComputeHeadlineNumbers`, and passes iff:
 * - No declared number is outside tolerance (`Fail === 0`), AND
 * - At most one declared number is `not-found` (`NotFound <= 1`).
 *
 * Security rule (§8): NO query result rows ever go into `details` or LLM prompts — only
 * per-number statuses and scalar headline values.
 */

import {
    ComputeHeadlineNumbers,
    SummarizeHeadlineNumbers,
    type HeadlineNumberDeclaration,
    type HeadlineNumberResult,
    type HeadlineQueryRows,
    type HeadlineSummary,
} from '../headline-numbers.js';
import {
    CreateMJAPIQueryExecutor,
    HEADLINE_MAX_ROWS,
    ResolveDefaultParameters,
    ResolveMJAPIConfig,
    type CatalogQueryRecord,
    type QueryExecutor,
} from '../mjapi-query-runner.js';
import { ExtractComponentSpec, WalkSpecQueries, type SpecQueryParameter } from '../spec-walker.js';
import type { IOracle, OracleConfig, OracleInput, OracleResult } from './types.js';

export interface ExportedOptimalQueryInput {
    name: string;
    categoryPath?: string;
    sql: string;
    parameters?: SpecQueryParameter[];
    compositionDependencies?: Record<string, unknown>[];
}

export interface SkipExpectedOutcomesBlock {
    exportedFrom?: string;
    exportedAt?: string;
    optimalSha256?: string;
    judgeGuidance?: Record<string, unknown>;
    headlineNumbers?: HeadlineNumberDeclaration[];
    optimalQueries?: ExportedOptimalQueryInput[];
    skipped?: Array<{ label: string; reason: string }>;
}

export interface CachedHeadlineOutcome {
    Results: HeadlineNumberResult[];
    Summary: HeadlineSummary;
    Passed: boolean;
}

/**
 * In-memory per-run cache so the rubric content shaper can include headline statuses and
 * scalar values (never rows) without re-executing queries.
 */
const headlineOutcomeCache = new Map<string, CachedHeadlineOutcome>();

export function HeadlineCacheKey(input: OracleInput): string {
    const runId = input.targetEntity?.ID ? String(input.targetEntity.ID) : '';
    const testId = input.test?.ID ? String(input.test.ID) : input.test?.Name ? String(input.test.Name) : 'default';
    return `${testId}:${runId}`;
}

export function GetCachedHeadlineOutcome(key: string): CachedHeadlineOutcome | undefined {
    return headlineOutcomeCache.get(key);
}

export function ClearCachedHeadlineOutcomes(): void {
    headlineOutcomeCache.clear();
}

function extractSkipBlock(input: OracleInput): SkipExpectedOutcomesBlock | null {
    const rawExpected = input.expectedOutput ?? input.test?.ExpectedOutcomes;
    const expected =
        typeof rawExpected === 'string'
            ? (JSON.parse(rawExpected) as Record<string, unknown>)
            : rawExpected && typeof rawExpected === 'object'
              ? (rawExpected as Record<string, unknown>)
              : null;
    if (!expected || !expected.skip || typeof expected.skip !== 'object') return null;
    return expected.skip as SkipExpectedOutcomesBlock;
}

function findCatalogMatch(
    catalog: CatalogQueryRecord[],
    name: string,
    categoryPath: string
): CatalogQueryRecord | undefined {
    const targetName = name.trim().toLowerCase();
    const targetCat = categoryPath.trim().toLowerCase();
    if (targetCat) {
        const exact = catalog.find(
            q => q.Name.trim().toLowerCase() === targetName && q.CategoryPath.trim().toLowerCase() === targetCat
        );
        if (exact) return exact;
    }
    return catalog.find(q => q.Name.trim().toLowerCase() === targetName);
}

/** Evaluates pass policy: no declared number outside tolerance, and at most one `not-found`. */
export function EvaluateHeadlinePassPolicy(summary: HeadlineSummary): boolean {
    return summary.Fail === 0 && summary.NotFound <= 1;
}

export class SkipHeadlineNumbersOracle implements IOracle {
    public readonly type = 'skip-headline-numbers';

    private readonly executorFactory?: (config: Record<string, unknown>) => QueryExecutor | null;

    public constructor(executorFactory?: (config: Record<string, unknown>) => QueryExecutor | null) {
        this.executorFactory = executorFactory;
    }

    public async evaluate(input: OracleInput, config: OracleConfig): Promise<OracleResult> {
        const skipBlock = extractSkipBlock(input);
        const declarations = skipBlock?.headlineNumbers ?? [];
        if (declarations.length === 0) {
            return {
                oracleType: this.type,
                passed: true,
                score: 1,
                message: 'No headline numbers declared for this test.',
                details: { results: [], summary: SummarizeHeadlineNumbers([]), skipped: skipBlock?.skipped ?? [] },
            };
        }

        const oracleCfg = (config.config ?? {}) as Record<string, unknown>;
        const executor = this.executorFactory
            ? this.executorFactory(oracleCfg)
            : (() => {
                  const mjApi = ResolveMJAPIConfig(oracleCfg);
                  return mjApi ? CreateMJAPIQueryExecutor(mjApi) : null;
              })();

        if (!executor) {
            return {
                oracleType: this.type,
                passed: false,
                score: 0,
                message: 'MJAPI configuration missing for skip-headline-numbers (set MJAPI_PUBLIC_URL and TEST_QUERY_SQL_API_KEY).',
            };
        }

        const optimalQueries = skipBlock?.optimalQueries ?? [];
        const optimalRuns: HeadlineQueryRows[] = [];
        for (const oq of optimalQueries) {
            const { Defaults, HasRequiredParameters } = ResolveDefaultParameters(oq.parameters);
            if (HasRequiredParameters) {
                optimalRuns.push({
                    Name: oq.name,
                    Rows: null,
                    HasRequiredParameters: true,
                    Capped: false,
                });
                continue;
            }
            const res = await executor.RunSQL(oq.sql, Defaults, HEADLINE_MAX_ROWS, oq.compositionDependencies ?? []);
            optimalRuns.push({
                Name: oq.name,
                Rows: res.Success ? res.Rows : null,
                HasRequiredParameters: false,
                Capped: res.Capped,
                ...(res.Error ? { Error: res.Error } : {}),
            });
        }

        const spec = ExtractComponentSpec(input.actualOutput);
        const deliveredQueries = WalkSpecQueries(spec);
        const catalog = deliveredQueries.length > 0 ? await executor.LoadCatalogQueries() : [];

        const candidateRuns: HeadlineQueryRows[] = [];
        for (const cq of deliveredQueries) {
            const matched = findCatalogMatch(catalog, cq.name, cq.categoryPath);
            const sql = matched?.SQL || cq.sql || '';
            const { Defaults, HasRequiredParameters } = ResolveDefaultParameters(cq.parameters);
            if (!sql) {
                candidateRuns.push({
                    Name: cq.name,
                    Rows: null,
                    HasRequiredParameters,
                    Capped: false,
                    Error: `Query "${cq.categoryPath}/${cq.name}" not found in MJ: Queries and no inline SQL provided.`,
                });
                continue;
            }
            if (HasRequiredParameters) {
                candidateRuns.push({
                    Name: cq.name,
                    Rows: null,
                    HasRequiredParameters: true,
                    Capped: false,
                });
                continue;
            }
            const res = await executor.RunSQL(sql, Defaults, HEADLINE_MAX_ROWS, cq.compositionDependencies);
            candidateRuns.push({
                Name: cq.name,
                Rows: res.Success ? res.Rows : null,
                HasRequiredParameters: false,
                Capped: res.Capped,
                ...(res.Error ? { Error: res.Error } : {}),
            });
        }

        const viewsOnly = deliveredQueries.length === 0 && spec?.dataRequirements?.mode === 'views';
        const results = ComputeHeadlineNumbers(declarations, optimalRuns, candidateRuns, new Date(), {
            CandidateDeliversViewsOnly: viewsOnly,
        });
        const summary = SummarizeHeadlineNumbers(results);
        const passed = EvaluateHeadlinePassPolicy(summary);
        const checked = summary.Pass + summary.Fail + summary.NotFound;
        const score = summary.Share ?? (passed ? 1 : 0);

        headlineOutcomeCache.set(HeadlineCacheKey(input), { Results: results, Summary: summary, Passed: passed });

        // Security rule (§8): details carries ONLY statuses and scalar headline values, never rows.
        const sanitizedResults = results.map(r => ({
            label: r.Label,
            status: r.Status,
            optimal: r.Optimal,
            candidate: r.Candidate,
            candidateQuery: r.CandidateQuery,
            detail: r.Detail,
        }));

        return {
            oracleType: this.type,
            passed,
            score,
            message: passed
                ? `Headline numbers passed (${summary.Pass}/${checked} within tolerance, ${summary.NotFound} not-found, ${summary.Unchecked} unchecked).`
                : `Headline numbers failed (${summary.Fail} out of tolerance, ${summary.NotFound} not-found, ${summary.Pass}/${checked} passed).`,
            details: {
                summary,
                results: sanitizedResults,
                skipped: skipBlock?.skipped ?? [],
            },
        };
    }
}
