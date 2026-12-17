/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    type UserWithRoles,
} from './skip-admin.helpers.js';
export { SkipAdminAccessResourceComponent } from './access/skip-admin-access-resource.component.js';
export {
    AI_AGENT_PERMISSIONS_ENTITY_NAME,
    AI_AGENTS_ENTITY_NAME,
    ROLES_ENTITY_NAME,
    SKIP_AGENT_ID,
    SKIP_MANAGED_DRIVER_CLASSES,
    OPEN_TO_RESTRICTED_WARNING,
    RESTRICTED_TO_OPEN_WARNING,
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    FilterSkipManagedAgents,
    RowGrantsEffectiveRun,
    type AccessPageCapabilities,
    type AgentRoleAccessRow,
    type AIAgentPermissionRecord,
    type EntityPermissionCheck,
    type MJRoleSummary,
    type RoleAccessDiff,
    type RoleGrantState,
    type SkipManagedAgent,
} from './access/skip-access.logic.js';
export {
    EXPOSED_QUERY_CATEGORIES_ENTITY_NAME,
    SkipAdminQueriesResourceComponent,
} from './queries/skip-admin-queries-resource.component.js';
export {
    APPROVED_EDIT_REVERTS_TO_PENDING_NOTICE,
    QUERIES_ENTITY_NAME,
    SKIP_QUERY_DELETE_WARNING,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    SKIP_QUERY_RENAME_WARNING,
    SKIP_QUERY_SQL_EDIT_WARNING,
    BuildPromotedQueryPayload,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetSkipQueryMutationGuard,
    IsSkipGeneratedCategoryPath,
    type ActionCapability,
    type ExposedCategoryOverrideDiff,
    type PromotedQueryPayload,
    type PromoteQueryOptions,
    type QueryEntityPermissions,
    type QueryPageCapabilities,
    type QueryParameterSampleCopy,
    type QueryPermissionCopy,
    type QuerySQLCopy,
    type QuerySummaryRecord,
    type SkipAdminQueryCatalogView,
    type SkipAdminQueryRow,
} from './queries/skip-queries.logic.js';
export { SkipAdminSettingsResourceComponent } from './settings/skip-admin-settings-resource.component.js';
export {
    DATA_SHARING_LEVEL_OPTIONS,
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    GetSkipLocalDataSharingNotice,
    NormalizeSkipLocalDependencies,
    ParseSettingsFormState,
    ValidateSettingsFormState,
    type DataSharingLevelOption,
    type ParsedSettingsFormResult,
    type SettingsPageCapabilities,
    type SettingsSaveDiff,
    type SettingsValidationResult,
    type SkipAdminSettingsFormState,
    type SkipSettingRowRecord,
} from './settings/skip-settings.logic.js';
export {
    SCHEMA_INCLUDE_WARNING,
    SkipAdminDataAccessResourceComponent,
    type DataAccessSection,
    type LoadDataAccessOptions,
} from './data-access/skip-admin-data-access-resource.component.js';
export {
    ENTITY_CATALOG_RULE_ENTITY_NAME,
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
    SCHEMA_CATALOG_RULE_ENTITY_NAME,
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    ReconcileDesiredOverridesAfterReload,
    type CatalogOverrideDiff,
    type DataAccessPageCapabilities,
} from './data-access/skip-data-access.logic.js';
