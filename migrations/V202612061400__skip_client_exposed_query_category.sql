-- ============================================================================
-- Skip Client Open App — Exposed Query Categories table
--
-- Part of Skip-Client-Open-App#63 (#68: manage the query catalog Skip uses).
-- Ordered after #64 (V202612061200) and #69 (V202612061300).
--
--   * skip_client.ExposedQueryCategory — stores only the QueryCategory IDs that
--     an admin has explicitly exposed to Skip. Keyed by QueryCategoryID so a
--     renamed category stays exposed; exposing a category also exposes all of
--     its descendant categories.
--   * Precedence at runtime: rows in this table > exposedQueryCategories in
--     skip.config.cjs > built-in defaults (Golden-Queries, MJ/Lists, MJ/Tags).
--
-- Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base view,
-- spCreate/spUpdate/spDelete, and EntityPermission grants are appended via
-- `mj codegen` (see MJ/migrations/CLAUDE.md).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'[${flyway:defaultSchema}].[ExposedQueryCategory]', N'U') IS NULL
BEGIN
    CREATE TABLE [${flyway:defaultSchema}].[ExposedQueryCategory] (
        [ID] UNIQUEIDENTIFIER NOT NULL DEFAULT NEWSEQUENTIALID(),
        [QueryCategoryID] UNIQUEIDENTIFIER NOT NULL,
        [Notes] NVARCHAR(500) NULL,
        CONSTRAINT [PK_skip_client_ExposedQueryCategory] PRIMARY KEY CLUSTERED ([ID]),
        CONSTRAINT [UQ_skip_client_ExposedQueryCategory_QueryCategoryID] UNIQUE ([QueryCategoryID]),
        CONSTRAINT [FK_skip_client_ExposedQueryCategory_QueryCategory] FOREIGN KEY ([QueryCategoryID])
            REFERENCES [${mjSchema}].[QueryCategory]([ID]) ON DELETE CASCADE
    );
END

COMMIT TRANSACTION;
