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
    AI_AGENT_PERMISSIONS_ENTITY_NAME,
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    FilterSkipManagedAgents,
    OWNER_NON_EXEMPT_WARNING,
    SKIP_MANAGED_AGENT_NAMES,
    type AccessPageEditCapability,
    type AgentRoleAccessRow,
    type AIAgentPermissionRecord,
    type EntityPermissionCheck,
    type MJRoleSummary,
    type RoleAccessDiff,
    type RoleGrantState,
    type SkipManagedAgent,
} from './access/skip-access.service.js';
