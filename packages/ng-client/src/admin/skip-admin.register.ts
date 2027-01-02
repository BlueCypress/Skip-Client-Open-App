import { SKIP_ADMIN_NAV_TABS } from '../shared/skip-client-ui.constants.js';
import { SkipAdminAccessResourceComponent } from './access/skip-admin-access-resource.component.js';
import { SkipAdminAIConfigResourceComponent } from './ai-config/skip-admin-ai-config-resource.component.js';
import { SkipAdminAPIKeysResourceComponent } from './api-keys/skip-admin-api-keys-resource.component.js';
import { SkipAdminCredentialsResourceComponent } from './credentials/skip-admin-credentials-resource.component.js';
import { SkipAdminDataAccessResourceComponent } from './data-access/skip-admin-data-access-resource.component.js';
import { SkipAdminKnowledgeResourceComponent } from './knowledge-notes/skip-admin-knowledge-resource.component.js';
import { SkipAdminMembersResourceComponent } from './members/skip-admin-members-resource.component.js';
import { SkipAdminQueriesResourceComponent } from './queries/skip-admin-queries-resource.component.js';
import { SkipAdminSettingsResourceComponent } from './settings/skip-admin-settings-resource.component.js';

/**
 * Open App client bootstrap entry point referenced by `mj-app.json` (`startupExport: "registerSkipAdmin"`).
 * Retains decorated Angular resource classes so bundlers cannot tree-shake `@RegisterClass` registrations.
 *
 * Kept apart from `skip-admin.helpers.ts` so the helpers (which the page logic and components import)
 * never pull the components back in through an import cycle.
 */
export function registerSkipAdmin(): void {
    void SKIP_ADMIN_NAV_TABS;
    void SkipAdminAccessResourceComponent;
    void SkipAdminDataAccessResourceComponent;
    void SkipAdminQueriesResourceComponent;
    void SkipAdminSettingsResourceComponent;
    void SkipAdminAIConfigResourceComponent;
    void SkipAdminCredentialsResourceComponent;
    void SkipAdminAPIKeysResourceComponent;
    void SkipAdminMembersResourceComponent;
    void SkipAdminKnowledgeResourceComponent;
}
