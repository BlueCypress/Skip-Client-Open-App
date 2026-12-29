/**
 * Server implementation of `SkipAdmin.ExportSkipKnowledgeToCanon` (#814):
 * Exports Approved `Skip.KnowledgeNote` records into an MJ 6.3+ client's Canon via MJ Entities +
 * `TransactionGroup`, resolving `ApprovedByEmail` → `__mj.User` as `contextUser`, and indexing the
 * exported concepts for graph retrieval when available.
 */
import {
    BaseRemotableOperation,
    CompositeKey,
    LogStatus,
    Metadata,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type IRunViewProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY,
    ExportSkipKnowledgeToCanonOperation,
    HasSkipAdministratorRole,
    type ExportKnowledgeNoteLinkPayload,
    type ExportKnowledgeNotePayload,
    type ExportKnowledgeNoteResult,
    type ExportSkipKnowledgeToCanonInput,
    type ExportSkipKnowledgeToCanonOutput,
} from '@askskip/core-entities';

const GRAPH_CONCEPTS_ENTITY = 'MJ: Graph Concepts';
const GRAPH_EDGES_ENTITY = 'MJ: Graph Edges';
const AI_AGENT_NOTES_ENTITY = 'MJ: AI Agent Notes';
const USERS_ENTITY = 'MJ: Users';

@RegisterClass(BaseRemotableOperation, EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY)
export class ExportSkipKnowledgeToCanonOperationServer extends ExportSkipKnowledgeToCanonOperation {
    protected override async InternalExecute(
        input: ExportSkipKnowledgeToCanonInput,
        provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ExportSkipKnowledgeToCanonOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may export Skip Knowledge Notes to Canon.');
        }
        if (!Array.isArray(input.Notes) || input.Notes.length === 0) {
            return { Results: [], Warnings: [], GraphIndexed: false };
        }

        const hasGraphConcepts = provider.Entities.some(e => e.Name === GRAPH_CONCEPTS_ENTITY);
        const hasGraphEdges = provider.Entities.some(e => e.Name === GRAPH_EDGES_ENTITY);
        if (!hasGraphConcepts || !hasGraphEdges) {
            throw new Error(
                `Canon export requires MemberJunction 6.3+ (${GRAPH_CONCEPTS_ENTITY} and ${GRAPH_EDGES_ENTITY} entities are not installed in this host).`,
            );
        }

        const md = new Metadata();
        const emailUserCache = new Map<string, UserInfo>();
        const results: ExportKnowledgeNoteResult[] = [];
        const warnings: string[] = [];

        for (const note of input.Notes) {
            const effectiveUser = await resolveApproverUser(note.ApprovedByEmail, user, provider, emailUserCache, warnings);
            const exported = await exportSingleNote(note, md, effectiveUser);
            results.push(exported);
        }

        const graphIndexed = await tryIndexCanonConcepts(user, warnings);
        LogStatus(`[ExportSkipKnowledgeToCanon] Exported ${results.length} note(s) to Canon (graphIndexed=${graphIndexed}).`);
        return { Results: results, Warnings: warnings, GraphIndexed: graphIndexed };
    }
}

