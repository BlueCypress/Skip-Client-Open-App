# @askskip/ng-client

## 1.0.0

### Major Changes

- c808299: Callbacks run as the requesting user (`callingServerAccessToken` ES256 user JWTs + `SkipCallbackAuthProvider` + HTTP POST/root-field allowlist gate + per-caller entity access metadata) and organization administration moves into Skip Admin (`AI Configuration`, `Credentials`, `API Keys`, and `Members` pages, Remote Operations, `x-skip-admin-token` client-signed assertions, role/deactivation hooks, and daily administrator reconcile).

### Minor Changes

- 5672875: Add the Knowledge Notes tab (`SkipAdminKnowledgeResource`) to Skip Admin along with the `SkipAdmin.ManageKnowledgeNotes` Remote Operation, `/admin/v1/knowledge-notes` client wrappers, and SQL Server / PostgreSQL navigation migrations.

### Patch Changes

- Updated dependencies [5672875]
- Updated dependencies [c808299]
  - @askskip/core-entities@1.0.0
  - @askskip/settings@1.0.0

## 0.4.2

### Patch Changes

- f2576b9: Security hardening for Skip Client Open App (v0.4.2):
  - Restrict Skip callback resolvers (`TestAndProfileQuerySQL`, `TestQuerySQLBatch`, `GetSkipCatalogItems`, `GetSkipQueryCategoryTree`, `ProfileEntityFields`) to the Skip service account API key or `Skip Administrator` role, and clamp `MaxRows` to `1..1000`.
  - Require `Skip Administrator` on `/eval/run` and `/eval/run-prompt` and lower the eval JSON body cap to 10 MB.
  - Enforce structural SQL checks (read-only, table-valued functions, cross-database references), deny per-entity Query fields, and allowlist the 7 Skip Mutation fields for the Skip service account even when no catalog exclusions are configured; filter excluded-entity/field queries from `GetSkipCatalogItems`.
  - Lock `Data-Sharing Level` to full sharing in `@askskip/ng-client` and `@askskip/server` while reduced data-sharing modes are disabled.
  - Remove unused scopes (`agent:execute`, `entity:create/update/delete` on `MJ: Quer*`) from provisioned callback keys.
  - Verify conversation ownership or active approved `MJ: Resource Permissions` shares before loading conversation messages or artifacts.
  - Refuse non-`https:` `skipURL` values (except loopback hosts) before sending Skip API credentials.
  - @askskip/core-entities@0.4.2
  - @askskip/settings@0.4.2

## 0.4.1

### Patch Changes

- Updated dependencies [6f28f48]
  - @askskip/core-entities@0.4.1
  - @askskip/settings@0.4.1

## 0.4.0

### Minor Changes

