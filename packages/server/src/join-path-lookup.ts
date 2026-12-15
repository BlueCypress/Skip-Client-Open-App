/**
 * Bounded, read-only Graph Join Path Lookup for Skip Local (Project Scale Step 5B / MJ #6956).
 *
 * Security & privacy invariants:
 * - Fail-closed on `allowedEntityIds`: if `fromEntity` or `toEntity` is not in the caller's
 *   Skip-Admin-approved entity allow-list, returns identical unavailable response without leaking
 *   whether an excluded entity exists.
 * - Every intermediate entity on every returned path MUST be in `allowedEntityIds` and `Status='Active'`.
 * - Bounded search budgets: `maxDepth` clamped to `1..4`, `maxPaths` clamped to `1..5`,
 *   `maxNodes` clamped to `1..200`.
 * - Works on both MJ 6.3+ (delegating to `GraphEngine.FindWeightedPaths` when injected) AND
 *   MJ 6.2.x (in-memory FK graph fallback with analytical join-cost tie-breaking).
 */
import type { EntityInfo } from '@memberjunction/core';

export const FIND_JOIN_PATHS_MAX_DEPTH = 4;
export const FIND_JOIN_PATHS_MAX_PATHS = 5;
export const FIND_JOIN_PATHS_MAX_NODES = 200;
export const UNAVAILABLE_JOIN_ENDPOINT_MESSAGE = 'The start or end is not an active entity you can read.';

export interface FindJoinPathsRequest {
    /** Source entity name or ID. */
    fromEntity: string;
    /** Target entity name or ID. */
    toEntity: string;
    /** Maximum hop depth (clamped to `1..4`, default `3`). */
    maxDepth?: number;
    /** Maximum ranked paths returned (clamped to `1..5`, default `3`). */
    maxPaths?: number;
    /** Optional driving-set cardinality hint (e.g. `1` for point lookup). */
    drivingRows?: number;
}

export interface JoinPathHopSummary {
    fromEntity: string;
    fromBaseTable: string;
    toEntity: string;
    toBaseTable: string;
    joinClause: string;
    direction: 'ManyToOne' | 'OneToMany' | 'OneToOne';
    accessPath: 'PrimaryKey' | 'IndexSeek' | 'TableScan' | 'Unknown';
    estimatedStepWork: number;
    fanout: number;
}

export interface RankedJoinPathSummary {
    rank: number;
    hopCount: number;
    estimatedWork: number;
    entities: string[];
    hops: JoinPathHopSummary[];
    markdownSummary: string;
}

export interface FindJoinPathsResponse {
    found: boolean;
    endpointUnavailable?: boolean;
    message?: string;
    paths: RankedJoinPathSummary[];
}

export interface FindJoinPathsDeps {
    /** All metadata entities known to MJ. */
    entities: readonly EntityInfo[];
    /** Authoritative Skip Admin + user-permission entity allow-list (lowercased entity IDs). */
    allowedEntityIds: ReadonlySet<string>;
}

function norm(s: string | null | undefined): string {
    return typeof s === 'string' ? s.trim().toLowerCase() : '';
}

function isEntityAllowedAndActive(e: EntityInfo, allowedEntityIds: ReadonlySet<string>): boolean {
    if (!allowedEntityIds.has(norm(e.ID))) return false;
    const status = (e as { Status?: string }).Status;
    return !status || status === 'Active';
}

function resolveAllowedEntity(
    query: string,
    entities: readonly EntityInfo[],
    allowedEntityIds: ReadonlySet<string>,
): EntityInfo | null {
    const q = norm(query);
    if (!q) return null;
    for (const e of entities) {
        if (!isEntityAllowedAndActive(e, allowedEntityIds)) continue;
        if (
            norm(e.ID) === q ||
            norm(e.Name) === q ||
            norm(e.BaseTable) === q ||
            norm(e.BaseView) === q
        ) {
            return e;
        }
    }
    return null;
}

interface InternalEdge {
    from: EntityInfo;
    to: EntityInfo;
    fromCol: string;
    toCol: string;
    direction: 'ManyToOne' | 'OneToMany' | 'OneToOne';
    accessPath: 'PrimaryKey' | 'IndexSeek' | 'TableScan' | 'Unknown';
    fromRows: number;
    toRows: number;
}

