/**
 * Skip rubric content shaper (`Skip: Gate Subject`, plans/demo-client-eval-gate.md §6.1).
 *
 * Shapes the rubric subject in this exact priority order:
 * 1. The question (`InputDefinition.userMessage`)
 * 2. `ExpectedOutcomes.skip.judgeGuidance`
 * 3. `ExpectedOutcomes.judgeValidationCriteria`
 * 4. Digest of the delivered ComponentSpec (name, description, functionalRequirements, and per query: name, category, SQL, parameters) — component `code` is omitted
 * 5. Headline-number results (statuses and scalar values, NEVER query result rows)
 *
 * Trims lower-priority sections cleanly to stay under the configured budget (default 48,000 chars)
 * and logs when trimming occurs.
 */

import { GetCachedHeadlineOutcome, HeadlineCacheKey } from '../oracles/skip-headline-numbers.js';
import type { OracleInput } from '../oracles/types.js';
import { BuildComponentSpecDigest, ExtractComponentSpec } from '../spec-walker.js';

export const SKIP_GATE_CONTENT_SHAPER_NAME = 'Skip: Gate Subject';
export const DEFAULT_SKIP_SUBJECT_BUDGET = 48_000;

export interface RubricSubjectContentLike {
    title?: string;
    text?: string;
    fields?: Record<string, unknown>;
    sections?: Array<{ heading: string; text: string }>;
}

export interface RubricContentRegistryLike {
    Register(entityName: string, shaper: (record: unknown) => RubricSubjectContentLike): void;
}

function parseMaybeJson(value: unknown): Record<string, unknown> | null {
    if (!value) return null;
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value) as unknown;
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
                ? (parsed as Record<string, unknown>)
                : null;
        } catch {
            return null;
        }
    }
    return typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/**
 * Builds the `RubricSubjectContent` for a Skip gate test run, respecting section priority order
 * and trimming to stay within `budgetChars`.
 */
export function ShapeSkipGateSubject(
    rawRecord: unknown,
    budgetChars: number = DEFAULT_SKIP_SUBJECT_BUDGET,
    logger: (message: string) => void = msg => console.warn(msg)
): RubricSubjectContentLike {
    const input = (rawRecord ?? {}) as OracleInput & {
        headlineOutcome?: { Results: unknown[]; Summary: unknown; Passed: boolean };
    };
    const inputDef = parseMaybeJson(input.test?.InputDefinition);
    const expected = parseMaybeJson(input.expectedOutput ?? input.test?.ExpectedOutcomes);
    const skipBlock = expected?.skip && typeof expected.skip === 'object'
        ? (expected.skip as Record<string, unknown>)
        : null;

    const question =
        typeof inputDef?.userMessage === 'string'
            ? inputDef.userMessage
            : typeof inputDef?.prompt === 'string'
              ? inputDef.prompt
              : '';
    const judgeGuidance = skipBlock?.judgeGuidance ?? null;
    const judgeValidationCriteria = Array.isArray(expected?.judgeValidationCriteria)
        ? expected.judgeValidationCriteria
        : [];
    const specDigest = BuildComponentSpecDigest(ExtractComponentSpec(input.actualOutput));
    const headlineOutcome = input.headlineOutcome ?? GetCachedHeadlineOutcome(HeadlineCacheKey(input)) ?? null;

    const rawSections: Array<{ heading: string; text: string }> = [
        {
            heading: 'Question',
            text: question || '(no question provided)',
        },
        {
            heading: 'Judge Guidance',
            text: judgeGuidance ? JSON.stringify(judgeGuidance, null, 2) : '(none)',
        },
        {
            heading: 'Validation Criteria',
            text: judgeValidationCriteria.length > 0 ? JSON.stringify(judgeValidationCriteria, null, 2) : '(none)',
        },
        {
            heading: 'Delivered Component Spec Digest',
            text: specDigest ? JSON.stringify(specDigest, null, 2) : '(no ComponentSpec delivered)',
        },
        {
            heading: 'Headline Number Results',
            text: headlineOutcome
                ? JSON.stringify(
                      {
                          passed: headlineOutcome.Passed,
                          summary: headlineOutcome.Summary,
                          results: headlineOutcome.Results,
                      },
                      null,
                      2
                  )
                : '(not run)',
        },
    ];

    const sections: Array<{ heading: string; text: string }> = [];
    let remaining = Math.max(1000, budgetChars);
    let trimmed = false;

    for (const sec of rawSections) {
        const overhead = sec.heading.length + 12;
        if (sec.text.length + overhead <= remaining) {
            sections.push(sec);
            remaining -= sec.text.length + overhead;
        } else if (remaining > overhead + 80) {
            const allowed = remaining - overhead - 20;
            sections.push({
                heading: sec.heading,
                text: sec.text.slice(0, allowed) + '\n... [trimmed]',
            });
            remaining = 0;
            trimmed = true;
        } else {
            sections.push({
                heading: sec.heading,
                text: '[omitted: subject budget exceeded]',
            });
            trimmed = true;
        }
    }

    if (trimmed) {
        logger(`[${SKIP_GATE_CONTENT_SHAPER_NAME}] Subject exceeded ${budgetChars} chars and was trimmed.`);
    }

    return {
        title: input.test?.Name ? String(input.test.Name) : 'Skip Gate Evaluation',
        sections,
    };
}

/**
 * Registers `Skip: Gate Subject` into a `RubricContentRegistry` instance.
 */
export function RegisterSkipRubricContentShaper(
    registry: RubricContentRegistryLike,
    budgetChars: number = DEFAULT_SKIP_SUBJECT_BUDGET
): void {
    registry.Register(SKIP_GATE_CONTENT_SHAPER_NAME, record => ShapeSkipGateSubject(record, budgetChars));
}
