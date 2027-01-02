/**
 * `SkipAdmin.ManageCredentials` — MJ Remote Operation for listing status of, setting, and deleting
 * encrypted AI vendor credentials stored in Skip Brain (`client-administered-skip.md` §3.4, §3.6, §3.7).
 * Secret values are write-only and never returned by `list`.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

export const MANAGE_SKIP_CREDENTIALS_OPERATION_KEY = 'SkipAdmin.ManageCredentials';

export interface SkipAdminCredentialFieldItem {
    readonly Name: string;
    readonly Label: string;
    readonly Description?: string;
    readonly IsSecret: boolean;
    readonly Required: boolean;
}

export interface SkipAdminVendorCredentialItem {
    readonly VendorName: string;
    readonly CredentialUseID: string;
    readonly CredentialTypeName: string;
    readonly Fields: readonly SkipAdminCredentialFieldItem[];
    readonly IsConfigured: boolean;
    readonly OrgCredentialID: string | null;
    readonly Description: string | null;
    readonly UpdatedAt: string | null;
    readonly LastUsedAt: string | null;
    readonly ExpiresAt: string | null;
}

export type ManageSkipCredentialsInput =
    | { readonly Action: 'list' }
    | {
          readonly Action: 'upsert';
          readonly VendorName: string;
          readonly Values: Record<string, string>;
          readonly Description?: string | null;
          readonly ExpiresAt?: string | null;
          readonly ExpectedUpdatedAt: string | null;
      }
    | {
          readonly Action: 'delete';
          readonly VendorName: string;
          readonly ExpectedUpdatedAt: string | null;
      };

export interface ManageSkipCredentialsOutput {
    readonly Vendors: readonly SkipAdminVendorCredentialItem[];
}

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_CREDENTIALS_OPERATION_KEY)
export class ManageSkipCredentialsOperation extends BaseRemotableOperation<
    ManageSkipCredentialsInput,
    ManageSkipCredentialsOutput
> {
    public readonly OperationKey: string = MANAGE_SKIP_CREDENTIALS_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ManageSkipCredentialsInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipCredentialsOutput> {
        throw new Error(
            `${MANAGE_SKIP_CREDENTIALS_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
                `(ManageSkipCredentialsOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
