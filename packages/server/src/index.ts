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
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LogStatus } from '@memberjunction/core';
import '@askskip/core-entities';
import { SkipProxyAgent } from './skip-agent.js';
import { SkipMiddleware } from './skip-middleware.js';
import { GetEntityCatalogResolutionOperationServer } from './operations/GetEntityCatalogResolutionOperationServer.js';
import { GetExposedQueryCategoryResolutionOperationServer } from './operations/GetExposedQueryCategoryResolutionOperationServer.js';
import { GetSkipLocalModelSummariesOperationServer } from './operations/GetSkipLocalModelSummariesOperationServer.js';
import { PromoteSkipQueryOperationServer } from './operations/PromoteSkipQueryOperationServer.js';
import { ExportSkipKnowledgeToCanonOperationServer } from './operations/ExportSkipKnowledgeToCanonOperationServer.js';
import { ManageSkipAIConfigurationOperationServer } from './operations/ManageSkipAIConfigurationOperationServer.js';
import { ManageSkipCredentialsOperationServer } from './operations/ManageSkipCredentialsOperationServer.js';
import { ManageSkipAPIKeysOperationServer } from './operations/ManageSkipAPIKeysOperationServer.js';
import { ManageSkipMembersOperationServer } from './operations/ManageSkipMembersOperationServer.js';
import { ManageSkipKnowledgeNotesOperationServer } from './operations/ManageSkipKnowledgeNotesOperationServer.js';
import { SkipCallbackAuthProvider } from './skip-callback-auth-provider.js';

export * from '@askskip/core';
export * from '@askskip/core-entities';
export * from './skip-sdk.js';
export * from './skip-agent.js';
export * from './skip-callback-key-provisioner.js';
export * from './skip-middleware.js';
export * from './query-catalog.js';
export * from './operations/GetEntityCatalogResolutionOperationServer.js';
export * from './operations/GetExposedQueryCategoryResolutionOperationServer.js';
export * from './operations/GetSkipLocalModelSummariesOperationServer.js';
export * from './operations/PromoteSkipQueryOperationServer.js';
export * from './operations/ExportSkipKnowledgeToCanonOperationServer.js';
export * from './operations/ManageSkipAIConfigurationOperationServer.js';
export * from './operations/ManageSkipCredentialsOperationServer.js';
export * from './operations/ManageSkipAPIKeysOperationServer.js';
export * from './operations/ManageSkipMembersOperationServer.js';
export * from './operations/ManageSkipKnowledgeNotesOperationServer.js';
export * from './knowledge-permissions.js';
export * from './caller-entity-access.js';
export * from './skip-callback-context.js';
export * from './skip-callback-tokens.js';
export * from './skip-callback-auth-provider.js';
export * from './skip-callback-gate.js';
export * from './skip-callback-registration.js';
export * from './skip-admin-client.js';
export * from './skip-membership-sync.js';
export * from './skip-settings.js';
export * from './skip-service-user.js';
export * from './skip-local-settings.js';
export * from './entity-catalog-rules.js';
export * from './sql-catalog-guard.js';
export * from './attachment-serializer.js';
export * from './generated/generated.js';

/**
 * The `skip_client` entities' generated CRUD resolvers, which MJAPI globs into its schema for an Open App
 * server package. Hosts exclude the app's schema from their own CodeGen, so without this the Skip Admin
 * pages' saves fail with `Unknown type "Createskipclient…Input"`.
 */
export const RESOLVER_PATHS = [path.join(path.dirname(fileURLToPath(import.meta.url)), 'generated', 'generated.{js,ts}')];

/**
 * Open App server bootstrap entry point — referenced by the manifest as
 * `packages.server[].startupExport`. Importing this package already runs the
 * `@RegisterClass` decorators for SkipProxyAgent and SkipMiddleware; this function
 * makes that explicit (and tree-shake-proof) and logs activation. The actual scoped
 * callback key is minted lazily on the first Skip request by the provisioner.
 */
export function registerSkip(): void {
    // Reference the decorated classes so bundlers cannot drop the registration side effects.
    void SkipProxyAgent;
    void SkipMiddleware;
    void GetEntityCatalogResolutionOperationServer;
    void GetExposedQueryCategoryResolutionOperationServer;
    void GetSkipLocalModelSummariesOperationServer;
    void PromoteSkipQueryOperationServer;
    void ExportSkipKnowledgeToCanonOperationServer;
    void ManageSkipAIConfigurationOperationServer;
    void ManageSkipCredentialsOperationServer;
    void ManageSkipAPIKeysOperationServer;
    void ManageSkipMembersOperationServer;
    void ManageSkipKnowledgeNotesOperationServer;
    void SkipCallbackAuthProvider;
    LogStatus('[skip-client] Skip Client Open App server package registered (SkipProxyAgent + middleware).');
}
