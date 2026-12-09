/**
 * Eval gate policy evaluator for `askskip-eval-gate` (plans/demo-client-eval-gate.md §6.1).
 *
 * Policy rules:
 * - A run fails if its status is `Error` or `Timeout`, OR `trace-no-errors` fails (or is missing),
 *   OR `skip-headline-numbers` fails. The `rubric` oracle NEVER fails a run.
 * - A test fails the gate if >= `maxFailedRunsPerTest` (default 2 of 3) of its runs fail.
 * - The gate fails if any test fails, OR `(errorOrTimeoutRuns / totalRuns) > maxErrorRate` (default 0.10).
 * - Rubric is report-only: suite mean, per-criterion means, and per-test means, each with delta
 *   against an optional baseline file.
 */

export interface GatePolicy {
    /** Number of failed runs within a single test that causes the test to fail the gate. Default: 2. */
    maxFailedRunsPerTest?: number;
    /** Maximum allowed fraction of runs with Error or Timeout status across the suite. Default: 0.10. */
    maxErrorRate?: number;
    /** Whether a missing `trace-no-errors` oracle result fails a run. Default: true. */
    requireTraceNoErrors?: boolean;
    /** Whether a missing `skip-headline-numbers` oracle result fails a run. Default: false. */
    requireHeadlineNumbers?: boolean;
}

export interface SuiteOracleRunResult {
    oracleType: string;
    passed: boolean;
    score?: number;
    message?: string;
    details?: Record<string, unknown>;
}

export interface SuiteTestRun {
    runId?: string;
    testId?: string;
    testName: string;
    status: string;
    iteration?: number;
    oracleResults?: SuiteOracleRunResult[];
    costUSD?: number | null;
    durationMs?: number;
}

export interface SuiteReportInput {
    suiteName?: string;
    runs?: SuiteTestRun[];
    results?: SuiteTestRun[];
    testRuns?: SuiteTestRun[];
    mjVersion?: string;
}

export interface GateBaselineRubric {
    suiteMean: number | null;
    criterionMeans: Record<string, number>;
    testMeans: Record<string, number>;
}

export interface GateRunVerdict {
    runId?: string;
    testName: string;
    status: string;
    failed: boolean;
    isErrorOrTimeout: boolean;
    reasons: string[];
    rubricScore: number | null;
    criterionScores: Record<string, number>;
    costUSD: number | null;
}

export interface GateTestVerdict {
    testName: string;
    totalRuns: number;
    failedRuns: number;
    errorOrTimeoutRuns: number;
    skipped: boolean;
    passed: boolean;
    rubricMean: number | null;
    rubricDelta: number | null;
    reasons: string[];
}

export interface GateRubricSummary {
    suiteMean: number | null;
    suiteDelta: number | null;
    criterionMeans: Record<string, number>;
    criterionDeltas: Record<string, number | null>;
    testMeans: Record<string, number>;
    testDeltas: Record<string, number | null>;
}

export interface GateEvaluationResult {
    passed: boolean;
    reasons: string[];
    totalRuns: number;
    errorOrTimeoutRuns: number;
    errorRate: number;
    tests: GateTestVerdict[];
    runs: GateRunVerdict[];
    rubric: GateRubricSummary;
    skipSha: string | null;
    mjVersion: string | null;
}

const DEFAULT_MAX_FAILED_RUNS_PER_TEST = 2;
const DEFAULT_MAX_ERROR_RATE = 0.1;

function normalizeStatus(status: string | undefined): string {
    return (status ?? '').trim().toLowerCase();
}

function isErrorOrTimeoutStatus(status: string | undefined): boolean {
    const s = normalizeStatus(status);
    return s === 'error' || s === 'timeout' || s === 'timedout' || s === 'timed_out';
}

function isSkippedStatus(status: string | undefined): boolean {
    return normalizeStatus(status) === 'skipped';
}

function extractRubricScores(oracles: SuiteOracleRunResult[]): {
    score: number | null;
    criteria: Record<string, number>;
} {
    const rubricOracle = oracles.find(o => o.oracleType === 'rubric');
    if (!rubricOracle) return { score: null, criteria: {} };

    const score = typeof rubricOracle.score === 'number' && Number.isFinite(rubricOracle.score)
        ? rubricOracle.score
        : null;

    const criteria: Record<string, number> = {};
    const details = rubricOracle.details;
    if (details && typeof details === 'object') {
        const answers = details.answers ?? details.criteria ?? details.criterionScores;
        if (Array.isArray(answers)) {
            for (const item of answers) {
                if (!item || typeof item !== 'object') continue;
                const rec = item as Record<string, unknown>;
                const key = typeof rec.key === 'string'
                    ? rec.key
                    : typeof rec.criterionKey === 'string'
                      ? rec.criterionKey
                      : null;
                const val = typeof rec.normalizedScore === 'number'
                    ? rec.normalizedScore
                    : typeof rec.score === 'number'
                      ? rec.score
                      : typeof rec.rawValue === 'number'
                        ? rec.rawValue
                        : null;
                if (key && val !== null && Number.isFinite(val)) {
                    criteria[key] = val;
                }
            }
        } else if (answers && typeof answers === 'object') {
            for (const [key, val] of Object.entries(answers as Record<string, unknown>)) {
                if (typeof val === 'number' && Number.isFinite(val)) {
                    criteria[key] = val;
                }
            }
        }
    }

    return { score, criteria };
}