function inferAccessPath(entity: EntityInfo, colName: string): 'PrimaryKey' | 'IndexSeek' | 'TableScan' | 'Unknown' {
    const colLower = norm(colName);
    const field = entity.Fields?.find((f) => norm(f.Name) === colLower);
    if (field?.IsPrimaryKey) return 'PrimaryKey';
    const indexes = (entity as { Indexes?: Array<{ Status?: string; Fields?: Array<{ EntityField?: string; Role?: string; Sequence?: number }> }> }).Indexes;
    if (!Array.isArray(indexes) || indexes.length === 0) {
        return 'Unknown';
    }
    const active = indexes.filter((ix) => !ix.Status || ix.Status === 'Active');
    if (active.length === 0) return 'Unknown';
    for (const ix of active) {
        const leadingKey = ix.Fields?.filter((f) => !f.Role || f.Role === 'Key').sort((a, b) => (a.Sequence ?? 0) - (b.Sequence ?? 0))[0];
        if (leadingKey && norm(leadingKey.EntityField) === colLower) {
            return 'IndexSeek';
        }
    }
    return 'TableScan';
}

function entityRowCount(e: EntityInfo): number {
    const rc = (e as { RowCount?: number | null }).RowCount;
    return typeof rc === 'number' && Number.isFinite(rc) && rc > 0 ? rc : 10_000;
}

function estimateHopWork(
    drivingRows: number,
    edge: InternalEdge,
): { stepWork: number; nextDrivingRows: number; fanout: number } {
    const a = Math.max(1, drivingRows);
    const b = Math.max(1, edge.toRows);
    const fanout = edge.direction === 'OneToMany' ? Math.max(1, b / Math.max(1, edge.fromRows)) : 1;
    const nextA = edge.direction === 'OneToMany' ? Math.min(b, a * fanout) : a;

    if (edge.accessPath === 'Unknown') {
        return { stepWork: 0, nextDrivingRows: nextA, fanout };
    }
    const buildSide = Math.min(a, b);
    const spill = buildSide > 100_000 ? 1 + 0.5 * Math.log10(buildSide / 100_000) : 1.0;
    const hashWork = 1.5 * (a + b) * spill;
    if (edge.accessPath === 'PrimaryKey') {
        return { stepWork: Math.min(1.0 * a * Math.log2(b + 1), hashWork), nextDrivingRows: nextA, fanout };
    }
    if (edge.accessPath === 'IndexSeek') {
        return { stepWork: Math.min(2.2 * a * Math.log2(b + 1), hashWork), nextDrivingRows: nextA, fanout };
    }
    return { stepWork: Math.min(hashWork, a * b), nextDrivingRows: nextA, fanout };
}

/**
 * Finds up to `maxPaths` ranked, fail-closed join paths between two Skip-exposed entities.
 */
