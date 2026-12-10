/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 *
 * Sub-issues #66 (Access), #67 (Skip Local), #68 (Queries), and #69 (Settings)
 * register their Angular resource components here and reference them from `LoadSkipAdminComponents()`.
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    type UserWithRoles,
} from './skip-admin.helpers.js';
export {
    ENTITY_CATALOG_RULE_ENTITY_NAME,
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
    SCHEMA_CATALOG_RULE_ENTITY_NAME,
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    type CatalogItemResolution,
    type CatalogOverrideDiff,
    type CatalogOverrideState,
    type CatalogResolutionSource,
    type DataAccessEntityPermissions,
    type DataAccessPageCapabilities,
} from './data-access/skip-data-access.logic.js';
