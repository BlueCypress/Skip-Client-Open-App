/**
 * Conversation ownership and share verification (Part 2.7).
 *
 * Ensures a caller cannot supply another user's `conversationId` to `SkipProxyAgent` or
 * `SkipSDK` and read that conversation's messages or artifacts (even on MJ 6.2.2 hosts or
 * through definer's-rights saved queries such as `GetConversationArtifactsForAgent`).
 */
import { RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { requireValidUUID } from './uuid-guard.js';

const ACCESS_DENIED_MESSAGE = 'Conversation does not exist or you do not have access to it.';

export class ConversationAccessDeniedError extends Error {
    constructor(message = ACCESS_DENIED_MESSAGE) {
        super(message);
        this.name = 'ConversationAccessDeniedError';
    }
}

interface ConversationAccessRow {
    ID: string;
    UserID: string | null;
    ProjectID: string | null;
}

interface ResourcePermissionRow {
    ResourceRecordID: string;
    Type: string | null;
    UserID: string | null;
    RoleID: string | null;
    Status: string | null;
    StartSharingAt: Date | string | null;
    EndSharingAt: Date | string | null;
}

/**
 * Verifies that `contextUser` owns `conversationId` or holds an active `'Approved'`
 * `MJ: Resource Permissions` share on the conversation or its `ProjectID` folder.
 * Throws {@link ConversationAccessDeniedError} otherwise.
 */
export async function AssertUserCanAccessConversation(
    conversationId: string,
    contextUser: UserInfo,
): Promise<void> {
    const safeConversationId = requireValidUUID(conversationId, 'conversationId');
    if (!contextUser?.ID) {
        throw new ConversationAccessDeniedError();
    }

    const rv = new RunView();
    const convResult = await rv.RunView<ConversationAccessRow>({
        EntityName: 'MJ: Conversations',
        ExtraFilter: `ID = '${safeConversationId}'`,
        Fields: ['ID', 'UserID', 'ProjectID'],
        ResultType: 'simple',
    }, contextUser);

    if (!convResult.Success || !convResult.Results || convResult.Results.length === 0) {
        throw new ConversationAccessDeniedError();
    }

    const conversation = convResult.Results[0];
    if (conversation.UserID && UUIDsEqual(conversation.UserID, contextUser.ID)) {
        return;
    }

    const recordIds = [safeConversationId];
    if (conversation.ProjectID) {
        try {
            recordIds.push(requireValidUUID(conversation.ProjectID, 'conversation ProjectID'));
        } catch {
            // Ignore malformed ProjectID and check only direct conversation shares.
        }
    }

    const idList = recordIds.map((id) => `'${id}'`).join(', ');
    const permResult = await rv.RunView<ResourcePermissionRow>({
        EntityName: 'MJ: Resource Permissions',
        ExtraFilter: `ResourceRecordID IN (${idList}) AND Status = 'Approved'`,
        Fields: ['ResourceRecordID', 'Type', 'UserID', 'RoleID', 'Status', 'StartSharingAt', 'EndSharingAt'],
        ResultType: 'simple',
    }, contextUser);

    if (!permResult.Success || !permResult.Results?.length) {
        throw new ConversationAccessDeniedError();
    }

    const now = Date.now();
    const userRoleIds = new Set(
        (contextUser.UserRoles ?? [])
            .map((r) => r.RoleID?.trim().toLowerCase())
            .filter((id): id is string => Boolean(id)),
    );

    const hasActiveShare = permResult.Results.some((perm) => isActiveMatchingShare(perm, contextUser.ID, userRoleIds, now));
    if (!hasActiveShare) {
        throw new ConversationAccessDeniedError();
    }
}

function isActiveMatchingShare(
    perm: ResourcePermissionRow,
    userId: string,
    userRoleIds: ReadonlySet<string>,
    nowMs: number,
): boolean {
    if ((perm.Status ?? '').trim().toLowerCase() !== 'approved') return false;

    if (perm.StartSharingAt) {
        const startMs = new Date(perm.StartSharingAt).getTime();
        if (Number.isFinite(startMs) && startMs > nowMs) return false;
    }
    if (perm.EndSharingAt) {
        const endMs = new Date(perm.EndSharingAt).getTime();
        if (Number.isFinite(endMs) && endMs < nowMs) return false;
    }

    const shareType = (perm.Type ?? '').trim().toLowerCase();
    if (shareType === 'user' || (!shareType && perm.UserID)) {
        return Boolean(perm.UserID && UUIDsEqual(perm.UserID, userId));
    }
    if (shareType === 'role' || (!shareType && perm.RoleID)) {
        return Boolean(perm.RoleID && userRoleIds.has(perm.RoleID.trim().toLowerCase()));
    }
    return false;
}
