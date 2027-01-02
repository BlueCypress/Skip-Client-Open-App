import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MJGlobal } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import {
    FindSkipAdminTab,
    HasSkipAdministratorRole,
    registerSkipAdmin,
    SKIP_ADMIN_APP_ID,
    SKIP_ADMIN_APP_NAME,
    SKIP_ADMIN_NAV_TABS,
    SKIP_ADMIN_ROLE_ID,
    SKIP_ADMIN_ROLE_NAME,
    SkipAdminAccessResourceComponent,
    SkipAdminAIConfigResourceComponent,
    SkipAdminAPIKeysResourceComponent,
    SkipAdminCredentialsResourceComponent,
    SkipAdminDataAccessResourceComponent,
    SkipAdminKnowledgeResourceComponent,
    SkipAdminMembersResourceComponent,
    SkipAdminQueriesResourceComponent,
    SkipAdminSettingsResourceComponent,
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

        const initialKeys = new Set(['data-access', 'access', 'queries', 'settings']);
        for (const tab of SKIP_ADMIN_NAV_TABS.filter((t) => initialKeys.has(t.Key))) {
            expect(sql).toContain(tab.DriverClass);
            expect(sql).toContain('"Status":"Pending"');
            expect(FindSkipAdminTab(tab.Key)).toEqual(tab);
            expect(FindSkipAdminTab(tab.DriverClass)).toEqual(tab);
        }
        const v10Migration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations/V202701012230__skip_admin_knowledge_notes_tab.sql'),
            'utf8',
        );
        const v10PgMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations-pg/V202701012230__skip_admin_knowledge_notes_tab.pg.sql'),
            'utf8',
        );
        for (const tab of SKIP_ADMIN_NAV_TABS) {
            expect(v10Migration).toContain(tab.DriverClass);
            expect(v10PgMigration).toContain(tab.DriverClass);
            expect(FindSkipAdminTab(tab.Key)).toEqual(tab);
            expect(FindSkipAdminTab(tab.DriverClass)).toEqual(tab);
        }
        expect(() => registerSkipAdmin()).not.toThrow();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminKnowledgeResource')?.SubClass).toBe(
            SkipAdminKnowledgeResourceComponent,
        );
    });

    it('detects Skip Administrator role by stable RoleID (with name fallback) and rejects non-admin users', () => {
        expect(HasSkipAdministratorRole(undefined)).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: '00000000-0000-0000-0000-000000000000', Role: 'UI' }] })).toBe(false);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: SKIP_ADMIN_ROLE_ID }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ RoleID: SKIP_ADMIN_ROLE_ID.toLowerCase() }] })).toBe(true);
        expect(HasSkipAdministratorRole({ UserRoles: [{ Role: 'UI' }, { Role: 'Skip Administrator' }] })).toBe(true);
    });

    it('registers SkipAdminAccessResource in MJGlobal ClassFactory and activates the Access tab in SQL Server + PG migrations (#80)', () => {
        registerSkipAdmin();
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminAccessResource');
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SkipAdminAccessResourceComponent);

        const sqlServerMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations/V202612111000__skip_admin_activate_access_tab.sql'),
            'utf8',
        );
        const pgMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations-pg/V202612111000__skip_admin_activate_access_tab.pg.sql'),
            'utf8',
        );
        for (const migrationSql of [sqlServerMigration, pgMigration]) {
            expect(migrationSql).toContain(SKIP_ADMIN_APP_ID);
            expect(migrationSql).toContain('"DriverClass":"SkipAdminAccessResource","Status":"Pending"');
            expect(migrationSql).toContain('"DriverClass":"SkipAdminAccessResource","Status":"Active"');
        }

        const pkgJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')) as {
            scripts?: Record<string, string>;
            dependencies?: Record<string, string>;
            peerDependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
        };
        expect(pkgJson.scripts?.['build']).toContain('ngc');
        for (const dep of Object.keys(pkgJson.dependencies ?? {})) {
            expect(dep.startsWith('@angular/')).toBe(false);
            expect(dep.startsWith('@memberjunction/')).toBe(false);
        }
        expect(pkgJson.peerDependencies?.['@angular/core']).toBeDefined();
        expect(pkgJson.peerDependencies?.['@memberjunction/ng-shared']).toBeDefined();
        // MJ 6 hosts ship no Kendo; controls come from MJ's own component library
        expect(pkgJson.peerDependencies?.['@memberjunction/ng-ui-components']).toBeDefined();
        expect(pkgJson.peerDependencies?.['@memberjunction/ng-shared-generic']).toBeDefined();
        const allDeps = { ...pkgJson.dependencies, ...pkgJson.peerDependencies, ...pkgJson.devDependencies };
        expect(Object.keys(allDeps).filter((dep) => dep.startsWith('@progress/'))).toEqual([]);
    });

    it('uses no Kendo in any Skip Admin template or component', () => {
        const adminDir = resolve(import.meta.dirname, '../../src/admin');
        const sources = readdirSync(adminDir, { recursive: true, encoding: 'utf8' })
            .filter((file) => file.endsWith('.ts') || file.endsWith('.html') || file.endsWith('.css'))
            .map((file) => ({ File: file, Text: readFileSync(resolve(adminDir, file), 'utf8') }));
        expect(sources.length).toBeGreaterThan(0);
        expect(sources.filter((source) => /kendo/i.test(source.Text)).map((source) => source.File)).toEqual([]);
    });

    it('builds every Skip Admin page on MJ page chrome with token-only colors', () => {
        const adminDir = resolve(import.meta.dirname, '../../src/admin');
        const files = readdirSync(adminDir, { recursive: true, encoding: 'utf8' });
        const templates = files.filter((file) => file.endsWith('-resource.component.html'));
        expect(templates).toHaveLength(9);
        for (const template of templates) {
            const html = readFileSync(resolve(adminDir, template), 'utf8');
            expect(html.trimStart().startsWith('<mj-page-layout>')).toBe(true);
            expect(html).toContain('<mj-page-header');
            expect(html).toContain('<mj-page-body>');
            expect(html).toContain('<mj-loading');
        }
        const stylesheets = files.filter((file) => file.endsWith('.css'));
        expect(stylesheets.length).toBeGreaterThan(0);
        for (const stylesheet of stylesheets) {
            expect(readFileSync(resolve(adminDir, stylesheet), 'utf8')).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        }
    });

    it('registers SkipAdminQueriesResource in MJGlobal ClassFactory and activates the Queries tab in SQL Server + PG migrations (#80)', () => {
        registerSkipAdmin();
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminQueriesResource');
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SkipAdminQueriesResourceComponent);

        const sqlServerMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations/V202612111100__skip_admin_activate_queries_tab.sql'),
            'utf8',
        );
        const pgMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations-pg/V202612111100__skip_admin_activate_queries_tab.pg.sql'),
            'utf8',
        );
        for (const migrationSql of [sqlServerMigration, pgMigration]) {
            expect(migrationSql).toContain(SKIP_ADMIN_APP_ID);
            expect(migrationSql).toContain('"DriverClass":"SkipAdminQueriesResource","Status":"Pending"');
            expect(migrationSql).toContain('"DriverClass":"SkipAdminQueriesResource","Status":"Active"');
        }
    });

    it('registers SkipAdminSettingsResource in MJGlobal ClassFactory and activates the Settings tab in SQL Server + PG migrations (#80)', () => {
        registerSkipAdmin();
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminSettingsResource');
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SkipAdminSettingsResourceComponent);

        const sqlServerMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations/V202612111200__skip_admin_activate_settings_tab.sql'),
            'utf8',
        );
        const pgMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations-pg/V202612111200__skip_admin_activate_settings_tab.pg.sql'),
            'utf8',
        );
        for (const migrationSql of [sqlServerMigration, pgMigration]) {
            expect(migrationSql).toContain(SKIP_ADMIN_APP_ID);
            expect(migrationSql).toContain('"DriverClass":"SkipAdminSettingsResource","Status":"Pending"');
            expect(migrationSql).toContain('"DriverClass":"SkipAdminSettingsResource","Status":"Active"');
        }
    });

    it('registers SkipAdminDataAccessResource in MJGlobal ClassFactory and activates the Data Access tab in SQL Server + PG migrations (#80)', () => {
        registerSkipAdmin();
        const reg = MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminDataAccessResource');
        expect(reg).toBeDefined();
        expect(reg?.SubClass).toBe(SkipAdminDataAccessResourceComponent);

        const sqlServerMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations/V202612111300__skip_admin_activate_data_access_tab.sql'),
            'utf8',
        );
        const pgMigration = readFileSync(
            resolve(import.meta.dirname, '../../../../migrations-pg/V202612111300__skip_admin_activate_data_access_tab.pg.sql'),
            'utf8',
        );
        for (const migrationSql of [sqlServerMigration, pgMigration]) {
            expect(migrationSql).toContain(SKIP_ADMIN_APP_ID);
            expect(migrationSql).toContain('"DriverClass":"SkipAdminDataAccessResource","Status":"Pending"');
            expect(migrationSql).toContain('"DriverClass":"SkipAdminDataAccessResource","Status":"Active"');
        }
    });

    it('registers AI Configuration, Credentials, API Keys, and Members resource components in ClassFactory (#63)', () => {
        registerSkipAdmin();
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminAIConfigResource')?.SubClass).toBe(
            SkipAdminAIConfigResourceComponent,
        );
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminCredentialsResource')?.SubClass).toBe(
            SkipAdminCredentialsResourceComponent,
        );
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminAPIKeysResource')?.SubClass).toBe(
            SkipAdminAPIKeysResourceComponent,
        );
        expect(MJGlobal.Instance.ClassFactory.GetRegistration(BaseResourceComponent, 'SkipAdminMembersResource')?.SubClass).toBe(
            SkipAdminMembersResourceComponent,
        );
    });
});
