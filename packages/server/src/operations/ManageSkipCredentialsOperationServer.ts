/**
 * Server implementation of `SkipAdmin.ManageCredentials`.
 * Secret values are write-only and never returned to the browser.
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
    MANAGE_SKIP_CREDENTIALS_OPERATION_KEY,
    ManageSkipCredentialsOperation,
    type ManageSkipCredentialsInput,
    type ManageSkipCredentialsOutput,
    type SkipAdminVendorCredentialItem,
} from '@askskip/core-entities';
import type { SkipAdminVendorCredentialStatus } from '@askskip/types';
import {
    AdminDeleteCredential,
    AdminListCredentials,
    AdminUpsertCredential,
} from '../skip-admin-client.js';

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_CREDENTIALS_OPERATION_KEY)
export class ManageSkipCredentialsOperationServer extends ManageSkipCredentialsOperation {
    protected override async Authorize(_input: ManageSkipCredentialsInput, user: UserInfo): Promise<boolean> {
        return HasSkipAdministratorRole(user);
    }

    protected override async InternalExecute(
        input: ManageSkipCredentialsInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipCredentialsOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may manage Skip vendor credentials.');
        }
        const actingUser = { email: user.Email, mjUserID: user.ID };

        if (input.Action === 'upsert') {
            const vendorName = input.VendorName?.trim();
            if (!vendorName) {
                throw new Error('VendorName is required to save a vendor credential.');
            }
            const nonEmptyEntries = Object.entries(input.Values ?? {}).filter(
                ([, val]) => typeof val === 'string' && val.trim().length > 0,
            );
            if (nonEmptyEntries.length === 0 && !input.ExpectedUpdatedAt) {
                throw new Error('At least one credential secret value is required when configuring a vendor.');
            }
            await AdminUpsertCredential(vendorName, {
                actingUser,
                values: Object.fromEntries(nonEmptyEntries.map(([k, v]) => [k, v.trim()])),
                description: input.Description,
                expiresAt: input.ExpiresAt,
                expectedUpdatedAt: input.ExpectedUpdatedAt,
            });
        } else if (input.Action === 'delete') {
            const vendorName = input.VendorName?.trim();
            if (!vendorName) {
                throw new Error('VendorName is required to delete a vendor credential.');
            }
            await AdminDeleteCredential(vendorName, {
                actingUser,
                expectedUpdatedAt: input.ExpectedUpdatedAt,
            });
        }

        const listed = await AdminListCredentials(actingUser);
        return {
            Vendors: listed.vendors.map(mapVendorStatus),
        };
    }
}

function mapVendorStatus(v: SkipAdminVendorCredentialStatus): SkipAdminVendorCredentialItem {
    return {
        VendorName: v.vendorName,
        CredentialUseID: v.credentialUseID,
        CredentialTypeName: v.credentialTypeName,
        Fields: v.fields.map(f => ({
            Name: f.name,
            Label: f.label,
            Description: f.description,
            IsSecret: f.isSecret,
            Required: f.required,
        })),
        IsConfigured: v.isConfigured,
        OrgCredentialID: v.orgCredentialID,
        Description: v.description,
        UpdatedAt: v.updatedAt,
        LastUsedAt: v.lastUsedAt,
        ExpiresAt: v.expiresAt,
    };
}
