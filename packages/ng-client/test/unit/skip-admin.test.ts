import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    SKIP_ADMIN_APP_ID,
    SKIP_ADMIN_APP_NAME,
    SKIP_ADMIN_NAV_TABS,
    SKIP_ADMIN_ROLE_ID,
    SKIP_ADMIN_ROLE_NAME,
} from '../../src/public-api.js';

describe('@askskip/ng-client — Skip Admin groundwork (#64)', () => {
    it('defines the four Pending Skip Admin navigation tabs and literal GUIDs matching the seed migration', () => {
        const migrationPath = resolve(import.meta.dirname, '../../../../migrations/V202612061200__skip_admin_app_and_role.sql');
        const sql = readFileSync(migrationPath, 'utf8');

        expect(sql).toContain(SKIP_ADMIN_APP_ID);
        expect(sql).toContain(SKIP_ADMIN_ROLE_ID);
        expect(sql).toContain(SKIP_ADMIN_APP_NAME);
        expect(sql).toContain(SKIP_ADMIN_ROLE_NAME);
        // Literal GUIDs only (no DECLARE @ variables that break PostgreSQL conversion & uninstall extraction)
        expect(sql).not.toMatch(/DECLARE\s+@/i);
        // Sets SchemaAutoAddNewEntities so CodeGen attaches skip_client entities here instead of a bucket app
        expect(sql).toContain('[SchemaAutoAddNewEntities]');
        expect(sql).toContain("'${flyway:defaultSchema}'");
        // No dead lockdown block
        expect(sql).not.toContain('EntityPermission');

        for (const tab of SKIP_ADMIN_NAV_TABS) {
            expect(sql).toContain(tab.DriverClass);
            expect(sql).toContain('"Status":"Pending"');
            expect(FindSkipAdminTab(tab.Key)).toEqual(tab);
            expect(FindSkipAdminTab(tab.DriverClass)).toEqual(tab);
        }
        expect(() => registerSkipAdmin()).not.toThrow();
    });

    it('detects Skip Administrator role by stable RoleID (with name fallback) and rejects non-admin users', () => {
        expect(HasSkipAdministratorRole(undefined)).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: '00000000-0000-0000-0000-000000000000', Role: 'UI' }] })).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: SKIP_ADMIN_ROLE_ID }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: SKIP_ADMIN_ROLE_ID.toLowerCase() }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ Role: 'UI' }, { Role: 'Skip Administrator' }] })).toBe(true);
    });
});
