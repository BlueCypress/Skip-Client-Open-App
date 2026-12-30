/**
 * Caller guard and row-cap helpers for Skip-only GraphQL resolvers.
 *
 * MJ's `CheckAPIKeyScopeAuthorization` returns immediately when a request has no API key
 * (a normal browser/JWT session), so a resolver whose only gate is that scope check is open
 * to every signed-in user. Resolvers that serve Skip callbacks or Skip Admin call
 * {@link RefuseUnlessSkipCallerOrAdmin} first so only the Skip service account calling with
 * its API key or a holder of the `Skip Administrator` role can invoke them.
 */
import type { AppContext, UserPayload } from '@memberjunction/server';
import { HasSkipAdministratorRole } from '@askskip/core-entities';
import { SKIP_SERVICE_EMAIL } from './skip-service-user.js';

/** Default row cap when `MaxRows` is omitted or non-positive. */
export const DEFAULT_TEST_QUERY_ROWS = 100;

/** Upper bound for `MaxRows` on transient Skip SQL test resolvers. */
export const MAX_TEST_QUERY_ROWS = 1000;

/**
 * Returns `true` when the request authenticated with an API key belonging to the
 * Skip Service Account (`skip-service@skip.internal`).
 */
export function IsSkipServiceKeyCaller(userPayload: UserPayload | undefined): boolean {
    if (!userPayload) return false;
    const hasApiKey = Boolean(userPayload.apiKeyId || userPayload.apiKeyHash);
    if (!hasApiKey) return false;
    return userPayload.userRecord?.Email?.toLowerCase() === SKIP_SERVICE_EMAIL;
}

/**
 * Returns `true` when the caller is either the Skip Service Account using an API key
 * or a signed-in user holding the `Skip Administrator` role.
 */
export function IsSkipCallerOrAdmin(context: Pick<AppContext, 'userPayload'> | undefined): boolean {
    const payload = context?.userPayload;
    if (!payload) return false;
    return IsSkipServiceKeyCaller(payload) || HasSkipAdministratorRole(payload.userRecord);
}

/**
 * Throws an authorization error unless the caller is the Skip Service Account (via API key)
 * or holds the `Skip Administrator` role.
 */
export function RefuseUnlessSkipCallerOrAdmin(
    context: Pick<AppContext, 'userPayload'> | undefined,
    operationName: string,
): void {
    if (!IsSkipCallerOrAdmin(context)) {
        throw new Error(`${operationName} is restricted to the Skip service account or Skip Administrators.`);
    }
}

/**
 * Clamps a caller-supplied `MaxRows` to `1..MAX_TEST_QUERY_ROWS`, defaulting omitted,
 * non-finite, or non-positive values to `DEFAULT_TEST_QUERY_ROWS`.
 */
export function ClampTestQueryMaxRows(maxRows: number | undefined | null): number {
    if (maxRows == null || !Number.isFinite(maxRows) || maxRows <= 0) {
        return DEFAULT_TEST_QUERY_ROWS;
    }
    return Math.min(Math.max(Math.floor(maxRows), 1), MAX_TEST_QUERY_ROWS);
}

export { AssertSafeSkipURL } from './skip-url-guard.js';
