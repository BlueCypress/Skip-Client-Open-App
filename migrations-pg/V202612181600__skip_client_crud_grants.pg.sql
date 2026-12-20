-- ============================================================================
-- MemberJunction PostgreSQL Migration — V202612181600__skip_client_crud_grants.sql
-- Hand-ported counterpart of the SQL Server migration of the same name.
--
-- Skip Client Open App — grants on the skip_client tables, views and CRUD functions
--
-- The CodeGen output baked into the earlier skip_client migrations omitted the
-- grants. PostgreSQL functions run with the caller's rights, so the cdp_* roles
-- also need schema USAGE and table privileges, as in MJ core's PG baseline.
--
-- Idempotent: GRANT is a no-op when the privilege already exists.
-- ============================================================================

GRANT USAGE ON SCHEMA "skip_client" TO "cdp_UI", "cdp_Developer", "cdp_Integration";
GRANT SELECT ON ALL TABLES IN SCHEMA "skip_client" TO "cdp_UI";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "skip_client" TO "cdp_Developer", "cdp_Integration";

GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spCreateSetting" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spUpdateSetting" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spDeleteSetting" TO "cdp_Developer", "cdp_Integration";

GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spCreateExposedQueryCategory" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spUpdateExposedQueryCategory" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spDeleteExposedQueryCategory" TO "cdp_Developer", "cdp_Integration";

GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spCreateSchemaCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spUpdateSchemaCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spDeleteSchemaCatalogRule" TO "cdp_Developer", "cdp_Integration";

GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spCreateEntityCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spUpdateEntityCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spDeleteEntityCatalogRule" TO "cdp_Developer", "cdp_Integration";

GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spCreateEntityFieldCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spUpdateEntityFieldCatalogRule" TO "cdp_Developer", "cdp_Integration";
GRANT EXECUTE ON FUNCTION ${flyway:defaultSchema}."spDeleteEntityFieldCatalogRule" TO "cdp_Developer", "cdp_Integration";
