import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { IMetadataProvider, RemoteOpServerContext, UserInfo } from '@memberjunction/core';
import { SKIP_ADMIN_ROLE_ID } from '@askskip/core-entities';
import * as adminClient from '../../src/skip-admin-client.js';
import { ManageSkipKnowledgeNotesOperationServer } from '../../src/operations/ManageSkipKnowledgeNotesOperationServer.js';

function makeUser(isAdmin: boolean): UserInfo {
    return {
        ID: 'user-1',
        Email: 'admin@example.com',
        UserRoles: isAdmin ? [{ RoleID: SKIP_ADMIN_ROLE_ID, Role: 'Skip Administrator' }] : [],
    } as unknown as UserInfo;
}

const emptySnapshot = { notes: [], links: [], lineages: [], impacted: [], legacyNotes: [] };
const dummyProvider = {} as IMetadataProvider;
const dummyCtx = {} as RemoteOpServerContext;

describe('ManageSkipKnowledgeNotesOperationServer', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    it('rejects non-Skip-Administrator callers', async () => {
        const op = new ManageSkipKnowledgeNotesOperationServer();
        await expect(
            (op as unknown as { InternalExecute: Function }).InternalExecute({ Action: 'list' }, dummyProvider, makeUser(false), dummyCtx),
        ).rejects.toThrow('Only Skip Administrators');
    });

    it('translates 409 live_claim_conflict into structured Conflict output', async () => {
        vi.spyOn(adminClient, 'AdminCreateKnowledgeNote').mockRejectedValue(
            new adminClient.SkipAdminAPIError('Already exists', 409, 'live_claim_conflict', {
                conflictNote: { id: 'note-1', title: 'Rule V1', status: 'Approved' },
            }),
        );

        const op = new ManageSkipKnowledgeNotesOperationServer();
        const result = await (op as unknown as { InternalExecute: Function }).InternalExecute(
            {
                Action: 'create',
                Draft: {
                    Title: 'Rule V1',
                    Body: 'Body',
                    NoteType: 'Domain',
                    TargetPhase: null,
                    Status: 'Approved',
                    IsGlobalPin: false,
                    Synonyms: [],
                    VerificationMethod: 'Manual',
                    VerificationSummary: null,
                    ProvingSQL: null,
                    GroundTruthQueryCategoryPath: null,
                    GroundTruthQueryName: null,
                    EffectiveFrom: null,
                    EffectiveTo: null,
                    Links: [],
                },
            },
            dummyProvider,
            makeUser(true),
            dummyCtx,
        );

        expect(result.Conflict?.Code).toBe('live_claim_conflict');
        expect(result.Conflict?.ConflictNoteTitle).toBe('Rule V1');
    });

    it('translates 409 delete_blocked into structured DeleteBlockers output', async () => {
        vi.spyOn(adminClient, 'AdminDeleteKnowledgeNote').mockRejectedValue(
            new adminClient.SkipAdminAPIError('Referenced by 1 lineage record', 409, 'delete_blocked', {
                lineageCount: 1,
                componentVersionCount: 0,
            }),
        );

        const op = new ManageSkipKnowledgeNotesOperationServer();
        const result = await (op as unknown as { InternalExecute: Function }).InternalExecute(
            { Action: 'delete', NoteID: 'note-1' },
            dummyProvider,
            makeUser(true),
            dummyCtx,
        );

        expect(result.DeleteBlockers).toEqual({
            Message: 'Referenced by 1 lineage record',
            LineageCount: 1,
            ComponentVersionCount: 0,
        });
    });

    it('forwards list action and returns mapped snapshot', async () => {
        vi.spyOn(adminClient, 'AdminListKnowledgeNotes').mockResolvedValue(emptySnapshot);

        const op = new ManageSkipKnowledgeNotesOperationServer();
        const result = await (op as unknown as { InternalExecute: Function }).InternalExecute(
            { Action: 'list' },
            dummyProvider,
            makeUser(true),
            dummyCtx,
        );

        expect(result.Notes).toEqual([]);
        expect(result.LegacyNotes).toEqual([]);
    });
});
