import { SKIP_ADMIN_NAV_TABS, SKIP_ADMIN_ROLE_NAME, type SkipAdminNavTab } from '../shared/skip-client-ui.constants.js';

/** Minimal user-role shape needed to check whether a signed-in MJ user holds Skip Administrator. */
export interface UserWithRoles {
    readonly UserRoles?: ReadonlyArray<{ readonly Role?: string | null; readonly RoleID?: string | null }>;
}

/**
 * True when `user` holds the supplementary `Skip Administrator` role.
 * UI-side visibility check only — MJAPI enforces the same restriction via `ApplicationRole`
 * and `EntityPermission` on `skip_client` tables.
 */
export function HasSkipAdministratorRole(user: UserWithRoles | null | undefined): boolean {
    if (!user?.UserRoles?.length) return false;
    const target = SKIP_ADMIN_ROLE_NAME.toLowerCase();
    return user.UserRoles.some((ur) => (ur.Role ?? '').trim().toLowerCase() === target);
}

/** Looks up a Skip Admin navigation tab by key or driver class name. */
export function FindSkipAdminTab(keyOrDriverClass: string): SkipAdminNavTab | undefined {
    const normalized = keyOrDriverClass.trim().toLowerCase();
    return SKIP_ADMIN_NAV_TABS.find(
        (t) => t.Key.toLowerCase() === normalized || t.DriverClass.toLowerCase() === normalized,
    );
}

/**
 * Tree-shake guard invoked by MJ Explorer's dynamic package loader so Skip Admin
 * resource registrations are retained in production bundles.
 */
export function LoadSkipAdminComponents(): readonly string[] {
    return SKIP_ADMIN_NAV_TABS.map((t) => t.DriverClass);
}
