/**
 * Pure Skip Admin rules shared by the Skip Admin pages (`@askskip/ng-client`) and the server side of their Remote
 * Operations (`@askskip/server`), so the page and the server decide the same way.
 */

/** Stable ID of the supplementary `Skip Administrator` role (seeded by V202612061200__skip_admin_app_and_role.sql). */
export const SKIP_ADMINISTRATOR_ROLE_ID = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10';

/** Name of the supplementary `Skip Administrator` role. */
export const SKIP_ADMINISTRATOR_ROLE_NAME = 'Skip Administrator';

/** Minimal user-role shape needed to check whether an MJ user holds Skip Administrator. */
export interface SkipAdminUserWithRoles {
    readonly UserRoles?: ReadonlyArray<{ readonly Role?: string | null; readonly RoleID?: string | null }> | null;
}

/**
 * True when `user` holds the `Skip Administrator` role, matched by its stable ID and falling back to the role name
 * when a role row carries no `RoleID`.
 */
export function HasSkipAdministratorRole(user: SkipAdminUserWithRoles | null | undefined): boolean {
    if (!user?.UserRoles?.length) return false;
    const targetId = SKIP_ADMINISTRATOR_ROLE_ID.toLowerCase();
    const targetName = SKIP_ADMINISTRATOR_ROLE_NAME.toLowerCase();
    return user.UserRoles.some((ur) => {
        const roleId = (ur.RoleID ?? '').trim().toLowerCase();
        if (roleId) return roleId === targetId;
        return (ur.Role ?? '').trim().toLowerCase() === targetName;
    });
}

/** Returns true when a category path is `Skip` or `Skip/*` (case-insensitive). */
export function IsSkipGeneratedCategoryPath(categoryPath: string | null | undefined): boolean {
    if (!categoryPath) return false;
    const normalized = categoryPath.trim().replace(/^\/+|\/+$/g, '').toLowerCase();
    return normalized === 'skip' || normalized.startsWith('skip/');
}
