-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612171400__skip_client_artifact_read_scope.sql
-- Hand-ported counterpart of the SQL Server migration of the same name.
--
-- Skip Client Open App — `agent:artifact_read` API scope
--
-- DML-only migration (no DDL): seeds "${mjSchema}"."APIScope" and "${mjSchema}"."APIApplicationScope"
-- for `GetSkipArtifactContent`.
-- ============================================================================

SET search_path TO "${mjSchema}", public;
SET standard_conforming_strings = on;

BEGIN;

DO $$
DECLARE
  v_AgentScopeID UUID := (SELECT "ID" FROM "${mjSchema}"."APIScope" WHERE "FullPath" = 'agent');
BEGIN
  IF v_AgentScopeID IS NULL THEN
    RAISE EXCEPTION 'Skip Client: the MJ core API scope ''agent'' was not found. Deploy the MJ API scope catalog before installing this app.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."APIScope" WHERE "ID" = 'C9880CDF-A9D6-486F-AF59-CCB433450E5F') THEN
    INSERT INTO "${mjSchema}"."APIScope"
        ("ID", "Name", "ParentID", "FullPath", "Category", "Description", "ResourceType", "IsActive")
    VALUES (
        'C9880CDF-A9D6-486F-AF59-CCB433450E5F',
        'artifact_read',
        v_AgentScopeID,
        'agent:artifact_read',
        'Agents',
        'Fetch conversation attachment content by ArtifactVersionID via the Skip Client Open App''s GetSkipArtifactContent resolver for files larger than the inline wire cap.',
        'Artifact',
        TRUE
    );
  END IF;
END $$;

DO $$
DECLARE
  v_MJAPIAppID UUID := (SELECT "ID" FROM "${mjSchema}"."APIApplication" WHERE "Name" = 'MJAPI');
BEGIN
  IF v_MJAPIAppID IS NULL THEN
    RAISE NOTICE 'Skip Client: API application ''MJAPI'' not found — skipping the agent:artifact_read ceiling grant.';
  ELSIF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."APIApplicationScope" WHERE "ID" = '1867ADCF-8BF4-424A-9DAB-A69E84D44F0E') THEN
    INSERT INTO "${mjSchema}"."APIApplicationScope"
        ("ID", "ApplicationID", "ScopeID", "ResourcePattern", "PatternType", "IsDeny", "Priority")
    VALUES (
        '1867ADCF-8BF4-424A-9DAB-A69E84D44F0E',
        v_MJAPIAppID,
        'C9880CDF-A9D6-486F-AF59-CCB433450E5F',
        '*',
        'Include',
        FALSE,
        0
    );
  END IF;
END $$;

COMMIT;
