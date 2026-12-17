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
