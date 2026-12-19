---
"@askskip/core-entities": minor
"@askskip/server": minor
"@askskip/ng-client": minor
---

Ship the four Skip Admin Angular pages (`Data Access`, `Access`, `Queries`, `Settings`) and activate all tabs in SQL Server and PostgreSQL migrations (#80).

- Exclude the `skip_client` Open App schema from Skip's entity catalog by default with source `'app-schema'` (independent of `skip.config.cjs`), while allowing explicit schema or entity Include overrides on the Data Access page.
- Add `SkipAdmin.PromoteSkipQuery` server-side Remote Operation so promote-as-copy checks every `RunViews` and `Save()` result, copies `MJ: Query Permissions` and `MJ: Query SQLs` while letting MJ extract parameters automatically, creates copies in `Pending` status before approving, and rolls back on failure.
- Require explicit confirmation naming roles losing access before restricting an open agent on the Access page, preserve unsaved edits across sections on the Data Access page, and propagate `RunView` failures from `SkipAdmin.GetSkipLocalModelSummaries`.
