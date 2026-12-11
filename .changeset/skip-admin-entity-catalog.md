---
"@askskip/server": minor
"@askskip/core-entities": minor
"@askskip/ng-client": minor
---

Add instance-level entity and field catalog rules (#24). New `skip_client.SchemaCatalogRule`, `EntityCatalogRule` and `EntityFieldCatalogRule` tables (SQL Server and PostgreSQL) hold an include or exclude choice per schema, entity or field. A rule row wins over `entitiesToSend` in `skip.config.cjs` and over MJ's `ScopeDefault`; with no rows, the catalog is unchanged. Rules apply to the entity catalog sent to Skip and to `ProfileEntityFields` (excluded entities are refused, excluded fields are left out), take effect without an MJAPI restart, and fail closed: if the rules cannot be read and none were read before, the request fails instead of sending an unfiltered catalog. Adds the `SkipAdmin.GetEntityCatalogResolution` Remote Operation and the Skip Admin Data Access page logic.
