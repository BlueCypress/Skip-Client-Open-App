import {
    SKIP_ADMIN_NAV_TABS,
    SKIP_ADMIN_ROLE_ID,
    SKIP_ADMIN_ROLE_NAME,
    type SkipAdminNavTab,
} from '../shared/skip-client-ui.constants.js';
import { SkipAdminAccessResourceComponent } from './access/skip-admin-access-resource.component.js';
import { SkipAdminDataAccessResourceComponent } from './data-access/skip-admin-data-access-resource.component.js';
import { SkipAdminQueriesResourceComponent } from './queries/skip-admin-queries-resource.component.js';
import { SkipAdminSettingsResourceComponent } from './settings/skip-admin-settings-resource.component.js';

/** Minimal user-role shape needed to check whether a signed-in MJ user holds Skip Administrator. */
export interface UserWithRoles {
    readonly UserRoles?: ReadonlyArray<{ readonly Role?: string | null; readonly RoleID?: string | null }>;
}

/**
 * True when `user` holds the supplementary `Skip Administrator` role (matched by stable
 * `SKIP_ADMIN_ROLE_ID`, falling back to role name when `RoleID` is absent).
 * UI-side visibility check only — MJAPI enforces the same restriction via `ApplicationRole`
 * and `EntityPermission` on `skip_client` tables.
 */
export function HasSkipAdministratorRole(user: UserWithRoles | null | undefined): boolean {
    if (!user?.UserRoles?.length) return false;
    const targetId = SKIP_ADMIN_ROLE_ID.toLowerCase();
    const targetName = SKIP_ADMIN_ROLE_NAME.toLowerCase();
    return user.UserRoles.some((ur) => {
        const roleId = (ur.RoleID ?? '').trim().toLowerCase();
        if (roleId) return roleId === targetId;
        return (ur.Role ?? '').trim().toLowerCase() === targetName;
    });
}

/** Looks up a Skip Admin navigation tab by key or driver class name. */
export function FindSkipAdminTab(keyOrDriverClass: string): SkipAdminNavTab | undefined {
    const normalized = keyOrDriverClass.trim().toLowerCase();
    return SKIP_ADMIN_NAV_TABS.find(
        (t) => t.Key.toLowerCase() === normalized || t.DriverClass.toLowerCase() === normalized,
    );
}

/**
 * Open App client bootstrap entry point referenced by `mj-app.json` (`startupExport: "registerSkipAdmin"`).
 * Retains decorated Angular resource classes so bundlers cannot tree-shake `@RegisterClass` registrations.
 */
export function registerSkipAdmin(): void {
    void SKIP_ADMIN_NAV_TABS;
    void SkipAdminAccessResourceComponent;
    void SkipAdminDataAccessResourceComponent;
    void SkipAdminQueriesResourceComponent;
    void SkipAdminSettingsResourceComponent;
}
