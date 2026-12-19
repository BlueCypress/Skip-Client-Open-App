-- ============================================================================
-- Skip Client Open App — Org-wide typed settings table (skip_client.Setting)
--
-- Part of Skip-Client-Open-App#63 (#69 typed skip_client settings).
-- Ordered after #64 (V202612061200), which creates the Skip Administrator role.
--
-- Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base view,
-- spCreate/spUpdate/spDelete, and EntityPermission grants are appended via
-- `mj codegen` (see MJ/migrations/CLAUDE.md).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

CREATE TABLE [${flyway:defaultSchema}].[Setting] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [Key] NVARCHAR(100) NOT NULL,
    [Value] NVARCHAR(MAX) NULL,
    [Description] NVARCHAR(500) NULL,
    CONSTRAINT [PK_skip_client_Setting] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_skip_client_Setting_Key] UNIQUE ([Key]),
    CONSTRAINT [CK_skip_client_Setting_DataSharingLevel] CHECK (
        [Key] <> N'dataSharingLevel'
        OR [Value] IS NULL
        OR [Value] IN (N'schema', N'schema-and-profiles', N'schema-profiles-and-sample-rows')
    )
);
GO

-- ============================================================================
-- MemberJunction CodeGen Output (Entity, EntityField, Base View, CRUD Sprocs,
-- EntityPermission grants for Skip Administrator + Skip Service)
-- ============================================================================
/* SQL generated to create new entity Skip Client: Settings */

      INSERT INTO [${mjSchema}].[Entity] (
         [ID],
         [Name],
         [DisplayName],
         [Description],
         [NameSuffix],
         [BaseTable],
         [BaseView],
         [SchemaName],
         [IncludeInAPI],
         [AllowUserSearchAPI],
         [AllowCaching]
         , [TrackRecordChanges]
         , [AuditRecordAccess]
         , [AuditViewRuns]
         , [AllowAllRowsAPI]
         , [AllowCreateAPI]
         , [AllowUpdateAPI]
         , [AllowDeleteAPI]
         , [UserViewMaxRows]
         , [__mj_CreatedAt]
         , [__mj_UpdatedAt]
      )
      VALUES (
         '29caa8ae-62c5-4490-a0c8-4a16a305a65d',
         'Skip Client: Settings',
         'Settings',
         NULL,
         NULL,
         'Setting',
         'vwSettings',
         '${flyway:defaultSchema}',
         1,
         1,
         0
         , 1
         , 0
         , 0
         , 0
         , 1
         , 1
         , 1
         , 1000
         , GETUTCDATE()
         , GETUTCDATE()
      );

