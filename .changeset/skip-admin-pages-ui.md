---
"@askskip/core": minor
"@askskip/core-entities": minor
"@askskip/server": minor
"@askskip/ng-client": minor
---

Ship the four Skip Admin Angular pages (`Data Access`, `Access`, `Queries`, `Settings`) and activate all tabs in SQL Server and PostgreSQL migrations (#80).

- **Pages:** built on MemberJunction's own UI: `mj-page-layout` / `mj-page-header` / `mj-page-body`, `mj-tab-nav`, `mj-refresh-button` and `button[mjButton]` from `@memberjunction/ng-ui-components`, and `<mj-loading>` from `@memberjunction/ng-shared-generic` (both new peer dependencies, `^6.1.5`). No Kendo dependency. Saving one section or agent keeps unsaved edits elsewhere, a partly failed save says exactly what was written and keeps what wasn't, and restricting an open agent (or reopening a restricted one) asks for confirmation naming the roles affected.
- **Catalog:** exclude the `skip_client` Open App schema from Skip's entity catalog by default with source `'app-schema'` (independent of `skip.config.cjs`), while allowing explicit schema or entity Include overrides on the Data Access page.
- **`SkipAdmin.PromoteSkipQuery`** server-side Remote Operation: only promotes a `Skip/*` query into a different, non-`Skip/*` category; checks every read and `Save()`; copies `MJ: Query Permissions` and `MJ: Query SQLs` while letting MJ extract parameters; creates the copy `Pending` and approves it only after every child row saves; returns `Warnings` (for example, a copy open to every user) and names any copy a failed rollback leaves behind.
- **Authorization:** all four `SkipAdmin.*` Remote Operations, including the existing `GetExposedQueryCategoryResolution` and `GetEntityCatalogResolution`, now require the Skip Administrator role in addition to their entity permissions. `GetSkipLocalModelSummaries` reads as the calling user and reports `RunView` failures.
- **`RESOLVER_PATHS`:** `@askskip/server` exports the generated `skip_client` CRUD resolvers so MJAPI adds them to its schema. Without it, every Skip Admin save failed with `Unknown type "Createskipclient…Input"` on hosts that exclude `skip_client` from their own CodeGen. `SKIP_AGENT_ID` is now exported from `@askskip/core`.
- **Migration `V202612181600__skip_client_crud_grants`** (SQL Server & PostgreSQL): grants on the `skip_client` views and CRUD procedures to `cdp_UI` / `cdp_Developer` / `cdp_Integration`, matching MJ core. Without it, an MJAPI login in those roles could not read or save Skip Admin settings and rules. The PostgreSQL twins of the Skip Admin migrations use the `${mjSchema}` and `${flyway:defaultSchema}` placeholders.
