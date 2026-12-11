-- ============================================================================
-- Skip Client Open App — Exposed Query Categories table
--
-- Part of Skip-Client-Open-App#63 (#68: manage the query catalog Skip uses).
-- Ordered after #64 (V202612061200) and #69 (V202612061300).
--
--   * skip_client.ExposedQueryCategory — stores per-category exposure overrides
--     keyed by QueryCategoryID so renamed categories keep their override.
--     IsExposed = 1 exposes the category and its descendants; IsExposed = 0
--     hides it. Nearest ancestor wins over skip.config.cjs / built-in defaults.
--
-- Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base view,
-- spCreate/spUpdate/spDelete, and EntityPermission grants are appended via
-- `mj codegen` (see MJ/migrations/CLAUDE.md).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

CREATE TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [QueryCategoryID] UNIQUEIDENTIFIER NOT NULL,
    [IsExposed] BIT NOT NULL DEFAULT 1,
    [Notes] NVARCHAR(500) NULL,
    CONSTRAINT [PK_skip_client_ExposedQueryCategory] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_skip_client_ExposedQueryCategory_QueryCategoryID] UNIQUE ([QueryCategoryID]),
    CONSTRAINT [FK_skip_client_ExposedQueryCategory_QueryCategory] FOREIGN KEY ([QueryCategoryID])
        REFERENCES [${mjSchema}].[QueryCategory]([ID]) ON DELETE CASCADE
);
GO

-- ============================================================================
-- MemberJunction CodeGen Output (Entity, EntityField, Base View, CRUD Sprocs,
-- EntityPermission grants for Skip Administrator + Skip Service)
-- ============================================================================
/* SQL generated to create new entity Skip Client: Exposed Query Categories */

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
         '293734ab-186e-4431-bc97-626d9699e892',
         'Skip Client: Exposed Query Categories',
         'Exposed Query Categories',
         NULL,
         NULL,
         'ExposedQueryCategory',
         'vwExposedQueryCategories',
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

/* SQL generated to add new entity Skip Client: Exposed Query Categories to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO [${mjSchema}].[ApplicationEntity]
                                       ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                       ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', '293734ab-186e-4431-bc97-626d9699e892', (SELECT COALESCE(MAX([Sequence]),0)+1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'), GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Exposed Query Categories for role Skip Administrator */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('293734ab-186e-4431-bc97-626d9699e892', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Exposed Query Categories for role Skip Service */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('293734ab-186e-4431-bc97-626d9699e892', '9933BBB6-4139-4256-8087-64F4B9E4351F', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE());

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
UPDATE [${flyway:defaultSchema}].[ExposedQueryCategory] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ADD CONSTRAINT [DF_skip_client_ExposedQueryCategory___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
UPDATE [${flyway:defaultSchema}].[ExposedQueryCategory] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
ALTER TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] ADD CONSTRAINT [DF_skip_client_ExposedQueryCategory___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to insert 6 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '24269c4b-77b4-496a-b0a3-4ff5962677a3' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = 'ID')) BEGIN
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
            '24269c4b-77b4-496a-b0a3-4ff5962677a3',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'c0f96c9b-4e41-473f-a7a8-1af103590c42' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = 'QueryCategoryID')) BEGIN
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
            'c0f96c9b-4e41-473f-a7a8-1af103590c42',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
            100002,
            'QueryCategoryID',
            'Query Category ID',
            NULL,
            'uniqueidentifier',
            16,
            0,
            0,
            0,
            NULL,
            0,
            1,
            0,
            0,
            '1A248F34-2837-EF11-86D4-6045BDEE16E6',
            'ID',
            0,
            0,
            1,
            0,
            0,
            1,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '9f13998b-75e4-4c23-be16-d2ecf9d79edb' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = 'IsExposed')) BEGIN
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
            '9f13998b-75e4-4c23-be16-d2ecf9d79edb',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
            100003,
            'IsExposed',
            'Is Exposed',
            NULL,
            'bit',
            1,
            1,
            0,
            0,
            '(1)',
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'c9902547-babf-4c9d-8be7-88c84c782845' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = 'Notes')) BEGIN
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
            'c9902547-babf-4c9d-8be7-88c84c782845',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
            100004,
            'Notes',
            'Notes',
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '1535a348-7058-47f1-8f50-60c4c8f6451d' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = '__mj_CreatedAt')) BEGIN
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
            '1535a348-7058-47f1-8f50-60c4c8f6451d',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'ce90f269-4803-4ef0-aa9e-aaac42a24ee0' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = '__mj_UpdatedAt')) BEGIN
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
            'ce90f269-4803-4ef0-aa9e-aaac42a24ee0',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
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


/* Create Entity Relationship: MJ: Query Categories -> Skip Client: Exposed Query Categories (One To Many via QueryCategoryID) */
   IF NOT EXISTS (
      SELECT 1 FROM [${mjSchema}].[EntityRelationship] WHERE [ID] = '67f44ff7-d577-4c62-9dca-6c2cec5565fa'
   )
   BEGIN
      INSERT INTO [${mjSchema}].[EntityRelationship] ([ID], [EntityID], [RelatedEntityID], [RelatedEntityJoinField], [Type], [BundleInAPI], [DisplayInForm], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt])
                    VALUES ('67f44ff7-d577-4c62-9dca-6c2cec5565fa', '1A248F34-2837-EF11-86D4-6045BDEE16E6', '293734AB-186E-4431-BC97-626D9699E892', 'QueryCategoryID', 'One To Many', 1, 1, 3, GETUTCDATE(), GETUTCDATE())
   END;