async function resolveApproverUser(
    approvedByEmail: string | undefined,
    fallbackUser: UserInfo,
    provider: IMetadataProvider,
    cache: Map<string, UserInfo>,
    warnings: string[],
): Promise<UserInfo> {
    const email = approvedByEmail?.trim().toLowerCase();
    if (!email) return fallbackUser;
    const cached = cache.get(email);
    if (cached) return cached;

    const rvProvider = 'RunView' in provider ? (provider as IMetadataProvider & IRunViewProvider) : undefined;
    const rv = new RunView(rvProvider);
    const escaped = email.replace(/'/g, "''");
    const res = await rv.RunView<{ ID: string; Email: string; Name: string }>({
        EntityName: USERS_ENTITY,
        ExtraFilter: `LOWER(Email) = '${escaped}'`,
        MaxRows: 1,
        ResultType: 'simple',
    }, fallbackUser);

    if (res.Success && res.Results && res.Results.length > 0) {
        const match = res.Results[0];
        const resolved = { ...fallbackUser, ID: match.ID, Email: match.Email, Name: match.Name } as UserInfo;
        cache.set(email, resolved);
        return resolved;
    }

    warnings.push(`Approver "${approvedByEmail}" not found in ${USERS_ENTITY}; attributing export to ${fallbackUser.Email}.`);
    cache.set(email, fallbackUser);
    return fallbackUser;
}

async function exportSingleNote(
    note: ExportKnowledgeNotePayload,
    md: Metadata,
    contextUser: UserInfo,
): Promise<ExportKnowledgeNoteResult> {
    const tg = await md.CreateTransactionGroup();
    const nowIso = new Date().toISOString();

    if (note.NoteType === 'AgentBehavior') {
        const agentNote = await md.GetEntityObject<BaseEntity>(AI_AGENT_NOTES_ENTITY, contextUser);
        if (note.ExistingCanonConceptID) {
            await agentNote.InnerLoad(CompositeKey.FromID(note.ExistingCanonConceptID));
        } else {
            agentNote.NewRecord();
        }
        setIfFieldExists(agentNote, 'Note', `${note.Title}\n\n${note.Body}`);
        setIfFieldExists(agentNote, 'Status', 'Active');
        setIfFieldExists(agentNote, 'Type', 'Canonical');
        agentNote.TransactionGroup = tg;
        await agentNote.Save();
        const committed = await tg.Submit();
        if (!committed) {
            throw new Error(`Failed to export AgentBehavior note "${note.Title}" to ${AI_AGENT_NOTES_ENTITY}.`);
        }
        return {
            NoteID: note.NoteID,
            CanonExportedConceptID: String(agentNote.Get('ID')),
            CanonExportedAt: nowIso,
            TargetKind: 'AgentNote',
            EdgesCreated: 0,
        };
    }

    const concept = await md.GetEntityObject<BaseEntity>(GRAPH_CONCEPTS_ENTITY, contextUser);
    if (note.ExistingCanonConceptID) {
        await concept.InnerLoad(CompositeKey.FromID(note.ExistingCanonConceptID));
    } else {
        concept.NewRecord();
    }
    setIfFieldExists(concept, 'Name', note.Title);
    setIfFieldExists(concept, 'Description', note.Body);
    setIfFieldExists(concept, 'ConceptType', note.NoteType);
    setIfFieldExists(concept, 'Origin', 'Declared');
    setIfFieldExists(concept, 'Status', 'Approved');
    if (note.Synonyms && note.Synonyms.length > 0) {
        setIfFieldExists(concept, 'Aliases', JSON.stringify(note.Synonyms));
    }
    concept.TransactionGroup = tg;
    await concept.Save();

    const conceptID = String(concept.Get('ID'));
    let edgesCreated = 0;

    for (const link of note.Links ?? []) {
        const edge = await md.GetEntityObject<BaseEntity>(GRAPH_EDGES_ENTITY, contextUser);
        edge.NewRecord();
        setIfFieldExists(edge, 'FromConceptID', conceptID);
        setIfFieldExists(edge, 'EdgeType', mapLinkRoleToEdgeType(link));
        if (link.EntityName) setIfFieldExists(edge, 'TargetEntityName', link.EntityName);
        if (link.SchemaName) setIfFieldExists(edge, 'TargetSchemaName', link.SchemaName);
        if (link.FieldName) setIfFieldExists(edge, 'TargetFieldName', link.FieldName);
        edge.TransactionGroup = tg;
        await edge.Save();
        edgesCreated += 1;
    }

    for (const supersededID of note.SupersedesCanonConceptIDs ?? []) {
        const edge = await md.GetEntityObject<BaseEntity>(GRAPH_EDGES_ENTITY, contextUser);
        edge.NewRecord();
        setIfFieldExists(edge, 'FromConceptID', conceptID);
        setIfFieldExists(edge, 'ToConceptID', supersededID);
        setIfFieldExists(edge, 'EdgeType', 'Supersedes');
        edge.TransactionGroup = tg;
        await edge.Save();
        edgesCreated += 1;
    }

    const committed = await tg.Submit();
    if (!committed) {
        throw new Error(`Failed to commit Canon TransactionGroup for note "${note.Title}".`);
    }

    return {
        NoteID: note.NoteID,
        CanonExportedConceptID: conceptID,
        CanonExportedAt: nowIso,
        TargetKind: 'GraphConcept',
        EdgesCreated: edgesCreated,
    };
}

function mapLinkRoleToEdgeType(link: ExportKnowledgeNoteLinkPayload): string {
    if (link.LinkRole === 'PreferredOver') return 'Preferred Over';
    if (link.LinkRole === 'Avoid') return 'Avoids';
    return 'Describes';
}

function setIfFieldExists(entity: BaseEntity, fieldName: string, value: unknown): void {
    const field = entity.Fields.find(f => f.Name.toLowerCase() === fieldName.toLowerCase());
    if (field) {
        entity.Set(field.Name, value);
    }
}

async function tryIndexCanonConcepts(user: UserInfo, warnings: string[]): Promise<boolean> {
    try {
        // Optional MJ 6.3+ graph indexer hook — dynamically resolved so MJ 6.2 hosts compile cleanly.
        const modName = '@memberjunction/knowledge-graph';
        const mod = (await import(modName)) as {
            EnsureCanonConceptsIndexedForGraph?: (contextUser: UserInfo) => Promise<void>;
        };
        if (typeof mod.EnsureCanonConceptsIndexedForGraph === 'function') {
            await mod.EnsureCanonConceptsIndexedForGraph(user);
            return true;
        }
    } catch {
        warnings.push('MJ 6.3 graph indexer (@memberjunction/knowledge-graph) is not installed in this host; concepts saved without graph re-index.');
    }
    return false;
}
