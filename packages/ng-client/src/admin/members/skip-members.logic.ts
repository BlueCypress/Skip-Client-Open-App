import type {
    SkipAdminLocalCandidateUserItem,
    SkipAdminMemberItem,
} from '@askskip/core-entities';

export function DescribeMemberSource(member: SkipAdminMemberItem): string {
    if (member.ManagedBy === 'Portal' || member.Role === 'Owner') {
        return 'Added in the Skip portal';
    }
    return 'Managed by Skip Client';
}

export function CanToggleMemberAdminRole(member: SkipAdminMemberItem): boolean {
    if (member.Role === 'Owner' || member.ManagedBy === 'Portal') return false;
    return Boolean(member.LocalMJUserID) && member.LocalIsActive !== false;
}

export function FilterAddableLocalAdmins(
    localUsers: readonly SkipAdminLocalCandidateUserItem[],
): readonly SkipAdminLocalCandidateUserItem[] {
    return localUsers.filter(u => u.IsActive && !u.IsSkipAdministrator);
}
