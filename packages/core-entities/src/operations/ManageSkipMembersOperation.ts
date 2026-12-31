/**
 * `SkipAdmin.ManageMembers` — MJ Remote Operation returning Skip Brain's live organization member list
 * alongside local MJ users' `Skip Administrator` role status, and assigning/removing `Skip Administrator`
 * locally with immediate sync to Skip Brain (`client-administered-skip.md` §3.8, §4.2).
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

export const MANAGE_SKIP_MEMBERS_OPERATION_KEY = 'SkipAdmin.ManageMembers';

export interface SkipAdminMemberItem {
    readonly PersonID: string;
    readonly Email: string;
    readonly Name: string;
    readonly Role: 'Owner' | 'Admin' | 'Member' | 'Read Only';
    readonly ManagedBy: 'Client' | 'Portal';
    readonly LastSeenAt: string | null;
    readonly AddedAt: string;
    readonly LocalMJUserID: string | null;
    readonly LocalIsActive: boolean | null;
    readonly LocalIsSkipAdministrator: boolean;
}

export interface SkipAdminLocalCandidateUserItem {
    readonly UserID: string;
    readonly Email: string;
    readonly Name: string;
    readonly IsActive: boolean;
    readonly IsSkipAdministrator: boolean;
}

export type ManageSkipMembersInput =
    | { readonly Action: 'list' }
    | {
          readonly Action: 'setAdministrator';
          readonly UserID: string;
          readonly IsSkipAdministrator: boolean;
      };

export interface ManageSkipMembersOutput {
    readonly Members: readonly SkipAdminMemberItem[];
    readonly LocalUsers: readonly SkipAdminLocalCandidateUserItem[];
}

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_MEMBERS_OPERATION_KEY)
export class ManageSkipMembersOperation extends BaseRemotableOperation<
    ManageSkipMembersInput,
    ManageSkipMembersOutput
> {
    public readonly OperationKey: string = MANAGE_SKIP_MEMBERS_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ManageSkipMembersInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipMembersOutput> {
        throw new Error(
            `${MANAGE_SKIP_MEMBERS_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
                `(ManageSkipMembersOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
