/**
 * Server implementation of `SkipAdmin.ManageAPIKeys` (`client-administered-skip.md` §3.4, §3.7, `M4`).
 *
 * `rotateCurrentKey` executes the safe 4-step rotation flow:
 *   1. Create new API key on Skip Brain with the current key's scopes.
 *   2. Verify a live `GET /admin/v1/api-keys` call succeeds using the new key.
 *   3. Persist the new key into `'Skip API Key'` (and any `'Component Registry: <name>'` credential +
 *      in-process `REGISTRY_API_KEY_*` env var).
 *   4. Set a 5-minute grace window (`graceWindowSeconds = 300`) on the old key using the new key so
 *      sibling client MJAPI replicas and in-flight streams switch over without `401` errors (`M4`).
 */
import {
    BaseRemotableOperation,
    LogStatus,
    type IMetadataProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import { RegisterClass } from '@memberjunction/global';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import {
    DEFAULT_SKIP_REGISTRY_NAME,
    fetchSkipRegistryName,
    getRegistryAPIKeyEnvVar,
    getSkipConfig,
} from '@askskip/core';
import {
    HasSkipAdministratorRole,
    MANAGE_SKIP_API_KEYS_OPERATION_KEY,
    ManageSkipAPIKeysOperation,
    type ManageSkipAPIKeysInput,
    type ManageSkipAPIKeysOutput,
} from '@askskip/core-entities';
import type { SkipAdminActingUser, SkipAdminListAPIKeysResponse } from '@askskip/types';
import {
    AdminCreateAPIKey,
    AdminListAPIKeys,
    AdminRevokeAPIKey,
} from '../skip-admin-client.js';

const API_KEY_CREDENTIAL_TYPE = 'API Key';
const SKIP_API_KEY_CREDENTIAL_NAME = 'Skip API Key';
const DEFAULT_ROTATION_GRACE_SECONDS = 300;

@RegisterClass(BaseRemotableOperation, MANAGE_SKIP_API_KEYS_OPERATION_KEY)
export class ManageSkipAPIKeysOperationServer extends ManageSkipAPIKeysOperation {
    protected override async Authorize(_input: ManageSkipAPIKeysInput, user: UserInfo): Promise<boolean> {
        return HasSkipAdministratorRole(user);
    }

    protected override async InternalExecute(
        input: ManageSkipAPIKeysInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<ManageSkipAPIKeysOutput> {
        if (!HasSkipAdministratorRole(user)) {
            throw new Error('Only Skip Administrators may manage Skip API keys.');
        }
        const actingUser: SkipAdminActingUser = { email: user.Email, mjUserID: user.ID };

        if (input.Action === 'create') {
            const label = input.Label?.trim();
            if (!label) throw new Error('API key label is required.');
            const created = await AdminCreateAPIKey({
                actingUser,
                label,
                description: input.Description,
                expiresAt: input.ExpiresAt,
                scopePaths: input.ScopePaths ? [...input.ScopePaths] : undefined,
            });
            const listed = await AdminListAPIKeys(actingUser);
            return { ...mapListResponse(listed), NewlyCreatedRawKey: created.rawKey };
        }

        if (input.Action === 'revoke') {
            const keyId = input.APIKeyID?.trim();
            if (!keyId) throw new Error('APIKeyID is required to revoke an API key.');
            await AdminRevokeAPIKey(keyId, {
                actingUser,
                graceWindowSeconds: input.GraceWindowSeconds,
            });
            const listed = await AdminListAPIKeys(actingUser);
            return mapListResponse(listed);
        }

        if (input.Action === 'rotateCurrentKey') {
            return rotateCurrentSkipAPIKey(actingUser, input.Label, input.GraceWindowSeconds);
        }

        const listed = await AdminListAPIKeys(actingUser);
        return mapListResponse(listed);
    }
}

async function rotateCurrentSkipAPIKey(
    actingUser: SkipAdminActingUser,
    customLabel: string | undefined,
    graceSeconds: number | undefined,
): Promise<ManageSkipAPIKeysOutput> {
    const sysUser = UserCache.Instance.GetSystemUser();
    if (!sysUser) {
        throw new Error('System user cache is not initialized; cannot store rotated Skip API key in MJ Credentials.');
    }

    const before = await AdminListAPIKeys(actingUser, sysUser);
    const oldKeyID = before.callerAPIKeyID;
    const label = customLabel?.trim() || `Skip Client Key (${new Date().toISOString().slice(0, 10)})`;

    const created = await AdminCreateAPIKey(
        {
            actingUser,
            label,
            description: 'Rotated from Skip Admin in MemberJunction.',
            scopePaths: before.callerScopePaths,
        },
        sysUser,
    );

    // Step 2: Confirm the new key authenticates against Skip Brain before storing it locally.
    await AdminListAPIKeys(actingUser, sysUser, created.rawKey);

    // Step 3: Store the new key in MJ Credentials (`Skip API Key` + `Component Registry: <name>`) and env.
    await persistRotatedKeyLocally(created.rawKey, sysUser);

    // Step 4: Expire the old key after a 5-minute grace window so sibling MJAPI replicas switch cleanly (`M4`).
    const effectiveGrace = graceSeconds ?? DEFAULT_ROTATION_GRACE_SECONDS;
    await AdminRevokeAPIKey(
        oldKeyID,
        { actingUser, graceWindowSeconds: effectiveGrace },
        sysUser,
        created.rawKey,
    );

    LogStatus(`[skip-client] Rotated Skip API key from ${oldKeyID} to ${created.key.apiKeyID} (old key grace=${effectiveGrace}s).`);
    const after = await AdminListAPIKeys(actingUser, sysUser, created.rawKey);
    return {
        ...mapListResponse(after),
        RotatedToKeyID: created.key.apiKeyID,
    };
}

async function persistRotatedKeyLocally(newRawKey: string, sysUser: UserInfo): Promise<void> {
    await CredentialEngine.Instance.Config(false, sysUser);
    const existing = CredentialEngine.Instance.getCredentialByName(API_KEY_CREDENTIAL_TYPE, SKIP_API_KEY_CREDENTIAL_NAME);
    if (existing) {
        await CredentialEngine.Instance.updateCredential(existing.ID, { apiKey: newRawKey }, sysUser);
    } else {
        await CredentialEngine.Instance.storeCredential(
            API_KEY_CREDENTIAL_TYPE,
            SKIP_API_KEY_CREDENTIAL_NAME,
            { apiKey: newRawKey },
            { description: 'Organization API key used by the Skip Client Open App to authenticate with Skip Brain.' },
            sysUser,
        );
    }

    const config = getSkipConfig();
    const registryName = (await fetchSkipRegistryName({ skipURL: config.skipURL, apiKey: newRawKey })) ?? DEFAULT_SKIP_REGISTRY_NAME;
    const regCredName = `Component Registry: ${registryName}`;
    const existingReg = CredentialEngine.Instance.getCredentialByName(API_KEY_CREDENTIAL_TYPE, regCredName);
    if (existingReg) {
        await CredentialEngine.Instance.updateCredential(existingReg.ID, { apiKey: newRawKey }, sysUser);
    }
    process.env[getRegistryAPIKeyEnvVar(registryName)] = newRawKey;
    await CredentialEngine.Instance.Config(true, sysUser);
}

function mapListResponse(res: SkipAdminListAPIKeysResponse): ManageSkipAPIKeysOutput {
    return {
        Keys: res.keys.map(k => ({
            APIKeyID: k.apiKeyID,
            Label: k.label,
            Description: k.description,
            Status: k.status,
            CreatedAt: k.createdAt,
            LastUsedAt: k.lastUsedAt,
            ExpiresAt: k.expiresAt,
            ScopePaths: k.scopePaths,
            IsCurrentKey: k.isCurrentKey,
        })),
        CallerAPIKeyID: res.callerAPIKeyID,
        CallerScopePaths: res.callerScopePaths,
        GrantableScopes: res.grantableScopes.map(s => ({
            ID: s.id,
            ScopePath: s.scopePath,
            DisplayName: s.displayName,
            Description: s.description,
            AccessLevel: s.accessLevel,
        })),
    };
}
