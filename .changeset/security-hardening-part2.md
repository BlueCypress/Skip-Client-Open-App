---
"@askskip/server": patch
"@askskip/ng-client": patch
---

Security hardening for Skip Client Open App (v0.4.2):
- Restrict Skip callback resolvers (`TestAndProfileQuerySQL`, `TestQuerySQLBatch`, `GetSkipCatalogItems`, `GetSkipQueryCategoryTree`, `ProfileEntityFields`) to the Skip service account API key or `Skip Administrator` role, and clamp `MaxRows` to `1..1000`.
- Require `Skip Administrator` on `/eval/run` and `/eval/run-prompt` and lower the eval JSON body cap to 10 MB.
- Enforce structural SQL checks (read-only, table-valued functions, cross-database references), deny per-entity Query fields, and allowlist the 7 Skip Mutation fields for the Skip service account even when no catalog exclusions are configured; filter excluded-entity/field queries from `GetSkipCatalogItems`.
- Lock `Data-Sharing Level` to full sharing in `@askskip/ng-client` and `@askskip/server` while reduced data-sharing modes are disabled.
- Remove unused scopes (`agent:execute`, `entity:create/update/delete` on `MJ: Quer*`) from provisioned callback keys.
- Verify conversation ownership or active approved `MJ: Resource Permissions` shares before loading conversation messages or artifacts.
- Refuse non-`https:` `skipURL` values (except loopback hosts) before sending Skip API credentials.
