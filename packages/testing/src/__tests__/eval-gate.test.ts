import { describe, expect, it } from 'vitest';
import {
    EvaluateGate,
    FormatGateSummaryMarkdown,
    type SuiteReportInput,
} from '../gate/eval-gate.js';

function passingRun(testName: string, rubricScore = 0.85, criteria: Record<string, number> = {}) {
    return {
        testName,
        status: 'Passed',
        oracleResults: [
            { oracleType: 'trace-no-errors', passed: true, score: 1 },
            { oracleType: 'skip-headline-numbers', passed: true, score: 1 },
            { oracleType: 'rubric', passed: true, score: rubricScore, details: { criterionScores: criteria } },
            { oracleType: 'skip-run-cleanup', passed: true, score: 1 },
        ],
    };
}

describe('askskip-eval-gate policy (EvaluateGate)', () => {
    it('passes when at most 1 of 3 runs fails per test, and rubric failure NEVER fails a run', () => {
        const report: SuiteReportInput = {
            runs: [
                passingRun('Test A', 0.9, { 'population-and-measure-semantics': 1.0 }),
                {
                    testName: 'Test A',
                    status: 'Passed',
                    oracleResults: [
                        { oracleType: 'trace-no-errors', passed: true, score: 1 },
                        { oracleType: 'skip-headline-numbers', passed: true, score: 1 },
                        // Rubric failed, but rubric is report-only and must NEVER fail the run
                        { oracleType: 'rubric', passed: false, score: 0.4, details: { criterionScores: { 'population-and-measure-semantics': 0.5 } } },
                    ],
                },
                {
                    testName: 'Test A',
                    status: 'Failed',
                    oracleResults: [
                        { oracleType: 'trace-no-errors', passed: true, score: 1 },
                        { oracleType: 'skip-headline-numbers', passed: false, score: 0, message: 'Out of tolerance' },
                        { oracleType: 'rubric', passed: true, score: 0.7, details: { criterionScores: { 'population-and-measure-semantics': 0.75 } } },
                    ],
                },
            ],
        };

        const result = EvaluateGate(
            report,
            { maxFailedRunsPerTest: 2, maxErrorRate: 0.1 },
            {
                suiteMean: 0.65,
                criterionMeans: { 'population-and-measure-semantics': 0.7 },
                testMeans: { 'Test A': 0.65 },
            },
            { skipSha: 'abc1234', mjVersion: '6.2.4' }
        );

        expect(result.passed).toBe(true);
        expect(result.tests[0].failedRuns).toBe(1);
        expect(result.rubric.suiteMean).toBeCloseTo(0.6667, 3);
        expect(result.rubric.suiteDelta).toBeCloseTo(0.0167, 3);
        expect(result.rubric.criterionDeltas['population-and-measure-semantics']).toBeCloseTo(0.05, 3);

        const md = FormatGateSummaryMarkdown(result);
        expect(md).toContain('Skip Eval Gate — PASS');
        expect(md).toContain('abc1234');
        expect(md).toContain('population-and-measure-semantics');
    });

    it('fails the gate when 2 of 3 runs fail for a test', () => {
        const report: SuiteReportInput = {
            runs: [
                passingRun('Test B'),
                {
                    testName: 'Test B',
                    status: 'Failed',
                    oracleResults: [
                        { oracleType: 'trace-no-errors', passed: false, score: 0 },
                        { oracleType: 'skip-headline-numbers', passed: true, score: 1 },
                    ],
                },
                {
                    testName: 'Test B',
                    status: 'Failed',
                    oracleResults: [
                        { oracleType: 'trace-no-errors', passed: true, score: 1 },
                        { oracleType: 'skip-headline-numbers', passed: false, score: 0 },
                    ],
                },
            ],
        };

        const result = EvaluateGate(report);
        expect(result.passed).toBe(false);
        expect(result.tests[0].passed).toBe(false);
        expect(result.tests[0].failedRuns).toBe(2);
    });

    it('handles skipped tests without failing the gate', () => {
        const report: SuiteReportInput = {
            runs: [
                passingRun('Test A'),
                passingRun('Test A'),
                passingRun('Test A'),
                { testName: 'Test Skipped', status: 'Skipped', oracleResults: [] },
            ],
        };

        const result = EvaluateGate(report);
        expect(result.passed).toBe(true);
        const skipped = result.tests.find(t => t.testName === 'Test Skipped');
        expect(skipped?.skipped).toBe(true);
        expect(skipped?.passed).toBe(true);
    });

    it('fails both test and error-rate policy when all runs time out', () => {
        const report: SuiteReportInput = {
            runs: [
                { testName: 'Slow Test', status: 'Timeout', oracleResults: [] },
                { testName: 'Slow Test', status: 'Timeout', oracleResults: [] },
                { testName: 'Slow Test', status: 'Timeout', oracleResults: [] },
            ],
        };

        const result = EvaluateGate(report);
        expect(result.passed).toBe(false);
        expect(result.errorRate).toBe(1);
        expect(result.reasons.some(r => r.includes('Error/timeout rate'))).toBe(true);
        expect(result.reasons.some(r => r.includes('Slow Test'))).toBe(true);
    });

    it('fails a run when trace-no-errors oracle result is missing', () => {
        const report: SuiteReportInput = {
            runs: [
                { testName: 'Missing Oracle Test', status: 'Passed', oracleResults: [] },
                { testName: 'Missing Oracle Test', status: 'Passed', oracleResults: [] },
                passingRun('Missing Oracle Test'),
            ],
        };

        const result = EvaluateGate(report);
        expect(result.passed).toBe(false);
        expect(result.tests[0].failedRuns).toBe(2);
        expect(result.runs[0].reasons[0]).toContain('Missing trace-no-errors');
    });
});