function mean(values: number[]): number | null {
    if (values.length === 0) return null;
    const sum = values.reduce((acc, v) => acc + v, 0);
    return Number((sum / values.length).toFixed(4));
}

function delta(current: number | null, baseline: number | null | undefined): number | null {
    if (current === null || baseline === null || baseline === undefined || !Number.isFinite(baseline)) {
        return null;
    }
    return Number((current - baseline).toFixed(4));
}

/** Extracts the run array from any of the MJ suite JSON shapes (`runs`, `testRuns`, `results`). */
export function ExtractSuiteRuns(report: SuiteReportInput): SuiteTestRun[] {
    if (Array.isArray(report.runs)) return report.runs;
    if (Array.isArray(report.testRuns)) return report.testRuns;
    if (Array.isArray(report.results)) return report.results;
    return [];
}

/**
 * Evaluates a suite JSON report against `policy` and optional `baseline`.
 */
export function EvaluateGate(
    report: SuiteReportInput,
    policy: GatePolicy = {},
    baseline?: GateBaselineRubric | null,
    meta?: { skipSha?: string | null; mjVersion?: string | null }
): GateEvaluationResult {
    const maxFailedPerTest = policy.maxFailedRunsPerTest ?? DEFAULT_MAX_FAILED_RUNS_PER_TEST;
    const maxErrorRate = policy.maxErrorRate ?? DEFAULT_MAX_ERROR_RATE;
    const requireTraceNoErrors = policy.requireTraceNoErrors ?? true;
    const requireHeadlineNumbers = policy.requireHeadlineNumbers ?? false;

    const rawRuns = ExtractSuiteRuns(report);
    const runVerdicts: GateRunVerdict[] = [];
    const grouped = new Map<string, GateRunVerdict[]>();
    let errorOrTimeoutRuns = 0;

    for (const run of rawRuns) {
        const testName = run.testName || run.testId || '(unnamed test)';
        const oracles = Array.isArray(run.oracleResults) ? run.oracleResults : [];
        const isErrTimeout = isErrorOrTimeoutStatus(run.status);
        const isSkipped = isSkippedStatus(run.status);
        const reasons: string[] = [];

        if (isErrTimeout) {
            errorOrTimeoutRuns++;
            reasons.push(`Run status: ${run.status}`);
        }

        if (!isSkipped) {
            const traceOracle = oracles.find(o => o.oracleType === 'trace-no-errors');
            if (!traceOracle) {
                if (requireTraceNoErrors && !isErrTimeout) {
                    reasons.push('Missing trace-no-errors oracle result');
                }
            } else if (!traceOracle.passed) {
                reasons.push(`trace-no-errors failed${traceOracle.message ? `: ${traceOracle.message}` : ''}`);
            }

            const headlineOracle = oracles.find(o => o.oracleType === 'skip-headline-numbers');
            if (!headlineOracle) {
                if (requireHeadlineNumbers && !isErrTimeout) {
                    reasons.push('Missing skip-headline-numbers oracle result');
                }
            } else if (!headlineOracle.passed) {
                reasons.push(`skip-headline-numbers failed${headlineOracle.message ? `: ${headlineOracle.message}` : ''}`);
            }
        }

        // Rubric oracle NEVER fails a run.
        const { score: rubricScore, criteria: criterionScores } = extractRubricScores(oracles);
        const verdict: GateRunVerdict = {
            runId: run.runId,
            testName,
            status: run.status,
            failed: !isSkipped && reasons.length > 0,
            isErrorOrTimeout: isErrTimeout,
            reasons,
            rubricScore,
            criterionScores,
            costUSD: typeof run.costUSD === 'number' && Number.isFinite(run.costUSD) ? run.costUSD : null,
        };
        runVerdicts.push(verdict);
        const bucket = grouped.get(testName) ?? [];
        bucket.push(verdict);
        grouped.set(testName, bucket);
    }

    const testVerdicts: GateTestVerdict[] = [];
    const testMeans: Record<string, number> = {};
    const testDeltas: Record<string, number | null> = {};
    const allRubricScores: number[] = [];
    const criterionBuckets = new Map<string, number[]>();

    for (const [testName, runs] of grouped.entries()) {
        const allSkipped = runs.length > 0 && runs.every(r => isSkippedStatus(r.status));
        const failedCount = runs.filter(r => r.failed).length;
        const errCount = runs.filter(r => r.isErrorOrTimeout).length;
        const scores = runs.map(r => r.rubricScore).filter((s): s is number => s !== null);
        const testMean = mean(scores);
        const testDelta = delta(testMean, baseline?.testMeans?.[testName]);

        if (testMean !== null) {
            testMeans[testName] = testMean;
            testDeltas[testName] = testDelta;
            allRubricScores.push(...scores);
        }

        for (const r of runs) {
            for (const [k, v] of Object.entries(r.criterionScores)) {
                const arr = criterionBuckets.get(k) ?? [];
                arr.push(v);
                criterionBuckets.set(k, arr);
            }
        }

        const passed = allSkipped ? true : failedCount < maxFailedPerTest;
        const reasons: string[] = [];
        if (!passed) {
            reasons.push(`${failedCount} of ${runs.length} runs failed (threshold: < ${maxFailedPerTest})`);
        }

        testVerdicts.push({
            testName,
            totalRuns: runs.length,
            failedRuns: failedCount,
            errorOrTimeoutRuns: errCount,
            skipped: allSkipped,
            passed,
            rubricMean: testMean,
            rubricDelta: testDelta,
            reasons,
        });
    }

    const criterionMeans: Record<string, number> = {};
    const criterionDeltas: Record<string, number | null> = {};
    for (const [key, values] of [...criterionBuckets.entries()].sort()) {
        const m = mean(values);
        if (m !== null) {
            criterionMeans[key] = m;
            criterionDeltas[key] = delta(m, baseline?.criterionMeans?.[key]);
        }
    }

    const suiteMean = mean(allRubricScores);
    const suiteDelta = delta(suiteMean, baseline?.suiteMean);

    const totalRuns = runVerdicts.length;
    const errorRate = totalRuns > 0 ? Number((errorOrTimeoutRuns / totalRuns).toFixed(4)) : 0;

    const gateReasons: string[] = [];
    const failedTests = testVerdicts.filter(t => !t.passed);
    if (failedTests.length > 0) {
        gateReasons.push(`${failedTests.length} test(s) failed gate: ${failedTests.map(t => t.testName).join(', ')}`);
    }
    if (totalRuns > 0 && errorRate > maxErrorRate) {
        gateReasons.push(
            `Error/timeout rate ${(errorRate * 100).toFixed(1)}% (${errorOrTimeoutRuns}/${totalRuns}) exceeds ${(maxErrorRate * 100).toFixed(1)}% limit`
        );
    }

    return {
        passed: gateReasons.length === 0,
        reasons: gateReasons,
        totalRuns,
        errorOrTimeoutRuns,
        errorRate,
        tests: testVerdicts,
        runs: runVerdicts,
        rubric: {
            suiteMean,
            suiteDelta,
            criterionMeans,
            criterionDeltas,
            testMeans,
            testDeltas,
        },
        skipSha: meta?.skipSha ?? null,
        mjVersion: meta?.mjVersion ?? report.mjVersion ?? null,
    };
}

