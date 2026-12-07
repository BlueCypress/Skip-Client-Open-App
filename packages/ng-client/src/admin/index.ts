/**
 * Skip Admin feature module barrel (`@askskip/ng-client/admin`, #64).
 *
 * Sub-issues #66 (Access), #67 (Skip Local), #68 (Queries), and #69 (Settings)
 * register their Angular resource components here and reference them from `LoadSkipAdminComponents()`.
 */
export {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    LoadSkipAdminComponents,
    type UserWithRoles,
} from './skip-admin.helpers.js';
export {
    BuildCategoryPathMap,
    BuildPromotedQueryPayload,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryDiff,
    EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
    ExpandCategoryIDsWithDescendants,
    GetSkipQueryMutationWarning,
    IsSkipGeneratedCategoryPath,
    QUERIES_ENTITY_NAME,
    SKIP_QUERY_DELETE_WARNING,
    SKIP_QUERY_SQL_EDIT_WARNING,
    type ActionCapability,
    type ExposedCategoryDiff,
    type ExposedQueryCategoryRecord,
    type PromotedQueryPayload,
    type PromoteQueryOptions,
    type QueryCategoryNode,
    type QueryEntityPermissions,
    type QueryPageCapabilities,
    type QuerySummaryRecord,
    type SkipAdminQueryCatalogView,
    type SkipAdminQueryRow,
} from './queries/skip-queries.service.js';
