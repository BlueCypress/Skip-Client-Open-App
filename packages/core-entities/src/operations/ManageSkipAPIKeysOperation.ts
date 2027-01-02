/**
 * `SkipAdmin.ManageAPIKeys` — MJ Remote Operation for listing, creating, revoking, and safely rotating
 * the organization's Skip API keys (`client-administered-skip.md` §3.4, §3.7, `M4`).
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

export const MANAGE_SKIP_API_KEYS_OPERATION_KEY = 'SkipAdmin.ManageAPIKeys';

export interface SkipAdminGrantableScopeItem {
    readonly ID: string;
    readonly ScopePath: string;
    readonly DisplayName: string;
    readonly Description: string | null;
    readonly AccessLevel: string;
}

export interface SkipAdminAPIKeyItem {
    readonly APIKeyID: string;
    readonly Label: string;
    readonly Description: string | null;
    readonly Status: 'Active' | 'Revoked';
    readonly CreatedAt: string;
    readonly LastUsedAt: string | null;
    readonly ExpiresAt: string | null;
    readonly ScopePaths: readonly string[];
    readonly IsCurrentKey: boolean;
}

export type ManageSkipAPIKeysInput =
    | { readonly Action: 'list' }
    | {
          readonly Action: 'create';
          readonly Label: string;
          readonly Description?: string;
          readonly ExpiresAt?: string | null;
          readonly ScopePaths?: readonly string[];
      }
    | {
          readonly Action: 'revoke';
          readonly APIKeyID: string;
          readonly GraceWindowSeconds?: number;
      }
    | {
          readonly Action: 'rotateCurrentKey';
          readonly Label?: string;
          readonly GraceWindowSeconds?: number;
      };

export interface ManageSkipAPIKeysOutput {
    readonly Keys: readonly SkipAdminAPIKeyItem[];
    readonly CallerAPIKeyID: string;
    readonly CallerScopePaths: readonly string[];
    readonly GrantableScopes: readonly SkipAdminGrantableScopeItem[];
    /** Present once immediately after `Action === 'create'`; never returned on `rotateCurrentKey` (stored directly in MJ Credentials). */
    readonly NewlyCreatedRawKey?: string;
    readonly RotatedToKeyID?: string;
}

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_API_KEYS_OPERATION_KEY)
export class ManageSkipAPIKeysOperation extends BaseRemotableOperation<
    ManageSkipAPIKeysInput,
    ManageSkipAPIKeysOutput
> {
    public readonly OperationKey: string = MANAGE_SKIP_API_KEYS_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ManageSkipAPIKeysInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipAPIKeysOutput> {
        throw new Error(
            `${MANAGE_SKIP_API_KEYS_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
                `(ManageSkipAPIKeysOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
