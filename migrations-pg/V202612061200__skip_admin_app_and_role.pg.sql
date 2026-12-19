-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612061200__skip_admin_app_and_role.sql
-- Split-and-regenerate with INLINE NATIVE CodeGen baking: hand-written DDL transpiled
-- (AST dialect), metadata DML inline, and CodeGen objects (views/sprocs/triggers/grants)
-- baked natively from `mj codegen`. Applies standalone via `mj migrate` — no deploy codegen.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS ${flyway:defaultSchema};
SET search_path TO ${flyway:defaultSchema}, public;
SET standard_conforming_strings = on;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."Role" WHERE "ID" = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10') THEN
    INSERT INTO "${mjSchema}"."Role" ("ID", "Name", "Description") VALUES ('A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 'Skip Administrator', 'Supplementary role for administering Skip client settings, query catalog exposure, and Skip Admin configuration. Grants CRUD on skip_client configuration tables only.');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."Application" WHERE "ID" = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20') THEN
    INSERT INTO "${mjSchema}"."Application" ("ID", "Name", "Description", "Icon", "Color", "DefaultForNewUser", "DefaultSequence", "Status", "NavigationStyle", "HideNavBarIconWhenActive", "Path", "AutoUpdatePath", "SchemaAutoAddNewEntities", "DefaultNavItems") VALUES ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', 'Skip Admin', 'Configure Skip AI data access, role permissions, exposed query catalog, and client settings.', 'fa-solid fa-sliders', '#147f9d', FALSE, 90, 'Active', 'App Switcher', FALSE, 'skip-admin', FALSE, '${flyway:defaultSchema}', '[{"Label":"Data Access","Icon":"fa-solid fa-database","ResourceType":"Custom","DriverClass":"SkipAdminDataAccessResource","Status":"Pending","isDefault":true},{"Label":"Access","Icon":"fa-solid fa-user-shield","ResourceType":"Custom","DriverClass":"SkipAdminAccessResource","Status":"Pending"},{"Label":"Queries","Icon":"fa-solid fa-code","ResourceType":"Custom","DriverClass":"SkipAdminQueriesResource","Status":"Pending"},{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"SkipAdminSettingsResource","Status":"Pending"}]');
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."ApplicationRole" WHERE "ApplicationID" = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' AND "RoleID" = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10') THEN
    INSERT INTO "${mjSchema}"."ApplicationRole" ("ID", "ApplicationID", "RoleID", "CanAccess", "CanAdmin") VALUES ('C8A1E3F2-5D4B-49C6-8E23-7D9F1A5B2C30', 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', TRUE, FALSE);
  END IF;
END $$;
