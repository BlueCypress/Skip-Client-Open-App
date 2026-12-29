/**
 * `SkipAdmin.ManageAIConfiguration` — MJ Remote Operation for viewing and changing the organization's
 * Skip Brain AI configuration (`client-administered-skip.md` §3.4, §3.6, §3.7).
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

export const MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY = 'SkipAdmin.ManageAIConfiguration';

export interface SkipAdminAIConfigOptionItem {
    readonly ID: string;
    readonly Name: string;
    readonly Description: string | null;
    readonly Status: string;
    readonly MinimumPlanLevel: number;
    readonly IsCurrentlyAvailable: boolean;
}

export interface SkipAdminVendorRequirementItem {
    readonly VendorID: string;
    readonly VendorName: string;
    readonly CredentialTypeName: string | null;
    readonly IsPreferred: boolean;
    readonly HasCredential: boolean;
}

export interface SkipAdminCredentialReadinessItem {
    readonly Status: 'ready' | 'warning' | 'blocked';
    readonly Message: string;
    readonly Requirements: readonly SkipAdminVendorRequirementItem[];
}

export type ManageSkipAIConfigurationInput =
    | { readonly Action: 'get' }
    | {
          readonly Action: 'update';
          readonly ConfigurationID: string;
          readonly ExpectedUpdatedAt: string | null;
      };

export interface ManageSkipAIConfigurationOutput {
    readonly AvailableConfigurations: readonly SkipAdminAIConfigOptionItem[];
    readonly ActiveConfigurationID: string | null;
    readonly UpdatedAt: string | null;
    readonly Readiness: SkipAdminCredentialReadinessItem | null;
}

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY)
export class ManageSkipAIConfigurationOperation extends BaseRemotableOperation<
    ManageSkipAIConfigurationInput,
    ManageSkipAIConfigurationOutput
> {
    public readonly OperationKey: string = MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY;

    protected override async InternalExecute(
        _input: ManageSkipAIConfigurationInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipAIConfigurationOutput> {
        throw new Error(
            `${MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
                `(ManageSkipAIConfigurationOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
