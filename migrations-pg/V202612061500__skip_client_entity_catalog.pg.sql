-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612061500__skip_client_entity_catalog.sql
-- Split-and-regenerate with INLINE NATIVE CodeGen baking: hand-written DDL transpiled
-- (AST dialect), metadata DML inline, and CodeGen objects (views/sprocs/triggers/grants)
-- baked natively from `mj codegen`. Applies standalone via `mj migrate` — no deploy codegen.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE SCHEMA IF NOT EXISTS ${flyway:defaultSchema};
SET search_path TO ${flyway:defaultSchema}, public;
SET standard_conforming_strings = on;

/* ============================================================================ */
/* Skip Client Open App — Instance-level Entity & Field Catalog Rules (#24) */
/* Part of Skip-Client-Open-App#63 (#24: Skip Admin Data Access page). */
/* Ordered after #64 (V202612061200), #69 (V202612061300), and #68 (V202612061400). */
/*   * ${flyway:defaultSchema}.SchemaCatalogRule      — schema-level include/exclude override */
/*   * ${flyway:defaultSchema}.EntityCatalogRule      — entity-level include/exclude override (ON DELETE CASCADE) */
/*   * ${flyway:defaultSchema}.EntityFieldCatalogRule — field-level include/exclude override (ON DELETE CASCADE) */
/* Rows exist ONLY where an admin explicitly set an override. */
/* Precedence: Entity/Field row -> Schema row -> skip.config.cjs entitiesToSend */
/*             -> MJ ScopeDefault -> default (included). */
/* Note: __mj_CreatedAt / __mj_UpdatedAt, Entity/EntityField metadata, base views, */
/* spCreate/spUpdate/spDelete, and EntityPermission grants are appended via */
/* `mj codegen` (see MJ/migrations/CLAUDE.md). */
/* ============================================================================ */
CREATE TABLE ${flyway:defaultSchema}."SchemaCatalogRule" (
  "ID" UUID NOT NULL DEFAULT GEN_RANDOM_UUID(),
  "SchemaName" VARCHAR(128) NOT NULL,
  "IsIncluded" BOOLEAN NOT NULL,
  "Notes" VARCHAR(500) NULL,
  CONSTRAINT "PK_skip_client_SchemaCatalogRule" PRIMARY KEY ("ID"),
  CONSTRAINT "UQ_skip_client_SchemaCatalogRule_SchemaName" UNIQUE (
    "SchemaName"
  )
);

CREATE TABLE ${flyway:defaultSchema}."EntityCatalogRule" (
  "ID" UUID NOT NULL DEFAULT GEN_RANDOM_UUID(),
  "EntityID" UUID NOT NULL,
  "IsIncluded" BOOLEAN NOT NULL,
  "Notes" VARCHAR(500) NULL,
  CONSTRAINT "PK_skip_client_EntityCatalogRule" PRIMARY KEY ("ID"),
  CONSTRAINT "UQ_skip_client_EntityCatalogRule_EntityID" UNIQUE (
    "EntityID"
  ),
  CONSTRAINT "FK_skip_client_EntityCatalogRule_Entity" FOREIGN KEY ("EntityID") REFERENCES "${mjSchema}"."Entity" (
    "ID"
  ) ON DELETE CASCADE
);

CREATE TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule" (
  "ID" UUID NOT NULL DEFAULT GEN_RANDOM_UUID(),
  "EntityFieldID" UUID NOT NULL,
  "IsIncluded" BOOLEAN NOT NULL,
  "Notes" VARCHAR(500) NULL,
  CONSTRAINT "PK_skip_client_EntityFieldCatalogRule" PRIMARY KEY ("ID"),
  CONSTRAINT "UQ_skip_client_EntityFieldCatalogRule_EntityFieldID" UNIQUE (
    "EntityFieldID"
  ),
  CONSTRAINT "FK_skip_client_EntityFieldCatalogRule_EntityField" FOREIGN KEY ("EntityFieldID") REFERENCES "${mjSchema}"."EntityField" (
    "ID"
  ) ON DELETE CASCADE
);

