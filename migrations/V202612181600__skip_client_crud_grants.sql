-- ============================================================================
-- Skip Client Open App — grants on the skip_client views and CRUD procedures
--
-- The CodeGen output baked into the earlier skip_client migrations omitted the
-- GRANT statements MJ CodeGen writes for every entity. MJAPI connects with a
-- login in the cdp_* roles (e.g. MJ_Connect), so without them every Skip Admin
-- save fails with "The EXECUTE permission was denied on the object
-- 'spCreate…'". Same grant matrix as MJ core: views to UI/Developer/
-- Integration, create/update/delete procedures to Developer/Integration.
--
-- Idempotent: GRANT is a no-op when the permission already exists.
-- ============================================================================

GRANT SELECT ON [${flyway:defaultSchema}].[vwSettings] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateSetting] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateSetting] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteSetting] TO [cdp_Developer], [cdp_Integration];

GRANT SELECT ON [${flyway:defaultSchema}].[vwExposedQueryCategories] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateExposedQueryCategory] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateExposedQueryCategory] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteExposedQueryCategory] TO [cdp_Developer], [cdp_Integration];

GRANT SELECT ON [${flyway:defaultSchema}].[vwSchemaCatalogRules] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateSchemaCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateSchemaCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteSchemaCatalogRule] TO [cdp_Developer], [cdp_Integration];

GRANT SELECT ON [${flyway:defaultSchema}].[vwEntityCatalogRules] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateEntityCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateEntityCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteEntityCatalogRule] TO [cdp_Developer], [cdp_Integration];

GRANT SELECT ON [${flyway:defaultSchema}].[vwEntityFieldCatalogRules] TO [cdp_UI], [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spCreateEntityFieldCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spUpdateEntityFieldCatalogRule] TO [cdp_Developer], [cdp_Integration];
GRANT EXECUTE ON [${flyway:defaultSchema}].[spDeleteEntityFieldCatalogRule] TO [cdp_Developer], [cdp_Integration];
