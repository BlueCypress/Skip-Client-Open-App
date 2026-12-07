import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    LoadSkipAdminComponents,
    SKIP_ADMIN_APP_ID,
    SKIP_ADMIN_APP_NAME,
    SKIP_ADMIN_NAV_TABS,
    SKIP_ADMIN_ROLE_ID,
    SKIP_ADMIN_ROLE_NAME,
} from '../../src/public-api.js';

describe('@askskip/ng-client — Skip Admin groundwork (#64)', () => {
    it('defines the four Skip Admin navigation tabs matching the seed migration', () => {
        const migrationPath = resolve(import.meta.dirname, '../../../../migrations/V202612061200__skip_admin_app_and_role.sql');
        const sql = readFileSync(migrationPath, 'utf8');

        expect(sql).toContain(SKIP_ADMIN_APP_ID);
        expect(sql).toContain(SKIP_ADMIN_ROLE_ID);
        expect(sql).toContain(SKIP_ADMIN_APP_NAME);
        expect(sql).toContain(SKIP_ADMIN_ROLE_NAME);
        // Must grant CanAccess=1, CanAdmin=0 only
        expect(sql).toContain('VALUES (@SkipAdminAppRoleID, @SkipAdminAppID, @SkipAdminRoleID, 1, 0)');
        // Must revoke CodeGen default grants for UI/Developer/Integration
        expect(sql).toContain("r.[Name] IN ('UI', 'Developer', 'Integration')");

        for (const tab of SKIP_ADMIN_NAV_TABS) {
            expect(sql).toContain(tab.DriverClass);
            expect(FindSkipAdminTab(tab.Key)).toEqual(tab);
            expect(FindSkipAdminTab(tab.DriverClass)).toEqual(tab);
        }
        expect(LoadSkipAdminComponents()).toEqual(SKIP_ADMIN_NAV_TABS.map((t) => t.DriverClass));
    });

    it('detects Skip Administrator role case-insensitively and rejects non-admin users', () => {
        expect(HasSkipAdministratorRole(undefined)).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ Role: 'UI' }] })).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ Role: 'UI' }, { Role: 'Skip Administrator' }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ Role: 'skip administrator' }] })).toBe(true);
    });
});