/* ============================================================================ */
/* MemberJunction CodeGen Output (Entity, EntityField, Base Views, CRUD Sprocs, */
/* EntityPermission grants for Skip Administrator + Skip Service) */
/* ============================================================================ */
/* SQL generated to create new entity Skip Client: Schema Catalog Rules */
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
    'a66ff71c-4899-43cd-b80e-3f4366a0f31a',
    'Skip Client: Schema Catalog Rules',
    'Schema Catalog Rules',
    NULL,
    NULL,
    'SchemaCatalogRule',
    'vwSchemaCatalogRules',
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
/* SQL generated to add new entity Skip Client: Schema Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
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
    'a66ff71c-4899-43cd-b80e-3f4366a0f31a',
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
/* SQL generated to add new permission for entity Skip Client: Schema Catalog Rules for role Skip Administrator */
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
    'a66ff71c-4899-43cd-b80e-3f4366a0f31a',
    'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Skip Client: Schema Catalog Rules for role Skip Service */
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
    'a66ff71c-4899-43cd-b80e-3f4366a0f31a',
    '9933BBB6-4139-4256-8087-64F4B9E4351F',
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    NOW(),
    NOW()
  );
/* SQL generated to create new entity Skip Client: Entity Catalog Rules */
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
    '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a',
    'Skip Client: Entity Catalog Rules',
    'Entity Catalog Rules',
    NULL,
    NULL,
    'EntityCatalogRule',
    'vwEntityCatalogRules',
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
/* SQL generated to add new entity Skip Client: Entity Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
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
    '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a',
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
/* SQL generated to add new permission for entity Skip Client: Entity Catalog Rules for role Skip Administrator */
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
    '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a',
    'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Skip Client: Entity Catalog Rules for role Skip Service */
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
    '03d1e4b6-89dd-41e6-a9e4-0e85cf53ac0a',
    '9933BBB6-4139-4256-8087-64F4B9E4351F',
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    NOW(),
    NOW()
  );
/* SQL generated to create new entity Skip Client: Entity Field Catalog Rules */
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
    '8dd8b9a5-a434-465b-8ed9-632129eb3a99',
    'Skip Client: Entity Field Catalog Rules',
    'Entity Field Catalog Rules',
    NULL,
    NULL,
    'EntityFieldCatalogRule',
    'vwEntityFieldCatalogRules',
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
/* SQL generated to add new entity Skip Client: Entity Field Catalog Rules to application ID: 'B4E9D2C1-7F3A-48E5-9A12-6C8D0E4F1B20' */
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
    '8dd8b9a5-a434-465b-8ed9-632129eb3a99',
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
/* SQL generated to add new permission for entity Skip Client: Entity Field Catalog Rules for role Skip Administrator */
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
    '8dd8b9a5-a434-465b-8ed9-632129eb3a99',
    'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10',
    TRUE,
    TRUE,
    TRUE,
    TRUE,
    NOW(),
    NOW()
  );
/* SQL generated to add new permission for entity Skip Client: Entity Field Catalog Rules for role Skip Service */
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
    '8dd8b9a5-a434-465b-8ed9-632129eb3a99',
    '9933BBB6-4139-4256-8087-64F4B9E4351F',
    TRUE,
    FALSE,
    FALSE,
    FALSE,
    NOW(),
    NOW()
  );
ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule"
ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */;

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
UPDATE ${flyway:defaultSchema}."EntityCatalogRule" SET "__mj_CreatedAt" = NOW()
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
    WHERE tc.relname = 'EntityCatalogRule' AND a.attname = '__mj_CreatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule" ALTER COLUMN "__mj_CreatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_CreatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule" ALTER COLUMN "__mj_CreatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule"
ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */;

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityCatalogRule */
UPDATE ${flyway:defaultSchema}."EntityCatalogRule" SET "__mj_UpdatedAt" = NOW()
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
    WHERE tc.relname = 'EntityCatalogRule' AND a.attname = '__mj_UpdatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule" ALTER COLUMN "__mj_UpdatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_UpdatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."EntityCatalogRule" ALTER COLUMN "__mj_UpdatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule"
ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */;

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
UPDATE ${flyway:defaultSchema}."SchemaCatalogRule" SET "__mj_CreatedAt" = NOW()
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
    WHERE tc.relname = 'SchemaCatalogRule' AND a.attname = '__mj_CreatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule" ALTER COLUMN "__mj_CreatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_CreatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule" ALTER COLUMN "__mj_CreatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule"
ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */;

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.SchemaCatalogRule */
UPDATE ${flyway:defaultSchema}."SchemaCatalogRule" SET "__mj_UpdatedAt" = NOW()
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
    WHERE tc.relname = 'SchemaCatalogRule' AND a.attname = '__mj_UpdatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule" ALTER COLUMN "__mj_UpdatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_UpdatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."SchemaCatalogRule" ALTER COLUMN "__mj_UpdatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule"
