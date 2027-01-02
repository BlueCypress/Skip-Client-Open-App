/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 */
export {
    ApplyEntityDiff,
    ApplyPendingEdits,
    DescribeError,
    ExtractPendingEdits,
    FindSkipAdminTab,
    FormatEntityDiffFailure,
    ParseSectionKey,
    ReconcilePendingEdits,
    SectionTabsCache,
    type EntityDiff,
    type EntityDiffOperation,
    type EntityDiffResult,
    type EntityDiffRowOutcome,
    type EntityDiffRowStatus,
    type EntityDiffWriters,
    type LoadableEntity,
    type PendingEditAccessors,
} from './skip-admin.helpers.js';
// Shared with the server through @askskip/core-entities; re-exported because they are part of this package's public API.
export {
    HasSkipAdministratorRole,
    IsSkipGeneratedCategoryPath,
    type SkipAdminUserWithRoles as UserWithRoles,
} from '@askskip/core-entities';
export { registerSkipAdmin } from './skip-admin.register.js';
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
    DescribeAgentAccess,
    FilterSkipManagedAgents,
    GetEffectiveRunRoleIDs,
    IsAgentOpenToEveryone,
    ReconcileRoleSelectionsAfterReload,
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
    QUERIES_SECTIONS,
    SKIP_QUERY_DELETE_WARNING,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    SKIP_QUERY_RENAME_WARNING,
    SKIP_QUERY_SQL_EDIT_WARNING,
    BuildQueriesSectionTabs,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetPromoteTargetCategories,
    GetSkipQueryMutationGuard,
    ReconcileCategoryOverridesAfterReload,
    type ActionCapability,
    type ExposedCategoryOverrideDiff,
    type QueryEntityPermissions,
    type QueriesSection,
    type QueriesSectionTabsInput,
    type QueryPageCapabilities,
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
    ReconcileSettingsFormAfterReload,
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
    DATA_ACCESS_SECTIONS,
    ApplyPendingCatalogOverrides,
    BuildDataAccessSectionTabs,
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    ExtractPendingCatalogOverrides,
    ReconcileDesiredOverridesAfterReload,
    type CatalogOverrideDiff,
    type DataAccessPageCapabilities,
    type DataAccessSectionTabsInput,
} from './data-access/skip-data-access.logic.js';
export { SkipAdminAIConfigResourceComponent } from './ai-config/skip-admin-ai-config-resource.component.js';
export { BuildAIConfigViewState, type AIConfigViewState } from './ai-config/skip-ai-config.logic.js';
export { SkipAdminCredentialsResourceComponent } from './credentials/skip-admin-credentials-resource.component.js';
export { ValidateVendorCredentialDraft, type VendorCredentialDraft } from './credentials/skip-credentials.logic.js';
export { SkipAdminAPIKeysResourceComponent } from './api-keys/skip-admin-api-keys-resource.component.js';
export { CanRevokeAPIKeyItem, FilterAllowedGrantableScopes } from './api-keys/skip-api-keys.logic.js';
export { SkipAdminMembersResourceComponent } from './members/skip-admin-members-resource.component.js';
export {
    CanToggleMemberAdminRole,
    DescribeMemberSource,
    FilterAddableLocalAdmins,
} from './members/skip-members.logic.js';
export { SkipAdminKnowledgeResourceComponent } from './knowledge-notes/skip-admin-knowledge-resource.component.js';
export {
    BuildDraftFromKnowledgeForm,
    BuildEmptyKnowledgeForm,
    BuildKnowledgeFormFromNote,
    FilterKnowledgeNotes,
    FilterLegacyNotes,
    FindSupersededTargets,
    FormatKnowledgeLink,
    KNOWLEDGE_LINK_ROLE_OPTIONS,
    KNOWLEDGE_NOTE_TYPE_OPTIONS,
    KNOWLEDGE_STATUS_OPTIONS,
    KNOWLEDGE_TARGET_PHASE_OPTIONS,
    KNOWLEDGE_VERIFICATION_OPTIONS,
    TabForKnowledgeStatus,
    ValidateKnowledgeForm,
    type KnowledgeNoteFormModel,
    type KnowledgeSelectOption,
    type KnowledgeTabKey,
} from './knowledge-notes/skip-knowledge-notes.logic.js';
