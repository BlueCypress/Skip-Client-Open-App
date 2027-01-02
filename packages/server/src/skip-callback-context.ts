/**
 * Per-HTTP-request callback context established by `SkipMiddleware.GetPreAuthMiddleware()`
 * whenever an incoming request carries a valid `askskip-callback` Bearer JWT + `x-skip-callback-key`.
 *
 * Used by the GraphQL schema root-field gate and `sql-catalog-guard` to:
 *  1. Fail closed on WebSocket (`graphql-ws`) upgrade connections that bypass Express middleware (`C3`).
 *  2. Enforce Skip Data Access entity/field exclusion rules on user-token callbacks (`C1`).
 *  3. Enforce callback API-key scopes (`query:profile`, `agent:artifact_read`) on user-token callbacks (`C3`).
 *  4. Verify the JWT `sub` matches the MJ `userRecord.ID` resolved by email (`H4`).
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface SkipCallbackRequestContext {
    readonly IsSkipCallback: true;
    readonly AuthMode: 'user-token';
    readonly ExpectedSub: string;
    readonly ExpectedEmail: string;
    readonly APIKeyHash: string;
    readonly APIKeyID: string;
    readonly GrantedScopes: ReadonlySet<string>;
}

const storage = new AsyncLocalStorage<SkipCallbackRequestContext>();

export function RunWithSkipCallbackContext<T>(ctx: SkipCallbackRequestContext, fn: () => T): T {
    return storage.run(ctx, fn);
}

export function GetSkipCallbackContext(): SkipCallbackRequestContext | undefined {
    return storage.getStore();
}

export function IsUserTokenSkipCallback(): boolean {
    return storage.getStore()?.AuthMode === 'user-token';
}
