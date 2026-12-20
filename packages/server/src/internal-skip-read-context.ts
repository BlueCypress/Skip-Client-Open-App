import { AsyncLocalStorage } from 'node:async_hooks';

const internalSkipConfigReadStorage = new AsyncLocalStorage<boolean>();

/**
 * Runs an internal Skip server config-table loader (`skip_client.*`) inside an
 * async context marker so `SkipMiddleware.PreRunView` does not recurse or block
 * the server's own metadata reads. External GraphQL callers can never enter this scope.
 */
export function RunAsInternalSkipConfigRead<T>(fn: () => Promise<T>): Promise<T> {
    return internalSkipConfigReadStorage.run(true, fn);
}

/** True only while executing inside {@link RunAsInternalSkipConfigRead}. */
export function IsInternalSkipConfigRead(): boolean {
    return internalSkipConfigReadStorage.getStore() === true;
}

const skipRunViewRequestStorage = new AsyncLocalStorage<boolean>();

/**
 * Runs one of MJ's GraphQL RunView resolvers for the Skip Service Account inside an async
 * context marker. `SkipMiddleware.PreRunView`/`PostRunView` enforce the catalog only inside
 * this scope, so the reads MJ makes as the Skip user inside other resolvers (a query save's
 * category lookup, an attachment's conversation check) are not mistaken for Skip's own requests.
 */
export function RunAsSkipRunViewRequest<T>(fn: () => Promise<T>): Promise<T> {
    return skipRunViewRequestStorage.run(true, fn);
}

/** True only while executing inside {@link RunAsSkipRunViewRequest}. */
export function IsSkipRunViewRequest(): boolean {
    return skipRunViewRequestStorage.getStore() === true;
}
