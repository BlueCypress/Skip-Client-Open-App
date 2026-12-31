/**
 * Caller guard and row-cap helpers for Skip-only GraphQL resolvers.
 *
 * MJ's `CheckAPIKeyScopeAuthorization` returns immediately when a request has no API key
 * (a normal browser/JWT session), so a resolver whose only gate is that scope check is open
 * to every signed-in user. Resolvers that serve Skip callbacks or Skip Admin call
 * {@link RefuseUnlessSkipCallerOrAdmin} first so only the Skip service account calling with
 * its API key, a holder of the `Skip Administrator` role, or (on user-mode SQL test resolvers
 * that opt in via `{ allowUserTokenCallback: true }`) a verified `askskip-callback` user-token
 * callback can invoke them (`2.1`, `3.7`).
 */
import { UUIDsEqual } from '@memberjunction/global';
import type { AppContext, UserPayload } from '@memberjunction/server';
import { HasSkipAdministratorRole } from '@askskip/core-entities/skip-admin';
import { SKIP_CALLBACK_SESSION_PREFIX } from '@askskip/types';
import { GetSkipCallbackContext } from './skip-callback-context.js';
import { SKIP_SERVICE_EMAIL } from './skip-service-user.js';

/** Default row cap when `MaxRows` is omitted or non-positive. */
export const DEFAULT_TEST_QUERY_ROWS = 100;

/** Upper bound for `MaxRows` on transient Skip SQL test resolvers. */
export const MAX_TEST_QUERY_ROWS = 1000;

export interface SkipCallerGuardOptions {
    /**
     * Set `true` ONLY on user-mode callback resolvers (`TestAndProfileQuerySQL`, `TestQuerySQLBatch`).
     * Leave `false` (default) on service-only resolvers (`ProfileEntityFields`, `GetSkipCatalogItems`,
     * `GetSkipQueryCategoryTree`) so user-token callbacks are refused there (`3.7`).
     */
    allowUserTokenCallback?: boolean;
}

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
 * Returns `true` when the request passed the pre-auth `askskip-callback` HTTP gate
 * (`Authorization: Bearer <user JWT>` + validated `x-skip-callback-key`) and the resolved
 * MJ user matches the signed JWT `sub` (`3.7`).
 */
export function IsVerifiedSkipUserCallbackCaller(context: Pick<AppContext, 'userPayload'> | undefined): boolean {
    const cbCtx = GetSkipCallbackContext();
    if (!cbCtx || !cbCtx.IsSkipCallback || cbCtx.AuthMode !== 'user-token') {
        return false;
    }
    const payload = context?.userPayload;
    if (!payload?.userRecord?.ID) return false;
    const sessionId = payload.sessionId;
    if (typeof sessionId !== 'string' || !sessionId.startsWith(SKIP_CALLBACK_SESSION_PREFIX)) {
        return false;
    }
    return UUIDsEqual(payload.userRecord.ID, cbCtx.ExpectedSub);
}

/**
 * Returns `true` when the caller is the Skip Service Account using an API key, a signed-in
 * user holding `Skip Administrator`, or (when `options.allowUserTokenCallback` is true)
 * a verified `askskip-callback` user-token callback (`3.7`).
 */
export function IsSkipCallerOrAdmin(
    context: Pick<AppContext, 'userPayload'> | undefined,
    options: SkipCallerGuardOptions = {},
): boolean {
    const payload = context?.userPayload;
    if (!payload) return false;
    if (IsSkipServiceKeyCaller(payload) || HasSkipAdministratorRole(payload.userRecord)) {
        return true;
    }
    return options.allowUserTokenCallback === true && IsVerifiedSkipUserCallbackCaller(context);
}

/**
 * Throws an authorization error unless {@link IsSkipCallerOrAdmin} permits the caller.
 */
export function RefuseUnlessSkipCallerOrAdmin(
    context: Pick<AppContext, 'userPayload'> | undefined,
    operationName: string,
    options: SkipCallerGuardOptions = {},
): void {
    if (!IsSkipCallerOrAdmin(context, options)) {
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
