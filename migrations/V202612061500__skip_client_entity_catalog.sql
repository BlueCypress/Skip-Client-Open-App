-- ============================================================================
-- Skip Client Open App — Instance-level Entity & Field Catalog Rules (#24)
--
-- Part of Skip-Client-Open-App#63 (#24: Skip Admin Data Access page).
-- Ordered after #64 (V202612061200), #69 (V202612061300), and #68 (V202612061400).
--
--   * skip_client.SchemaCatalogRule      — schema-level include/exclude override
--   * skip_client.EntityCatalogRule      — entity-level include/exclude override (ON DELETE CASCADE)
--   * skip_client.EntityFieldCatalogRule — field-level include/exclude override (ON DELETE CASCADE)
--
-- Rows exist ONLY where an admin explicitly set an override.
-- Precedence: Entity/Field row -> Schema row -> skip.config.cjs entitiesToSend
--             -> MJ ScopeDefault -> default (included).
--
-- Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base views,
-- spCreate/spUpdate/spDelete, and EntityPermission grants are appended via
-- `mj codegen` (see MJ/migrations/CLAUDE.md).
-- ============================================================================

CREATE TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [SchemaName] NVARCHAR(128) NOT NULL,
    [IsIncluded] BIT NOT NULL,
    [Notes] NVARCHAR(500) NULL,
    CONSTRAINT [PK_skip_client_SchemaCatalogRule] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_skip_client_SchemaCatalogRule_SchemaName] UNIQUE ([SchemaName])
);
GO

CREATE TABLE [${flyway:defaultSchema}].[EntityCatalogRule] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [EntityID] UNIQUEIDENTIFIER NOT NULL,
    [IsIncluded] BIT NOT NULL,
    [Notes] NVARCHAR(500) NULL,
    CONSTRAINT [PK_skip_client_EntityCatalogRule] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_skip_client_EntityCatalogRule_EntityID] UNIQUE ([EntityID]),
    CONSTRAINT [FK_skip_client_EntityCatalogRule_Entity] FOREIGN KEY ([EntityID])
        REFERENCES [${mjSchema}].[Entity]([ID]) ON DELETE CASCADE
);
GO

