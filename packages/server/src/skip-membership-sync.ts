/**
 * Client-side membership lifecycle sync & daily administrator reconcile (`client-administered-skip.md` §4.2, §4.3).
 *
 * 1. Subscribes to `MJGlobal` `BaseEntityEvent`:
 *    - `MJ: User Roles` (`save` / `delete` where `RoleID` matches `SKIP_ADMINISTRATOR_ROLE_ID`):
 *      synchronously captures `RoleID` and `UserID` before any `await` (`H7.2`, avoiding MJ 6.2.2's
 *      post-delete `this.NewRecord()` field wipe) and calls `PUT /admin/v1/members/{email}/administrator`.
 *    - `MJ: Users` (`save` where `saveSubType === 'update'`, `ChangedFieldNames` includes `'IsActive'`,
 *      and `IsActive === false` — `H7.1`): calls `POST /admin/v1/members/deactivate`.
 *    - `MJ: Credentials` (`save` / `remote-invalidate` on `'Skip API Key'` — `M4.1`): refreshes
 *      `process.env[REGISTRY_API_KEY_*]` across sibling client MJAPI replicas.
 * 2. Runs `POST /admin/v1/members/administrators/reconcile` at MJAPI startup and every 24 hours (`M5.2`).
 */
import {
    BaseEntity,
    BaseEntityEvent,
    LogError,
    LogStatus,
    RunView,
    type IMetadataProvider,
    type IRunViewProvider,
    type UserInfo,
} from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import { MJEventType, MJGlobal, UUIDsEqual } from '@memberjunction/global';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import { getRegistryAPIKeyEnvVar, resolveSkipApiKey } from '@askskip/core';
import { SKIP_ADMINISTRATOR_ROLE_ID } from '@askskip/core-entities/skip-admin';
import {
    AdminDeactivateMember,
    AdminReconcileAdministrators,
    AdminSetMemberAdministrator,
} from './skip-admin-client.js';

const DAILY_RECONCILE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RETRY_DELAYS_MS = [1_000, 3_000, 9_000] as const;

let eventSubscribed = false;
let reconcileTimer: ReturnType<typeof setInterval> | null = null;
let trackedRegistryName: string | null = null;

export function SetTrackedRegistryNameForCredentialSync(registryName: string | null): void {
    trackedRegistryName = registryName;
}

export function EnsureSkipMembershipEventHooks(registryName?: string | null): void {
    if (registryName !== undefined) {
        trackedRegistryName = registryName;
    }
    if (eventSubscribed) return;
    eventSubscribed = true;

    MJGlobal.Instance.GetEventListener(false).subscribe((event) => {
        if (event.event !== MJEventType.ComponentEvent || event.eventCode !== BaseEntity.BaseEventCode) {
            return;
        }
        const entityEvent = event.args as BaseEntityEvent | undefined;
        if (!entityEvent) return;
        handleMembershipOrCredentialEvent(entityEvent);
    });
}

export function StartSkipAdministratorReconcileSchedule(options?: {
    provider?: IMetadataProvider;
    systemUser?: UserInfo;
    intervalMs?: number;
}): void {
    if (reconcileTimer) return;
    const intervalMs = options?.intervalMs ?? DAILY_RECONCILE_INTERVAL_MS;

    void RunSkipAdministratorReconcileOnce(options?.provider, options?.systemUser);

    reconcileTimer = setInterval(() => {
        void RunSkipAdministratorReconcileOnce(options?.provider, options?.systemUser);
    }, intervalMs);
    if (typeof reconcileTimer.unref === 'function') {
        reconcileTimer.unref();
    }
}

export function StopSkipAdministratorReconcileScheduleForTests(): void {
    if (reconcileTimer) {
        clearInterval(reconcileTimer);
        reconcileTimer = null;
    }
}

