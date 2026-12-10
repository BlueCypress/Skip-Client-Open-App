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