/* Index for Foreign Keys for ExposedQueryCategory */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------
-- Index for foreign key QueryCategoryID in table ExposedQueryCategory
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IDX_AUTO_MJ_FKEY_ExposedQueryCategory_QueryCategoryID' 
    AND object_id = OBJECT_ID('[${flyway:defaultSchema}].[ExposedQueryCategory]')
)
CREATE INDEX IDX_AUTO_MJ_FKEY_ExposedQueryCategory_QueryCategoryID ON [${flyway:defaultSchema}].[ExposedQueryCategory] ([QueryCategoryID]);

/* SQL text to update entity field related entity name field map for entity field ID C0F96C9B-4E41-473F-A7A8-1AF103590C42 */
EXEC [${mjSchema}].[spUpdateEntityFieldRelatedEntityNameFieldMap] @EntityFieldID='C0F96C9B-4E41-473F-A7A8-1AF103590C42', @RelatedEntityNameFieldMap='QueryCategory';

/* Base View SQL for Skip Client: Exposed Query Categories */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: vwExposedQueryCategories
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Exposed Query Categories
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  ExposedQueryCategory
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwExposedQueryCategories]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwExposedQueryCategories];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwExposedQueryCategories]
AS
SELECT
    e.*,
    MJQueryCategory_QueryCategoryID.[Name] AS [QueryCategory]
FROM
    [${flyway:defaultSchema}].[ExposedQueryCategory] AS e
INNER JOIN
    [${mjSchema}].[QueryCategory] AS MJQueryCategory_QueryCategoryID
  ON
    [e].[QueryCategoryID] = MJQueryCategory_QueryCategoryID.[ID]
GO

/* Base View Permissions SQL for Skip Client: Exposed Query Categories */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: Permissions for vwExposedQueryCategories
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* spCreate SQL for Skip Client: Exposed Query Categories */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: spCreateExposedQueryCategory
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR ExposedQueryCategory
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateExposedQueryCategory]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateExposedQueryCategory];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateExposedQueryCategory]
    @ID uniqueidentifier = NULL,
    @QueryCategoryID uniqueidentifier,
    @IsExposed bit = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[ExposedQueryCategory]
            (
                [ID],
                [QueryCategoryID],
                [IsExposed],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @QueryCategoryID,
                ISNULL(@IsExposed, 1),
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[ExposedQueryCategory]
            (
                [QueryCategoryID],
                [IsExposed],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @QueryCategoryID,
                ISNULL(@IsExposed, 1),
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwExposedQueryCategories] WHERE [ID] = (SELECT [ID] FROM @InsertedRow)
END
GO

/* spCreate Permissions for Skip Client: Exposed Query Categories */;

/* spUpdate SQL for Skip Client: Exposed Query Categories */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: spUpdateExposedQueryCategory
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR ExposedQueryCategory
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateExposedQueryCategory]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateExposedQueryCategory];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateExposedQueryCategory]
    @ID uniqueidentifier,
    @QueryCategoryID uniqueidentifier = NULL,
    @IsExposed bit = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[ExposedQueryCategory]
    SET
        [QueryCategoryID] = ISNULL(@QueryCategoryID, [QueryCategoryID]),
        [IsExposed] = ISNULL(@IsExposed, [IsExposed]),
        [Notes] = CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, [Notes]) END
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwExposedQueryCategories] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwExposedQueryCategories]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ExposedQueryCategory table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateExposedQueryCategory]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateExposedQueryCategory];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateExposedQueryCategory
ON [${flyway:defaultSchema}].[ExposedQueryCategory]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[ExposedQueryCategory]
    SET
        __mj_UpdatedAt = GETUTCDATE()
    FROM
        [${flyway:defaultSchema}].[ExposedQueryCategory] AS _organicTable
    INNER JOIN
        INSERTED AS I ON
        _organicTable.[ID] = I.[ID];
END;
GO

/* spUpdate Permissions for Skip Client: Exposed Query Categories */;

/* spDelete SQL for Skip Client: Exposed Query Categories */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Exposed Query Categories
-- Item: spDeleteExposedQueryCategory
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR ExposedQueryCategory
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteExposedQueryCategory]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteExposedQueryCategory];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteExposedQueryCategory]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[ExposedQueryCategory]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO

/* spDelete Permissions for Skip Client: Exposed Query Categories */;

/* SQL text to insert 1 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'bd6b797b-d020-4d57-affa-073d4596b3d8' OR (EntityID = '293734AB-186E-4431-BC97-626D9699E892' AND Name = 'QueryCategory')) BEGIN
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
            'bd6b797b-d020-4d57-affa-073d4596b3d8',
            '293734AB-186E-4431-BC97-626D9699E892', -- Entity: Skip Client: Exposed Query Categories
            100013,
            'QueryCategory',
            'Query Category',
            NULL,
            'nvarchar',
            100,
            0,
            0,
            0,
            NULL,
            0,
            0,
            1,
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

