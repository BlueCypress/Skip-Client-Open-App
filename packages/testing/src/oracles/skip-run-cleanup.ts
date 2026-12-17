/**
 * `skip-run-cleanup` oracle (plans/demo-client-eval-gate.md §6.1, §8).
 *
 * Deletes `MJ: Queries` rows created during this test run:
 * - Name appears in this run's delivered ComponentSpec (`WalkSpecQueries`),
 * - Created by the Skip Service user,
 * - Created at or after the agent run's `StartedAt`,
 * - Outside curated categories (`Golden-Queries` and any configured `exposedQueryCategories`).
 *
 * Weight 0, always last, always passes unless cleanup itself errors. Logs every deleted ID.
 * Production safety (§8): NEVER selects by time window alone.
 */

import {
    CreateMJAPIQueryExecutor,
    ResolveMJAPIConfig,
    type CatalogQueryRecord,
    type QueryExecutor,
} from '../mjapi-query-runner.js';
import { ExtractComponentSpec, WalkSpecQueries } from '../spec-walker.js';
import type { IOracle, OracleConfig, OracleInput, OracleResult } from './types.js';

export interface CleanupSelectionInput {
    CatalogQueries: CatalogQueryRecord[];
    SpecQueryNames: string[];
    SkipServiceUsers: string[];
    RunStartedAt: Date;
    CuratedCategories?: string[];
}

function normalize(value: string | null | undefined): string {
    return (value ?? '').trim().toLowerCase();
}

function isCuratedCategory(categoryPath: string, curatedCategories: string[]): boolean {
    const normalizedPath = normalize(categoryPath);
    if (!normalizedPath) return false;
    for (const curated of curatedCategories) {
        const prefix = normalize(curated);
        if (!prefix) continue;
        if (normalizedPath === prefix || normalizedPath.startsWith(prefix + '/')) {
            return true;
        }
    }
    return false;
}

/**
 * Pure selection predicate for `skip-run-cleanup`.
 * Enforces all four safety conditions (name in spec, Skip Service user, created >= StartedAt,
 * outside curated categories) so real/curated queries can never be selected.
 */
export function SelectQueriesForCleanup(input: CleanupSelectionInput): CatalogQueryRecord[] {
    const specNames = new Set(input.SpecQueryNames.map(normalize).filter(Boolean));
    if (specNames.size === 0) return [];

    const allowedUsers = new Set(input.SkipServiceUsers.map(normalize).filter(Boolean));
    if (allowedUsers.size === 0) return [];

    const startedAtMs = input.RunStartedAt.getTime();
    if (!Number.isFinite(startedAtMs)) return [];

    const curated = ['Golden-Queries', ...(input.CuratedCategories ?? [])];

    return input.CatalogQueries.filter(q => {
        if (!specNames.has(normalize(q.Name))) return false;
        if (!allowedUsers.has(normalize(q.CreatedBy))) return false;
        if (!q.CreatedAt) return false;
        const createdMs = Date.parse(q.CreatedAt);
        if (!Number.isFinite(createdMs) || createdMs < startedAtMs) return false;
        if (isCuratedCategory(q.CategoryPath, curated)) return false;
        return true;
    });
}

export class SkipRunCleanupOracle implements IOracle {
    public readonly type = 'skip-run-cleanup';

    private readonly executorFactory?: (config: Record<string, unknown>) => QueryExecutor | null;
    private readonly logger: (message: string) => void;

    public constructor(
        executorFactory?: (config: Record<string, unknown>) => QueryExecutor | null,
        logger: (message: string) => void = msg => console.log(msg)
    ) {
        this.executorFactory = executorFactory;
        this.logger = logger;
    }

    public async evaluate(input: OracleInput, config: OracleConfig): Promise<OracleResult> {
        const spec = ExtractComponentSpec(input.actualOutput);
        const specQueryNames = WalkSpecQueries(spec).map(q => q.name);
        if (specQueryNames.length === 0) {
            return {
                oracleType: this.type,
                passed: true,
                score: 1,
                message: 'No delivered queries in ComponentSpec; nothing to clean up.',
                details: { deletedIds: [] },
            };
        }

        const startedAtRaw = input.targetEntity?.StartedAt;
        if (!startedAtRaw) {
            return {
                oracleType: this.type,
                passed: true,
                score: 1,
                message: 'Agent run StartedAt unavailable; skipping query cleanup for safety.',
                details: { deletedIds: [], skippedReason: 'missing-started-at' },
            };
        }
        const runStartedAt = startedAtRaw instanceof Date ? startedAtRaw : new Date(String(startedAtRaw));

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
                message: 'MJAPI configuration missing for skip-run-cleanup.',
            };
        }

        try {
            const catalog = await executor.LoadCatalogQueries();
            const skipServiceUsers = Array.isArray(oracleCfg.skipServiceUsers)
                ? oracleCfg.skipServiceUsers.map(String)
                : [
                      process.env.SKIP_SERVICE_USER?.trim() || 'Skip Service',
                      'Skip Service',
                      'skip@memberjunction.org',
                  ];
            const exposedQueryCategories = Array.isArray(oracleCfg.exposedQueryCategories)
                ? oracleCfg.exposedQueryCategories.map(String)
                : [];

            const targets = SelectQueriesForCleanup({
                CatalogQueries: catalog,
                SpecQueryNames: specQueryNames,
                SkipServiceUsers: skipServiceUsers,
                RunStartedAt: runStartedAt,
                CuratedCategories: exposedQueryCategories,
            });

            const deletedIds: string[] = [];
            for (const q of targets) {
                const ok = await executor.DeleteQuery(q.ID);
                if (ok) {
                    deletedIds.push(q.ID);
                    this.logger(`[skip-run-cleanup] Deleted query ${q.ID} (${q.CategoryPath}/${q.Name})`);
                }
            }

            return {
                oracleType: this.type,
                passed: true,
                score: 1,
                message: `Cleaned up ${deletedIds.length} query row(s) created during this run.`,
                details: { deletedIds },
            };
        } catch (error) {
            return {
                oracleType: this.type,
                passed: false,
                score: 0,
                message: `skip-run-cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
            };
        }
    }
}