/** Collects active `Skip Administrator` user emails + inactive user emails and sends a reconcile to Skip Brain. */
export async function RunSkipAdministratorReconcileOnce(
    provider?: IMetadataProvider,
    systemUser?: UserInfo,
): Promise<boolean> {
    const sysUser = systemUser ?? UserCache.Instance.GetSystemUser();
    if (!sysUser) return false;

    const apiKey = await resolveSkipApiKey(sysUser);
    if (!apiKey) return false;

    try {
        const { administratorEmails, inactiveEmails } = await collectLocalAdminAndInactiveEmails(provider, sysUser);
        await WithExponentialBackoff(
            () => AdminReconcileAdministrators({ administratorEmails, inactiveEmails }, sysUser),
            'Reconcile Skip Administrators',
        );
        return true;
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Startup/daily administrator reconcile failed: ${msg}`);
        return false;
    }
}

/** Exported for unit testing synchronous `BaseEntityEvent` capture before `BaseEntity.Delete()` clears fields. */
export function HandleSkipEntityLifecycleEventSync(
    entityEvent: BaseEntityEvent,
    dispatchers?: {
        onRoleChange?: (userId: string, isSkipAdmin: boolean) => Promise<void>;
        onUserDeactivated?: (email: string) => Promise<void>;
        onCredentialInvalidated?: () => Promise<void>;
    },
): void {
    const entityName = (entityEvent.baseEntity?.EntityInfo?.Name ?? entityEvent.entityName ?? '').trim();
    const lowerName = entityName.toLowerCase();

    if (lowerName === 'mj: user roles' && (entityEvent.type === 'save' || entityEvent.type === 'delete')) {
        // CRITICAL (`H7.2`): Capture RoleID and UserID synchronously BEFORE any `await` —
        // on `'delete'`, MJ 6.2.2 immediately executes `this.NewRecord()` on the next synchronous line!
        const roleId = extractCapturedField(entityEvent, 'RoleID');
        const userId = extractCapturedField(entityEvent, 'UserID');
        if (!roleId || !userId || !UUIDsEqual(roleId, SKIP_ADMINISTRATOR_ROLE_ID)) {
            return;
        }
        const isSkipAdmin = entityEvent.type === 'save';
        const handler = dispatchers?.onRoleChange ?? ((uid, flag) => syncUserRoleChange(uid, flag));
        void handler(userId, isSkipAdmin);
        return;
    }

    if (lowerName === 'mj: users' && entityEvent.type === 'save' && entityEvent.saveSubType === 'update') {
        // CRITICAL (`H7.1`): On MJ 6.2.2, `field.Dirty` is already false inside `'save'` events;
        // inspect `entityEvent.ChangedFieldNames` captured before `resetAndApplyOwnedFieldsInPlace`.
        const changed = entityEvent.ChangedFieldNames ?? [];
        const isActiveChanged = changed.some(f => f.toLowerCase() === 'isactive');
        if (!isActiveChanged) return;
        const isActiveVal = entityEvent.baseEntity?.Get('IsActive');
        if (isActiveVal !== false && isActiveVal !== 0) return;
        const emailRaw = entityEvent.baseEntity?.Get('Email');
        const email = typeof emailRaw === 'string' ? emailRaw.trim() : '';
        if (!email) return;
        const handler = dispatchers?.onUserDeactivated ?? ((em) => syncUserDeactivation(em));
        void handler(email);
        return;
    }

    if (
        lowerName === 'mj: credentials' &&
        (entityEvent.type === 'save' || entityEvent.type === 'remote-invalidate')
    ) {
        const credName = extractCapturedField(entityEvent, 'Name');
        if (entityEvent.type === 'remote-invalidate' || !credName || credName === 'Skip API Key') {
            const handler = dispatchers?.onCredentialInvalidated ?? (() => refreshRegistryApiKeyEnvFromCredential());
            void handler();
        }
    }
}

function handleMembershipOrCredentialEvent(entityEvent: BaseEntityEvent): void {
    HandleSkipEntityLifecycleEventSync(entityEvent);
}

function extractCapturedField(entityEvent: BaseEntityEvent, fieldName: string): string | null {
    const payload = entityEvent.payload;
    if (payload && typeof payload === 'object') {
        const oldVals = (payload as { OldValues?: unknown }).OldValues;
        if (Array.isArray(oldVals)) {
            const found = oldVals.find(
                (entry): entry is { Key?: string; Name?: string; Value?: unknown } =>
                    Boolean(entry && typeof entry === 'object'),
            );
            if (found) {
                for (const item of oldVals as Array<{ Key?: string; Name?: string; Value?: unknown }>) {
                    const key = item.Key ?? item.Name ?? '';
                    if (key.toLowerCase() === fieldName.toLowerCase() && item.Value != null) {
                        return String(item.Value).trim();
                    }
                }
            }
        } else if (oldVals && typeof oldVals === 'object') {
            for (const [k, v] of Object.entries(oldVals as Record<string, unknown>)) {
                if (k.toLowerCase() === fieldName.toLowerCase() && v != null) {
                    return String(v).trim();
                }
            }
        }
    }

    const direct = entityEvent.baseEntity?.Get(fieldName);
    if (direct != null && String(direct).trim().length > 0) {
        return String(direct).trim();
    }
    return null;
}

async function syncUserRoleChange(userId: string, isSkipAdministrator: boolean): Promise<void> {
    const sysUser = UserCache.Instance.GetSystemUser();
    const email = await resolveUserEmailById(userId, sysUser);
    if (!email) return;

    try {
        await WithExponentialBackoff(
            () => AdminSetMemberAdministrator(email, isSkipAdministrator, sysUser),
            `Sync Skip Administrator=${isSkipAdministrator} for ${email}`,
        );
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Role sync hook exhausted retries for ${email}: ${msg}`);
    }
}

