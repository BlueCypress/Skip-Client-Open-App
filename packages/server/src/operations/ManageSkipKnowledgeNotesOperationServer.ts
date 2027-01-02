/**
 * Server implementation of `SkipAdmin.ManageKnowledgeNotes`.
 *
 * Strictly gated to `Skip Administrator`, proxies CRUD + status transitions to Skip Brain's
 * `/admin/v1/knowledge-notes` endpoints, and translates structured 409 conflict / delete-blocker
 * responses into typed output fields for the Skip Admin UI.
 */
import {
    BaseRemotableOperation,
    type IMetadataProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    HasSkipAdministratorRole,
    MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY,
    ManageSkipKnowledgeNotesOperation,
    type ManageKnowledgeNoteDraftInput,
    type ManageSkipKnowledgeNotesInput,
    type ManageSkipKnowledgeNotesOutput,
    type SkipAdminKnowledgeConflictInfo,
    type SkipAdminKnowledgeDeleteBlockerInfo,
} from '@askskip/core-entities';
import type {
    SkipAdminActingUser,
    SkipAdminKnowledgeNoteStatus,
    SkipAdminKnowledgeSnapshotResponse,
    SkipAdminSaveKnowledgeNoteRequest,
} from '@askskip/types';
import {
    AdminChangeKnowledgeNoteStatus,
    AdminCreateKnowledgeNote,
    AdminDeleteKnowledgeNote,
    AdminListKnowledgeNotes,
    AdminUpdateKnowledgeNote,
    SkipAdminAPIError,
} from '../skip-admin-client.js';

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_KNOWLEDGE_NOTES_OPERATION_KEY)
export class ManageSkipKnowledgeNotesOperationServer extends ManageSkipKnowledgeNotesOperation {
    protected override async Authorize(_input: ManageSkipKnowledgeNotesInput, user: UserInfo): Promise<boolean> {
        return HasSkipAdministratorRole(user);
    }

    protected override async InternalExecute(
        input: ManageSkipKnowledgeNotesInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipKnowledgeNotesOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may manage Skip Knowledge Notes.');
        }
        const actingUser: SkipAdminActingUser = { email: user.Email, mjUserID: user.ID };

        try {
            switch (input.Action) {
                case 'list': {
                    const snapshot = await AdminListKnowledgeNotes(actingUser);
                    return mapSnapshot(snapshot);
                }
                case 'create': {
                    const res = await AdminCreateKnowledgeNote(toSaveRequest(actingUser, input.Draft));
                    return {
                        ...mapSnapshot(res.snapshot),
                        AffectedNoteID: res.noteID,
                        DeprecatedNoteIDs: res.deprecatedNoteIDs,
                    };
                }
                case 'update': {
                    if (!input.NoteID?.trim()) throw new Error('NoteID is required to update a knowledge note.');
                    const res = await AdminUpdateKnowledgeNote(input.NoteID.trim(), toSaveRequest(actingUser, input.Draft));
                    return {
                        ...mapSnapshot(res.snapshot),
                        AffectedNoteID: res.noteID,
                        DeprecatedNoteIDs: res.deprecatedNoteIDs,
                    };
                }
                case 'changeStatus': {
                    if (!input.NoteID?.trim()) throw new Error('NoteID is required to change status.');
                    const res = await AdminChangeKnowledgeNoteStatus(input.NoteID.trim(), {
                        actingUser,
                        nextStatus: input.NextStatus,
                    });
                    return {
                        ...mapSnapshot(res.snapshot),
                        AffectedNoteID: res.noteID,
                        DeprecatedNoteIDs: res.deprecatedNoteIDs,
                    };
                }
                case 'delete': {
                    if (!input.NoteID?.trim()) throw new Error('NoteID is required to delete a knowledge note.');
                    const res = await AdminDeleteKnowledgeNote(input.NoteID.trim(), { actingUser });
                    return mapSnapshot(res.snapshot);
                }
            }
        } catch (error: unknown) {
            const structured = tryExtractStructuredConflict(error);
            if (structured) {
                return {
                    Notes: [],
                    Links: [],
                    Lineages: [],
                    Impacted: [],
                    LegacyNotes: [],
                    ...structured,
                };
            }
            throw error;
        }
    }
}

function toSaveRequest(actingUser: SkipAdminActingUser, draft: ManageKnowledgeNoteDraftInput): SkipAdminSaveKnowledgeNoteRequest {
    return {
        actingUser,
        title: draft.Title,
        body: draft.Body,
        noteType: draft.NoteType,
        targetPhase: draft.TargetPhase,
        status: draft.Status,
        isGlobalPin: draft.IsGlobalPin,
        synonyms: [...draft.Synonyms],
        verificationMethod: draft.VerificationMethod,
        verificationSummary: draft.VerificationSummary,
        provingSQL: draft.ProvingSQL,
        groundTruthQueryCategoryPath: draft.GroundTruthQueryCategoryPath,
        groundTruthQueryName: draft.GroundTruthQueryName,
        effectiveFrom: draft.EffectiveFrom,
        effectiveTo: draft.EffectiveTo,
        links: draft.Links.map(l => ({ ...l })),
        ...(draft.ForceCreateRejected ? { forceCreateRejected: true } : {}),
    };
}

function mapSnapshot(snapshot: SkipAdminKnowledgeSnapshotResponse): ManageSkipKnowledgeNotesOutput {
    return {
        Notes: snapshot.notes,
        Links: snapshot.links,
        Lineages: snapshot.lineages,
        Impacted: snapshot.impacted,
        LegacyNotes: snapshot.legacyNotes,
    };
}

function tryExtractStructuredConflict(
    error: unknown,
): { Conflict?: SkipAdminKnowledgeConflictInfo; DeleteBlockers?: SkipAdminKnowledgeDeleteBlockerInfo } | null {
    if (!(error instanceof SkipAdminAPIError) || error.StatusCode !== 409) return null;
    if (error.Code === 'live_claim_conflict' || error.Code === 'rejected_claim_conflict') {
        const conflictNote = error.Details?.['conflictNote'] as Record<string, unknown> | undefined;
        return {
            Conflict: {
                Code: error.Code,
                Message: error.message,
                ConflictNoteID: typeof conflictNote?.['id'] === 'string' ? conflictNote['id'] : undefined,
                ConflictNoteTitle: typeof conflictNote?.['title'] === 'string' ? conflictNote['title'] : undefined,
                ConflictNoteStatus: typeof conflictNote?.['status'] === 'string'
                    ? (conflictNote['status'] as SkipAdminKnowledgeNoteStatus)
                    : undefined,
            },
        };
    }
    if (error.Code === 'delete_blocked') {
        return {
            DeleteBlockers: {
                Message: error.message,
                LineageCount: Number(error.Details?.['lineageCount'] ?? 0),
                ComponentVersionCount: Number(error.Details?.['componentVersionCount'] ?? 0),
            },
        };
    }
    return null;
}
