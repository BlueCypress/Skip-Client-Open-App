/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    type UserWithRoles,
} from './skip-admin.helpers.js';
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
    type CategoryExposureResolution,
    type CategoryExposureSource,
    type CategoryOverrideState,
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
