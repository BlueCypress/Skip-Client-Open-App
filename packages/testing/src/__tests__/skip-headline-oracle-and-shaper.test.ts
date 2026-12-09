import { existsSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallSkipTestingMetadata } from '../cli/askskip-testing.js';
import type { QueryExecutor } from '../mjapi-query-runner.js';
import {
    ClearCachedHeadlineOutcomes,
    EvaluateHeadlinePassPolicy,
    SkipHeadlineNumbersOracle,
} from '../oracles/skip-headline-numbers.js';
import { ShapeSkipGateSubject } from '../rubric/skip-content-shaper.js';

const tempDirs: string[] = [];

afterEach(() => {
    ClearCachedHeadlineOutcomes();
    while (tempDirs.length > 0) {
        rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
});

describe('SkipHeadlineNumbersOracle & ShapeSkipGateSubject', () => {
    it('enforces pass policy: 0 fails and at most 1 not-found', () => {
        expect(EvaluateHeadlinePassPolicy({ Declared: 3, Pass: 3, Fail: 0, NotFound: 0, Unchecked: 0, Share: 1 })).toBe(true);
        expect(EvaluateHeadlinePassPolicy({ Declared: 3, Pass: 2, Fail: 0, NotFound: 1, Unchecked: 0, Share: 0.67 })).toBe(true);
        expect(EvaluateHeadlinePassPolicy({ Declared: 3, Pass: 1, Fail: 0, NotFound: 2, Unchecked: 0, Share: 0.33 })).toBe(false);
        expect(EvaluateHeadlinePassPolicy({ Declared: 3, Pass: 2, Fail: 1, NotFound: 0, Unchecked: 0, Share: 0.67 })).toBe(false);
    });

    it('runs optimal + candidate queries, never leaks rows into details, and feeds ShapeSkipGateSubject', async () => {
        const fakeExecutor: QueryExecutor = {
            LoadCatalogQueries: vi.fn().mockResolvedValue([
                {
                    ID: 'Q-CAND',
                    Name: 'Active Members By Type',
                    CategoryID: 'C1',
                    CategoryPath: 'Skip/Membership',
                    SQL: 'SELECT MembershipType, ActiveMemberCount FROM CandidateTable',
                    Status: 'Approved',
                    CreatedAt: '2026-12-02T15:00:00Z',
                    CreatedBy: 'Skip Service',
                },
            ]),
            RunSQL: vi.fn().mockResolvedValue({
                Success: true,
                Capped: false,
                HasRequiredParameters: false,
                Rows: [
                    { MembershipType: 'Individual', ActiveMemberCount: 985, SecretEmail: 'alice@example.com' },
                    { MembershipType: 'Student', ActiveMemberCount: 479, SecretEmail: 'bob@example.com' },
                ],
            }),
            DeleteQuery: vi.fn(),
        };

        const oracleInput = {
            test: {
                ID: 'TEST-1',
                Name: 'Active Members by Type',
                InputDefinition: { userMessage: 'How many active members by type?' },
                ExpectedOutcomes: {
                    judgeValidationCriteria: ['Chart shows membership types'],
                    skip: {
                        judgeGuidance: { mustHave: ['COUNT(DISTINCT MemberID)'] },
                        headlineNumbers: [
                            {
                                label: 'Total active members',
                                query: 'Active Members By Type',
                                measure: { kind: 'total', column: 'ActiveMemberCount' },
                                tolerance: { absolute: 0 },
                            },
                        ],
                        optimalQueries: [
                            {
                                name: 'Active Members By Type',
                                categoryPath: 'Skip/Membership',
                                sql: 'SELECT MembershipType, ActiveMemberCount FROM OptimalTable',
                                parameters: [],
                                compositionDependencies: [],
                            },
                        ],
                    },
                },
            },
            actualOutput: {
                payload: {
                    name: 'ActiveMembersChart',
                    description: 'Shows active members by type',
                    functionalRequirements: 'Bar chart + roster',
                    code: 'const SUPER_SECRET_COMPONENT_CODE = true;',
                    dataRequirements: {
                        queries: [{ name: 'Active Members By Type', categoryPath: 'Skip/Membership' }],
                    },
                },
            },
            targetEntity: { ID: 'RUN-42' },
        };

        const oracle = new SkipHeadlineNumbersOracle(() => fakeExecutor);
        const result = await oracle.evaluate(oracleInput, {});

        expect(result.passed).toBe(true);
        expect(result.score).toBe(1);
        // Security rule (§8): raw rows / emails must never appear in details
        expect(JSON.stringify(result.details)).not.toContain('alice@example.com');
        expect(JSON.stringify(result.details)).not.toContain('bob@example.com');

        // ShapeSkipGateSubject orders Question -> Judge Guidance -> Validation Criteria -> Spec Digest -> Headline Results, omits code & rows
        const shaped = ShapeSkipGateSubject(oracleInput);
        expect(shaped.sections?.map(s => s.heading)).toEqual([
            'Question',
            'Judge Guidance',
            'Validation Criteria',
            'Delivered Component Spec Digest',
            'Headline Number Results',
        ]);
        const serialized = JSON.stringify(shaped);
        expect(serialized).toContain('How many active members by type?');
        expect(serialized).toContain('COUNT(DISTINCT MemberID)');
        expect(serialized).toContain('Total active members');
        expect(serialized).not.toContain('SUPER_SECRET_COMPONENT_CODE');
        expect(serialized).not.toContain('alice@example.com');
    });

    it('logs and trims when subject exceeds budget', () => {
        const logs: string[] = [];
        const shaped = ShapeSkipGateSubject(
            {
                test: {
                    Name: 'Big Test',
                    InputDefinition: { userMessage: 'Question' },
                    ExpectedOutcomes: { skip: { judgeGuidance: { mustHave: ['x'.repeat(2500)] } } },
                },
            },
            1200,
            msg => logs.push(msg)
        );
        expect(logs.some(l => l.includes('trimmed'))).toBe(true);
        expect(JSON.stringify(shaped)).toContain('[trimmed]');
    });

    it('install-metadata copies rubrics and rubric-publications into target directory', () => {
        const dir = mkdtempSync(join(tmpdir(), 'skip-testing-meta-'));
        tempDirs.push(dir);

        const installed = InstallSkipTestingMetadata(dir);
        expect(installed.CopiedDirectories).toHaveLength(2);
        expect(existsSync(join(dir, 'metadata', 'rubrics', '.skip-answer-quality.json'))).toBe(true);
        expect(existsSync(join(dir, 'metadata', 'rubric-publications', '.skip-answer-quality.json'))).toBe(true);
    });
});
