-- ============================================================================
-- Skip Client Open App — Skip Administrator role & org-wide settings table
--
-- Part of Skip-Client-Open-App#63 (#64 role seed, #69 typed skip_client settings).
--
--   * Skip Administrator role — supplementary role (never auto-assigned at install;
--     first admin is assigned manually in MJ user management).
--   * skip_client.Setting     — typed key/value store for org-wide Skip Admin
--     policy settings (dataSharingLevel, includeCanon, includeAgentNotes).
--
-- Placeholders (substituted by the Open App migration runner):
--   ${mjSchema}             -> MJ core schema (default '__mj')
--   ${flyway:defaultSchema} -> this app's schema ('skip_client')
-- ============================================================================

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- ── Skip Administrator role (supplementary; not granted automatically) ──────
IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[Role] WHERE [ID] = 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10')
BEGIN
    INSERT INTO [${mjSchema}].[Role] ([ID], [Name], [Description])
    VALUES (
        'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
        'Skip Administrator',
        'Supplementary role for administering Skip client settings, query catalog exposure, and Skip Admin configuration. Grants CRUD on skip_client configuration tables only.'
    );
END

-- ── skip_client.Setting table ───────────────────────────────────────────────
IF OBJECT_ID(N'[${flyway:defaultSchema}].[Setting]', N'U') IS NULL
BEGIN
    CREATE TABLE [${flyway:defaultSchema}].[Setting] (
        [ID] UNIQUEIDENTIFIER NOT NULL CONSTRAINT [DF_skip_client_Setting_ID] DEFAULT NEWSEQUENTIALID(),
        [Key] NVARCHAR(100) NOT NULL,
        [Value] NVARCHAR(MAX) NULL,
        [Description] NVARCHAR(500) NULL,
        [__mj_CreatedAt] DATETIMEOFFSET NOT NULL CONSTRAINT [DF_skip_client_Setting_CreatedAt] DEFAULT GETUTCDATE(),
        [__mj_UpdatedAt] DATETIMEOFFSET NOT NULL CONSTRAINT [DF_skip_client_Setting_UpdatedAt] DEFAULT GETUTCDATE(),
        CONSTRAINT [PK_skip_client_Setting] PRIMARY KEY CLUSTERED ([ID]),
        CONSTRAINT [UQ_skip_client_Setting_Key] UNIQUE ([Key])
    );
END

COMMIT TRANSACTION;