async function syncUserDeactivation(email: string): Promise<void> {
    const sysUser = UserCache.Instance.GetSystemUser();
    try {
        await WithExponentialBackoff(
            () => AdminDeactivateMember(email, sysUser),
            `Deactivate Skip member ${email}`,
        );
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Deactivation hook exhausted retries for ${email}: ${msg}`);
    }
}

async function refreshRegistryApiKeyEnvFromCredential(): Promise<void> {
    if (!trackedRegistryName) return;
    const sysUser = UserCache.Instance.GetSystemUser();
    if (!sysUser) return;
    try {
        await CredentialEngine.Instance.Config(true, sysUser);
        const latestKey = await resolveSkipApiKey(sysUser);
        if (latestKey) {
            const envVar = getRegistryAPIKeyEnvVar(trackedRegistryName);
            process.env[envVar] = latestKey;
            LogStatus(`[skip-client] Refreshed ${envVar} after Skip API Key credential update.`);
        }
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[skip-client] Failed to refresh registry API key env var: ${msg}`);
    }
}

async function resolveUserEmailById(userId: string, sysUser: UserInfo | undefined): Promise<string | null> {
    const cached = UserCache.Instance.Users?.find(u => UUIDsEqual(u.ID, userId));
    if (cached?.Email?.trim()) {
        return cached.Email.trim();
    }
    if (!sysUser) return null;
    const rv = new RunView();
    const res = await rv.RunView<{ Email?: string }>(
        {
            EntityName: 'MJ: Users',
            ExtraFilter: `ID='${userId.replace(/'/g, "''")}'`,
            Fields: ['Email'],
            MaxRows: 1,
            ResultType: 'simple',
        },
        sysUser,
    );
    const email = res.Success ? res.Results?.[0]?.Email?.trim() : undefined;
    return email || null;
}

async function collectLocalAdminAndInactiveEmails(
    provider: IMetadataProvider | undefined,
    sysUser: UserInfo,
): Promise<{ administratorEmails: string[]; inactiveEmails: string[] }> {
    const rvProvider = provider && 'RunView' in provider ? (provider as IMetadataProvider & IRunViewProvider) : undefined;
    const rv = new RunView(rvProvider);
    const [usersRes, rolesRes] = await rv.RunViews<Record<string, unknown>>(
        [
            {
                EntityName: 'MJ: Users',
                Fields: ['ID', 'Email', 'IsActive'],
                ResultType: 'simple',
            },
            {
                EntityName: 'MJ: User Roles',
                ExtraFilter: `RoleID='${SKIP_ADMINISTRATOR_ROLE_ID}'`,
                Fields: ['UserID'],
                ResultType: 'simple',
            },
        ],
        sysUser,
    );

    if (!usersRes?.Success || !rolesRes?.Success) {
        throw new Error(
            usersRes?.ErrorMessage || rolesRes?.ErrorMessage || 'Could not query local MJ Users and User Roles for reconcile.',
        );
    }

    const adminUserIDs = new Set(
        (rolesRes.Results ?? [])
            .map(r => (typeof r['UserID'] === 'string' ? r['UserID'].trim().toLowerCase() : ''))
            .filter(Boolean),
    );

    const administratorEmails: string[] = [];
    const inactiveEmails: string[] = [];

    for (const row of usersRes.Results ?? []) {
        const id = typeof row['ID'] === 'string' ? row['ID'].trim().toLowerCase() : '';
        const email = typeof row['Email'] === 'string' ? row['Email'].trim() : '';
        if (!id || !email || email.toLowerCase() === 'skip-service@askskip.internal') continue;
        const isActive = row['IsActive'] === true || row['IsActive'] === 1;
        if (!isActive) {
            inactiveEmails.push(email);
        } else if (adminUserIDs.has(id)) {
            administratorEmails.push(email);
        }
    }

    return { administratorEmails, inactiveEmails };
}

export async function WithExponentialBackoff<T>(
    fn: () => Promise<T>,
    label: string,
    delaysMs: readonly number[] = DEFAULT_RETRY_DELAYS_MS,
): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
        try {
            return await fn();
        } catch (error: unknown) {
            lastError = error;
            if (attempt >= delaysMs.length) break;
            const delay = delaysMs[attempt];
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
    const detail = lastError instanceof Error ? lastError.message : String(lastError);
    throw new Error(`${label} failed after ${delaysMs.length + 1} attempt(s): ${detail}`);
}
