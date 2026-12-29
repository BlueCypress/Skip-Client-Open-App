/**
 * `SkipAdmin.ExportSkipKnowledgeToCanon` — MJ Remote Operation that exports Approved `Skip.KnowledgeNote`
 * records into an MJ 6.3+ client host's Canon (`MJ: Graph Concepts`, `MJ: Graph Edges`, and canonical
 * `MJ: AI Agent Notes`) atomically via MJ Entities + `TransactionGroup` (#814).
 *
 * The server implementation is `ExportSkipKnowledgeToCanonOperationServer` (`@askskip/server`), registered
 * under the same key.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

/** Stable registry key and wire token of the operation. */
export const EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY = 'SkipAdmin.ExportSkipKnowledgeToCanon';

export interface ExportKnowledgeNoteLinkPayload {
    readonly EntityName?: string;
    readonly SchemaName?: string;
    readonly FieldName?: string;
    readonly LinkRole: 'AppliesTo' | 'Avoid' | 'PreferredOver';
}

export interface ExportKnowledgeNotePayload {
    readonly NoteID: string;
    readonly Title: string;
    readonly Body: string;
    readonly NoteType: 'Policy' | 'Metric' | 'Term' | 'Process' | 'Domain' | 'Role' | 'AgentBehavior';
    readonly TargetPhase?: 'Requirements' | 'Data' | 'Design' | 'Code';
    readonly IsGlobalPin: boolean;
    readonly Synonyms?: readonly string[];
    readonly EffectiveFrom?: string;
    readonly EffectiveTo?: string;
    readonly ApprovedByEmail?: string;
    readonly ExistingCanonConceptID?: string;
    readonly SupersedesCanonConceptIDs?: readonly string[];
    readonly Links?: readonly ExportKnowledgeNoteLinkPayload[];
}

export interface ExportSkipKnowledgeToCanonInput {
    readonly Notes: readonly ExportKnowledgeNotePayload[];
}

export interface ExportKnowledgeNoteResult {
    readonly NoteID: string;
    readonly CanonExportedConceptID: string;
    readonly CanonExportedAt: string;
    readonly TargetKind: 'GraphConcept' | 'AgentNote';
    readonly EdgesCreated: number;
}

export interface ExportSkipKnowledgeToCanonOutput {
    readonly Results: readonly ExportKnowledgeNoteResult[];
    readonly Warnings: readonly string[];
    readonly GraphIndexed: boolean;
}

@RegisterClass(BaseRemotableOperation, EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY)
export class ExportSkipKnowledgeToCanonOperation extends BaseRemotableOperation<
    ExportSkipKnowledgeToCanonInput,
    ExportSkipKnowledgeToCanonOutput
> {
    public readonly OperationKey: string = EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ExportSkipKnowledgeToCanonInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ExportSkipKnowledgeToCanonOutput> {
        throw new Error(
            `${EXPORT_SKIP_KNOWLEDGE_TO_CANON_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
            `(ExportSkipKnowledgeToCanonOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