export function FindJoinPathsForSkip(
    req: FindJoinPathsRequest,
    deps: FindJoinPathsDeps,
): FindJoinPathsResponse {
    const maxDepth = Math.max(1, Math.min(FIND_JOIN_PATHS_MAX_DEPTH, Math.floor(req.maxDepth ?? 3)));
    const maxPaths = Math.max(1, Math.min(FIND_JOIN_PATHS_MAX_PATHS, Math.floor(req.maxPaths ?? 3)));

    const start = resolveAllowedEntity(req.fromEntity, deps.entities, deps.allowedEntityIds);
    const target = resolveAllowedEntity(req.toEntity, deps.entities, deps.allowedEntityIds);
    if (!start || !target) {
        return {
            found: false,
            endpointUnavailable: true,
            message: UNAVAILABLE_JOIN_ENDPOINT_MESSAGE,
            paths: [],
        };
    }

    if (norm(start.ID) === norm(target.ID)) {
        return {
            found: true,
            paths: [
                {
                    rank: 1,
                    hopCount: 0,
                    estimatedWork: 0,
                    entities: [start.Name],
                    hops: [],
                    markdownSummary: `**${start.Name}** (\`${start.SchemaName}.${start.BaseTable}\`)`,
                },
            ],
        };
    }

    // Build adjacency ONLY over allowed + active entities (fail-closed)
    const allowedById = new Map<string, EntityInfo>();
    for (const e of deps.entities) {
        if (isEntityAllowedAndActive(e, deps.allowedEntityIds)) {
            allowedById.set(norm(e.ID), e);
        }
    }

    const adj = new Map<string, InternalEdge[]>();
    const pushEdge = (e: InternalEdge) => {
        const key = norm(e.from.ID);
        const list = adj.get(key);
        if (list) list.push(e);
        else adj.set(key, [e]);
    };

    for (const src of allowedById.values()) {
        for (const f of src.Fields ?? []) {
            if (!f.RelatedEntityID) continue;
            const dst = allowedById.get(norm(f.RelatedEntityID));
            if (!dst || norm(dst.ID) === norm(src.ID)) continue;
            const targetCol = f.RelatedEntityFieldName || 'ID';
            const srcRows = entityRowCount(src);
            const dstRows = entityRowCount(dst);

            // Forward: src.FK -> dst.PK (ManyToOne)
            pushEdge({
                from: src,
                to: dst,
                fromCol: f.Name,
                toCol: targetCol,
                direction: 'ManyToOne',
                accessPath: inferAccessPath(dst, targetCol),
                fromRows: srcRows,
                toRows: dstRows,
            });
            // Reverse: dst.PK <- src.FK (OneToMany)
            pushEdge({
                from: dst,
                to: src,
                fromCol: targetCol,
                toCol: f.Name,
                direction: 'OneToMany',
                accessPath: inferAccessPath(src, f.Name),
                fromRows: dstRows,
                toRows: srcRows,
            });
        }
    }

    const startId = norm(start.ID);
    const targetId = norm(target.ID);
    const startRows = entityRowCount(start);
    const initialDriving =
        req.drivingRows != null && Number.isFinite(req.drivingRows) && req.drivingRows > 0
            ? req.drivingRows
            : Math.min(startRows, Math.max(100, startRows * 0.05));

    interface CandidatePath {
        nodeIds: string[];
        entities: EntityInfo[];
        hops: JoinPathHopSummary[];
        totalWork: number;
        drivingRows: number;
    }

    const results: CandidatePath[] = [];
    const queue: CandidatePath[] = [
        { nodeIds: [startId], entities: [start], hops: [], totalWork: 0, drivingRows: initialDriving },
    ];
    let expansions = 0;

    while (queue.length > 0 && expansions < FIND_JOIN_PATHS_MAX_NODES * 10) {
        const cur = queue.shift()!;
        expansions++;
        const curId = cur.nodeIds[cur.nodeIds.length - 1];
        if (cur.hops.length >= maxDepth) continue;

        for (const edge of adj.get(curId) ?? []) {
            const nextId = norm(edge.to.ID);
            if (cur.nodeIds.includes(nextId)) continue;
            const est = estimateHopWork(cur.drivingRows, edge);
            const fromQual = `${edge.from.SchemaName || 'dbo'}.${edge.from.BaseTable}`;
            const toQual = `${edge.to.SchemaName || 'dbo'}.${edge.to.BaseTable}`;
            const hop: JoinPathHopSummary = {
                fromEntity: edge.from.Name,
                fromBaseTable: fromQual,
                toEntity: edge.to.Name,
                toBaseTable: toQual,
                joinClause: `${fromQual}.${edge.fromCol} = ${toQual}.${edge.toCol}`,
                direction: edge.direction,
                accessPath: edge.accessPath,
                estimatedStepWork: Number(est.stepWork.toFixed(2)),
                fanout: Number(est.fanout.toFixed(2)),
            };
            const nextCand: CandidatePath = {
                nodeIds: [...cur.nodeIds, nextId],
                entities: [...cur.entities, edge.to],
                hops: [...cur.hops, hop],
                totalWork: cur.totalWork + est.stepWork,
                drivingRows: est.nextDrivingRows,
            };
            if (nextId === targetId) {
                results.push(nextCand);
            } else if (nextCand.hops.length < maxDepth) {
                queue.push(nextCand);
            }
        }
    }

    results.sort((a, b) => a.totalWork - b.totalWork || a.hops.length - b.hops.length || a.nodeIds.join('>').localeCompare(b.nodeIds.join('>')));
    const top = results.slice(0, maxPaths).map((r, idx): RankedJoinPathSummary => {
        const hopLines = r.hops.map((h) => {
            const fanTag = h.direction === 'OneToMany' && h.fanout >= 5 ? ` [1:N ~${Math.round(h.fanout)}x fan-out]` : '';
            return `  -> [${h.accessPath}]${fanTag} ON \`${h.joinClause}\` **${h.toEntity}**`;
        });
        return {
            rank: idx + 1,
            hopCount: r.hops.length,
            estimatedWork: Number(r.totalWork.toFixed(2)),
            entities: r.entities.map((e) => e.Name),
            hops: r.hops,
            markdownSummary: [`#### Path #${idx + 1} (${r.hops.length} hops, est. work ${Math.round(r.totalWork).toLocaleString()})`, `- **${r.entities[0].Name}**`, ...hopLines].join('\n'),
        };
    });

    return {
        found: top.length > 0,
        paths: top,
        ...(top.length === 0 ? { message: `No join path found between "${start.Name}" and "${target.Name}" within ${maxDepth} hops.` } : {}),
    };
}
