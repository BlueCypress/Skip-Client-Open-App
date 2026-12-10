/**
 * Resolves the Skip Service Account (`skip-service@skip.internal`) from MJ's `UserCache`.
 *
 * Server-side readers of `skip_client.*` tables (settings, exposed query categories, etc.)
 * and the callback-key provisioner use this account rather than the MJ system user (MJ has
 * no read-permission bypass for the system user, and `PermissionDefaults` grants read on
 * `skip_client.*` to the `Skip Service` role).
 */
import type { UserInfo } from '@memberjunction/core';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';

/** Email address of the Skip Service Account seeded by V202606171200__skip_client_security_seed.sql. */
export const SKIP_SERVICE_EMAIL = 'skip-service@skip.internal';

/**
 * Returns the Skip Service Account from `UserCache` or `undefined` if not present.
 * Prefer {@link GetSkipServiceUser} for runtime reads that must fail loudly when missing.
 */
export function FindSkipServiceUser(): UserInfo | undefined {
    return UserCache.Instance.Users.find(
        (u) => u.Email?.toLowerCase() === SKIP_SERVICE_EMAIL,
    );
}

/**
 * Returns the Skip Service Account (`skip-service@skip.internal`) from `UserCache`.
 * Throws a clear error when the account is missing rather than silently falling back
 * to another user or returning empty results.
 */
export function GetSkipServiceUser(): UserInfo {
    const user = FindSkipServiceUser();
    if (!user) {
        throw new Error(
            `Skip Service Account (${SKIP_SERVICE_EMAIL}) was not found in UserCache. ` +
            `Ensure the Skip Client Open App install migrations have run.`,
        );
    }
    return user;
}
