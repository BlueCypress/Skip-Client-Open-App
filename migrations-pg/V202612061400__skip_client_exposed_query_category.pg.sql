-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612061400__skip_client_exposed_query_category.sql
-- Split-and-regenerate with INLINE NATIVE CodeGen baking: hand-written DDL transpiled
-- (AST dialect), metadata DML inline, and CodeGen objects (views/sprocs/triggers/grants)
-- baked natively from `mj codegen`. Applies standalone via `mj migrate` — no deploy codegen.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS ${flyway:defaultSchema};
SET search_path TO ${flyway:defaultSchema}, public;
SET standard_conforming_strings = on;

/* ============================================================================ */
/* Skip Client Open App — Exposed Query Categories table */
/* Part of Skip-Client-Open-App#63 (#68: manage the query catalog Skip uses). */
/* Ordered after #64 (V202612061200) and #69 (V202612061300). */
/*   * ${flyway:defaultSchema}.ExposedQueryCategory — stores per-category exposure overrides */
/*     keyed by QueryCategoryID so renamed categories keep their override. */
/*     IsExposed = 1 exposes the category and its descendants; IsExposed = 0 */
/*     hides it. Nearest ancestor wins over skip.config.cjs / built-in defaults. */
/* Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base view, */
/* spCreate/spUpdate/spDelete, and EntityPermission grants are appended via */
/* `mj codegen` (see MJ/migrations/CLAUDE.md). */
/* Placeholders (substituted by the Open App migration runner): */
/*   __mj             -> MJ core schema (default '${mjSchema}') */
/*   skip_client -> this app's schema ('${flyway:defaultSchema}') */
/* ============================================================================ */
CREATE TABLE ${flyway:defaultSchema}."ExposedQueryCategory" (
  "ID" UUID NOT NULL DEFAULT GEN_RANDOM_UUID(),
  "QueryCategoryID" UUID NOT NULL,
  "IsExposed" BOOLEAN NOT NULL DEFAULT TRUE,
  "Notes" VARCHAR(500) NULL,
  CONSTRAINT "PK_skip_client_ExposedQueryCategory" PRIMARY KEY ("ID"),
  CONSTRAINT "UQ_skip_client_ExposedQueryCategory_QueryCategoryID" UNIQUE (
    "QueryCategoryID"
  ),
  CONSTRAINT "FK_skip_client_ExposedQueryCategory_QueryCategory" FOREIGN KEY ("QueryCategoryID") REFERENCES "${mjSchema}"."QueryCategory" (
    "ID"
  ) ON DELETE CASCADE
);

/* ============================================================================ */
/* MemberJunction CodeGen Output (Entity, EntityField, Base View, CRUD Sprocs, */
/* EntityPermission grants for Skip Administrator + Skip Service) */
/* ============================================================================ */
/* SQL generated to create new entity Skip Client: Exposed Query Categories */
INSERT INTO "${mjSchema}"."Entity" (
  "ID",
  "Name",
  "DisplayName",
  "Description",
  "NameSuffix",
  "BaseTable",
  "BaseView",
  "SchemaName",
  "IncludeInAPI",
  "AllowUserSearchAPI",
  "AllowCaching",
  "TrackRecordChanges",
  "AuditRecordAccess",
  "AuditViewRuns",
  "AllowAllRowsAPI",
  "AllowCreateAPI",
  "AllowUpdateAPI",
  "AllowDeleteAPI",
  "UserViewMaxRows",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    '293734ab-186e-4431-bc97-626d9699e892',
    'Skip Client: Exposed Query Categories',
    'Exposed Query Categories',
    NULL,
    NULL,
    'ExposedQueryCategory',
    'vwExposedQueryCategories',
    '${flyway:defaultSchema}',
    TRUE,
    TRUE,
    FALSE,
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    TRUE,
    TRUE,
    TRUE,
    1000,
    NOW(),
    NOW()
  );
