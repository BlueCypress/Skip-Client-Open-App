---
"@askskip/types": minor
"@askskip/settings": minor
"@askskip/core-entities": minor
"@askskip/core": minor
"@askskip/server": minor
"@askskip/ng-client": minor
---

Enforce Skip Admin entity and field catalog exclusions on the SQL, saved queries and RunView reads Skip sends as the Skip Service Account (#81).

- SQL (`TestQuerySQL`, `TestQuerySQLBatch`, `TestAndProfileQuerySQL`, `ExecuteAdhocQuery`, saved queries) is rendered through MJ's `RenderPipeline`, then read with MJ's `SqlDocument` parser: every table, column reference and `*` is checked against the catalog, and SQL that cannot be read completely is refused.
- RunView requests sent through MJ's GraphQL RunView fields are checked before they run (`SkipMiddleware.PreRunView`), and excluded fields are removed from the rows they return (`SkipMiddleware.PostRunView`). Reads MJ makes as the Skip user inside other resolvers, such as saving a query, are not affected. `MJ: Queries` stays readable for Skip's save recovery unless a rule excludes it explicitly.
- Other GraphQL Query fields are refused for the Skip Service Account while any exclusion is active.
- The default `entitiesToSend.excludeSchemas: ['__mj']` counts as an exclusion, so this enforcement is active on every install, including those with no catalog rule rows.

**Requires MemberJunction 6.2.2 or later** (`SqlDocument` ships in 6.2.0). The `@memberjunction/*` peer and dependency ranges are now `^6.2.2`.
