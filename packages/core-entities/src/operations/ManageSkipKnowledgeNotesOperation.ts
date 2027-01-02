/**
 * `SkipAdmin.ManageKnowledgeNotes` — MJ Remote Operation for reviewing, creating, editing,
 * approving/rejecting/deprecating, and deleting organization Skip Knowledge Notes from
 * the client's Skip Admin application.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import type {
    SkipAdminImpactedComponentItem,
    SkipAdminKnowledgeLineageItem,
    SkipAdminKnowledgeLinkDraft,
    SkipAdminKnowledgeLinkItem,
    SkipAdminKnowledgeNoteItem,
    SkipAdminKnowledgeNoteStatus,
    SkipAdminKnowledgeNoteType,
    SkipAdminKnowledgeTargetPhase,
    SkipAdminKnowledgeVerificationMethod,
    SkipAdminLegacyNoteItem,
} from '@askskip/types';

export type {
    SkipAdminImpactedComponentItem,
    SkipAdminKnowledgeLineageItem,
    SkipAdminKnowledgeLinkDraft,
    SkipAdminKnowledgeLinkItem,
    SkipAdminKnowledgeLinkRole,
    SkipAdminKnowledgeNoteItem,
    SkipAdminKnowledgeNoteStatus,
    SkipAdminKnowledgeNoteType,
    SkipAdminKnowledgeTargetPhase,
    SkipAdminKnowledgeVerificationMethod,
    SkipAdminLegacyNoteItem,
} from '@askskip/types';

export const MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY = 'SkipAdmin.ManageKnowledgeNotes';

export interface ManageKnowledgeNoteDraftInput {
    readonly Title: string;
    readonly Body: string;
    readonly NoteType: SkipAdminKnowledgeNoteType;
    readonly TargetPhase: SkipAdminKnowledgeTargetPhase | null;
    readonly Status: SkipAdminKnowledgeNoteStatus;
    readonly IsGlobalPin: boolean;
    readonly Synonyms: readonly string[];
    readonly VerificationMethod: SkipAdminKnowledgeVerificationMethod;
    readonly VerificationSummary: string | null;
    readonly ProvingSQL: string | null;
    readonly GroundTruthQueryCategoryPath: string | null;
    readonly GroundTruthQueryName: string | null;
    readonly EffectiveFrom: string | null;
    readonly EffectiveTo: string | null;
    readonly Links: readonly SkipAdminKnowledgeLinkDraft[];
    readonly ForceCreateRejected?: boolean;
}

export type ManageSkipKnowledgeNotesInput =
    | { readonly Action: 'list' }
    | {
          readonly Action: 'create';
          readonly Draft: ManageKnowledgeNoteDraftInput;
      }
    | {
          readonly Action: 'update';
          readonly NoteID: string;
          readonly Draft: ManageKnowledgeNoteDraftInput;
      }
    | {
          readonly Action: 'changeStatus';
          readonly NoteID: string;
          readonly NextStatus: SkipAdminKnowledgeNoteStatus;
      }
    | {
          readonly Action: 'delete';
          readonly NoteID: string;
      };

export interface SkipAdminKnowledgeConflictInfo {
    readonly Code: 'live_claim_conflict' | 'rejected_claim_conflict';
    readonly Message: string;
    readonly ConflictNoteID?: string;
    readonly ConflictNoteTitle?: string;
    readonly ConflictNoteStatus?: SkipAdminKnowledgeNoteStatus;
}

export interface SkipAdminKnowledgeDeleteBlockerInfo {
    readonly Message: string;
    readonly LineageCount: number;
    readonly ComponentVersionCount: number;
}

export interface ManageSkipKnowledgeNotesOutput {
    readonly Notes: readonly SkipAdminKnowledgeNoteItem[];
    readonly Links: readonly SkipAdminKnowledgeLinkItem[];
    readonly Lineages: readonly SkipAdminKnowledgeLineageItem[];
    readonly Impacted: readonly SkipAdminImpactedComponentItem[];
    readonly LegacyNotes: readonly SkipAdminLegacyNoteItem[];
    readonly AffectedNoteID?: string;
    readonly DeprecatedNoteIDs?: readonly string[];
    readonly Conflict?: SkipAdminKnowledgeConflictInfo;
    readonly DeleteBlockers?: SkipAdminKnowledgeDeleteBlockerInfo;
}

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY)
export class ManageSkipKnowledgeNotesOperation extends BaseRemotableOperation<
    ManageSkipKnowledgeNotesInput,
    ManageSkipKnowledgeNotesOutput
> {
    public readonly OperationKey: string = MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ManageSkipKnowledgeNotesInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipKnowledgeNotesOutput> {
        throw new Error(
            `${MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
                `(ManageSkipKnowledgeNotesOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
