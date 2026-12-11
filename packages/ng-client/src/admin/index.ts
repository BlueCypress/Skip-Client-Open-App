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