/* SQL generated to add new entity Skip Client: Settings to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO [${mjSchema}].[ApplicationEntity]
                                       ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                       ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', '29caa8ae-62c5-4490-a0c8-4a16a305a65d', (SELECT COALESCE(MAX([Sequence]),0)+1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'), GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Settings for role Skip Administrator */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('29caa8ae-62c5-4490-a0c8-4a16a305a65d', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Settings for role Skip Service */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('29caa8ae-62c5-4490-a0c8-4a16a305a65d', '9933BBB6-4139-4256-8087-64F4B9E4351F', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE());

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
UPDATE [${flyway:defaultSchema}].[Setting] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD CONSTRAINT [DF_skip_client_Setting___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
UPDATE [${flyway:defaultSchema}].[Setting] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.Setting */
ALTER TABLE [${flyway:defaultSchema}].[Setting] ADD CONSTRAINT [DF_skip_client_Setting___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to insert 6 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '34c311ac-bf19-4881-89a1-489093ab0b01' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = 'ID')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '34c311ac-bf19-4881-89a1-489093ab0b01',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100001,
            'ID',
            'ID',
            NULL,
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            'newsequentialid()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            1,
            0,
            0,
            1,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'ef7feb0a-69eb-4814-826b-bc35de93a39b' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = 'Key')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'ef7feb0a-69eb-4814-826b-bc35de93a39b',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100002,
            'Key',
            'Key',
            NULL,
            'nvarchar',
            200,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '2bad779e-3421-4dc5-8559-682545238771' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = 'Value')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '2bad779e-3421-4dc5-8559-682545238771',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100003,
            'Value',
            'Value',
            NULL,
            'nvarchar',
            -1,
            0,
            0,
            1,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'faa8f7bd-a3a1-41f0-8655-0dc40c728cf3' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = 'Description')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            'faa8f7bd-a3a1-41f0-8655-0dc40c728cf3',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100004,
            'Description',
            'Description',
            NULL,
            'nvarchar',
            1000,
            0,
            0,
            1,
            NULL,
            0,
            1,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '8777f3f7-2fb7-4be0-924a-fc39d9a2492b' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = '__mj_CreatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '8777f3f7-2fb7-4be0-924a-fc39d9a2492b',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100005,
            '__mj_CreatedAt',
            'Created At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '3b85ebbc-ed88-45b6-a062-399884de1b04' OR (EntityID = '29CAA8AE-62C5-4490-A0C8-4A16A305A65D' AND Name = '__mj_UpdatedAt')) BEGIN
         INSERT INTO [${mjSchema}].[EntityField]
         (
            [ID],
            [EntityID],
            [Sequence],
            [Name],
            [DisplayName],
            [Description],
            [Type],
            [Length],
            [Precision],
            [Scale],
            [AllowsNull],
            [DefaultValue],
            [AutoIncrement],
            [AllowUpdateAPI],
            [IsVirtual],
            [IsComputed],
            [RelatedEntityID],
            [RelatedEntityFieldName],
            [IsNameField],
            [IncludeInUserSearchAPI],
            [IncludeRelatedEntityNameFieldInBaseView],
            [DefaultInView],
            [IsPrimaryKey],
            [IsUnique],
            [RelatedEntityDisplayType],
            [__mj_CreatedAt],
            [__mj_UpdatedAt]
         )
         VALUES
         (
            '3b85ebbc-ed88-45b6-a062-399884de1b04',
            '29CAA8AE-62C5-4490-A0C8-4A16A305A65D', -- Entity: Skip Client: Settings
            100006,
            '__mj_UpdatedAt',
            'Updated At',
            NULL,
            'datetimeoffset',
            10,
            34,
            7,
            0,
            'getutcdate()',
            0,
            0,
            0,
            0,
            NULL,
            NULL,
            0,
            0,
            0,
            0,
            0,
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

/* Index for Foreign Keys for Setting */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* Base View SQL for Skip Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: vwSettings
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Settings
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  Setting
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwSettings]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwSettings];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwSettings]
AS
SELECT
    s.*
FROM
    [${flyway:defaultSchema}].[Setting] AS s
GO

/* Base View Permissions SQL for Skip Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: Permissions for vwSettings
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* spCreate SQL for Skip Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: spCreateSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateSetting]
    @ID uniqueidentifier = NULL,
    @Key nvarchar(100),
    @Value_Clear bit = 0,
    @Value nvarchar(MAX) = NULL,
    @Description_Clear bit = 0,
    @Description nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[Setting]
            (
                [ID],
                [Key],
                [Value],
                [Description]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @Key,
                CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, NULL) END,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[Setting]
            (
                [Key],
                [Value],
                [Description]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @Key,
                CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, NULL) END,
                CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwSettings] WHERE [ID] = (SELECT [ID] FROM @InsertedRow)
END
GO

/* spCreate Permissions for Skip Client: Settings */;

/* spUpdate SQL for Skip Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: spUpdateSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateSetting]
    @ID uniqueidentifier,
    @Key nvarchar(100) = NULL,
    @Value_Clear bit = 0,
    @Value nvarchar(MAX) = NULL,
    @Description_Clear bit = 0,
    @Description nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[Setting]
    SET
        [Key] = ISNULL(@Key, [Key]),
        [Value] = CASE WHEN @Value_Clear = 1 THEN NULL ELSE ISNULL(@Value, [Value]) END,
        [Description] = CASE WHEN @Description_Clear = 1 THEN NULL ELSE ISNULL(@Description, [Description]) END
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwSettings] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwSettings]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the Setting table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateSetting]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateSetting];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateSetting
ON [${flyway:defaultSchema}].[Setting]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[Setting]
    SET
        __mj_UpdatedAt = GETUTCDATE()
    FROM
        [${flyway:defaultSchema}].[Setting] AS _organicTable
    INNER JOIN
        INSERTED AS I ON
        _organicTable.[ID] = I.[ID];
END;
GO

/* spUpdate Permissions for Skip Client: Settings */;

/* spDelete SQL for Skip Client: Settings */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Settings
-- Item: spDeleteSetting
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR Setting
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteSetting]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteSetting];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteSetting]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[Setting]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO

/* spDelete Permissions for Skip Client: Settings */;

