/**
 * Server implementation of `SkipAdmin.ManageMembers` (`client-administered-skip.md` §3.8, §4.2).
 *
 * Lists Skip Brain's live organization members (`GET /admin/v1/members`) correlated against local
 * `MJ: Users` + `Skip Administrator` `MJ: User Roles`, and toggles `Skip Administrator` on local
 * `MJ: User Roles` (preventing removal of the last local `Skip Administrator`) with immediate sync.
 */
import {
    BaseRemotableOperation,
    Metadata,
    RunView,
    type IMetadataProvider,
    type IRunViewProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import type { MJUserRoleEntity } from '@memberjunction/core-entities';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import {
    HasSkipAdministratorRole,
    MANAGE_SKIP_MEMBERS_OPERATION_KEY,
    ManageSkipMembersOperation,
    SKIP_ADMINISTRATOR_ROLE_ID,
    type ManageSkipMembersInput,
    type ManageSkipMembersOutput,
    type SkipAdminLocalCandidateUserItem,
    type SkipAdminMemberItem,
} from '@askskip/core-entities';
import {
    AdminListMembers,
    AdminSetMemberAdministrator,
} from '../skip-admin-client.js';

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_MEMBERS_OPERATION_KEY)
export class ManageSkipMembersOperationServer extends ManageSkipMembersOperation {
    protected override async Authorize(input: ManageSkipMembersInput, user: UserInfo): Promise<boolean> {
        if (!HasSkipAdministratorRole(user)) return false;
        if (input.Action === 'setAdministrator') {
            const perms = new Metadata().EntityByName('MJ: User Roles')?.GetUserPermisions(user);
            return Boolean(perms && (input.IsSkipAdministrator ? perms.CanCreate : perms.CanDelete));
        }
        return true;
    }

    protected override async InternalExecute(
        input: ManageSkipMembersInput,
        provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipMembersOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may view or manage Skip organization members.');
        }

        if (input.Action === 'setAdministrator') {
            await applyLocalSkipAdministratorToggle(provider, user, input.UserID, input.IsSkipAdministrator);
        }

        const actingUser = { email: user.Email, mjUserID: user.ID };
        const [remote, localUsers] = await Promise.all([
            AdminListMembers(actingUser),
            loadLocalUsersWithAdminStatus(provider, user),
        ]);

        const localByEmail = new Map(localUsers.map(u => [u.Email.toLowerCase(), u]));
        const members: SkipAdminMemberItem[] = remote.members.map(m => {
            const local = localByEmail.get(m.email.toLowerCase());
            return {
                PersonID: m.personID,
                Email: m.email,
                Name: m.name,
                Role: m.role,
                ManagedBy: m.managedBy,
                LastSeenAt: m.lastSeenAt,
                AddedAt: m.addedAt,
                LocalMJUserID: local?.UserID ?? null,
                LocalIsActive: local ? local.IsActive : null,
                LocalIsSkipAdministrator: local?.IsSkipAdministrator ?? false,
            };
        });

        return {
            Members: members,
            LocalUsers: localUsers,
        };
    }
}

