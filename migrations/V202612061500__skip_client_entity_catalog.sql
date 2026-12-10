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