ADD COLUMN "__mj_CreatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */;

/* SQL text to add special date field __mj_CreatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
UPDATE ${flyway:defaultSchema}."EntityFieldCatalogRule" SET "__mj_CreatedAt" = NOW()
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
    WHERE tc.relname = 'EntityFieldCatalogRule' AND a.attname = '__mj_CreatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule" ALTER COLUMN "__mj_CreatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_CreatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule" ALTER COLUMN "__mj_CreatedAt" SET DEFAULT NOW();

ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule"
ADD COLUMN "__mj_UpdatedAt" TIMESTAMPTZ NULL /* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */;

/* SQL text to add special date field __mj_UpdatedAt to entity ${flyway:defaultSchema}.EntityFieldCatalogRule */
UPDATE ${flyway:defaultSchema}."EntityFieldCatalogRule" SET "__mj_UpdatedAt" = NOW()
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
    WHERE tc.relname = 'EntityFieldCatalogRule' AND a.attname = '__mj_UpdatedAt'
  LOOP
    EXECUTE format('DROP VIEW IF EXISTS %I.%I CASCADE', r.sch, r.vw);
  END LOOP;
END $$;
ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule" ALTER COLUMN "__mj_UpdatedAt" TYPE TIMESTAMPTZ, ALTER COLUMN "__mj_UpdatedAt" SET NOT NULL;

