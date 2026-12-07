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