CREATE TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] (
    [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
    [EntityFieldID] UNIQUEIDENTIFIER NOT NULL,
    [IsIncluded] BIT NOT NULL,
    [Notes] NVARCHAR(500) NULL,
    CONSTRAINT [PK_skip_client_EntityFieldCatalogRule] PRIMARY KEY CLUSTERED ([ID]),
    CONSTRAINT [UQ_skip_client_EntityFieldCatalogRule_EntityFieldID] UNIQUE ([EntityFieldID]),
    CONSTRAINT [FK_skip_client_EntityFieldCatalogRule_EntityField] FOREIGN KEY ([EntityFieldID])
        REFERENCES [${mjSchema}].[EntityField]([ID]) ON DELETE CASCADE
);
GO

-- ============================================================================
-- MemberJunction CodeGen Output (Entity, EntityField, Base Views, CRUD Sprocs,
-- EntityPermission grants for Skip Administrator + Skip Service)
-- ============================================================================
/* SQL generated to create new entity Skip Client: Schema Catalog Rules */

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
         'a66ff71c-4899-43cd-b80e-3f4366a0f31a',
         'Skip Client: Schema Catalog Rules',
         'Schema Catalog Rules',
         NULL,
         NULL,
         'SchemaCatalogRule',
         'vwSchemaCatalogRules',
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

/* SQL generated to add new entity Skip Client: Schema Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO [${mjSchema}].[ApplicationEntity]
                                       ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                       ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', 'a66ff71c-4899-43cd-b80e-3f4366a0f31a', (SELECT COALESCE(MAX([Sequence]),0)+1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'), GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Schema Catalog Rules for role Skip Administrator */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('a66ff71c-4899-43cd-b80e-3f4366a0f31a', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Schema Catalog Rules for role Skip Service */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('a66ff71c-4899-43cd-b80e-3f4366a0f31a', '9933BBB6-4139-4256-8087-64F4B9E4351F', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE());

/* SQL generated to create new entity Skip Client: Entity Catalog Rules */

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
         '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a',
         'Skip Client: Entity Catalog Rules',
         'Entity Catalog Rules',
         NULL,
         NULL,
         'EntityCatalogRule',
         'vwEntityCatalogRules',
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

/* SQL generated to add new entity Skip Client: Entity Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO [${mjSchema}].[ApplicationEntity]
                                       ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                       ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a', (SELECT COALESCE(MAX([Sequence]),0)+1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'), GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Entity Catalog Rules for role Skip Administrator */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Entity Catalog Rules for role Skip Service */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a', '9933BBB6-4139-4256-8087-64F4B9E4351F', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE());

/* SQL generated to create new entity Skip Client: Entity Field Catalog Rules */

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
         '8dd8b9a5-a434-465b-8ed9-632129eb3a99',
         'Skip Client: Entity Field Catalog Rules',
         'Entity Field Catalog Rules',
         NULL,
         NULL,
         'EntityFieldCatalogRule',
         'vwEntityFieldCatalogRules',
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

/* SQL generated to add new entity Skip Client: Entity Field Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO [${mjSchema}].[ApplicationEntity]
                                       ([ApplicationID], [EntityID], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                       ('B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20', '8dd8b9a5-a434-465b-8ed9-632129eb3a99', (SELECT COALESCE(MAX([Sequence]),0)+1 FROM [${mjSchema}].[ApplicationEntity] WHERE [ApplicationID] = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'), GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Entity Field Catalog Rules for role Skip Administrator */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('8dd8b9a5-a434-465b-8ed9-632129eb3a99', 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', 1, 1, 1, 1, GETUTCDATE(), GETUTCDATE());

/* SQL generated to add new permission for entity Skip Client: Entity Field Catalog Rules for role Skip Service */
INSERT INTO [${mjSchema}].[EntityPermission]
                                                   ([EntityID], [RoleID], [CanRead], [CanCreate], [CanUpdate], [CanDelete], [__mj_CreatedAt], [__mj_UpdatedAt]) VALUES
                                                   ('8dd8b9a5-a434-465b-8ed9-632129eb3a99', '9933BBB6-4139-4256-8087-64F4B9E4351F', 1, 0, 0, 0, GETUTCDATE(), GETUTCDATE());

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
UPDATE [${flyway:defaultSchema}].[EntityCatalogRule] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ADD CONSTRAINT [DF_skip_client_EntityCatalogRule___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
UPDATE [${flyway:defaultSchema}].[EntityCatalogRule] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityCatalogRule] ADD CONSTRAINT [DF_skip_client_EntityCatalogRule___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
UPDATE [${flyway:defaultSchema}].[SchemaCatalogRule] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ADD CONSTRAINT [DF_skip_client_SchemaCatalogRule___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
UPDATE [${flyway:defaultSchema}].[SchemaCatalogRule] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[SchemaCatalogRule] ADD CONSTRAINT [DF_skip_client_SchemaCatalogRule___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ADD [__mj_CreatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
UPDATE [${flyway:defaultSchema}].[EntityFieldCatalogRule] SET [__mj_CreatedAt] = GETUTCDATE() WHERE [__mj_CreatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ALTER COLUMN [__mj_CreatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ADD CONSTRAINT [DF_skip_client_EntityFieldCatalogRule___mj_CreatedAt] DEFAULT GETUTCDATE() FOR [__mj_CreatedAt];
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ADD [__mj_UpdatedAt] DATETIMEOFFSET NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
UPDATE [${flyway:defaultSchema}].[EntityFieldCatalogRule] SET [__mj_UpdatedAt] = GETUTCDATE() WHERE [__mj_UpdatedAt] IS NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ALTER COLUMN [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL;
GO

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
ALTER TABLE [${flyway:defaultSchema}].[EntityFieldCatalogRule] ADD CONSTRAINT [DF_skip_client_EntityFieldCatalogRule___mj_UpdatedAt] DEFAULT GETUTCDATE() FOR [__mj_UpdatedAt];
GO

/* SQL text to insert 18 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'f061b82f-afa2-495e-85b3-01f0d8f68ca7' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = 'ID')) BEGIN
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
            'f061b82f-afa2-495e-85b3-01f0d8f68ca7',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '4b589839-b680-4e31-940a-45908594e3d9' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = 'EntityID')) BEGIN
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
            '4b589839-b680-4e31-940a-45908594e3d9',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
            100002,
            'EntityID',
            'Entity ID',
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
            'E0238F34-2837-EF11-86D4-6045BDEE16E6',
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'b6b4a5eb-fe33-4ee3-9348-dda94ab04e74' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = 'IsIncluded')) BEGIN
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
            'b6b4a5eb-fe33-4ee3-9348-dda94ab04e74',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
            100003,
            'IsIncluded',
            'Is Included',
            NULL,
            'bit',
            1,
            1,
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
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '892c73fc-d8cc-404b-9a33-79d8d0fbfb73' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = 'Notes')) BEGIN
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
            '892c73fc-d8cc-404b-9a33-79d8d0fbfb73',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'b3837712-fd67-422a-aba3-d2a9f47c5063' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = '__mj_CreatedAt')) BEGIN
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
            'b3837712-fd67-422a-aba3-d2a9f47c5063',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '29bd9ca8-c2b0-45d6-a183-dca24c5a45bd' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = '__mj_UpdatedAt')) BEGIN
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
            '29bd9ca8-c2b0-45d6-a183-dca24c5a45bd',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'd545f2f3-61d5-41d4-baa4-a5c2da008480' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = 'ID')) BEGIN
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
            'd545f2f3-61d5-41d4-baa4-a5c2da008480',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'b79db09f-ae96-4d25-b220-fcc6f04eae13' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = 'SchemaName')) BEGIN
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
            'b79db09f-ae96-4d25-b220-fcc6f04eae13',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
            100002,
            'SchemaName',
            'Schema Name',
            NULL,
            'nvarchar',
            256,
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '2dbd7d54-22d0-4bbd-bd41-75e24e53412a' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = 'IsIncluded')) BEGIN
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
            '2dbd7d54-22d0-4bbd-bd41-75e24e53412a',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
            100003,
            'IsIncluded',
            'Is Included',
            NULL,
            'bit',
            1,
            1,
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
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '28cdd3de-8ac9-4aa3-a292-0df2c3cc2d29' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = 'Notes')) BEGIN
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
            '28cdd3de-8ac9-4aa3-a292-0df2c3cc2d29',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '678312ac-28b5-4b67-af96-2bc0eda0afdb' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = '__mj_CreatedAt')) BEGIN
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
            '678312ac-28b5-4b67-af96-2bc0eda0afdb',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'c39c172d-2d2b-4dac-8e74-83c0e8c4be4f' OR (EntityID = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND Name = '__mj_UpdatedAt')) BEGIN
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
            'c39c172d-2d2b-4dac-8e74-83c0e8c4be4f',
            'A66FF71C-4899-43CD-B80E-3F4366A0F31A', -- Entity: Skip Client: Schema Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'a02c247d-a18a-4b4e-ba89-4de0ac1feb95' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = 'ID')) BEGIN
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
            'a02c247d-a18a-4b4e-ba89-4de0ac1feb95',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'ec71514e-dcd4-4e74-a1fe-f198ed3ca8de' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = 'EntityFieldID')) BEGIN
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
            'ec71514e-dcd4-4e74-a1fe-f198ed3ca8de',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
            100002,
            'EntityFieldID',
            'Entity Field ID',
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
            'DF238F34-2837-EF11-86D4-6045BDEE16E6',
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '26dc4646-a8e9-45ae-a3f1-960b48ce97ff' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = 'IsIncluded')) BEGIN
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
            '26dc4646-a8e9-45ae-a3f1-960b48ce97ff',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
            100003,
            'IsIncluded',
            'Is Included',
            NULL,
            'bit',
            1,
            1,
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
            0,
            'Search',
            GETUTCDATE(),
            GETUTCDATE()
         )
      END;

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '3d3e4a30-ff67-4ee1-b03f-fafa8d526c97' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = 'Notes')) BEGIN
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
            '3d3e4a30-ff67-4ee1-b03f-fafa8d526c97',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '421721f3-4638-4d9e-93d5-741c57bfd11a' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = '__mj_CreatedAt')) BEGIN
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
            '421721f3-4638-4d9e-93d5-741c57bfd11a',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '74099772-5002-4ff2-90a3-0ff7fcf7d8e3' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = '__mj_UpdatedAt')) BEGIN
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
            '74099772-5002-4ff2-90a3-0ff7fcf7d8e3',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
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


/* Create Entity Relationship: MJ: Entity Fields -> Skip Client: Entity Field Catalog Rules (One To Many via EntityFieldID) */
   IF NOT EXISTS (
      SELECT 1 FROM [${mjSchema}].[EntityRelationship] WHERE [ID] = 'cb9098b7-b745-462a-b376-75534f5f8b63'
   )
   BEGIN
      INSERT INTO [${mjSchema}].[EntityRelationship] ([ID], [EntityID], [RelatedEntityID], [RelatedEntityJoinField], [Type], [BundleInAPI], [DisplayInForm], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt])
                    VALUES ('cb9098b7-b745-462a-b376-75534f5f8b63', 'DF238F34-2837-EF11-86D4-6045BDEE16E6', '8DD8B9A5-A434-465B-8ED9-632129EB3A99', 'EntityFieldID', 'One To Many', 1, 1, 3, GETUTCDATE(), GETUTCDATE())
   END;
                    
/* Create Entity Relationship: MJ: Entities -> Skip Client: Entity Catalog Rules (One To Many via EntityID) */
   IF NOT EXISTS (
      SELECT 1 FROM [${mjSchema}].[EntityRelationship] WHERE [ID] = 'ceeeae0e-79ea-4c71-bbcf-c0cc44b741e0'
   )
   BEGIN
      INSERT INTO [${mjSchema}].[EntityRelationship] ([ID], [EntityID], [RelatedEntityID], [RelatedEntityJoinField], [Type], [BundleInAPI], [DisplayInForm], [Sequence], [__mj_CreatedAt], [__mj_UpdatedAt])
                    VALUES ('ceeeae0e-79ea-4c71-bbcf-c0cc44b741e0', 'E0238F34-2837-EF11-86D4-6045BDEE16E6', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', 'EntityID', 'One To Many', 1, 1, 79, GETUTCDATE(), GETUTCDATE())
   END;

/* Index for Foreign Keys for EntityCatalogRule */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------
-- Index for foreign key EntityID in table EntityCatalogRule
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IDX_AUTO_MJ_FKEY_EntityCatalogRule_EntityID' 
    AND object_id = OBJECT_ID('[${flyway:defaultSchema}].[EntityCatalogRule]')
)
CREATE INDEX IDX_AUTO_MJ_FKEY_EntityCatalogRule_EntityID ON [${flyway:defaultSchema}].[EntityCatalogRule] ([EntityID]);

/* SQL text to update entity field related entity name field map for entity field ID 4B589839-B680-4E31-940A-45908594E3D9 */
EXEC [${mjSchema}].[spUpdateEntityFieldRelatedEntityNameFieldMap] @EntityFieldID='4B589839-B680-4E31-940A-45908594E3D9', @RelatedEntityNameFieldMap='Entity';

/* Index for Foreign Keys for EntityFieldCatalogRule */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------
-- Index for foreign key EntityFieldID in table EntityFieldCatalogRule
IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE name = 'IDX_AUTO_MJ_FKEY_EntityFieldCatalogRule_EntityFieldID' 
    AND object_id = OBJECT_ID('[${flyway:defaultSchema}].[EntityFieldCatalogRule]')
)
CREATE INDEX IDX_AUTO_MJ_FKEY_EntityFieldCatalogRule_EntityFieldID ON [${flyway:defaultSchema}].[EntityFieldCatalogRule] ([EntityFieldID]);

/* SQL text to update entity field related entity name field map for entity field ID EC71514E-DCD4-4E74-A1FE-F198ED3CA8DE */
EXEC [${mjSchema}].[spUpdateEntityFieldRelatedEntityNameFieldMap] @EntityFieldID='EC71514E-DCD4-4E74-A1FE-F198ED3CA8DE', @RelatedEntityNameFieldMap='EntityField';

/* Index for Foreign Keys for SchemaCatalogRule */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: Index for Foreign Keys
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* Base View SQL for Skip Client: Schema Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: vwSchemaCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Schema Catalog Rules
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  SchemaCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwSchemaCatalogRules]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwSchemaCatalogRules];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwSchemaCatalogRules]
AS
SELECT
    s.*
FROM
    [${flyway:defaultSchema}].[SchemaCatalogRule] AS s
GO

/* Base View Permissions SQL for Skip Client: Schema Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: Permissions for vwSchemaCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* spCreate SQL for Skip Client: Schema Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: spCreateSchemaCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR SchemaCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateSchemaCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateSchemaCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateSchemaCatalogRule]
    @ID uniqueidentifier = NULL,
    @SchemaName nvarchar(128),
    @IsIncluded bit,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[SchemaCatalogRule]
            (
                [ID],
                [SchemaName],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @SchemaName,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[SchemaCatalogRule]
            (
                [SchemaName],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @SchemaName,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwSchemaCatalogRules] WHERE [ID] = (SELECT [ID] FROM @InsertedRow)
END
GO

/* spCreate Permissions for Skip Client: Schema Catalog Rules */;

/* spUpdate SQL for Skip Client: Schema Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: spUpdateSchemaCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR SchemaCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateSchemaCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateSchemaCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateSchemaCatalogRule]
    @ID uniqueidentifier,
    @SchemaName nvarchar(128) = NULL,
    @IsIncluded bit = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[SchemaCatalogRule]
    SET
        [SchemaName] = ISNULL(@SchemaName, [SchemaName]),
        [IsIncluded] = ISNULL(@IsIncluded, [IsIncluded]),
        [Notes] = CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, [Notes]) END
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwSchemaCatalogRules] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwSchemaCatalogRules]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the SchemaCatalogRule table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateSchemaCatalogRule]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateSchemaCatalogRule];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateSchemaCatalogRule
ON [${flyway:defaultSchema}].[SchemaCatalogRule]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[SchemaCatalogRule]
    SET
        __mj_UpdatedAt = GETUTCDATE()
    FROM
        [${flyway:defaultSchema}].[SchemaCatalogRule] AS _organicTable
    INNER JOIN
        INSERTED AS I ON
        _organicTable.[ID] = I.[ID];
END;
GO

/* spUpdate Permissions for Skip Client: Schema Catalog Rules */;

/* spDelete SQL for Skip Client: Schema Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Schema Catalog Rules
-- Item: spDeleteSchemaCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR SchemaCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteSchemaCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteSchemaCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteSchemaCatalogRule]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[SchemaCatalogRule]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO

/* spDelete Permissions for Skip Client: Schema Catalog Rules */;

/* Base View SQL for Skip Client: Entity Field Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: vwEntityFieldCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Entity Field Catalog Rules
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  EntityFieldCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwEntityFieldCatalogRules]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwEntityFieldCatalogRules];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwEntityFieldCatalogRules]
AS
SELECT
    e.*,
    MJEntityField_EntityFieldID.[Name] AS [EntityField]
FROM
    [${flyway:defaultSchema}].[EntityFieldCatalogRule] AS e
INNER JOIN
    [${mjSchema}].[EntityField] AS MJEntityField_EntityFieldID
  ON
    [e].[EntityFieldID] = MJEntityField_EntityFieldID.[ID]
GO

/* Base View Permissions SQL for Skip Client: Entity Field Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: Permissions for vwEntityFieldCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* spCreate SQL for Skip Client: Entity Field Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: spCreateEntityFieldCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR EntityFieldCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateEntityFieldCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateEntityFieldCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateEntityFieldCatalogRule]
    @ID uniqueidentifier = NULL,
    @EntityFieldID uniqueidentifier,
    @IsIncluded bit,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[EntityFieldCatalogRule]
            (
                [ID],
                [EntityFieldID],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @EntityFieldID,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[EntityFieldCatalogRule]
            (
                [EntityFieldID],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @EntityFieldID,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwEntityFieldCatalogRules] WHERE [ID] = (SELECT [ID] FROM @InsertedRow)
END
GO

/* spCreate Permissions for Skip Client: Entity Field Catalog Rules */;

/* spUpdate SQL for Skip Client: Entity Field Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: spUpdateEntityFieldCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR EntityFieldCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateEntityFieldCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateEntityFieldCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateEntityFieldCatalogRule]
    @ID uniqueidentifier,
    @EntityFieldID uniqueidentifier = NULL,
    @IsIncluded bit = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[EntityFieldCatalogRule]
    SET
        [EntityFieldID] = ISNULL(@EntityFieldID, [EntityFieldID]),
        [IsIncluded] = ISNULL(@IsIncluded, [IsIncluded]),
        [Notes] = CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, [Notes]) END
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwEntityFieldCatalogRules] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwEntityFieldCatalogRules]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the EntityFieldCatalogRule table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateEntityFieldCatalogRule]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateEntityFieldCatalogRule];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateEntityFieldCatalogRule
ON [${flyway:defaultSchema}].[EntityFieldCatalogRule]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[EntityFieldCatalogRule]
    SET
        __mj_UpdatedAt = GETUTCDATE()
    FROM
        [${flyway:defaultSchema}].[EntityFieldCatalogRule] AS _organicTable
    INNER JOIN
        INSERTED AS I ON
        _organicTable.[ID] = I.[ID];
END;
GO

/* spUpdate Permissions for Skip Client: Entity Field Catalog Rules */;

/* spDelete SQL for Skip Client: Entity Field Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Field Catalog Rules
-- Item: spDeleteEntityFieldCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR EntityFieldCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteEntityFieldCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteEntityFieldCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteEntityFieldCatalogRule]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[EntityFieldCatalogRule]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO

/* spDelete Permissions for Skip Client: Entity Field Catalog Rules */;

/* Base View SQL for Skip Client: Entity Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: vwEntityCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Entity Catalog Rules
-----               SCHEMA:      ${flyway:defaultSchema}
-----               BASE TABLE:  EntityCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[vwEntityCatalogRules]', 'V') IS NOT NULL
    DROP VIEW [${flyway:defaultSchema}].[vwEntityCatalogRules];
GO

CREATE VIEW [${flyway:defaultSchema}].[vwEntityCatalogRules]
AS
SELECT
    e.*,
    MJEntity_EntityID.[Name] AS [Entity]
FROM
    [${flyway:defaultSchema}].[EntityCatalogRule] AS e
INNER JOIN
    [${mjSchema}].[Entity] AS MJEntity_EntityID
  ON
    [e].[EntityID] = MJEntity_EntityID.[ID]
GO

/* Base View Permissions SQL for Skip Client: Entity Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: Permissions for vwEntityCatalogRules
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------;

/* spCreate SQL for Skip Client: Entity Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: spCreateEntityCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- CREATE PROCEDURE FOR EntityCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spCreateEntityCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spCreateEntityCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spCreateEntityCatalogRule]
    @ID uniqueidentifier = NULL,
    @EntityID uniqueidentifier,
    @IsIncluded bit,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @InsertedRow TABLE ([ID] UNIQUEIDENTIFIER)

    IF @ID IS NOT NULL
    BEGIN
        -- User provided a value, use it
        INSERT INTO [${flyway:defaultSchema}].[EntityCatalogRule]
            (
                [ID],
                [EntityID],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @ID,
                @EntityID,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    ELSE
    BEGIN
        -- No value provided, let database use its default (e.g., NEWSEQUENTIALID())
        INSERT INTO [${flyway:defaultSchema}].[EntityCatalogRule]
            (
                [EntityID],
                [IsIncluded],
                [Notes]
            )
        OUTPUT INSERTED.[ID] INTO @InsertedRow
        VALUES
            (
                @EntityID,
                @IsIncluded,
                CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, NULL) END
            )
    END
    -- return the new record from the base view, which might have some calculated fields
    SELECT * FROM [${flyway:defaultSchema}].[vwEntityCatalogRules] WHERE [ID] = (SELECT [ID] FROM @InsertedRow)
END
GO

/* spCreate Permissions for Skip Client: Entity Catalog Rules */;

/* spUpdate SQL for Skip Client: Entity Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: spUpdateEntityCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- UPDATE PROCEDURE FOR EntityCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spUpdateEntityCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spUpdateEntityCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spUpdateEntityCatalogRule]
    @ID uniqueidentifier,
    @EntityID uniqueidentifier = NULL,
    @IsIncluded bit = NULL,
    @Notes_Clear bit = 0,
    @Notes nvarchar(500) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[EntityCatalogRule]
    SET
        [EntityID] = ISNULL(@EntityID, [EntityID]),
        [IsIncluded] = ISNULL(@IsIncluded, [IsIncluded]),
        [Notes] = CASE WHEN @Notes_Clear = 1 THEN NULL ELSE ISNULL(@Notes, [Notes]) END
    WHERE
        [ID] = @ID

    -- Check if the update was successful
    IF @@ROWCOUNT = 0
        -- Nothing was updated, return no rows, but column structure from base view intact, semantically correct this way.
        SELECT TOP 0 * FROM [${flyway:defaultSchema}].[vwEntityCatalogRules] WHERE 1=0
    ELSE
        -- Return the updated record so the caller can see the updated values and any calculated fields
        SELECT
                                        *
                                    FROM
                                        [${flyway:defaultSchema}].[vwEntityCatalogRules]
                                    WHERE
                                        [ID] = @ID
                                    
END
GO

GO

------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the EntityCatalogRule table
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[trgUpdateEntityCatalogRule]', 'TR') IS NOT NULL
    DROP TRIGGER [${flyway:defaultSchema}].[trgUpdateEntityCatalogRule];
GO
CREATE TRIGGER [${flyway:defaultSchema}].trgUpdateEntityCatalogRule
ON [${flyway:defaultSchema}].[EntityCatalogRule]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE
        [${flyway:defaultSchema}].[EntityCatalogRule]
    SET
        __mj_UpdatedAt = GETUTCDATE()
    FROM
        [${flyway:defaultSchema}].[EntityCatalogRule] AS _organicTable
    INNER JOIN
        INSERTED AS I ON
        _organicTable.[ID] = I.[ID];
END;
GO

/* spUpdate Permissions for Skip Client: Entity Catalog Rules */;

/* spDelete SQL for Skip Client: Entity Catalog Rules */
-----------------------------------------------------------------
-- SQL Code Generation
-- Entity: Skip Client: Entity Catalog Rules
-- Item: spDeleteEntityCatalogRule
--
-- This was generated by the MemberJunction CodeGen tool.
-- This file should NOT be edited by hand.
-----------------------------------------------------------------

------------------------------------------------------------
----- DELETE PROCEDURE FOR EntityCatalogRule
------------------------------------------------------------
IF OBJECT_ID('[${flyway:defaultSchema}].[spDeleteEntityCatalogRule]', 'P') IS NOT NULL
    DROP PROCEDURE [${flyway:defaultSchema}].[spDeleteEntityCatalogRule];
GO

CREATE PROCEDURE [${flyway:defaultSchema}].[spDeleteEntityCatalogRule]
    @ID uniqueidentifier
AS
BEGIN
    SET NOCOUNT ON;

    DELETE FROM
        [${flyway:defaultSchema}].[EntityCatalogRule]
    WHERE
        [ID] = @ID


    -- Check if the delete was successful
    IF @@ROWCOUNT = 0
        SELECT NULL AS [ID] -- Return NULL for all primary key fields to indicate no record was deleted
    ELSE
        SELECT @ID AS [ID] -- Return the primary key values to indicate we successfully deleted the record
END
GO

/* spDelete Permissions for Skip Client: Entity Catalog Rules */;

/* SQL text to insert 2 new entity field(s) */

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = 'c75771cb-aed6-458f-9138-adc90ef7b521' OR (EntityID = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND Name = 'Entity')) BEGIN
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
            'c75771cb-aed6-458f-9138-adc90ef7b521',
            '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', -- Entity: Skip Client: Entity Catalog Rules
            100013,
            'Entity',
            'Entity',
            NULL,
            'nvarchar',
            510,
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

      IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[EntityField] WHERE ID = '966bfa3b-c4f3-4a99-90da-1462eda1a8d8' OR (EntityID = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND Name = 'EntityField')) BEGIN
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
            '966bfa3b-c4f3-4a99-90da-1462eda1a8d8',
            '8DD8B9A5-A434-465B-8ED9-632129EB3A99', -- Entity: Skip Client: Entity Field Catalog Rules
            100013,
            'EntityField',
            'Entity Field',
            NULL,
            'nvarchar',
            510,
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

