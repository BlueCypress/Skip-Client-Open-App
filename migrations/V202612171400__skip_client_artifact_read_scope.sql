-- ============================================================================
-- Skip Client Open App — `agent:artifact_read` API scope
--
-- Seeds the API scope that guards `GetSkipArtifactContent`, the Skip-owned
-- GraphQL resolver used to fetch conversation attachments larger than the
-- inline wire cap (5 MB) on demand.
--
-- DML-only migration (no DDL):
--   1. Scope catalog entry in __mj.APIScope (child of core `agent` scope).
--   2. MJAPI application ceiling grant in __mj.APIApplicationScope.
--
-- Idempotent: guarded by stable GUIDs. The per-key grant is reconciled onto
-- the Skip callback API key at runtime by skip-callback-key-provisioner.
-- ============================================================================

SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

DECLARE @AgentScopeID UNIQUEIDENTIFIER =
    (SELECT [ID] FROM [${mjSchema}].[APIScope] WHERE [FullPath] = 'agent');

IF @AgentScopeID IS NULL
BEGIN
    ROLLBACK TRANSACTION;
    THROW 50000, 'Skip Client: the MJ core API scope ''agent'' was not found. Deploy the MJ API scope catalog before installing this app.', 1;
END

IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[APIScope] WHERE [ID] = 'C9880CDF-A9D6-486F-AF59-CCB433450E5F')
BEGIN
    INSERT INTO [${mjSchema}].[APIScope]
        ([ID], [Name], [ParentID], [FullPath], [Category], [Description], [ResourceType], [IsActive])
    VALUES (
        'C9880CDF-A9D6-486F-AF59-CCB433450E5F',
        'artifact_read',
        @AgentScopeID,
        'agent:artifact_read',
        'Agents',
        'Fetch conversation attachment content by ArtifactVersionID via the Skip Client Open App''s GetSkipArtifactContent resolver for files larger than the inline wire cap.',
        'Artifact',
        1
    );
END

DECLARE @MJAPIAppID UNIQUEIDENTIFIER =
    (SELECT [ID] FROM [${mjSchema}].[APIApplication] WHERE [Name] = 'MJAPI');

IF @MJAPIAppID IS NULL
BEGIN
    PRINT 'Skip Client: API application ''MJAPI'' not found — skipping the agent:artifact_read ceiling grant.';
END
ELSE IF NOT EXISTS (SELECT 1 FROM [${mjSchema}].[APIApplicationScope] WHERE [ID] = '1867ADCF-8BF4-424A-9DAB-A69E84D44F0E')
BEGIN
    INSERT INTO [${mjSchema}].[APIApplicationScope]
        ([ID], [ApplicationID], [ScopeID], [ResourcePattern], [PatternType], [IsDeny], [Priority])
    VALUES (
        '1867ADCF-8BF4-424A-9DAB-A69E84D44F0E',
        @MJAPIAppID,
        'C9880CDF-A9D6-486F-AF59-CCB433450E5F',
        '*',
        'Include',
        0,
        0
    );
END

COMMIT TRANSACTION;
