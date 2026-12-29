/**
 * @askskip/server — Skip Client Open App server (runtime) package.
 *
 * Bundles the Skip client-side agent code (SkipProxyAgent, SkipSDK), the scoped
 * callback-key provisioner, and the server middleware that activates it. Loaded ONLY
 * on MJ instances that install the Skip Client Open App: `mj app install` writes a
 * `dynamicPackages.server` entry whose StartupExport is {@link registerSkip}, which
 * MJAPI's createMJServer() invokes at boot. Importing this module triggers the
 * `@RegisterClass` decorators for SkipProxyAgent and SkipMiddleware.
 *
 * The shared config/records kernel and the install/uninstall wizard modules live in
 * the lighter `@askskip/core` package (which this package depends on). The app
 * manifest's in-process hooks point there:
 *   - hooks.postInstallModule -> "@askskip/core/setup"
 *   - hooks.preRemoveModule   -> "@askskip/core/teardown"
 */
import { LogStatus } from '@memberjunction/core';
import '@askskip/core-entities';
import { SkipProxyAgent } from './skip-agent.js';
import { SkipLocalAgent } from './skip-local-agent.js';
import { SkipLocalSubAgent } from './skip-local-sub-agent.js';
import { SkipMiddleware } from './skip-middleware.js';
import {
    SkipLocalGetRecordsAction,
    SkipLocalRunAdHocQueryAction,
    SkipLocalRunStoredQueryAction,
} from './actions/skip-local-bounded-actions.js';

export * from '@askskip/core';
export * from '@askskip/core-entities';
export * from './skip-sdk.js';
export * from './skip-agent.js';
export * from './skip-local-agent.js';
export * from './skip-local-sub-agent.js';
export * from './skip-callback-key-provisioner.js';
export * from './skip-middleware.js';
export * from './notetaker-canon-bridge.js';
export * from './query-catalog.js';
export * from './operations/GetEntityCatalogResolutionOperationServer.js';
export * from './operations/GetExposedQueryCategoryResolutionOperationServer.js';
export * from './skip-settings.js';
export * from './skip-service-user.js';
export * from './skip-local-settings.js';
export * from './actions/skip-local-bounded-actions.js';
export * from './entity-catalog-rules.js';
export * from './sql-catalog-guard.js';
export * from './generated/generated.js';

/**
 * Open App server bootstrap entry point — referenced by the manifest as
 * `packages.server[].startupExport`. Importing this package already runs the
 * `@RegisterClass` decorators for SkipProxyAgent, SkipLocalAgent, and SkipMiddleware;
 * this function makes that explicit (and tree-shake-proof) and logs activation. The
 * actual scoped callback key is minted lazily on the first Skip request by the provisioner.
 */
export function registerSkip(): void {
    // Reference the decorated classes so bundlers cannot drop the registration side effects.
    void SkipProxyAgent;
    void SkipLocalAgent;
    void SkipLocalSubAgent;
    void SkipMiddleware;
    void SkipLocalRunStoredQueryAction;
    void SkipLocalGetRecordsAction;
    void SkipLocalRunAdHocQueryAction;
    LogStatus('[skip-client] Skip Client Open App server package registered (SkipLocalAgent + SkipLocalSubAgent + SkipProxyAgent + bounded local actions + middleware).');
}