- bbffe0c: Add conversation attachments support (Skip-Brain#502):

  - `@askskip/types`: add `SkipAPIAttachment` (with `contentWithheld`), `SkipAPIRequest.attachments`, `SkipAPIRequest.allowUploadedFileReads`, `SkipClientCapability.ConversationAttachments`, and the `GetSkipArtifactContent` input/result contracts.
  - `@askskip/settings` & `@askskip/ng-client`: add the org-wide `allowUploadedFileReads` boolean setting (default `true`, fail-closed `false`) and its toggle in Skip Admin's Settings page. When it is off, uploads are still sent: Skip parses them in code and keeps their contents from AI models.
  - `@askskip/server`: forward hydrated `params.inputArtifacts` on `SkipAPIRequest.attachments` (5 MB per-file / 15 MB total inline cap, reference fetch for 5–25 MB), scope `buildInputArtifacts()` to Data Snapshots, and fix the Turn-1 early-return bug in `SkipSDK.buildArtifacts()`.
  - **Data sharing:** below full sharing (`schema-profiles-and-sample-rows`), other agents' outputs and SQL-backed data artifacts are sent as metadata only, marked `contentWithheld: 'data-sharing'`, and Data Snapshot rows are withheld from `artifacts`. A version counts as a user upload when it is linked to a message as `Input` and never as `Output` (`MJ: Conversation Detail Artifacts`; the deprecated `MJ: Conversation Detail Attachments` is not used).
  - **`GetSkipArtifactContent` callback resolver** (new `agent:artifact_read` API scope): only the Skip service account's API key may call it. The required `ConversationID` input must name a conversation the version is linked to and that has a `Running` Skip agent run, and the content is read as the conversation's owner under the same data-sharing rule. **Breaking for Skip-Brain:** a Skip-Brain without Skip-Brain#804 sends no `ConversationID`, so its fetches fail closed.
  - Migrations (SQL Server & PostgreSQL, DML-only): seed the `agent:artifact_read` API scope and its `MJAPI` application ceiling grant.

- a93a767: Add Skip Admin Access page role-permission matrix, Owner-non-exempt first-restriction warning, permission-capability checks, and minimal create/update/delete diffing over `MJ: AI Agent Permissions` (#66).
- dd41a97: Add instance-level entity and field catalog rules (#24). New `skip_client.SchemaCatalogRule`, `EntityCatalogRule` and `EntityFieldCatalogRule` tables (SQL Server and PostgreSQL) hold an include or exclude choice per schema, entity or field. A rule row wins over `entitiesToSend` in `skip.config.cjs` and over MJ's `ScopeDefault`; with no rows, the catalog is unchanged. Rules apply to the entity catalog sent to Skip and to `ProfileEntityFields` (excluded entities are refused, excluded fields are left out), take effect without an MJAPI restart, and fail closed: if the rules cannot be read and none were read before, the request fails instead of sending an unfiltered catalog. Adds the `SkipAdmin.GetEntityCatalogResolution` Remote Operation and the Skip Admin Data Access page logic.
- bab2fe8: Ship the four Skip Admin Angular pages (`Data Access`, `Access`, `Queries`, `Settings`) and activate all tabs in SQL Server and PostgreSQL migrations (#80).

  - **Pages:** built on MemberJunction's own UI: `mj-page-layout` / `mj-page-header` / `mj-page-body`, `mj-tab-nav`, `mj-refresh-button` and `button[mjButton]` from `@memberjunction/ng-ui-components`, and `<mj-loading>` from `@memberjunction/ng-shared-generic` (both new peer dependencies, `^6.1.5`). No Kendo dependency. Saving one section or agent keeps unsaved edits elsewhere, a partly failed save says exactly what was written and keeps what wasn't, and restricting an open agent (or reopening a restricted one) asks for confirmation naming the roles affected.
  - **Catalog:** exclude the `skip_client` Open App schema from Skip's entity catalog by default with source `'app-schema'` (independent of `skip.config.cjs`), while allowing explicit schema or entity Include overrides on the Data Access page.
  - **`SkipAdmin.PromoteSkipQuery`** server-side Remote Operation: only promotes a `Skip/*` query into a different, non-`Skip/*` category; checks every read and `Save()`; copies `MJ: Query Permissions` and `MJ: Query SQLs` while letting MJ extract parameters; creates the copy `Pending` and approves it only after every child row saves; returns `Warnings` (for example, a copy open to every user) and names any copy a failed rollback leaves behind.
  - **Authorization:** all four `SkipAdmin.*` Remote Operations, including the existing `GetExposedQueryCategoryResolution` and `GetEntityCatalogResolution`, now require the Skip Administrator role in addition to their entity permissions. `GetSkipLocalModelSummaries` reads as the calling user and reports `RunView` failures.
  - **`RESOLVER_PATHS`:** `@askskip/server` exports the generated `skip_client` CRUD resolvers so MJAPI adds them to its schema. Without it, every Skip Admin save failed with `Unknown type "Createskipclient…Input"` on hosts that exclude `skip_client` from their own CodeGen. `SKIP_AGENT_ID` is now exported from `@askskip/core`.
  - **Migration `V202612181600__skip_client_crud_grants`** (SQL Server & PostgreSQL): grants on the `skip_client` views and CRUD procedures to `cdp_UI` / `cdp_Developer` / `cdp_Integration`, matching MJ core. Without it, an MJAPI login in those roles could not read or save Skip Admin settings and rules. The PostgreSQL twins of the Skip Admin migrations use the `${mjSchema}` and `${flyway:defaultSchema}` placeholders.

- a586c12: Add Skip Admin Queries page domain logic in `@askskip/ng-client/admin` (`BuildSkipAdminQueryCatalogView`, `CheckQueryPageCapabilities`, `GetSkipQueryMutationGuard`, and `ComputeExposedCategoryOverrideDiff`) for #68. `SkipAdmin.GetExposedQueryCategoryResolution` now also returns the `exposedQueryCategories` config entries that name no existing category.
- 69ce4a4: Add Skip Admin Settings page domain logic in `@askskip/ng-client/admin` (`DATA_SHARING_LEVEL_OPTIONS`, `ParseSettingsFormState`, `ValidateSettingsFormState`, `ComputeSettingsDiff`, `GetSkipLocalDataSharingNotice`, and `CheckSettingsPageCapabilities`) for #69 and #67.
- 5798793: Enforce Skip Admin entity and field catalog exclusions on the SQL, saved queries and RunView reads Skip sends as the Skip Service Account (#81).

  - SQL (`TestQuerySQL`, `TestQuerySQLBatch`, `TestAndProfileQuerySQL`, `ExecuteAdhocQuery`, saved queries) is rendered through MJ's `RenderPipeline`, then read with MJ's `SqlDocument` parser: every table, column reference and `*` is checked against the catalog, and SQL that cannot be read completely is refused.
  - RunView requests sent through MJ's GraphQL RunView fields are checked before they run (`SkipMiddleware.PreRunView`), and excluded fields are removed from the rows they return (`SkipMiddleware.PostRunView`). Reads MJ makes as the Skip user inside other resolvers, such as saving a query, are not affected. `MJ: Queries` stays readable for Skip's save recovery unless a rule excludes it explicitly.
  - Other GraphQL Query fields are refused for the Skip Service Account while any exclusion is active.
  - The default `entitiesToSend.excludeSchemas: ['__mj']` counts as an exclusion, so this enforcement is active on every install, including those with no catalog rule rows.

  **Requires MemberJunction 6.2.2 or later** (`SqlDocument` ships in 6.2.0). The `@memberjunction/*` peer and dependency ranges are now `^6.2.2`.

### Patch Changes

- Updated dependencies [bbffe0c]
- Updated dependencies [f98fbe3]
- Updated dependencies [dd41a97]
- Updated dependencies [bab2fe8]
- Updated dependencies [a586c12]
- Updated dependencies [f5f9be1]
- Updated dependencies [5798793]
  - @askskip/settings@0.4.0
  - @askskip/core-entities@0.4.0
