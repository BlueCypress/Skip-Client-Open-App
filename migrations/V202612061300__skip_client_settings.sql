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

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'[${flyway:defaultSchema}].[Setting]', N'U') IS NULL
BEGIN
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
END

COMMIT TRANSACTION;
