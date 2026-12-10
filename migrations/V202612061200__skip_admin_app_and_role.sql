-- ============================================================================
-- Skip Client Open App — Skip Admin application and Skip Administrator role
--
-- Part of Skip-Client-Open-App#63 (#64: Skip Admin groundwork).
--
--   * Skip Administrator role — supplementary role (never auto-assigned at
--     install; first admin is assigned manually in MJ user management).
--   * Skip Admin application  — MJ Explorer app with 4 nav tabs (Data Access,
--     Access, Queries, Settings — marked Pending until each page ships),
--     accessible ONLY to Skip Administrator (CanAccess = 1, CanAdmin = 0;
--     DefaultForNewUser = 0). Sets SchemaAutoAddNewEntities to this app's
--     schema so CodeGen adds skip_client entities here instead of creating
--     a default bucket app.
--
-- Literal GUIDs are used throughout (no DECLARE variables) so:
--   1. `npm run mj:migrate:convert` converts this file cleanly to PostgreSQL.
--   2. The Open App engine's `extractApplicationIds` finds the Skip Admin app
--      on uninstall.
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

-- ── 1. Skip Administrator role (supplementary; not granted automatically) ───
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Role] WHERE [ID] = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10')
BEGIN
    INSERT INTO [${mjSchema}].[Role] ([ID], [Name], [Description])
    VALUES (
        'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
        'Skip Administrator',
        'Supplementary role for administering Skip client settings, query catalog exposure, and Skip Admin configuration. Grants CRUD on skip_client configuration tables only.'
    );
END
GO

-- ── 2. Skip Admin MJ Application ────────────────────────────────────────────
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Application] WHERE [ID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20')
BEGIN
    INSERT INTO [${mjSchema}].[Application] (
        [ID],
        [Name],
        [Description],
        [Icon],
        [Color],
        [DefaultForNewUser],
        [DefaultSequence],
        [Status],
        [NavigationStyle],
        [HideNavBarIconWhenActive],
        [Path],
        [AutoUpdatePath],
        [SchemaAutoAddNewEntities],
        [DefaultNavItems]
    )
    VALUES (
        'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20',
        'Skip Admin',
        'Configure Skip AI data access, role permissions, exposed query catalog, and client settings.',
        'fa-solid fa-sliders',
        '#147f9d',
        0,
        90,
        'Active',
        'App Switcher',
        0,
        'skip-admin',
        0,
        '${flyway:defaultSchema}',
        N'[{"Label":"Data Access","Icon":"fa-solid fa-database","ResourceType":"Custom","DriverClass":"SkipAdminDataAccessResource","Status":"Pending","isDefault":true},{"Label":"Access","Icon":"fa-solid fa-user-shield","ResourceType":"Custom","DriverClass":"SkipAdminAccessResource","Status":"Pending"},{"Label":"Queries","Icon":"fa-solid fa-code","ResourceType":"Custom","DriverClass":"SkipAdminQueriesResource","Status":"Pending"},{"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"SkipAdminSettingsResource","Status":"Pending"}]'
    );
END
GO

-- ── 3. ApplicationRole: Skip Administrator gets CanAccess=1, CanAdmin=0 ─────
IF NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationRole]
    WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
      AND [RoleID] = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10'
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationRole] ([ID], [ApplicationID], [RoleID], [CanAccess], [CanAdmin])
    VALUES (
        'C8A1E3F2-5D4B-49C6-8E23-7D9F1A5B2C30',
        'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20',
        'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
        1,
        0
    );
END
ELSE
BEGIN
    UPDATE [${mjSchema}].[ApplicationRole]
    SET [CanAccess] = 1, [CanAdmin] = 0
    WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
      AND [RoleID] = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10';
END
GO