async function applyLocalSkipAdministratorToggle(
    provider: IMetadataProvider,
    actingUser: UserInfo,
    targetUserId: string,
    grantAdmin: boolean,
): Promise<void> {
    const cleanId = targetUserId?.trim();
    if (!cleanId) {
        throw new Error('UserID is required to change Skip Administrator assignment.');
    }

    const rvProvider = 'RunView' in provider ? (provider as IMetadataProvider & IRunViewProvider) : undefined;
    const rv = new RunView(rvProvider);
    const [targetUserRes, adminRoleRowsRes] = await rv.RunViews<Record<string, unknown>>(
        [
            {
                EntityName: 'MJ: Users',
                ExtraFilter: `ID='${cleanId.replace(/'/g, "''")}'`,
                Fields: ['ID', 'Email', 'Name', 'IsActive'],
                MaxRows: 1,
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ: User Roles',
                ExtraFilter: `RoleID='${SKIP_ADMINISTRATOR_ROLE_ID}'`,
                Fields: ['ID', 'UserID', 'RoleID'],
                ResultType: 'entity_object',
            },
        ],
        actingUser,
    );

    if (!targetUserRes?.Success || !adminRoleRowsRes?.Success) {
        throw new Error(
            targetUserRes?.ErrorMessage || adminRoleRowsRes?.ErrorMessage || 'Could not load target user or Skip Administrator assignments.',
        );
    }

    const targetRow = targetUserRes.Results?.[0];
    const targetEmail = typeof targetRow?.['Email'] === 'string' ? targetRow['Email'].trim() : '';
    if (!targetRow || !targetEmail) {
        throw new Error('Target MemberJunction user does not exist or has no email address.');
    }

    const existingRows = (adminRoleRowsRes.Results ?? []) as unknown as MJUserRoleEntity[];
    const matchingRow = existingRows.find(r => UUIDsEqual(r.UserID, cleanId));

    if (grantAdmin) {
        if (!matchingRow) {
            const entity = await provider.GetEntityObject<MJUserRoleEntity>('MJ: User Roles', actingUser);
            entity.NewRecord();
            entity.UserID = cleanId;
            entity.RoleID = SKIP_ADMINISTRATOR_ROLE_ID;
            const saved = await entity.Save();
            if (!saved) {
                throw new Error(entity.LatestResult?.Message || 'Failed to assign Skip Administrator role.');
            }
        }
        await AdminSetMemberAdministrator(targetEmail, true);
        return;
    }

    if (matchingRow) {
        if (existingRows.length <= 1) {
            throw new Error('Cannot remove the last Skip Administrator on this MemberJunction instance. Assign another administrator first.');
        }
        const deleted = await matchingRow.Delete();
        if (!deleted) {
            throw new Error(matchingRow.LatestResult?.Message || 'Failed to remove Skip Administrator role.');
        }
    }
    await AdminSetMemberAdministrator(targetEmail, false);
}

async function loadLocalUsersWithAdminStatus(
    provider: IMetadataProvider,
    actingUser: UserInfo,
): Promise<SkipAdminLocalCandidateUserItem[]> {
    const rvProvider = 'RunView' in provider ? (provider as IMetadataProvider & IRunViewProvider) : undefined;
    const rv = new RunView(rvProvider);
    const [usersRes, rolesRes] = await rv.RunViews<Record<string, unknown>>(
        [
            {
                EntityName: 'MJ: Users',
                Fields: ['ID', 'Email', 'Name', 'IsActive'],
                OrderBy: 'Name ASC',
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ: User Roles',
                ExtraFilter: `RoleID='${SKIP_ADMINISTRATOR_ROLE_ID}'`,
                Fields: ['UserID'],
                ResultType: 'simple',
            },
        ],
        actingUser,
    );

    if (!usersRes?.Success || !rolesRes?.Success) {
        return [];
    }

    const adminIds = new Set(
        (rolesRes.Results ?? [])
            .map(r => (typeof r['UserID'] === 'string' ? r['UserID'].trim().toLowerCase() : ''))
            .filter(Boolean),
    );

    return (usersRes.Results ?? [])
        .filter(r => {
            const email = typeof r['Email'] === 'string' ? r['Email'].trim().toLowerCase() : '';
            return Boolean(r['ID']) && Boolean(email) && email !== 'skip-service@askskip.internal';
        })
        .map(r => {
            const id = String(r['ID']).trim();
            return {
                UserID: id,
                Email: String(r['Email']).trim(),
                Name: typeof r['Name'] === 'string' && r['Name'].trim() ? r['Name'].trim() : String(r['Email']).trim(),
                IsActive: r['IsActive'] === true || r['IsActive'] === 1,
                IsSkipAdministrator: adminIds.has(id.toLowerCase()),
            };
        });
}
