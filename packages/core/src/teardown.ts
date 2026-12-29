/**
 * Skip Client — in-process pre-remove teardown.
 *
 * Referenced by the app manifest as `hooks.preRemoveModule: "@askskip/core/teardown"`.
 * The Open App engine's RemoveApp() does NOT clean records the app seeded into the MJ core
 * (`__mj`) schema — its built-in metadata cleanup only covers the app's own schema. So this
 * hook reverses the identity footprint the install migration created, plus the scoped
 * callback API key(s) the provisioner minted at runtime (which are in no migration).
 *
 * Deletion order is FK-safe: API Key Scopes -> API Keys -> User Roles -> Entity Permissions
 * -> User -> Role -> API Scope. It never throws — failures are logged so removal can proceed.
 */
import { LogStatus, LogError, RunView } from '@memberjunction/core';
import type { UserInfo, BaseEntity } from '@memberjunction/core';
import {
    SKIP_CALLBACK_AUTH_PROVIDER_ID,
    SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME,
} from './skip-config.js';
import { removeSkipRecords } from './skip-records.js';

interface SkipHookPayload {
    App: { ID: string; Name: string; [k: string]: unknown };
    RepoRoot: string;
    Provider: unknown; // IMetadataProvider
    ContextUser: unknown; // UserInfo
    Callbacks?: { OnLog?: (message: string) => void };
    Manifest: unknown;
}

// Stable identifiers seeded by V202606171200__skip_client_security_seed.sql.
const SKIP_SERVICE_USER_ID = '0199FC9E-1468-57FC-8A4E-EF1131DA76EB';
const SKIP_SERVICE_ROLE_ID = '9933BBB6-4139-4256-8087-64F4B9E4351F';
// Stable identifiers seeded by V202612061200__skip_admin_app_and_role.sql.
const SKIP_ADMIN_ROLE_ID = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10';
const SKIP_ADMIN_APP_ID = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20';
const USER_ROLE_IDS = ['65BC9077-D7B9-49BE-B610-90CA037217DC', '60022E69-E534-4AE6-B399-814B36F721A3'];
const ENTITY_PERMISSION_IDS = [
    'B7C1A009-197B-4987-9C45-11AE070AE02F',
    '14E94742-B25D-478A-9409-394E658B32A7',
    'F1BD10D7-86C7-43BD-A8E0-75B77C2BA503',
    '7E6AD1F0-1DAB-4441-923C-338997702ABC',
    '52D4A00C-AE6A-4C73-B4B0-C40D922054EE',
    '22A6A4DC-39DF-4E3D-AC46-CAB491F7B308',
    '21E86DC8-3E03-41DC-B8E6-B36324666C21',
    '14BA1F89-0FB7-43E9-A283-2EB9A9FF4BBF',
];

/**
 * The `query:profile` scope, seeded by V202608172304__skip_client_query_profile_scope.sql.
 *
 * Unlike the generic MJ-core scopes left in place below, this one describes a
 * resolver that only exists while this app is installed — so leaving it behind
 * would advertise a capability the instance no longer has.
 */
const QUERY_PROFILE_SCOPE_ID = '5FB4019D-7DBA-45A3-BDD9-B7995F44073C';

/**
 * The MJAPI application-scope grant for `query:profile`, seeded by the same
 * migration. Carries an FK to the scope above, so it must be deleted first.
 */
const QUERY_PROFILE_APP_SCOPE_ID = 'F7162165-9589-4511-9F4B-4B46EE58CC36';

