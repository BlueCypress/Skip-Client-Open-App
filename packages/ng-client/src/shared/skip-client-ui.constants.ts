/**
 * Shared constants for the Skip Client Open App UI (`@askskip/ng-client`, #64).
 *
 * Stable GUIDs match `migrations/V202612061200__skip_admin_app_and_role.sql`.
 */

export const SKIP_ADMIN_APP_ID = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20';
export const SKIP_ADMIN_APP_NAME = 'Skip Admin';
export const SKIP_ADMIN_APP_PATH = 'skip-admin';

export const SKIP_ADMIN_ROLE_ID = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10';
export const SKIP_ADMIN_ROLE_NAME = 'Skip Administrator';

export const SKIP_CLIENT_SCHEMA_NAME = 'skip_client';

/** Descriptor for one top-level navigation tab in the Skip Admin MJ Application. */
export interface SkipAdminNavTab {
    readonly Key: 'data-access' | 'access' | 'queries' | 'settings';
    readonly Label: string;
    readonly Icon: string;
    readonly DriverClass: string;
    readonly IsDefault?: boolean;
    readonly Description: string;
}

/**
 * The four Skip Admin application tabs (matching `Application.DefaultNavItems` in the migration).
 * Individual pages are implemented by #66 (Access), #67 (Skip Local), #68 (Queries), and #69 (Settings).
 */
export const SKIP_ADMIN_NAV_TABS: readonly SkipAdminNavTab[] = [
    {
        Key: 'data-access',
        Label: 'Data Access',
        Icon: 'fa-solid fa-database',
        DriverClass: 'SkipAdminDataAccessResource',
        IsDefault: true,
        Description: 'Configure which entities and schemas are visible to Skip.',
    },
    {
        Key: 'access',
        Label: 'Access',
        Icon: 'fa-solid fa-user-shield',
        DriverClass: 'SkipAdminAccessResource',
        Description: 'Manage which MJ roles can use Skip.',
    },
    {
        Key: 'queries',
        Label: 'Queries',
        Icon: 'fa-solid fa-code',
        DriverClass: 'SkipAdminQueriesResource',
        Description: 'Manage exposed query categories and review/promote Skip-generated queries.',
    },
    {
        Key: 'settings',
        Label: 'Settings',
        Icon: 'fa-solid fa-gear',
        DriverClass: 'SkipAdminSettingsResource',
        Description: 'Configure data-sharing level, MJ Canon, agent notes, and Skip Local settings.',
    },
] as const;