ALTER TABLE ${flyway:defaultSchema}."EntityFieldCatalogRule" ALTER COLUMN "__mj_UpdatedAt" SET DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'f061b82f-afa2-495e-85b3-01f0d8f68ca7' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('f061b82f-afa2-495e-85b3-01f0d8f68ca7', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100001, 'ID', 'ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, 'newsequentialid()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, TRUE, FALSE, FALSE, TRUE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '4b589839-b680-4e31-940a-45908594e3d9' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = 'EntityID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('4b589839-b680-4e31-940a-45908594e3d9', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100002, 'EntityID', 'Entity ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, 'E0238F34-2837-EF11-86D4-6045BDEE16E6', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'b6b4a5eb-fe33-4ee3-9348-dda94ab04e74' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = 'IsIncluded')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b6b4a5eb-fe33-4ee3-9348-dda94ab04e74', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100003, 'IsIncluded', 'Is Included', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '892c73fc-d8cc-404b-9a33-79d8d0fbfb73' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = 'Notes')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('892c73fc-d8cc-404b-9a33-79d8d0fbfb73', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100004, 'Notes', 'Notes', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'b3837712-fd67-422a-aba3-d2a9f47c5063' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b3837712-fd67-422a-aba3-d2a9f47c5063', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100005, '__mj_CreatedAt', 'Created At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '29bd9ca8-c2b0-45d6-a183-dca24c5a45bd' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('29bd9ca8-c2b0-45d6-a183-dca24c5a45bd', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100006, '__mj_UpdatedAt', 'Updated At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'd545f2f3-61d5-41d4-baa4-a5c2da008480' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('d545f2f3-61d5-41d4-baa4-a5c2da008480', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100001, 'ID', 'ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, 'newsequentialid()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, TRUE, FALSE, FALSE, TRUE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'b79db09f-ae96-4d25-b220-fcc6f04eae13' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = 'SchemaName')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('b79db09f-ae96-4d25-b220-fcc6f04eae13', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100002, 'SchemaName', 'Schema Name', NULL, 'nvarchar', 256, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '2dbd7d54-22d0-4bbd-bd41-75e24e53412a' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = 'IsIncluded')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('2dbd7d54-22d0-4bbd-bd41-75e24e53412a', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100003, 'IsIncluded', 'Is Included', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '28cdd3de-8ac9-4aa3-a292-0df2c3cc2d29' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = 'Notes')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('28cdd3de-8ac9-4aa3-a292-0df2c3cc2d29', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100004, 'Notes', 'Notes', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '678312ac-28b5-4b67-af96-2bc0eda0afdb' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('678312ac-28b5-4b67-af96-2bc0eda0afdb', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100005, '__mj_CreatedAt', 'Created At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'c39c172d-2d2b-4dac-8e74-83c0e8c4be4f' OR ("EntityID" = 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('c39c172d-2d2b-4dac-8e74-83c0e8c4be4f', 'A66FF71C-4899-43CD-B80E-3F4366A0F31A' /* Entity: Skip Client: Schema Catalog Rules */, 100006, '__mj_UpdatedAt', 'Updated At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'a02c247d-a18a-4b4e-ba89-4de0ac1feb95' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = 'ID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('a02c247d-a18a-4b4e-ba89-4de0ac1feb95', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100001, 'ID', 'ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, 'newsequentialid()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, TRUE, FALSE, FALSE, TRUE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'ec71514e-dcd4-4e74-a1fe-f198ed3ca8de' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = 'EntityFieldID')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ec71514e-dcd4-4e74-a1fe-f198ed3ca8de', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100002, 'EntityFieldID', 'Entity Field ID', NULL, 'uniqueidentifier', 16, 0, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, 'DF238F34-2837-EF11-86D4-6045BDEE16E6', 'ID', FALSE, FALSE, TRUE, FALSE, FALSE, TRUE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '26dc4646-a8e9-45ae-a3f1-960b48ce97ff' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = 'IsIncluded')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('26dc4646-a8e9-45ae-a3f1-960b48ce97ff', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100003, 'IsIncluded', 'Is Included', NULL, 'bit', 1, 1, 0, FALSE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '3d3e4a30-ff67-4ee1-b03f-fafa8d526c97' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = 'Notes')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('3d3e4a30-ff67-4ee1-b03f-fafa8d526c97', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100004, 'Notes', 'Notes', NULL, 'nvarchar', 1000, 0, 0, TRUE, NULL, FALSE, TRUE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '421721f3-4638-4d9e-93d5-741c57bfd11a' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = '__mj_CreatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('421721f3-4638-4d9e-93d5-741c57bfd11a', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100005, '__mj_CreatedAt', 'Created At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '74099772-5002-4ff2-90a3-0ff7fcf7d8e3' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = '__mj_UpdatedAt')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('74099772-5002-4ff2-90a3-0ff7fcf7d8e3', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100006, '__mj_UpdatedAt', 'Updated At', NULL, 'datetimeoffset', 10, 34, 7, FALSE, 'getutcdate()', FALSE, FALSE, FALSE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityRelationship" WHERE "ID" = 'cb9098b7-b745-462a-b376-75534f5f8b63') THEN
    INSERT INTO "${mjSchema}"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('cb9098b7-b745-462a-b376-75534f5f8b63', 'DF238F34-2837-EF11-86D4-6045BDEE16E6', '8DD8B9A5-A434-465B-8ED9-632129EB3A99', 'EntityFieldID', 'One To Many', TRUE, TRUE, 3, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityRelationship" WHERE "ID" = 'ceeeae0e-79ea-4c71-bbcf-c0cc44b741e0') THEN
    INSERT INTO "${mjSchema}"."EntityRelationship" ("ID", "EntityID", "RelatedEntityID", "RelatedEntityJoinField", "Type", "BundleInAPI", "DisplayInForm", "Sequence", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('ceeeae0e-79ea-4c71-bbcf-c0cc44b741e0', 'E0238F34-2837-EF11-86D4-6045BDEE16E6', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A', 'EntityID', 'One To Many', TRUE, TRUE, 79, NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = 'c75771cb-aed6-458f-9138-adc90ef7b521' OR ("EntityID" = '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' AND "Name" = 'Entity')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('c75771cb-aed6-458f-9138-adc90ef7b521', '03D1E4B6-89DD-41E6-A9E4-0E85CF53AC0A' /* Entity: Skip Client: Entity Catalog Rules */, 100013, 'Entity', 'Entity', NULL, 'nvarchar', 510, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "${mjSchema}"."EntityField" WHERE "ID" = '966bfa3b-c4f3-4a99-90da-1462eda1a8d8' OR ("EntityID" = '8DD8B9A5-A434-465B-8ED9-632129EB3A99' AND "Name" = 'EntityField')) THEN
    INSERT INTO "${mjSchema}"."EntityField" ("ID", "EntityID", "Sequence", "Name", "DisplayName", "Description", "Type", "Length", "Precision", "Scale", "AllowsNull", "DefaultValue", "AutoIncrement", "AllowUpdateAPI", "IsVirtual", "IsComputed", "RelatedEntityID", "RelatedEntityFieldName", "IsNameField", "IncludeInUserSearchAPI", "IncludeRelatedEntityNameFieldInBaseView", "DefaultInView", "IsPrimaryKey", "IsUnique", "RelatedEntityDisplayType", "__mj_CreatedAt", "__mj_UpdatedAt") VALUES ('966bfa3b-c4f3-4a99-90da-1462eda1a8d8', '8DD8B9A5-A434-465B-8ED9-632129EB3A99' /* Entity: Skip Client: Entity Field Catalog Rules */, 100013, 'EntityField', 'Entity Field', NULL, 'nvarchar', 510, 0, 0, FALSE, NULL, FALSE, FALSE, TRUE, FALSE, NULL, NULL, FALSE, FALSE, FALSE, FALSE, FALSE, FALSE, 'Search', NOW(), NOW());
  END IF;
END $$;

-- ===================== CodeGen (native PG, baked) =====================

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Catalog Rules
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_entity_catalog_rule_entity_id"
    ON ${flyway:defaultSchema}."EntityCatalogRule" ("EntityID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Catalog Rules
-- Item: vwEntityCatalogRules
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Entity Catalog Rules
-----               SCHEMA:      skip_client
-----               BASE TABLE:  EntityCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW ${flyway:defaultSchema}."vwEntityCatalogRules"
AS
SELECT
    e.*,
    MJEntity_EntityID."Name" AS "Entity"
FROM
    ${flyway:defaultSchema}."EntityCatalogRule" AS e
INNER JOIN
    "${mjSchema}"."Entity" AS MJEntity_EntityID
  ON
    "e"."EntityID" = MJEntity_EntityID."ID"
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
    AND tc.relname = 'vwEntityCatalogRules'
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
    AND tc.relname = 'vwEntityCatalogRules'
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
        AND tc.relname = 'vwEntityCatalogRules'
        AND tc.relkind IN ('v', 'm')
  );

  DROP VIEW IF EXISTS ${flyway:defaultSchema}."vwEntityCatalogRules" CASCADE;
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
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Catalog Rules
-- Item: spCreateEntityCatalogRule
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR EntityCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateEntityCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spCreateEntityCatalogRule"(
    p_id UUID DEFAULT NULL,
    p_entityid UUID DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwEntityCatalogRules" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO ${flyway:defaultSchema}."EntityCatalogRule"
        (
            "ID",
            "EntityID",
                "IsIncluded",
                "Notes"
        )
    VALUES
        (
            v_new_id,
            p_entityid,
                p_isincluded,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM ${flyway:defaultSchema}."vwEntityCatalogRules"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Catalog Rules
-- Item: spUpdateEntityCatalogRule
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR EntityCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateEntityCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spUpdateEntityCatalogRule"(
    p_id UUID,
    p_entityid UUID DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwEntityCatalogRules" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE ${flyway:defaultSchema}."EntityCatalogRule"
    SET
        "EntityID" = COALESCE(p_entityid, "EntityID"),
        "IsIncluded" = COALESCE(p_isincluded, "IsIncluded"),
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
    SELECT * FROM ${flyway:defaultSchema}."vwEntityCatalogRules"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;



------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the EntityCatalogRule table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."fn_trg_update_entity_catalog_rule"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_entity_catalog_rule" ON ${flyway:defaultSchema}."EntityCatalogRule";

CREATE TRIGGER "trg_update_entity_catalog_rule"
BEFORE UPDATE ON ${flyway:defaultSchema}."EntityCatalogRule"
FOR EACH ROW
EXECUTE FUNCTION ${flyway:defaultSchema}."fn_trg_update_entity_catalog_rule"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Catalog Rules
-- Item: spDeleteEntityCatalogRule
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR EntityCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteEntityCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spDeleteEntityCatalogRule"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM ${flyway:defaultSchema}."EntityCatalogRule"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Field Catalog Rules
-- Item: Index for Foreign Keys
-- ============================================================
CREATE INDEX IF NOT EXISTS "idx_auto_mj_fkey_entity_field_catalog_rule_entity_field_id"
    ON ${flyway:defaultSchema}."EntityFieldCatalogRule" ("EntityFieldID");

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Field Catalog Rules
-- Item: vwEntityFieldCatalogRules
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Entity Field Catalog Rules
-----               SCHEMA:      skip_client
-----               BASE TABLE:  EntityFieldCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW ${flyway:defaultSchema}."vwEntityFieldCatalogRules"
AS
SELECT
    e.*,
    MJEntityField_EntityFieldID."Name" AS "EntityField"
FROM
    ${flyway:defaultSchema}."EntityFieldCatalogRule" AS e
INNER JOIN
    "${mjSchema}"."EntityField" AS MJEntityField_EntityFieldID
  ON
    "e"."EntityFieldID" = MJEntityField_EntityFieldID."ID"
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
    AND tc.relname = 'vwEntityFieldCatalogRules'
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
    AND tc.relname = 'vwEntityFieldCatalogRules'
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
        AND tc.relname = 'vwEntityFieldCatalogRules'
        AND tc.relkind IN ('v', 'm')
  );

  DROP VIEW IF EXISTS ${flyway:defaultSchema}."vwEntityFieldCatalogRules" CASCADE;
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
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Field Catalog Rules
-- Item: spCreateEntityFieldCatalogRule
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR EntityFieldCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateEntityFieldCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spCreateEntityFieldCatalogRule"(
    p_id UUID DEFAULT NULL,
    p_entityfieldid UUID DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwEntityFieldCatalogRules" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO ${flyway:defaultSchema}."EntityFieldCatalogRule"
        (
            "ID",
            "EntityFieldID",
                "IsIncluded",
                "Notes"
        )
    VALUES
        (
            v_new_id,
            p_entityfieldid,
                p_isincluded,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM ${flyway:defaultSchema}."vwEntityFieldCatalogRules"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Field Catalog Rules
-- Item: spUpdateEntityFieldCatalogRule
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR EntityFieldCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateEntityFieldCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spUpdateEntityFieldCatalogRule"(
    p_id UUID,
    p_entityfieldid UUID DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwEntityFieldCatalogRules" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE ${flyway:defaultSchema}."EntityFieldCatalogRule"
    SET
        "EntityFieldID" = COALESCE(p_entityfieldid, "EntityFieldID"),
        "IsIncluded" = COALESCE(p_isincluded, "IsIncluded"),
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
    SELECT * FROM ${flyway:defaultSchema}."vwEntityFieldCatalogRules"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;



------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the EntityFieldCatalogRule table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."fn_trg_update_entity_field_catalog_rule"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_entity_field_catalog_rule" ON ${flyway:defaultSchema}."EntityFieldCatalogRule";

CREATE TRIGGER "trg_update_entity_field_catalog_rule"
BEFORE UPDATE ON ${flyway:defaultSchema}."EntityFieldCatalogRule"
FOR EACH ROW
EXECUTE FUNCTION ${flyway:defaultSchema}."fn_trg_update_entity_field_catalog_rule"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Entity Field Catalog Rules
-- Item: spDeleteEntityFieldCatalogRule
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR EntityFieldCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteEntityFieldCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spDeleteEntityFieldCatalogRule"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM ${flyway:defaultSchema}."EntityFieldCatalogRule"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Schema Catalog Rules
-- Item: Index for Foreign Keys
-- ============================================================


-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Schema Catalog Rules
-- Item: vwSchemaCatalogRules
-- ============================================================

------------------------------------------------------------
----- BASE VIEW FOR ENTITY:      Skip Client: Schema Catalog Rules
-----               SCHEMA:      skip_client
-----               BASE TABLE:  SchemaCatalogRule
-----               PRIMARY KEY: ID
------------------------------------------------------------
DO $vw_regen$
DECLARE
  vsql CONSTANT TEXT := $vsql$CREATE OR REPLACE VIEW ${flyway:defaultSchema}."vwSchemaCatalogRules"
AS
SELECT
    s.*
FROM
    ${flyway:defaultSchema}."SchemaCatalogRule" AS s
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
    AND tc.relname = 'vwSchemaCatalogRules'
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
    AND tc.relname = 'vwSchemaCatalogRules'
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
        AND tc.relname = 'vwSchemaCatalogRules'
        AND tc.relkind IN ('v', 'm')
  );

  DROP VIEW IF EXISTS ${flyway:defaultSchema}."vwSchemaCatalogRules" CASCADE;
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
-- PostgreSQL Generated SQL for Entity: Skip Client: Schema Catalog Rules
-- Item: spCreateSchemaCatalogRule
-- ============================================================

------------------------------------------------------------
----- CREATE FUNCTION FOR SchemaCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spCreateSchemaCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spCreateSchemaCatalogRule"(
    p_id UUID DEFAULT NULL,
    p_schemaname varchar(128) DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwSchemaCatalogRules" AS $$
DECLARE
    v_new_id UUID;
BEGIN
    v_new_id := COALESCE(p_id, gen_random_uuid());
    INSERT INTO ${flyway:defaultSchema}."SchemaCatalogRule"
        (
            "ID",
            "SchemaName",
                "IsIncluded",
                "Notes"
        )
    VALUES
        (
            v_new_id,
            p_schemaname,
                p_isincluded,
                CASE WHEN p_notes_clear = true THEN NULL ELSE COALESCE(p_notes, NULL) END
        )
    ;

    RETURN QUERY
    SELECT * FROM ${flyway:defaultSchema}."vwSchemaCatalogRules"
    WHERE "ID" = v_new_id;
END;
$$ LANGUAGE plpgsql;



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Schema Catalog Rules
-- Item: spUpdateSchemaCatalogRule
-- ============================================================

------------------------------------------------------------
----- UPDATE FUNCTION FOR SchemaCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spUpdateSchemaCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spUpdateSchemaCatalogRule"(
    p_id UUID,
    p_schemaname varchar(128) DEFAULT NULL,
    p_isincluded BOOLEAN DEFAULT NULL,
    p_notes_clear boolean DEFAULT false,
    p_notes varchar(500) DEFAULT NULL
) RETURNS SETOF ${flyway:defaultSchema}."vwSchemaCatalogRules" AS $$
DECLARE
    v_updated_count INTEGER;
BEGIN
    UPDATE ${flyway:defaultSchema}."SchemaCatalogRule"
    SET
        "SchemaName" = COALESCE(p_schemaname, "SchemaName"),
        "IsIncluded" = COALESCE(p_isincluded, "IsIncluded"),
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
    SELECT * FROM ${flyway:defaultSchema}."vwSchemaCatalogRules"
    WHERE "ID" = p_id;
END;
$$ LANGUAGE plpgsql;



------------------------------------------------------------
----- TRIGGER FOR __mj_UpdatedAt field for the SchemaCatalogRule table
------------------------------------------------------------
CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."fn_trg_update_schema_catalog_rule"()
RETURNS TRIGGER AS $$
BEGIN
    NEW."__mj_UpdatedAt" := NOW() AT TIME ZONE 'UTC';
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "trg_update_schema_catalog_rule" ON ${flyway:defaultSchema}."SchemaCatalogRule";

CREATE TRIGGER "trg_update_schema_catalog_rule"
BEFORE UPDATE ON ${flyway:defaultSchema}."SchemaCatalogRule"
FOR EACH ROW
EXECUTE FUNCTION ${flyway:defaultSchema}."fn_trg_update_schema_catalog_rule"();



-- ============================================================
-- PostgreSQL Generated SQL for Entity: Skip Client: Schema Catalog Rules
-- Item: spDeleteSchemaCatalogRule
-- ============================================================

------------------------------------------------------------
----- DELETE FUNCTION FOR SchemaCatalogRule
------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
    FOR r IN SELECT oid::regprocedure AS sig
             FROM pg_proc
             WHERE proname = 'spDeleteSchemaCatalogRule'
               AND pronamespace = '${flyway:defaultSchema}'::regnamespace
    LOOP
        EXECUTE 'DROP FUNCTION ' || r.sig::text;
    END LOOP;
END
$do$;

CREATE OR REPLACE FUNCTION ${flyway:defaultSchema}."spDeleteSchemaCatalogRule"(
    p_id UUID
) RETURNS TABLE("ID" UUID) AS $$
#variable_conflict use_column
DECLARE
    v_affected_count INTEGER;
BEGIN

    DELETE FROM ${flyway:defaultSchema}."SchemaCatalogRule"
    WHERE "ID" = p_id;

    GET DIAGNOSTICS v_affected_count = ROW_COUNT;

    IF v_affected_count = 0 THEN
        RETURN QUERY SELECT NULL::UUID AS "ID";
    ELSE
        RETURN QUERY SELECT p_id AS "ID";
    END IF;
END;
$$ LANGUAGE plpgsql;