export default async function teardown(payload: SkipHookPayload): Promise<void> {
    const contextUser = payload.ContextUser as UserInfo;
    const log = (m: string) => (payload.Callbacks?.OnLog ? payload.Callbacks.OnLog(m) : LogStatus(m));
    const rv = new RunView();

    log('Removing Skip Client identity records...');
    try {
        // 1. Runtime-provisioned scoped callback keys (owned by the Skip Service Account)
        //    and their API Key Scopes. Delete the scopes first (FK to the key).
        const keys = await rv.RunView<BaseEntity>(
            {
                EntityName: 'MJ: API Keys',
                ExtraFilter: `UserID='${SKIP_SERVICE_USER_ID}'`,
                ResultType: 'entity_object',
            },
            contextUser,
        );
        for (const key of keys.Results ?? []) {
            const keyID = (key as unknown as { ID: string }).ID;
            const scopes = await rv.RunView<BaseEntity>(
                {
                    EntityName: 'MJ: API Key Scopes',
                    ExtraFilter: `APIKeyID='${keyID}'`,
                    ResultType: 'entity_object',
                },
                contextUser,
            );
            for (const scope of scopes.Results ?? []) {
                await deleteEntity(scope, log);
            }
            await deleteEntity(key, log);
        }

        // 2. Skip AI Agent + component registry records (created by the setup hook)
        await removeSkipRecords(contextUser, log);

        // 2b. The "Skip API Key" and "Skip Callback Signing Keys" credentials, plus the
        //     "Skip Callback" Authentication Provider row. Leaving them behind would collide
        //     with UNIQUE constraints on reinstall.
        await deleteSkipApiKeyCredential(rv, contextUser, log);
        await deleteByFilter(rv, contextUser, 'MJ: Credentials', `Name='${SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME}'`, log);
        await deleteByIDs(rv, contextUser, 'MJ: Authentication Providers', [SKIP_CALLBACK_AUTH_PROVIDER_ID], log);

        // 3. Entity Permissions: delete both the 8 seeded rows AND all RoleID-based grants for
        //    Skip Service and Skip Administrator (spDeleteRole does not cascade EntityPermission).
        await deleteByIDs(rv, contextUser, 'MJ: Entity Permissions', ENTITY_PERMISSION_IDS, log);
        await deleteByFilter(
            rv,
            contextUser,
            'MJ: Entity Permissions',
            `RoleID IN ('${SKIP_SERVICE_ROLE_ID}','${SKIP_ADMIN_ROLE_ID}')`,
            log,
        );
        // 4. Skip Admin application memberships and the Skip Admin application itself
        await deleteByFilter(rv, contextUser, 'MJ: User Applications', `ApplicationID='${SKIP_ADMIN_APP_ID}'`, log);
        await deleteByFilter(rv, contextUser, 'MJ: Application Roles', `ApplicationID='${SKIP_ADMIN_APP_ID}'`, log);
        await deleteByIDs(rv, contextUser, 'MJ: Applications', [SKIP_ADMIN_APP_ID], log);
        // 5. User Roles (the 2 seeded Skip Service links + any Skip Administrator assignments)
        await deleteByIDs(rv, contextUser, 'MJ: User Roles', USER_ROLE_IDS, log);
        await deleteByFilter(rv, contextUser, 'MJ: User Roles', `RoleID='${SKIP_ADMIN_ROLE_ID}'`, log);
        // 6. Skip Service Account user
        await deleteByIDs(rv, contextUser, 'MJ: Users', [SKIP_SERVICE_USER_ID], log);
        // 7. Skip Service and Skip Administrator roles
        await deleteByIDs(rv, contextUser, 'MJ: Roles', [SKIP_SERVICE_ROLE_ID, SKIP_ADMIN_ROLE_ID], log);
        // 8. The MJAPI application ceiling grant, then the app-owned `query:profile`
        //    scope itself. Order matters — the grant has an FK to the scope. The
        //    per-key grants went with the API Key Scopes deleted in step 1.
        await deleteByIDs(rv, contextUser, 'MJ: API Application Scopes', [QUERY_PROFILE_APP_SCOPE_ID], log);
        await deleteByIDs(rv, contextUser, 'MJ: API Scopes', [QUERY_PROFILE_SCOPE_ID], log);

        log('✓ Skip Client identity records removed. Note: generic MJ-core API scopes and MJAPI ceiling grants are left in place; only the app-owned query:profile scope is removed.');
    } catch (e) {
        LogError(`[skip-client teardown] ${e instanceof Error ? e.message : String(e)}`);
    }
}

/**
 * Removes the "Skip API Key" credential created by the setup hook. CredentialEngine has
 * no delete API, so the entity record is loaded and deleted directly.
 */
async function deleteSkipApiKeyCredential(
    rv: RunView,
    contextUser: UserInfo,
    log: (m: string) => void,
): Promise<void> {
    const res = await rv.RunView<BaseEntity>(
        { EntityName: 'MJ: Credentials', ExtraFilter: `Name='Skip API Key'`, ResultType: 'entity_object' },
        contextUser,
    );
    for (const cred of res.Results ?? []) {
        await deleteEntity(cred, log);
    }
}

async function deleteByIDs(
    rv: RunView,
    contextUser: UserInfo,
    entityName: string,
    ids: string[],
    log: (m: string) => void,
): Promise<void> {
    if (!ids.length) return;
    const inList = ids.map((id) => `'${id}'`).join(',');
    const res = await rv.RunView<BaseEntity>(
        { EntityName: entityName, ExtraFilter: `ID IN (${inList})`, ResultType: 'entity_object' },
        contextUser,
    );
    for (const rec of res.Results ?? []) {
        await deleteEntity(rec, log);
    }
}

async function deleteByFilter(
    rv: RunView,
    contextUser: UserInfo,
    entityName: string,
    extraFilter: string,
    log: (m: string) => void,
): Promise<void> {
    const res = await rv.RunView<BaseEntity>(
        { EntityName: entityName, ExtraFilter: extraFilter, ResultType: 'entity_object' },
        contextUser,
    );
    for (const rec of res.Results ?? []) {
        await deleteEntity(rec, log);
    }
}

async function deleteEntity(entity: BaseEntity, log: (m: string) => void): Promise<void> {
    try {
        const ok = await entity.Delete();
        if (!ok) {
            log(`  ⚠ Failed to delete a ${entity.EntityInfo?.Name ?? 'record'} (${(entity as unknown as { ID?: string }).ID ?? '?'})`);
        }
    } catch (e) {
        log(`  ⚠ Error deleting record: ${e instanceof Error ? e.message : String(e)}`);
    }
}
