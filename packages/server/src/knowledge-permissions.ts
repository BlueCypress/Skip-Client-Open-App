/**
 * Server-side helpers for Phase 5.1 (`callerPermissions` handshake) and Phase 5.3 (MJ 6.3+ Canon snapshot
 * serialization for Catalog Cache sync).
 */
import { createHash } from 'node:crypto';
import { RunView, type IMetadataProvider, type IRunViewProvider, type UserInfo } from '@memberjunction/core';
import { HasSkipAdministratorRole } from '@askskip/core-entities/skip-admin';
import type {
    SkipCallerPermissions,
    SkipCanonAgentNote,
    SkipCanonConcept,
    SkipCanonEdge,
    SkipCanonSnapshot,
} from '@askskip/types';

const GRAPH_CONCEPTS_ENTITY = 'MJ: Graph Concepts';
const GRAPH_EDGES_ENTITY = 'MJ: Graph Edges';
const AI_AGENT_NOTES_ENTITY = 'MJ: AI Agent Notes';

/**
 * Evaluates whether `contextUser` holds the `Skip Administrator` role (matched by stable role ID first,
 * falling back to role name). Evaluated strictly on the client MJAPI; chat knowledge approval is gated
 * exclusively on `Skip Administrator`.
 */
export function EvaluateCallerKnowledgePermissions(contextUser: UserInfo): SkipCallerPermissions {
    const isSkipAdministrator = HasSkipAdministratorRole(contextUser);
    return {
        isSkipAdministrator,
        canApproveKnowledge: isSkipAdministrator,
        ...(contextUser.Email ? { callerEmail: contextUser.Email } : {}),
    };
}

/**
 * Builds a hash-versioned Canon snapshot when the host MJ instance has MJ 6.3+ Canon entities
 * (`MJ: Graph Concepts` and `MJ: Graph Edges`) installed. Returns `undefined` on MJ 6.2 hosts.
 */
export async function BuildClientCanonSnapshot(
    provider: IMetadataProvider | undefined,
    contextUser: UserInfo,
): Promise<SkipCanonSnapshot | undefined> {
    const entities = provider?.Entities;
    if (!Array.isArray(entities) || entities.length === 0) {
        return undefined;
    }
    const hasConcepts = entities.some(e => e.Name === GRAPH_CONCEPTS_ENTITY);
    const hasEdges = entities.some(e => e.Name === GRAPH_EDGES_ENTITY);
    if (!hasConcepts || !hasEdges) {
        return undefined;
    }

    const rvProvider = 'RunView' in provider ? (provider as IMetadataProvider & IRunViewProvider) : undefined;
    const rv = new RunView(rvProvider);
    const queries = [
        {
            EntityName: GRAPH_CONCEPTS_ENTITY,
            ExtraFilter: `Status = 'Approved'`,
            OrderBy: 'Name ASC',
            ResultType: 'simple' as const,
        },
        {
            EntityName: GRAPH_EDGES_ENTITY,
            OrderBy: 'ID ASC',
            ResultType: 'simple' as const,
        },
    ];
    const hasAgentNotes = entities.some(e => e.Name === AI_AGENT_NOTES_ENTITY);
    if (hasAgentNotes) {
        queries.push({
            EntityName: AI_AGENT_NOTES_ENTITY,
            ExtraFilter: `Status = 'Active'`,
            OrderBy: 'ID ASC',
            ResultType: 'simple' as const,
        });
    }

    const results = await rv.RunViews<Record<string, unknown>>(queries, contextUser);
    if (!results[0]?.Success || !results[1]?.Success) {
        return undefined;
    }

    const concepts = mapCanonConcepts(results[0].Results ?? []);
    const conceptIDSet = new Set(concepts.map(c => c.id.toLowerCase()));
    const edges = mapCanonEdges(results[1].Results ?? [], conceptIDSet);
    const agentNotes = hasAgentNotes && results[2]?.Success
        ? mapCanonAgentNotes(results[2].Results ?? [])
        : [];

    const payload = { concepts, edges, agentNotes };
    const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return { hash, ...payload };
}

function mapCanonConcepts(rows: readonly Record<string, unknown>[]): SkipCanonConcept[] {
    const out: SkipCanonConcept[] = [];
    for (const row of rows) {
        const id = readStr(row, 'ID');
        const name = readStr(row, 'Name');
        const description = readStr(row, 'Description');
        if (!id || !name || !description) continue;
        const aliasesRaw = readStr(row, 'Aliases');
        const aliases = parseStringArray(aliasesRaw);
        out.push({
            id,
            name,
            description,
            ...(readStr(row, 'ConceptType') ? { conceptType: readStr(row, 'ConceptType') } : {}),
            ...(aliases.length > 0 ? { aliases } : {}),
            ...(typeof row['IsGlobalPin'] === 'boolean' ? { isGlobalPin: row['IsGlobalPin'] } : {}),
            ...(readStr(row, 'EffectiveFrom') ? { effectiveFrom: readStr(row, 'EffectiveFrom') } : {}),
            ...(readStr(row, 'EffectiveTo') ? { effectiveTo: readStr(row, 'EffectiveTo') } : {}),
            ...(readStr(row, '__mj_UpdatedAt') ? { updatedAt: readStr(row, '__mj_UpdatedAt') } : {}),
        });
    }
    return out;
}

function mapCanonEdges(
    rows: readonly Record<string, unknown>[],
    approvedConceptIDs: ReadonlySet<string>,
): SkipCanonEdge[] {
    const out: SkipCanonEdge[] = [];
    for (const row of rows) {
        const fromConceptID = readStr(row, 'FromConceptID') ?? readStr(row, 'SourceConceptID');
        const edgeType = readStr(row, 'EdgeType') ?? readStr(row, 'RelationshipType');
        if (!fromConceptID || !edgeType || !approvedConceptIDs.has(fromConceptID.toLowerCase())) continue;
        out.push({
            fromConceptID,
            edgeType,
            ...(readStr(row, 'ToConceptID') ? { toConceptID: readStr(row, 'ToConceptID') } : {}),
            ...(readStr(row, 'TargetEntityName') ? { targetEntityName: readStr(row, 'TargetEntityName') } : {}),
            ...(readStr(row, 'TargetSchemaName') ? { targetSchemaName: readStr(row, 'TargetSchemaName') } : {}),
            ...(readStr(row, 'TargetFieldName') ? { targetFieldName: readStr(row, 'TargetFieldName') } : {}),
        });
    }
    return out;
}

function mapCanonAgentNotes(rows: readonly Record<string, unknown>[]): SkipCanonAgentNote[] {
    const out: SkipCanonAgentNote[] = [];
    for (const row of rows) {
        const id = readStr(row, 'ID');
        const note = readStr(row, 'Note');
        if (!id || !note) continue;
        const title = readStr(row, 'Title') ?? note.split('\n')[0].slice(0, 120);
        out.push({
            id,
            title,
            body: note,
            ...(readStr(row, '__mj_UpdatedAt') ? { updatedAt: readStr(row, '__mj_UpdatedAt') } : {}),
        });
    }
    return out;
}

function readStr(row: Record<string, unknown>, key: string): string | undefined {
    const v = row[key];
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    if (v instanceof Date) return v.toISOString();
    return undefined;
}

function parseStringArray(raw: string | undefined): string[] {
    if (!raw) return [];
    try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        }
    } catch {
        // Fallback to comma-separated aliases
    }
    return raw.split(',').map(s => s.trim()).filter(Boolean);
}
