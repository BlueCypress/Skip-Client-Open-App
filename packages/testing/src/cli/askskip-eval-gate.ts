#!/usr/bin/env node
/**
 * `askskip-eval-gate` CLI (plans/demo-client-eval-gate.md §6.1).
 *
 * Usage:
 *   npx askskip-eval-gate --input=suite-result.json [--policy=gate-policy.json] \
 *     [--baseline=skip-eval-baselines/latest.json] [--out-dir=.] [--skip-sha=<sha>] [--mj-version=<ver>]
 *
 * Writes `gate-result.json` and `summary.md` to `--out-dir`.
 * Exit codes:
 *   0 — gate passed
 *   1 — gate failed
 *   2 — input / policy / baseline could not be read or parsed
 */

import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
    EvaluateGate,
    FormatGateSummaryMarkdown,
    type GateBaselineRubric,
    type GatePolicy,
    type SuiteReportInput,
} from '../gate/eval-gate.js';

function parseArgs(argv: string[]): Record<string, string> {
    const parsed: Record<string, string> = {};
    for (const arg of argv) {
        const match = arg.match(/^--([a-z][a-z0-9-]*)=(.+)$/i);
        if (match) parsed[match[1]] = match[2];
    }
    return parsed;
}

function readJsonFile<T>(filePath: string, label: string): T {
    try {
        return JSON.parse(readFileSync(filePath, 'utf8')) as T;
    } catch (error) {
        throw new Error(`Unable to read ${label} (${filePath}): ${error instanceof Error ? error.message : String(error)}`);
    }
}

function main(): void {
    const args = parseArgs(process.argv.slice(2));
    if (!args['input']) {
        console.error(
            'Usage: askskip-eval-gate --input=<suite-json> [--policy=<policy-json>] [--baseline=<baseline-json>] [--out-dir=<dir>] [--skip-sha=<sha>] [--mj-version=<ver>]'
        );
        process.exit(2);
    }

    let report: SuiteReportInput;
    let policy: GatePolicy = {};
    let baseline: GateBaselineRubric | null = null;

    try {
        report = readJsonFile<SuiteReportInput>(resolve(args['input']), 'suite report');
        if (args['policy']) {
            policy = readJsonFile<GatePolicy>(resolve(args['policy']), 'gate policy');
        }
        if (args['baseline']) {
            const rawBaseline = readJsonFile<Record<string, unknown>>(resolve(args['baseline']), 'baseline');
            baseline = (rawBaseline.rubric ?? rawBaseline) as GateBaselineRubric;
        }
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(2);
    }

    const result = EvaluateGate(report, policy, baseline, {
        skipSha: args['skip-sha'] ?? null,
        mjVersion: args['mj-version'] ?? null,
    });
    const summaryMd = FormatGateSummaryMarkdown(result);

    const outDir = resolve(args['out-dir'] ?? '.');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'gate-result.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
    writeFileSync(join(outDir, 'summary.md'), summaryMd, 'utf8');

    console.log(summaryMd);
    process.exit(result.passed ? 0 : 1);
}

const isMain =
    process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
    main();
}
