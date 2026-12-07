-- ============================================================================
-- Skip Client Open App — Skip Admin application, Skip Administrator role,
-- and skip_client schema permission lockdown
--
-- Part of Skip-Client-Open-App#63 (#64: Skip Admin groundwork).
--
--   * Skip Administrator role — supplementary role (never auto-assigned at
--     install; first admin is assigned manually in MJ user management).
--   * Skip Admin application  — MJ Explorer app with 4 nav tabs (Data Access,
--     Access, Queries, Settings), accessible ONLY to Skip Administrator
--     (CanAccess = 1, CanAdmin = 0; DefaultForNewUser = 0).
--   * skip_client lockdown    — overrides CodeGen default grants (UI,
--     Developer, Integration) so skip_client entities are reachable ONLY by
--     Skip Administrator (full CRUD).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @SkipAdminRoleID UNIQUEIDENTIFIER = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10';
DECLARE @SkipAdminAppID  UNIQUEIDENTIFIER = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20';
DECLARE @SkipAdminAppRoleID UNIQUEIDENTIFIER = 'C8A1E3F2-5D4B-49C6-8E23-7D9F1A5B2C30';

-- ── 1. Skip Administrator role (supplementary; not granted automatically) ───
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Role] WHERE [ID] = @SkipAdminRoleID)
BEGIN
    INSERT INTO [${mjSchema}].[Role] ([ID], [Name], [Description])
    VALUES (
        @SkipAdminRoleID,
        'Skip Administrator',
        'Supplementary role for administering Skip client settings, query catalog exposure, and Skip Admin configuration. Grants CRUD on skip_client configuration tables only.'
    );
END

-- ── 2. Skip Admin MJ Application ────────────────────────────────────────────
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Application] WHERE [ID] = @SkipAdminAppID)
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
        [DefaultNavItems]
    )
    VALUES (
        @SkipAdminAppID,
        'Skip Admin',
        'Configure Skip AI data access, role permissions, exposed query catalog, and client settings.',
        'fa-solid fa-sliders',
        '#147f9d',
        0,
        90,
        'Active',
        'Top Nav',
        0,
        'skip-admin',
        0,
        N'[
          {"Label":"Data Access","Icon":"fa-solid fa-database","ResourceType":"Custom","DriverClass":"SkipAdminDataAccessResource","isDefault":true},
          {"Label":"Access","Icon":"fa-solid fa-user-shield","ResourceType":"Custom","DriverClass":"SkipAdminAccessResource"},
          {"Label":"Queries","Icon":"fa-solid fa-code","ResourceType":"Custom","DriverClass":"SkipAdminQueriesResource"},
          {"Label":"Settings","Icon":"fa-solid fa-gear","ResourceType":"Custom","DriverClass":"SkipAdminSettingsResource"}
        ]'
    );
END

-- ── 3. ApplicationRole: Skip Administrator gets CanAccess=1, CanAdmin=0 ─────
IF NOT EXISTS (
    SELECT 1 FROM [${mjSchema}].[ApplicationRole]
    WHERE [ApplicationID] = @SkipAdminAppID AND [RoleID] = @SkipAdminRoleID
)
BEGIN
    INSERT INTO [${mjSchema}].[ApplicationRole] ([ID], [ApplicationID], [RoleID], [CanAccess], [CanAdmin])
    VALUES (@SkipAdminAppRoleID, @SkipAdminAppID, @SkipAdminRoleID, 1, 0);
END
ELSE
BEGIN
    UPDATE [${mjSchema}].[ApplicationRole]
    SET [CanAccess] = 1, [CanAdmin] = 0
    WHERE [ApplicationID] = @SkipAdminAppID AND [RoleID] = @SkipAdminRoleID;
END

-- Remove any CodeGen-default ApplicationRole grants for UI / Developer / Integration on Skip Admin
DELETE ar
FROM [${mjSchema}].[ApplicationRole] ar
INNER JOIN [${mjSchema}].[Role] r ON r.[ID] = ar.[RoleID]
WHERE ar.[ApplicationID] = @SkipAdminAppID
  AND r.[ID] <> @SkipAdminRoleID
  AND r.[Name] IN ('UI', 'Developer', 'Integration');

-- ── 4. Lockdown skip_client entity permissions to Skip Administrator only ───
-- Grant full CRUD on all registered skip_client entities to Skip Administrator
INSERT INTO [${mjSchema}].[EntityPermission] ([ID], [EntityID], [RoleID], [CanCreate], [CanRead], [CanUpdate], [CanDelete])
SELECT NEWID(), e.[ID], @SkipAdminRoleID, 1, 1, 1, 1
FROM [${mjSchema}].[Entity] e
WHERE e.[SchemaName] = '${flyway:defaultSchema}'
  AND NOT EXISTS (
      SELECT 1 FROM [${mjSchema}].[EntityPermission] ep
      WHERE ep.[EntityID] = e.[ID] AND ep.[RoleID] = @SkipAdminRoleID
  );

UPDATE ep
SET [CanCreate] = 1, [CanRead] = 1, [CanUpdate] = 1, [CanDelete] = 1
FROM [${mjSchema}].[EntityPermission] ep
INNER JOIN [${mjSchema}].[Entity] e ON e.[ID] = ep.[EntityID]
WHERE e.[SchemaName] = '${flyway:defaultSchema}'
  AND ep.[RoleID] = @SkipAdminRoleID;

-- Revoke CodeGen-default grants on skip_client entities for non-admin roles (UI, Developer, Integration)
DELETE ep
FROM [${mjSchema}].[EntityPermission] ep
INNER JOIN [${mjSchema}].[Entity] e ON e.[ID] = ep.[EntityID]
INNER JOIN [${mjSchema}].[Role] r ON r.[ID] = ep.[RoleID]
WHERE e.[SchemaName] = '${flyway:defaultSchema}'
  AND r.[ID] <> @SkipAdminRoleID
  AND r.[Name] IN ('UI', 'Developer', 'Integration');

COMMIT TRANSACTION;
