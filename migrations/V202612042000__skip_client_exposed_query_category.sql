-- ============================================================================
-- Skip Client Open App — Exposed Query Categories table
--
-- Part of Skip-Client-Open-App#63 (#68: manage the query catalog Skip uses).
--
--   * skip_client.ExposedQueryCategory — stores only the QueryCategory IDs that
--     an admin has explicitly exposed to Skip. Keyed by QueryCategoryID so a
--     renamed category stays exposed; exposing a category also exposes all of
--     its descendant categories.
--   * Precedence at runtime: rows in this table > exposedQueryCategories in
--     skip.config.cjs > built-in defaults (Golden-Queries, MJ/Lists, MJ/Tags).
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
        [ID] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [DF_skip_client_ExposedQueryCategory_ID] DEFAULT NEWSEQUENTIALID(),
        [QueryCategoryID] UNIQUEIDENTIFIER NOT NULL,
        [Notes] NVARCHAR(500) NULL,
        [__mj_CreatedAt] DATETIMEOFFSET NOT NULL CONSTRAINT [DF_skip_client_ExposedQueryCategory_CreatedAt] DEFAULT GETUTCDATE(),
        [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL CONSTRAINT [DF_skip_client_ExposedQueryCategory_UpdatedAt] DEFAULT GETUTCDATE(),
        CONSTRAINT [PK_skip_client_ExposedQueryCategory] PRIMARY KEY CLUSTERED ([ID]),
        CONSTRAINT [UQ_skip_client_ExposedQueryCategory_QueryCategoryID] UNIQUE ([QueryCategoryID]),
        CONSTRAINT [FK_skip_client_ExposedQueryCategory_QueryCategory] FOREIGN KEY ([QueryCategoryID])
            REFERENCES [${mjSchema}].[QueryCategory]([ID]) ON DELETE CASCADE
    );
END

COMMIT TRANSACTION;