function fmtNum(value: number | null): string {
    return value === null ? '—' : value.toFixed(3);
}

function fmtDelta(value: number | null): string {
    if (value === null) return '—';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(3)}`;
}

/** Renders a concise markdown summary (`summary.md`) for PR comments and CI artifacts. */
export function FormatGateSummaryMarkdown(result: GateEvaluationResult): string {
    const statusBadge = result.passed ? 'PASS' : 'FAIL';
    const lines: string[] = [
        `## Skip Eval Gate — ${statusBadge}`,
        '',
        `- **Tests:** ${result.tests.filter(t => t.passed).length}/${result.tests.length} passed`,
        `- **Runs:** ${result.totalRuns} total, ${result.errorOrTimeoutRuns} error/timeout (${(result.errorRate * 100).toFixed(1)}%)`,
        `- **Rubric Suite Mean (report-only):** ${fmtNum(result.rubric.suiteMean)} (delta: ${fmtDelta(result.rubric.suiteDelta)})`,
    ];

    if (result.skipSha) lines.push(`- **Skip SHA:** \`${result.skipSha}\``);
    if (result.mjVersion) lines.push(`- **MJ Version:** \`${result.mjVersion}\``);

    if (result.reasons.length > 0) {
        lines.push('', '### Gate Failures', ...result.reasons.map(r => `- ${r}`));
    }

    lines.push(
        '',
        '### Per-Test Results',
        '',
        '| Test | Status | Failed Runs | Rubric Mean | Delta |',
        '| --- | --- | --- | --- | --- |'
    );
    for (const t of result.tests) {
        const label = t.skipped ? 'SKIPPED' : t.passed ? 'PASS' : 'FAIL';
        lines.push(
            `| ${t.testName} | ${label} | ${t.failedRuns}/${t.totalRuns} | ${fmtNum(t.rubricMean)} | ${fmtDelta(t.rubricDelta)} |`
        );
    }

    const criteriaKeys = Object.keys(result.rubric.criterionMeans);
    if (criteriaKeys.length > 0) {
        lines.push(
            '',
            '### Rubric Criterion Means (Report-Only)',
            '',
            '| Criterion | Mean | Delta |',
            '| --- | --- | --- |'
        );
        for (const key of criteriaKeys) {
            lines.push(
                `| \`${key}\` | ${fmtNum(result.rubric.criterionMeans[key])} | ${fmtDelta(result.rubric.criterionDeltas[key] ?? null)} |`
            );
        }
    }

    lines.push('');
    return lines.join('\n');
}
