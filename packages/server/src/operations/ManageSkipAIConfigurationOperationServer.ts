/**
 * Server implementation of `SkipAdmin.ManageAIConfiguration`.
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
    MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY,
    ManageSkipAIConfigurationOperation,
    type ManageSkipAIConfigurationInput,
    type ManageSkipAIConfigurationOutput,
} from '@askskip/core-entities';
import type { SkipAdminAIConfigurationResponse } from '@askskip/types';
import {
    AdminGetAIConfiguration,
    AdminUpdateAIConfiguration,
} from '../skip-admin-client.js';

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_AI_CONFIGURATION_OPERATION_KEY)
export class ManageSkipAIConfigurationOperationServer extends ManageSkipAIConfigurationOperation {
    protected override async Authorize(_input: ManageSkipAIConfigurationInput, user: UserInfo): Promise<boolean> {
        return HasSkipAdministratorRole(user);
    }

    protected override async InternalExecute(
        input: ManageSkipAIConfigurationInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipAIConfigurationOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may manage Skip AI Configuration.');
        }
        const actingUser = { email: user.Email, mjUserID: user.ID };

        if (input.Action === 'update') {
            if (!input.ConfigurationID?.trim()) {
                throw new Error('ConfigurationID is required to update the organization AI configuration.');
            }
            const updated = await AdminUpdateAIConfiguration({
                actingUser,
                configurationID: input.ConfigurationID.trim(),
                expectedUpdatedAt: input.ExpectedUpdatedAt,
            });
            return mapAIConfigResponse(updated);
        }

        const current = await AdminGetAIConfiguration(actingUser);
        return mapAIConfigResponse(current);
    }
}

function mapAIConfigResponse(res: SkipAdminAIConfigurationResponse): ManageSkipAIConfigurationOutput {
    return {
        AvailableConfigurations: res.availableConfigurations.map(c => ({
            ID: c.id,
            Name: c.name,
            Description: c.description,
            Status: c.status,
            MinimumPlanLevel: c.minimumPlanLevel,
            IsCurrentlyAvailable: c.isCurrentlyAvailable,
        })),
        ActiveConfigurationID: res.activeConfigurationID,
        UpdatedAt: res.updatedAt,
        Readiness: res.readiness
            ? {
                  Status: res.readiness.status,
                  Message: res.readiness.message,
                  Requirements: res.readiness.requirements.map(r => ({
                      VendorID: r.vendorID,
                      VendorName: r.vendorName,
                      CredentialTypeName: r.credentialTypeName,
                      IsPreferred: r.isPreferred,
                      HasCredential: r.hasCredential,
                  })),
              }
            : null,
    };
}
