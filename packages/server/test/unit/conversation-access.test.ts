import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { UserInfo } from '@memberjunction/core';

const mockRunView = vi.fn();

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        RunView: class {
            RunView = mockRunView;
        },
    };
});

import { AssertUserCanAccessConversation, ConversationAccessDeniedError } from '../../src/conversation-access.js';

const CONV_ID = '11111111-1111-1111-1111-111111111111';
const PROJ_ID = '22222222-2222-2222-2222-222222222222';
const OWNER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const ROLE_ID = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

const ownerUser = { ID: OWNER_ID, Email: 'owner@example.com', UserRoles: [] } as unknown as UserInfo;
const otherUser = { ID: OTHER_ID, Email: 'other@example.com', UserRoles: [{ RoleID: ROLE_ID }] } as unknown as UserInfo;

describe('AssertUserCanAccessConversation (2.7)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('allows the conversation owner', async () => {
        mockRunView.mockResolvedValueOnce({
            Success: true,
            Results: [{ ID: CONV_ID, UserID: OWNER_ID.toUpperCase(), ProjectID: null }],
        });

        await expect(AssertUserCanAccessConversation(CONV_ID, ownerUser)).resolves.toBeUndefined();
        expect(mockRunView).toHaveBeenCalledTimes(1);
    });

    it('refuses a non-owner with no approved share', async () => {
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: CONV_ID, UserID: OWNER_ID, ProjectID: null }] })
            .mockResolvedValueOnce({ Success: true, Results: [] });

        await expect(AssertUserCanAccessConversation(CONV_ID, otherUser)).rejects.toBeInstanceOf(ConversationAccessDeniedError);
    });

    it('refuses when the conversation does not exist', async () => {
        mockRunView.mockResolvedValueOnce({ Success: true, Results: [] });

        await expect(AssertUserCanAccessConversation(CONV_ID, otherUser)).rejects.toThrow(
            'Conversation does not exist or you do not have access to it.',
        );
    });

    it('allows a non-owner with an active approved direct user share', async () => {
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: CONV_ID, UserID: OWNER_ID, ProjectID: null }] })
            .mockResolvedValueOnce({
                Success: true,
                Results: [{ ResourceRecordID: CONV_ID, Type: 'User', UserID: OTHER_ID, RoleID: null, Status: 'Approved', StartSharingAt: null, EndSharingAt: null }],
            });

        await expect(AssertUserCanAccessConversation(CONV_ID, otherUser)).resolves.toBeUndefined();
    });

    it('allows a non-owner with an active approved role share on the conversation ProjectID folder', async () => {
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: CONV_ID, UserID: OWNER_ID, ProjectID: PROJ_ID }] })
            .mockResolvedValueOnce({
                Success: true,
                Results: [{ ResourceRecordID: PROJ_ID, Type: 'Role', UserID: null, RoleID: ROLE_ID, Status: 'Approved', StartSharingAt: null, EndSharingAt: null }],
            });

        await expect(AssertUserCanAccessConversation(CONV_ID, otherUser)).resolves.toBeUndefined();
    });

    it('refuses expired or future-dated shares', async () => {
        mockRunView
            .mockResolvedValueOnce({ Success: true, Results: [{ ID: CONV_ID, UserID: OWNER_ID, ProjectID: null }] })
            .mockResolvedValueOnce({
                Success: true,
                Results: [{
                    ResourceRecordID: CONV_ID,
                    Type: 'User',
                    UserID: OTHER_ID,
                    RoleID: null,
                    Status: 'Approved',
                    StartSharingAt: null,
                    EndSharingAt: new Date(Date.now() - 60_000).toISOString(),
                }],
            });

        await expect(AssertUserCanAccessConversation(CONV_ID, otherUser)).rejects.toBeInstanceOf(ConversationAccessDeniedError);
    });
});