/* SQL generated to add new entity Skip Client: Exposed Query Categories to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
INSERT INTO "${mjSchema}"."ApplicationEntity" (
  "ApplicationID",
  "EntityID",
  "Sequence",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20',
    '293734ab-186e-4431-bc97-626d9699e892',
    (
      SELECT
        COALESCE(MAX("Sequence"), 0) + 1
      FROM "${mjSchema}"."ApplicationEntity"
      WHERE
        "ApplicationID" = 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20'
    ),
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Skip Client: Exposed Query Categories for role Skip Administrator */
INSERT INTO "${mjSchema}"."EntityPermission" (
  "EntityID",
  "RoleID",
  "CanRead",
  "CanCreate",
  "CanUpdate",
  "CanDelete",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    '293734ab-186e-4431-bc97-626d9699e892',
    'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Skip Client: Exposed Query Categories for role Skip Service */
INSERT INTO "${mjSchema}"."EntityPermission" (
  "EntityID",
  "RoleID",
  "CanRead",
  "CanCreate",
  "CanUpdate",
  "CanDelete",
  "__mj_CreatedAt",
  "__mj_UpdatedAt"
)
VALUES
  (
    '293734ab-186e-4431-bc97-626d9699e892',
    '9933BBB6-4139-4256-8087-64F4B9E4351F',
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    NOW(),
    NOW()
  );
ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory"
ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */;

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
UPDATE ${flyway:defaultSchema}."ExposedQueryCategory" SET "__mj_CreatedAt" = NOW()
WHERE
  "__mj_CreatedAt" IS NULL;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT ns.nspname AS sch, dv.relname AS vw
    FROM pg_depend d
    JOIN pg_rewrite rw ON rw.oid = d.objid
    JOIN pg_class dv ON dv.oid = rw.ev_class AND dv.relkind = 'v'
    JOIN pg_namespace ns ON ns.oid = dv.relnamespace
    JOIN pg_class tc ON tc.oid = d.refobjid
    JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = d.refobjsubid
    WHERE tc.relname = 'ExposedQueryCategory' AND a.attname = '__mj_CreatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory" ALTER COLUMN "__mj_CreatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_CreatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory" ALTER COLUMN "__mj_CreatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory"
ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */;

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.ExposedQueryCategory */
UPDATE ${flyway:defaultSchema}."ExposedQueryCategory" SET "__mj_UpdatedAt" = NOW()
WHERE
  "__mj_UpdatedAt" IS NULL;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT DISTINCT ns.nspname AS sch, dv.relname AS vw
    FROM pg_depend d
    JOIN pg_rewrite rw ON rw.oid = d.objid
    JOIN pg_class dv ON dv.oid = rw.ev_class AND dv.relkind = 'v'
    JOIN pg_namespace ns ON ns.oid = dv.relnamespace
    JOIN pg_class tc ON tc.oid = d.refobjid
    JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = d.refobjsubid
    WHERE tc.relname = 'ExposedQueryCategory' AND a.attname = '__mj_UpdatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory" ALTER COLUMN "__mj_UpdatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_UpdatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."ExposedQueryCategory" ALTER COLUMN "__mj_UpdatedAt" SET DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '24269c4b-77b4-496a-b0a3-4ff5962677a3' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('24269c4b-77b4-496a-b0a3-4ff5962677a3', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100001, 'ID', 'ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, 'newsequentialid()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, TRUE, FALSE, FALSE, TRUE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'c0f96c9b-4e41-473f-a7a8-1af103590c42' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = 'QueryCategoryID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('c0f96c9b-4e41-473f-a7a8-1af103590c42', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100002, 'QueryCategoryID', 'Query Category ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, '1A248F34-2837-EF11-86D4-6045BDEE16E6', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '9f13998b-75e4-4c23-be16-d2ecf9d79edb' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = 'IsExposed')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('9f13998b-75e4-4c23-be16-d2ecf9d79edb', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100003, 'IsExposed', 'Is Exposed', NULL, 'bit', 1, 1, 0, FALSE, '(1)', FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'c9902547-babf-4c9d-8be7-88c84c782845' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = 'Notes')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('c9902547-babf-4c9d-8be7-88c84c782845', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100004, 'Notes', 'Notes', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '1535a348-7058-47f1-8f50-60c4c8f6451d' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('1535a348-7058-47f1-8f50-60c4c8f6451d', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100005, '__mj_CreatedAt', 'Created At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'ce90f269-4803-4ef0-aa9e-aaac42a24ee0' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ce90f269-4803-4ef0-aa9e-aaac42a24ee0', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100006, '__mj_UpdatedAt', 'Updated At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityRelationship" WHERE "ID" = '67f44ff7-d577-4c62-9dca-6c2cec5565fa') THEN
    INSERT INTO "${mjSchema}"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('67f44ff7-d577-4c62-9dca-6c2cec5565fa', '1A248F34-2837-EF11-86D4-6045BDEE16E6', '293734AB-186E-4431-BC97-626D9699E892', 'QueryCategoryID', 'One To Many', TRUE, TRUE, 3, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'bd6b797b-d020-4d57-affa-073d4596b3d8' OR ("EntityID" = '293734AB-186E-4431-BC97-626D9699E892' AND "Name" = 'QueryCategory')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('bd6b797b-d020-4d57-affa-073d4596b3d8', '293734AB-186E-4431-BC97-626D9699E892' /* Entity: Skip Client: Exposed Query Categories */, 100013, 'QueryCategory', 'Query Category', NULL, 'nvarchar', 100, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

-- ===================== CodeGen (native PG, baked) =====================

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Exposed Query Categories
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_exposed_query_category_query_category_id"
    ON ${flyway:defaultSchema}."ExposedQueryCategory" ("QueryCategoryID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Exposed Query Categories
-- Item: vwExposedQueryCategories
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Exposed Query Categories
-----               SCHEMA:      skip_client
-----               BASE TABLE:  ExposedQueryCategory
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW ${flyway:defaultSchema}."vwExposedQueryCategories"
AS
SELECT
    e.*,
    MJQueryCategory_QueryCategoryID."Name" AS "QueryCategory"
FROM
    ${flyway:defaultSchema}."ExposedQueryCategory" AS e
INNER JOIN
    "${mjSchema}"."QueryCategory" AS MJQueryCategory_QueryCategoryID
  ON
    "e"."QueryCategoryID" = MJQueryCategory_QueryCategoryID."ID"
$vsql$;
  rec RECORD;
BEGIN
  EXECUTE vsql;
EXCEPTION WHEN invalid_table_definition THEN
  -- 42P16: column rename/reorder/type change. CREATE OR REPLACE can't handle
  -- non-additive shape changes — must DROP CASCADE + recreate. CASCADE drops
  -- every dependent view (anything that JOINs this view in its body), so we
  -- capture each dependent's definition + grants BEFORE the drop and replay
  -- them afterward (best-effort). Without this, on a fresh-DB replay where
  -- one entity's wrapper triggers (e.g. vwAIModelTypes shape changed since
  -- baseline V202605021056), CASCADE wipes downstream views (vwAIModels)
  -- that the wrapper for this entity doesn't know how to recreate, and
  -- those views stay permanently missing.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_deps (
    schema_name TEXT,
    view_name   TEXT,
    relkind     CHAR(1),
    definition  TEXT,
    grants_sql  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_deps;

  -- Capture dependent FUNCTIONS too. CASCADE drops every function with
  -- RETURNS SETOF <view> (the codegen-emitted spCreate/spUpdate/spDelete
  -- pattern) when the target view is dropped. Without restoring them,
  -- post-codegen CRUD validation reports those routines as missing —
  -- e.g. "MJ: Recommendation Items → missing create routine
  -- spCreateRecommendationItem" — even though the next codegen pass
  -- emits them. The restored definitions are pg_get_functiondef() output
  -- which is a complete CREATE OR REPLACE FUNCTION statement plus a
  -- trailing semicolon; replaying them verbatim recreates the function
  -- with its original body, parameter list, and return type.
  CREATE TEMP TABLE IF NOT EXISTS _vw_regen_fn_deps (
    schema_name TEXT,
    fn_name     TEXT,
    fn_oid      OID,
    definition  TEXT
  ) ON COMMIT DROP;
  DELETE FROM _vw_regen_fn_deps;

  -- Capture dependents. NOTES on the grants_sql build:
  --   - Resolve role name via pg_get_userbyid(oid) — returns the bare,
  --     unquoted role name (or 'unknown (OID=N)' if the oid no longer
  --     exists). pg_get_userbyid is a public catalog function available to
  --     every database user, including unprivileged accounts on managed
  --     PostgreSQL services (Amazon RDS, Azure Database for PostgreSQL,
  --     Cloud SQL) where pg_authid is restricted to the rds_superuser /
  --     azure_pg_admin / cloudsqlsuperuser group. Earlier revisions joined
  --     to pg_authid which works on self-hosted PG but fails with
  --     "permission denied for table pg_authid" on managed services.
  --   - The earlier (broken) approach cast (aclexplode).grantee::regrole::text
  --     which RETURNS the role name pre-quoted when it contains uppercase
  --     (e.g. cdp_Developer comes back already wrapped); calling quote_ident
  --     on the already-quoted string double-wrapped and the GRANT failed at
  --     replay with "role does not exist". Using
  --     pg_get_userbyid returns a bare name and lets quote_ident wrap it
  --     correctly exactly once.
  --   - PUBLIC is grantee oid 0; pg_get_userbyid(0) returns 'unknown
  --     (OID=0)' so handle the PUBLIC case explicitly and use it as the
  --     literal 'PUBLIC' rather than quote_ident on the synthetic name.
  INSERT INTO _vw_regen_deps (schema_name, view_name, relkind, definition, grants_sql)
  SELECT DISTINCT
      dn.nspname,
      dc.relname,
      dc.relkind,
      pg_get_viewdef(dc.oid),
      (SELECT string_agg(
          'GRANT ' || g.privilege || ' ON ' || quote_ident(dn.nspname) || '.' || quote_ident(dc.relname) ||
          ' TO ' || (CASE WHEN g.grantee_oid = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(g.grantee_oid)) END) || ';',
          E'
')
       FROM (
           SELECT (aclexplode(dc.relacl)).grantee AS grantee_oid,
                  (aclexplode(dc.relacl)).privilege_type AS privilege
       ) g
       WHERE g.privilege IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'))
  FROM pg_depend d
  JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
  JOIN pg_class dc ON dc.oid = r.ev_class AND dc.relkind IN ('v', 'm')
  JOIN pg_namespace dn ON dn.oid = dc.relnamespace
  JOIN pg_class tc ON tc.oid = d.refobjid
  JOIN pg_namespace tn ON tn.oid = tc.relnamespace
  WHERE tn.nspname = '${flyway:defaultSchema}'
    AND tc.relname = 'vwExposedQueryCategories'
    AND tc.relkind IN ('v', 'm')
    AND dc.oid <> tc.oid;

  -- Capture dependent functions. Two paths matter on PG:
  --   1. Functions whose RETURN type references the view (RETURNS SETOF
  --      <view>) — pg_depend records this as type=pg_type → pg_class.
  --   2. Functions whose body references the view (used by sql functions
  --      and by some plpgsql edge cases) — pg_depend records this as
  --      pg_proc → pg_class.
  -- pg_get_functiondef returns a complete CREATE OR REPLACE FUNCTION
  -- statement that we replay verbatim. We DO include RETURNS-only
  -- references because that's the dominant codegen pattern (sp* CRUD
  -- functions all RETURNS SETOF the matching vwX).
  INSERT INTO _vw_regen_fn_deps (schema_name, fn_name, fn_oid, definition)
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_depend d
  JOIN pg_proc pp ON pp.oid = d.objid AND d.classid = 'pg_proc'::regclass
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  JOIN pg_class tc ON tc.oid = d.refobjid
  JOIN pg_namespace tn ON tn.oid = tc.relnamespace
  WHERE tn.nspname = '${flyway:defaultSchema}'
    AND tc.relname = 'vwExposedQueryCategories'
    AND tc.relkind IN ('v', 'm')
  UNION
  SELECT DISTINCT
      pn.nspname,
      pp.proname,
      pp.oid,
      pg_get_functiondef(pp.oid)
  FROM pg_depend d
  JOIN pg_type pt ON pt.oid = d.refobjid AND d.refclassid = 'pg_type'::regclass
  JOIN pg_proc pp ON pp.prorettype = pt.oid OR pt.typrelid = pp.oid
  JOIN pg_namespace pn ON pn.oid = pp.pronamespace
  WHERE EXISTS (
      SELECT 1 FROM pg_class tc
      JOIN pg_namespace tn ON tn.oid = tc.relnamespace
      WHERE tc.reltype = pt.oid
        AND tn.nspname = '${flyway:defaultSchema}'
        AND tc.relname = 'vwExposedQueryCategories'
        AND tc.relkind IN ('v', 'm')
  );

  DROP VIEW IF EXISTS ${flyway:defaultSchema}."vwExposedQueryCategories" CASCADE;
  EXECUTE vsql;

  -- Replay captured dependents. Best-effort: log + continue on failure.
  -- IMPORTANT: the CREATE VIEW and the GRANTs run in SEPARATE inner BEGIN
  -- blocks. PL/pgSQL's BEGIN ... EXCEPTION creates an implicit savepoint
  -- and rolls back EVERY statement in the block on any exception. If we
  -- combined CREATE+GRANT in one block and a GRANT failed (e.g. role not
  -- present in target environment), the just-recreated VIEW would also
  -- get rolled back and stay missing — the exact failure mode this
  -- wrapper exists to prevent.
  FOR rec IN SELECT schema_name, view_name, relkind, definition, grants_sql FROM _vw_regen_deps LOOP
    BEGIN
      IF rec.relkind = 'm' THEN
        EXECUTE 'CREATE MATERIALIZED VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      ELSE
        EXECUTE 'CREATE VIEW ' || quote_ident(rec.schema_name) || '.' || quote_ident(rec.view_name) || ' AS ' || rec.definition;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent %.%: %', rec.schema_name, rec.view_name, SQLERRM;
    END;

    IF rec.grants_sql IS NOT NULL THEN
      BEGIN
        EXECUTE rec.grants_sql;
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'Best-effort grant restore skipped %.%: %', rec.schema_name, rec.view_name, SQLERRM;
      END;
    END IF;
  END LOOP;

  -- Replay captured dependent functions AFTER all dependent views are
  -- restored — most codegen-emitted sp* functions reference both the
  -- target view AND the dependent views in their bodies/return types.
  -- Wrapped per-function in its own savepoint so a single failure
  -- doesn't poison subsequent restores or the just-recreated target.
  FOR rec IN SELECT schema_name, fn_name, definition FROM _vw_regen_fn_deps LOOP
    BEGIN
      EXECUTE rec.definition;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'Best-effort restore skipped dependent function %.%: %', rec.schema_name, rec.fn_name, SQLERRM;
    END;
  END LOOP;

  DROP TABLE _vw_regen_deps;
  DROP TABLE _vw_regen_fn_deps;
END $vw_regen$;


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Exposed Query Categories
-- Item: spCreateExposedQueryCategory
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR ExposedQueryCategory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateExposedQueryCategory'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spCreateExposedQueryCategory"(
    p_id UUID DEFAULT NULL,
    p_querycategoryid UUID DEFAULT NULL,
    p_isexposed BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwExposedQueryCategories" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO ${flyway:defaultSchema}."ExposedQueryCategory"
        (
            "ID",
            "QueryCategoryID",
                "IsExposed",
                "Notes"
        )
    VALUES
        (
            v_new_id,
            p_querycategoryid,
                COALESCE(p_isexposed, TRUE),
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM ${flyway:defaultSchema}."vwExposedQueryCategories"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Exposed Query Categories
-- Item: spUpdateExposedQueryCategory
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR ExposedQueryCategory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateExposedQueryCategory'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spUpdateExposedQueryCategory"(
    p_id UUID,
    p_querycategoryid UUID DEFAULT NULL,
    p_isexposed BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwExposedQueryCategories" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE ${flyway:defaultSchema}."ExposedQueryCategory"
    SET
        "QueryCategoryID" = COALESCE(p_querycategoryid, "QueryCategoryID"),
        "IsExposed" = COALESCE(p_isexposed, "IsExposed"),
        "Notes" = CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, "Notes") END
    WHERE
        "ID" = p_id;

    GET DIAGNOSTICS v_updated_count = ROW_COUNT;

    IF v_updated_count = 0 THEN
        -- Nothing was updated, return empty result set
        RETURN;
    END IF;

    -- Return the updated record from the base view
    RETURN QUERY
    SELECT * FROM ${flyway:defaultSchema}."vwExposedQueryCategories"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;



------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the ExposedQueryCategory table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."fn_trg_update_exposed_query_category"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_exposed_query_category" ON ${flyway:defaultSchema}."ExposedQueryCategory";

CREATE TRIGGER "trg_update_exposed_query_category"
BEFORE UPDATE ON ${flyway:defaultSchema}."ExposedQueryCategory"
FOR EACH ROW
EXECUTE FUNCTION ${flyway:defaultSchema}."fn_trg_update_exposed_query_category"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Exposed Query Categories
-- Item: spDeleteExposedQueryCategory
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR ExposedQueryCategory
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteExposedQueryCategory'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spDeleteExposedQueryCategory"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM ${flyway:defaultSchema}."ExposedQueryCategory"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
