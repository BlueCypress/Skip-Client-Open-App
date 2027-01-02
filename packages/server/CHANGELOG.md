# @askskip/server

## 1.0.0

### Major Changes

- c808299: Callbacks run as the requesting user (`callingServerAccessToken` ES256 user JWTs + `SkipCallbackAuthProvider` + HTTP POST/root-field allowlist gate + per-caller entity access metadata) and organization administration moves into Skip Admin (`AI Configuration`, `Credentials`, `API Keys`, and `Members` pages, Remote Operations, `x-skip-admin-token` client-signed assertions, role/deactivation hooks, and daily administrator reconcile).

### Minor Changes

- 5672875: Add the Knowledge Notes tab (`SkipAdminKnowledgeResource`) to Skip Admin along with the `SkipAdmin.ManageKnowledgeNotes` Remote Operation, `/admin/v1/knowledge-notes` client wrappers, and SQL Server / PostgreSQL navigation migrations.

### Patch Changes

- Updated dependencies [5672875]
- Updated dependencies [c808299]
  - @askskip/types@1.0.0
  - @askskip/core-entities@1.0.0
  - @askskip/core@1.0.0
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
  - @askskip/core@0.4.2
  - @askskip/core-entities@0.4.2
  - @askskip/settings@0.4.2
  - @askskip/types@0.4.2

## 0.4.1

### Patch Changes

- 6f28f48: Add server-evaluated `callerPermissions` (`isSkipAdministrator`, `canApproveKnowledge`, `callerEmail`) gated strictly on `Skip Administrator` for Skip Knowledge & Note Taker, plus MJ 6.3+ Canon export remote operation (`SkipAdmin.ExportSkipKnowledgeToCanon`) and service-account Canon snapshot catalog sync.
- Updated dependencies [6f28f48]
  - @askskip/types@0.4.1
  - @askskip/core-entities@0.4.1
  - @askskip/core@0.4.1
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

- f98fbe3: Add the `skip_client.ExposedQueryCategory` table: per-category overrides (`IsExposed`) applied on top of `exposedQueryCategories` in `skip.config.cjs` (or the built-in defaults), where the nearest ancestor's row wins and no rows means no change. Overrides are read as the Skip service account and take effect on the next request, without restarting MJAPI. The `SkipAdmin.GetExposedQueryCategoryResolution` Remote Operation returns each category's effective exposure and what decided it, for the Skip Admin queries page (#68).
- dd41a97: Add instance-level entity and field catalog rules (#24). New `skip_client.SchemaCatalogRule`, `EntityCatalogRule` and `EntityFieldCatalogRule` tables (SQL Server and PostgreSQL) hold an include or exclude choice per schema, entity or field. A rule row wins over `entitiesToSend` in `skip.config.cjs` and over MJ's `ScopeDefault`; with no rows, the catalog is unchanged. Rules apply to the entity catalog sent to Skip and to `ProfileEntityFields` (excluded entities are refused, excluded fields are left out), take effect without an MJAPI restart, and fail closed: if the rules cannot be read and none were read before, the request fails instead of sending an unfiltered catalog. Adds the `SkipAdmin.GetEntityCatalogResolution` Remote Operation and the Skip Admin Data Access page logic.
- 305a331: Add Skip Admin groundwork (#64): Skip Administrator supplementary role, Skip Admin MJ Application (`SchemaAutoAddNewEntities = skip_client`, Pending nav items), PostgreSQL migration twin, shared `mj.config.cjs` with `PermissionDefaults`, `@askskip/core-entities` and `@askskip/ng-client` packages, `GetSkipServiceUser()`, and teardown cleanup.
- bab2fe8: Ship the four Skip Admin Angular pages (`Data Access`, `Access`, `Queries`, `Settings`) and activate all tabs in SQL Server and PostgreSQL migrations (#80).

  - **Pages:** built on MemberJunction's own UI: `mj-page-layout` / `mj-page-header` / `mj-page-body`, `mj-tab-nav`, `mj-refresh-button` and `button[mjButton]` from `@memberjunction/ng-ui-components`, and `<mj-loading>` from `@memberjunction/ng-shared-generic` (both new peer dependencies, `^6.1.5`). No Kendo dependency. Saving one section or agent keeps unsaved edits elsewhere, a partly failed save says exactly what was written and keeps what wasn't, and restricting an open agent (or reopening a restricted one) asks for confirmation naming the roles affected.
  - **Catalog:** exclude the `skip_client` Open App schema from Skip's entity catalog by default with source `'app-schema'` (independent of `skip.config.cjs`), while allowing explicit schema or entity Include overrides on the Data Access page.
  - **`SkipAdmin.PromoteSkipQuery`** server-side Remote Operation: only promotes a `Skip/*` query into a different, non-`Skip/*` category; checks every read and `Save()`; copies `MJ: Query Permissions` and `MJ: Query SQLs` while letting MJ extract parameters; creates the copy `Pending` and approves it only after every child row saves; returns `Warnings` (for example, a copy open to every user) and names any copy a failed rollback leaves behind.
  - **Authorization:** all four `SkipAdmin.*` Remote Operations, including the existing `GetExposedQueryCategoryResolution` and `GetEntityCatalogResolution`, now require the Skip Administrator role in addition to their entity permissions. `GetSkipLocalModelSummaries` reads as the calling user and reports `RunView` failures.
  - **`RESOLVER_PATHS`:** `@askskip/server` exports the generated `skip_client` CRUD resolvers so MJAPI adds them to its schema. Without it, every Skip Admin save failed with `Unknown type "Createskipclient…Input"` on hosts that exclude `skip_client` from their own CodeGen. `SKIP_AGENT_ID` is now exported from `@askskip/core`.
  - **Migration `V202612181600__skip_client_crud_grants`** (SQL Server & PostgreSQL): grants on the `skip_client` views and CRUD procedures to `cdp_UI` / `cdp_Developer` / `cdp_Integration`, matching MJ core. Without it, an MJAPI login in those roles could not read or save Skip Admin settings and rules. The PostgreSQL twins of the Skip Admin migrations use the `${mjSchema}` and `${flyway:defaultSchema}` placeholders.

- a586c12: Add Skip Admin Queries page domain logic in `@askskip/ng-client/admin` (`BuildSkipAdminQueryCatalogView`, `CheckQueryPageCapabilities`, `GetSkipQueryMutationGuard`, and `ComputeExposedCategoryOverrideDiff`) for #68. `SkipAdmin.GetExposedQueryCategoryResolution` now also returns the `exposedQueryCategories` config entries that name no existing category.
- 882c6b2: Add `SkipDataSharingLevel` / `SkipAPIRequest.dataSharingLevel` and the `skip_client.Setting` table. Org-wide Skip Client settings are read as the Skip service account on each Skip request, and the client's profile resolvers honor the data-sharing level (#69).
- f5f9be1: Add the opt-in Skip Local settings (`#67` L1/L3/L4/L5): `enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`, `skipLocalMaxRows` (default 100, 1-500) and `skipLocalColumnMaxLength` (50-250), with the policy helpers that decide which sub-agents and tools may run and that cap returned rows. Both tools stay off unless Skip Local is on and the data-sharing level allows rows. The helpers are not wired into `SkipLocalAgent` yet; that follows `#50`.

  New package `@askskip/settings` holds the setting keys, defaults and bounds and the one parser and validator the server and the Skip Admin Settings page share. Setting keys match in any letter case when read, and every `Skip Client: Settings` row is now validated on save (known key, written exactly as defined, valid value).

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
- Updated dependencies [305a331]
- Updated dependencies [bab2fe8]
- Updated dependencies [a586c12]
- Updated dependencies [882c6b2]
- Updated dependencies [f5f9be1]
- Updated dependencies [5798793]
  - @askskip/types@0.4.0
  - @askskip/settings@0.4.0
  - @askskip/core-entities@0.4.0
  - @askskip/core@0.4.0

## 0.3.12

### Patch Changes

- f2d3437: Describe Skip's artifacts by their component when Skip sends no description.

  - `@askskip/server`: `mapArtifactRequestToDirective` fills in whatever Skip's `artifactRequest` leaves out from the component: the name from its title (else its name), the description from its description, else from its requirements' opening paragraph (a draft awaiting review has no description yet). When Skip sends no `artifactRequest` at all, the step carries a `version-source` directive without a target, which only names and describes the artifact: MJ still versions the run's `sourceArtifactId`, or follows its usual chain. MJ no longer describes these artifacts as "Payload returned by Skip".

- 9a3e991: Build against MemberJunction 6.3.

  - `@askskip/server`: `metadataHints` now imports the `ExtractedField` type from `@memberjunction/core-entities-server/dist/custom/query-extraction/index.js`, the same path as `EnrichFieldTypesFromEntityMetadata`, instead of from `.../query-extraction/types.js`. From 6.3 the package's `exports` map lists only that one `query-extraction` path, so TypeScript could not resolve the `types.js` import. MJ 6.1 and 6.2 have no `exports` map and resolve both paths as before.
  - @askskip/core@0.3.12
  - @askskip/types@0.3.12

## 0.3.11

### Patch Changes

- 05b73ba: Add structured errors for requests that reach an organization's Skip spending limits.

  - `@askskip/types`: `SkipErrorType.spend_limit`, with `SkipErrorCode.request_cost_cap_reached` (Skip stopped the request at the organization's cost cap for one request) and `SkipErrorCode.monthly_spend_limit_reached` (Skip refused the request before running it because the organization has spent its monthly limit). Skip sends these instead of `component` / `execution_failed` and `validation` / `rate_limit_exceeded`, so clients can recognize a spending limit without parsing the message.
  - `@askskip/server`: `SkipSDK` recognizes `spend_limit`, logs it, and does not retry it automatically, since a retry would reach the same limit. The user-facing explanation still comes from the response's system message.

- Updated dependencies [05b73ba]
  - @askskip/types@0.3.11
  - @askskip/core@0.3.11

## 0.3.10

### Patch Changes

- 352d237: Chat requests send the entity and query catalogs by reference: one manifest hash per kind (`catalogRefs`) instead of the full catalogs. When Skip doesn't hold a manifest it answers `catalog_miss`, and the SDK resends the manifest plus only the items that changed since the last manifest Skip accepted (every item once per MJAPI process). If Skip still lacks items it lists them, and the SDK sends exactly those; after two resends it falls back to the full catalogs. On More Cheese an unchanged turn drops from about 680 KB (gzipped) to about 8 KB.

  **Requires a Skip Brain that understands `catalogRefs`.** Upgrade only after Skip has released it. `catalogByReference: false` in `skip.config.cjs` sends the full catalogs as before. Eval runs (`/eval/run`) always send the full catalogs.

  New: `@askskip/types/catalog` (canonical form, hashing, verification), `SkipErrorCode.catalog_miss`, `SkipRetryAction.resend_catalog`.

- b1b6be6: The SDK no longer sends query properties Skip never reads: `QualityRank`, `EmbeddingModelID`, `EmbeddingModelName`, `SQLDialectID`, `UsesTemplate`, `CacheEnabled`, `CacheMaxSize`, `CacheTTLMinutes` and `CacheValidationSQL`. `IsApproved` and `CategoryID` are still sent. On `SkipQueryInfo` those members are now optional and deprecated, so `SkipQueryInfo` no longer implements MJ's `IQueryInfoBase`, which requires some of them.
- 529972d: The query catalog sent to Skip now carries only the exposed queries: Approved queries under `Golden-Queries`, `MJ/Lists` and `MJ/Tags`, configurable with `exposedQueryCategories` in `skip.config.cjs`. Skip fetches any other query it needs with `GetSkipCatalogItems`. The `queryCatalog` request field (every query's name and category path) is no longer sent; Skip no longer reads it. Requires the Skip Brain release with the query catalog callbacks.
- 79bb558: Two callbacks Skip uses for queries its catalog doesn't carry. `GetSkipCatalogItems` returns queries by ID or by name and category path, in any status, as catalog items (the same canonical content and hash as the query catalog); a query that isn't found is reported, not thrown. `GetSkipQueryCategoryTree` returns every category at or under a path with how many queries each holds, for naming a new query; no query names are returned. Both need `entity:read` on `MJ: Queries`, which the Skip callback key already has, so no new scope or migration.
- dc9ce5d: **Security:** the SDK no longer sends the host's AI provider keys to Skip. Every chat request carried the MJAPI's OpenAI, Anthropic, Gemini, Groq, Mistral and Cerebras keys in `apiKeys`; Skip never used them (it runs each request with the organization's own credentials, stored in Skip). `SkipAPIRequest.apiKeys` and `SkipAPILearningCycleRequest.apiKeys` are now optional and deprecated. Works with every Skip Brain version: none read the field.
- db3e510: The SDK no longer sends each approved query's `EmbeddingVector` to Skip. Skip never read it (it embeds queries itself), and on More Cheese it was about 750,000 characters of every request. `EmbeddingModelID` and `EmbeddingModelName` are still sent.
- Updated dependencies [352d237]
- Updated dependencies [b1b6be6]
- Updated dependencies [529972d]
- Updated dependencies [79bb558]
- Updated dependencies [dc9ce5d]
- Updated dependencies [db3e510]
  - @askskip/types@0.3.10
  - @askskip/core@0.3.10

## 0.3.9

### Patch Changes

- a76c8e2: `TestAndProfileQuerySQL` profiles a small result from the rows the test already fetched instead of running the candidate query a second time. With `Profile` set, the test leg fetches up to 1,002 rows; when the result has 1,001 rows or fewer, the same statistics the SQL aggregate pass computes (distinct, null, blank, numeric range, non-zero, placeholder and date range counts, with SQL Server's case- and trailing-space-insensitive text comparison) are computed in memory, and the profile query is not run. Larger results keep the SQL profile pass. The caller still receives at most the `MaxRows` rows it asked for; the extra rows never leave the client's server. On ACR, a profiled Test SQL over a composed ground truth query paid ~20 s for the test plus a 15 s profile timeout and got no statistics; it now runs the query once. No new scope and no migration.
- Updated dependencies [a76c8e2]
  - @askskip/types@0.3.9
  - @askskip/core@0.3.9

## 0.3.8

### Patch Changes

- fdac954: Add `TestQuerySQLBatch`: up to 50 transient `TestQuerySQL` requests in one GraphQL call, run in order on the caller's request context and returned one result per item in the same order. Each item goes through MJ's own `TestQuerySQL` resolver, so it is authorized (`query:test`), executed on the read-only connection and capped by `MaxRows` exactly as a standalone call, and an item that fails reports its own error without failing the others. A batch over the limit, a key without `query:test`, or a missing read-only connection refuses the batch as a whole. New exports in `@askskip/types`: `TestQuerySQLInput`, `TestQuerySQLResult`, `TestQuerySQLBatchInput`, `TestQuerySQLBatchResult` and `TEST_QUERY_SQL_BATCH_MAX_ITEMS`. No new scope and no migration.
- Updated dependencies [fdac954]
  - @askskip/types@0.3.8
  - @askskip/core@0.3.8

## 0.3.7

### Patch Changes

- a1ba787: The Skip callback URL now reaches MJAPI behind a CDN. When `MJAPI_PUBLIC_URL` is a bare origin and GraphQL is served under `GRAPHQL_ROOT_PATH` (for example `/api/`, with the site root serving the web app), the callback is the origin plus that path instead of the bare origin, which answered Skip's calls with the web app's HTML. A public URL that already names a path is used as given. New export: `buildSkipCallbackURL` in `@askskip/core`, used by both the SDK and the boot log line.
- Updated dependencies [a1ba787]
  - @askskip/types@0.3.7
  - @askskip/core@0.3.7

## 0.3.6

### Patch Changes

- 3ea1033: Add `ProfileEntityFields`: per-entity row counts and column statistics (coverage, blank text, zero numbers, placeholder dates, lengths, bounds; PostgreSQL cardinality), computed through the BaseView, sampled on large tables, bounded at the database and cached in memory with weekly refresh and failure backoff. `TestAndProfileQuerySQL` gains `zeroCount`, `blankCount`, `sentinelCount` and placeholder-free `minDate`/`maxDate`, leaves long text out of `COUNT(DISTINCT)`, and bounds its statement. Requires MemberJunction 6.1.5 or later.
- Updated dependencies [3ea1033]
  - @askskip/types@0.3.6
  - @askskip/core@0.3.6

## 0.3.5

### Patch Changes

- 0222de8: Make the agent eval timeout configurable, and stop it failing at 300 seconds.

  - `@askskip/core`:
    - New `evalRunAgentTimeoutMs` in `skip.config.cjs`. It defaults to 10 minutes; a value that is not a positive number is logged and replaced with the default.
    - New exports: `DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS` and `resolveEvalRunAgentTimeoutMs()`.
  - `@askskip/server`:
    - `SkipSDK.evalRunAgent()` sends its request with a dispatcher whose header and body timeouts match that value, plus an `AbortSignal` with the same limit.
    - Before this, Node's fetch gave up after its 300-second wait for response headers, and long agent evals were reported as `fetch failed` while Skip was still running them.
    - A timeout now returns an error that names the limit and the setting.
    - Adds `undici` as a dependency.

- ecf7efb: Add a structured error for requests Skip stops at its time limit.

  - `@askskip/types`: `SkipErrorType.timeout` and `SkipErrorCode.request_timeout`. Skip sends these when a request exceeds its processing time limit or its maximum age, instead of `unknown` / `execution_failed`, so clients can recognize a timeout without parsing the message.
  - `@askskip/server`: `SkipSDK` recognizes `request_timeout`, logs it as a timeout, and does not retry it automatically — the same request would very likely run out of time again. The user-facing explanation still comes from the response's system message.

- 72d9267: Build the Skip entity payload once per process, refresh it when entity scope changes at runtime, and stop querying the database for field values.

  **No more 15-minute rebuild.** The entity payload is a projection of MJ metadata. Everything in it
  except scope comes from CodeGen: descriptions, organic keys and value lists. A schema change means
  CodeGen and an MJAPI restart, and the restart clears the cache. The old wall-clock expiry made a
  busy server rebuild a full copy of the catalog roughly four times an hour, for changes that cannot
  happen without a restart.

  **Runtime scope changes still reach Skip.** The SDK subscribes to the MJGlobal event stream for
  saves, deletes and remote invalidations of `MJ: Entities` and `MJ: Entity Fields` rows, the
  records that hold entity and field `ScopeDefault`. MJ refreshes its own metadata on a debounce
  after such a write. The SDK therefore rebuilds once the provider has swapped in its refreshed
  metadata, not on the event itself, which would rebuild from the old metadata. Hosts need no
  wiring. `SkipSDK.InvalidateEntitiesCache()` and the per-call `forceEntityRefresh` remain as manual
  levers.

  **Field values come from metadata only.** The SDK no longer runs a `SELECT DISTINCT` per field or
  reads the legacy `ValuesToPackWithSchema` setting. Each field's `EntityFieldValues` are sent as
  CodeGen maintains them, parsed from CHECK constraints or taken from value lists in
  `additionalSchemaInfo`. This removes the database sweep from every build. Each value's own `Code`
  is now sent instead of a copy of its `Value`. Fields that previously got data-sampled values (`All`
  or `ListOrUserEntry`) now carry only their declared values.

  The build is now synchronous and in memory. A build that throws, or that runs before the provider
  has loaded any metadata, is not cached and is retried on the next request.

- Updated dependencies [0222de8]
- Updated dependencies [ecf7efb]
  - @askskip/types@0.3.5
  - @askskip/core@0.3.5

## 0.3.4

### Patch Changes

- 135157a: Forward Skip's `artifactRequest` to MemberJunction as a per-step `artifactDirective` (Skip-Brain #529), and tell Skip which client features it can rely on.

  - `@askskip/types`: `SkipAPIClarifyingQuestionResponse.artifactRequest` — a clarifying question (e.g. PRD review) now says whether its draft payload belongs to a new artifact or versions an existing one.
  - `@askskip/types`: `SkipAPIRequest.clientCapabilities` and `SkipAPIRequest.skipSDKVersion`, plus the `SkipClientCapability` names. Skip treats an absent `clientCapabilities` as an older client and does not rely on any capability.
  - `@askskip/types`: `SkipAPIArtifactRequest.name` and `.description` are optional, so Skip can omit them instead of sending placeholder text — MJ then names a new artifact from its content.
  - `@askskip/server`: `SkipProxyAgent` maps `new_artifact` → `create-new` and `new_artifact_version` → `version-source` (+ `targetArtifactId`) on both `analysis_complete` and `clarifying_question`, so a same-conversation new component is no longer saved as version N of the previous artifact, and a retargeted modify versions the right artifact.
  - `@askskip/server`: `SkipSDK` sends `clientCapabilities: ['artifactDirective']` and its own package version on every request.

  **Requires MemberJunction 6.1.4 or later.** The `@memberjunction/*` peers of `@askskip/core` and `@askskip/server` are now `^6.1.4`, and `mjVersionRange` follows. Hosts on MJ 5.x stay on `@askskip/*` 0.3.3 and must upgrade MJ before taking this release.

- Updated dependencies [135157a]
  - @askskip/types@0.3.4
  - @askskip/core@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [ca9adad]
  - @askskip/core@0.3.3
  - @askskip/types@0.3.3

## 0.3.2

### Patch Changes

- 9a56d6e: Support per-environment Skip component registries, so components built against a non-production brain keep resolving to that brain.

  A component spec stores the _name_ of the registry it came from, and MJ resolves that name to a URI at render time (`ComponentRegistryResolver.getRegistryByName` matches on `Name`). Every brain previously published under the single name `Skip`, and the client's one `Skip` registry record had its URI rewritten on each boot to follow `ASK_SKIP_URL`. The name therefore denoted "whatever brain this client currently points at" rather than a specific server, so flipping `ASK_SKIP_URL` back to production silently invalidated every component generated against stage or a local brain — they resolved to production and 404'd.

  The brain now reports which registry name it publishes under via `GET /registry/api/v1/registry`, and the SDK reads it rather than deriving it. Deriving client-side would be guessing: a URL is not an identity, and independent derivation on both sides lets them disagree silently, producing `Registry not found: <name>` with no obvious cause. An unreachable brain, or one predating this field, yields the production default — the previous behavior.

  - `fetchSkipRegistryName()` asks the brain for its registry name, returning `null` on any failure so callers leave existing records alone rather than creating a wrongly-named one.
  - `REGISTRY_URI_OVERRIDE_<NAME>` and `REGISTRY_API_KEY_<NAME>` are now derived from the registry name via `deriveRegistryEnvVarSuffix()`, mirroring MJ's own derivation (uppercase, non-alphanumerics to `_`). Previously both were hardcoded to the production spelling, which MJ would never read on a non-production instance. Note that names must stay distinct _after_ this transformation — `Skip-Stage` and `Skip_Stage` both derive to `SKIP_STAGE`.
  - `DEFAULT_SKIP_REGISTRY_NAME` moves to `@askskip/types` (re-exported from `@askskip/core`, so importers are unaffected). The Skip brain repository already depends on that package and falls back to the same default independently — the brain when `SKIP_REGISTRY_NAME` is unset, the SDK when the brain reports no name. Two literals could drift, and they would only disagree visibly as `Registry not found` at render time. Nothing else about registry naming is shared: the `SKIP_REGISTRY_NAME` variable is read by the brain alone, and the env-var derivation is used by the SDK alone, so both stay where they are used.
  - `deriveSkipRegistryID()` gives each registry name a deterministic record ID, so setup is idempotent and a future promotion has a known target to repoint `__mj.Component.SourceRegistryID` at. Production resolves to the legacy pinned GUID (`B2F8C247-…`) — the same one MJ core seeded and still tombstones — so existing installs are untouched.
  - `ensureSkipComponentRegistry()` now looks up by exact name without capping at one row, and reports rather than repairs two shapes it cannot safely fix: duplicate names, and a record whose ID is not the expected one. `ComponentRegistry.Name` has no unique constraint at either the SQL or entity-metadata layer, and MJ's resolver picks the first `.find()` match, so duplicates resolve arbitrarily. A record's primary key is not rewritten because `FK_Component_SourceRegistry` references it.
  - The uninstall filter now covers the whole `Skip-*` family, so uninstalling from a stage- or local-pointed instance does not strand its registry record.

  - The production `Skip` registry record now self-heals. Once each environment publishes under its own name, `Skip` means production and nothing else, so its URI should always be the production one. Instances upgraded from the single-registry era will not have that: their `Skip` row was rewritten on every boot to follow `ASK_SKIP_URL`, so any client ever pointed at stage or a laptop still has that host stored, and name-scoped lookup means nothing revisits it. `healProductionRegistryIfUnused()` restores it on every boot where this instance publishes under a different name — the first boot after upgrading repairs the row, every later boot is a no-op. An explicit `REGISTRY_URI_OVERRIDE_SKIP` is always respected, and an instance genuinely using `Skip` is left to the normal resolution order.
  - Registry reconciliation is now driven by use rather than by startup alone. The registry name belongs to the brain, so the client must ask for it — and asking only at boot is not enough in practice: MJAPI and the Skip API are routinely started hours apart locally, and a brain can be down for a maintenance window. A retry with any fixed cap fails both, since the cap either expires before the brain returns or polls a dead host for the life of the process. Instead, every successful `SkipSDK.chat()` call — proof the brain is up _right now_ — triggers a fire-and-forget reconcile if startup did not already succeed, and re-checks the reported name at most every 5 minutes so a rename while the client is running is picked up without a restart. A client that never uses Skip never makes a call. Ordering works out on its own: a chat request does not need the registry record, and a component must be generated before it can be rendered.
  - The registry API key is now stored as a `Component Registry: <Name>` credential. MJ resolves a registry's key as `REGISTRY_API_KEY_<ID>` → `REGISTRY_API_KEY_<NAME>` → `mj.config.cjs` → credential store; the first two are process environment, set only when the client reached the brain at startup. Since every Skip registry route requires authentication, that made _rendering_ depend on boot order — a client started before the Skip API would 401 on every component fetch for the rest of the process, even after the brain came up. The credential is read at fetch time and survives restarts, removing the dependency. It reconciles rather than creates-once, so a corrected `ASK_SKIP_API_KEY` is not shadowed by a stale stored value; environment still outranks it at resolution time.
  - `SKIP_REGISTRY_NAME` set in the _client's_ environment is now reported. It configures the brain, and the client never reads it, so setting it here was previously a silent no-op that reads as the feature being broken.
  - Skip registry records this instance is not using are reported at boot and never deleted. A mistyped or since-corrected registry name leaves a record behind, and components generated while it was configured are stamped with that name permanently — they resolve only for as long as the record exists, so removing it silently breaks them.
  - An unreachable brain no longer causes registry changes. `resolveRegistryName()` now returns `null` for "unknown" instead of collapsing to the production default, and the client then derives no `REGISTRY_*` variables and touches no registry records for that boot. Previously a brain that was merely slow to start would make a client pointed at a local brain manage the _production_ `Skip` record and rewrite its URI to `localhost` — the exact drift this release exists to eliminate, reachable through an ordinary transient outage.

  No migration ships with this change and none is needed: the production GUID is already canonical in every install, and the per-environment registries do not exist yet, so they are created correctly from the start.

  Production behavior is unchanged end to end — an unset registry name resolves to `Skip`, the legacy GUID, and the existing env var spellings.

- 9ac7382: Declare `express`, `type-graphql` and `graphql-type-json` in `@askskip/server`.

  The package imported all three without declaring any of them. npm's flat `node_modules` hid
  that — the host's copies were visible to us by accident — but pnpm gives a package only what it
  declares, so `tsc` failed with TS2307 on all three and the package could not build as a member
  of a pnpm workspace (how MJ 6.x and `mj dev workspace` install it).

  They are declared as `peerDependencies`, alongside the `@memberjunction/*` entries, because they
  must be the MJ host's own copies: the Router we mount belongs to the host's express app, our
  resolver's decorators must write into the type-graphql metadata storage the host's schema is
  built from, and `GraphQLJSONObject` must come from the host's graphql realm. `@types/express`
  is added as a devDependency for the type-only import. No new package enters the dependency tree.

- Updated dependencies [9a56d6e]
- Updated dependencies [9ac7382]
  - @askskip/types@0.3.2
  - @askskip/core@0.3.2

## 0.3.1

### Patch Changes

- 44067ad: Fix a broad sweep of defects found in a full code review:

  - **Config**: a broken `skip.config.cjs` is now reported loudly (`LogError` with the path) and stops the directory walk instead of being silently treated as absent — a syntax error can no longer silently revert `enableEval`/`entitiesToSend` to defaults or load an ancestor directory's config. The loader also logs which file it loaded and probes the filesystem root.
  - **Callback URL**: `callingServerURL` now honors MJServer's loaded `configInfo` (mj.config.cjs > env > defaults) instead of env vars only, and the advertised URL is logged at boot.
  - **Callback keys**: a key whose scope assignment fails is deleted and the SDK falls back to the legacy key (previously a permanently-wedged zero-scope key was delivered to Skip); the middleware's boot scope check is derived from the provisioner's required-scope list (it had drifted, missing the `entity:*` scopes); the raw key is no longer re-sent on every request after delivery is confirmed; key labels are normalized against trailing-slash URL drift.
  - **SSE transport**: a flat queue error as the final stream event no longer throws a TypeError or wrongly confirms callback-key delivery; premature stream close is a transport failure instead of a silent partial success; gzip streams can no longer hang forever on a mid-stream connection reset.
  - **Eval endpoints**: `evalRunAgent`/`evalRunPrompt` now resolve the API key from the credential store like `chat()` does, instead of sending an empty `x-api-key` when `ASK_SKIP_API_KEY` is unset.
  - **Agent**: `Error`-role conversation rows are excluded from transcripts sent to Skip (they corrupted retries and the truncation window); answers to clarifying questions are sent as `clarify_question_response` instead of `initial_request`; `SkipAgentContext.conversationId` is honored; component options are selected by best `AIRank`; `hiddenToUser` messages can no longer surface as completion text; ~1,100 lines of dead demo-spec code removed.
  - **Hardening**: caller-supplied conversation/run IDs are validated as UUIDs before SQL filter interpolation; one failed entity no longer poisons the cached metadata payload with `null`; concurrent cold-start requests share one entity refresh instead of each launching a full sweep; entity field values are deduplicated by value.
  - **Install lifecycle**: re-running setup updates the stored "Skip API Key" credential instead of failing on the unique constraint and discarding the operator's key; a blank entry keeps the existing key (and the prompt no longer displays it); teardown removes the credential.

- Updated dependencies [44067ad]
  - @askskip/types@0.3.1
  - @askskip/core@0.3.1

## 0.3.0

### Minor Changes

- f3512d3: Support MemberJunction 6.1 **in addition to** 5.51 — this is an additive compatibility widening, not a migration.

  PR #21 widened `mj-app.json` `mjVersionRange` to `>=5.51.0 <7.0.0` so the manifest would accept a 6.x host, but no release was cut afterwards — the `v0.1.0` tag still carries `>=5.51.0 <6.0.0`, and `mj app install` resolves an app's manifest at its release tag, not at `next`. It was also only half the fix: all 25 `@memberjunction/*` specifiers still demanded 5.x, so on a 6.1 host `npm ci` failed with ERESOLVE regardless of what the manifest claimed.

  Every consumer-facing `@memberjunction/*` range becomes `^5.51.0 || ^6.1.0-edge.4`. A single span such as `>=5.51.0 <7.0.0` cannot work here: node-semver only matches a prerelease when the range carries a comparator with that same `major.minor.patch`, so `6.1.0-edge.4` fails every plain span. The union is the narrowest expression that admits 5.51.x, 6.1.0-edge.4, and stable 6.x alike. `devDependencies` stay pinned at `^6.1.0-edge.4` — build toolchain only, invisible to consumers.

  `mjVersionRange` stays at `>=5.51.0 <7.0.0` (as #21 set it). The Open App engine coerces a prerelease host version to its base before testing the range, so `6.1.0-edge.4` is evaluated as `6.1.0` and satisfies it.

  Verified by building the whole workspace twice from one source tree: once resolved against `@memberjunction/core@6.1.0-edge.4` and once forced down to `5.51.0`. Both green, no source changes — which is what makes the dual range honest rather than aspirational.

  Keeping 5.51 support is deliberate: `BlueCypress/more-cheese` runs MJ 5.51.0 on stage and prod and depends on `@askskip/server`. Dropping the 5.x floor would have stranded a production environment on 0.1.x.

### Patch Changes

- Updated dependencies [f3512d3]
  - @askskip/types@0.3.0
  - @askskip/core@0.3.0

## 0.2.0

### Minor Changes

- MemberJunction 6.1 compatibility.

  PR #21 already widened `mj-app.json` `mjVersionRange` to `>=5.51.0 <7.0.0` so the manifest would accept a 6.x host, but that fix was never released — the `v0.1.0` tag still carries `>=5.51.0 <6.0.0`, and `mj app install` reads the manifest at the tag, not at `next`. More importantly the fix was only half the problem: all 25 `@memberjunction/*` pins across the three packages were still `^5.51.0`/`^5.45.1`, so on an MJ 6.1 host `npm ci` fails with ERESOLVE on the peer conflict regardless of what the manifest says.

  This raises every `@memberjunction/*` pin to `^6.1.0-edge.4` and lifts the manifest floor to `>=6.1.0-edge.4 <7.0.0`. The floor moves up rather than staying at 5.51 because the packages now genuinely require 6.1 — leaving it at `>=5.51.0` would advertise a compatibility the peers no longer allow.

  No source changes; all three packages compile unmodified against 6.1.0-edge.4.

### Patch Changes

- Updated dependencies
  - @askskip/types@0.2.0
  - @askskip/core@0.2.0

## 0.1.0

### Minor Changes

- 6808109: **Minimum MemberJunction version is now 5.51.0** (`mjVersionRange` and every
  `@memberjunction/*` peer range). 5.45–5.47 lacked `RenderedSQL` on
  `TestQuerySQLResult` and `RunQueryResult`, which the new profiling contract
  returns; supporting versions that cannot supply it meant either dropping the
  field or reading it structurally, and neither is worth carrying now that every
  client runs 5.51.0.

  Add `TestAndProfileQuerySQL`, a Skip-owned GraphQL resolver that returns MJ's
  `TestQuerySQL` result plus, on request, aggregate statistics computed over the
  **full uncapped** result set inside the client's own database.

  `TestQuerySQL` caps its result with a real SQL `TOP N`, so `RowCount` is a cap
  rather than a count and the true cardinality of a result is unknowable from the
  response. A caller shown three unordered rows of a needle-in-haystack aggregate
  sees zeros everywhere and concludes its join is broken. Profiling answers that
  with per-column distinct/null counts, numeric min/max/non-zero counts, and a real
  `totalRows` — none of which requires a row to leave the database.

  Disclosure is strictly narrower than the call it supersedes. The aggregate SQL is
  generated deterministically from the executed result's own columns, so the caller
  never selects what is profiled and cannot influence the projection. Literal values
  appear only as `domainValues`, behind a cardinality ceiling, a k-anonymity floor
  enforced in the `HAVING` clause, and a default-deny sensitivity check — all
  evaluated on the client's server.

  - New shared contract in `@askskip/types` (`profile-types.ts`). The resolver's
    TypeGraphQL classes `implement` those interfaces, so the wire types cannot drift
    from the shared definition without failing the build.
  - `SkipMiddleware.GetResolverPaths()` now registers `resolvers/*Resolver.{js,ts}`.
  - Adds `@memberjunction/generic-database-provider`, `sql-parser`, `sql-dialect`
    and `core-entities-server` to `peerDependencies`.

  **New `query:profile` API scope**, seeded by
  `V202608172304__skip_client_query_profile_scope.sql` and removed on teardown.
  The migration seeds **two** records: the `__mj.APIScope` catalog entry and an
  `__mj.APIApplicationScope` ceiling grant for the MJAPI application. Authorization
  is evaluated at both levels — a key holding the scope is still denied
  ("Application does not allow this scope/resource combination") without the ceiling
  row, and MJ core only ships ceiling rows for scopes MJ itself ships.
  MJ core's scope catalog describes MJ's own resolvers, so it has no reason to ship
  a scope for one that exists only where this app is installed — the app seeds it,
  the callback-key provisioner reconciles it onto the Skip key, and the teardown
  hook removes it.

  Granting it separately from `query:test` is what makes profiling independently
  revocable: profiling runs the candidate query uncapped, which is a different cost
  profile than a capped test, and an operator may reasonably permit one and not the
  other. Revoking it degrades rather than breaks — the call still authorizes and
  returns its test result, with `ProfileUnavailableReason: 'not-authorized'` in
  place of statistics.

  Additive and inert: nothing calls the resolver until Skip does, and Skip degrades
  to `TestQuerySQL` against deployments that predate it.

### Patch Changes

- 22ff969: Show Skip's own explanation when a Skip run fails, instead of pipeline internals.

  A failed run put `Pipeline failed at step 'Execute Sub-Agent: Skip: Data Expert':
Failed to process one or more query requirements` into the conversation — a
  sentence naming steps nobody outside the pipeline has heard of. Skip had already
  composed something written for the user and sent it in the same response.

  `SkipSDK.chat` reports a Skip-side failure as `success: false` **with the response
  attached**, and sets `error` to the internal `errorDetail.message`. `executeAgentInternal`
  treated any `success: false` as a transport failure and returned `result.error` for
  both the shown message and the recorded one, so the response — and the only
  user-readable account of the failure — was discarded before `handleSkipError` could
  route it. That made `handleSkipError` unreachable on every real Skip failure, which
  is why routing the two accounts to their proper fields there had no visible effect.

  Only a call that produced no response body at all is a transport failure. A response
  body means Skip ran and reported its own outcome, so it now goes through
  `mapSkipResponseToNextStep` regardless of the `success` flag, and `handleSkipError`
  puts the prose on `message` and the diagnostic on `errorMessage`. MJ writes `message`
  to `AIAgentRun.Message`, which `AgentRunner` shows as the conversation reply; the
  run still terminates as `Failed`, so the message the user reads changes and the
  recorded outcome does not.

- Updated dependencies [6808109]
  - @askskip/types@0.1.0
  - @askskip/core@0.1.0

## 0.0.12

### Patch Changes

- c7c024d: Persist the configured Skip component registry URI instead of the production default

  - `ensureSkipComponentRegistry()` called `getSkipRegistryURI()` with no argument at both the create and update sites, so the tenant's Component Registry record was always stamped `https://brain-prod.askskip.ai/registry` — even when the environment pointed the whole install at a different brain. The update branch also re-stamped it on every `mj app upgrade` and every MJAPI boot, reverting any manual correction of the row.
  - Add `getConfiguredSkipRegistryURI()`, which resolves in the order MJ honors at runtime: `REGISTRY_URI_OVERRIDE_SKIP` (registry may live somewhere other than the chat endpoint) → `ASK_SKIP_URL` (the configured brain serves its own registry) → the URI already stored on the record, which is the production default on any instance that never overrode it.
  - Because the stored URI is the last tier, setup now leaves a manually corrected row untouched when no registry/brain env vars are set, rather than resetting it to production on every re-run. Setup warns when that stored value stands and is not the production default — the case it cannot verify, and how a database restored from another environment would otherwise keep serving components from that environment's brain in silence.
  - Document `REGISTRY_URI_OVERRIDE_SKIP` and `REGISTRY_API_KEY_SKIP` in CONFIGURATION.md, including why MemberJunction derives those names from the registry record's `Name`.
  - Cover the resolution order with unit tests (`@askskip/core` now runs vitest).

- b102f36: Recover from orphaned Skip callback keys and restore entity field value enrichment

  - Track callback key delivery separately from creation. A key minted for a request that never reached Skip is now discarded instead of leaving a row that outlives its unrecoverable raw value and wedges every request after the next restart.
  - Fail fast in `chat()` when no Skip API key resolves, before `buildSkipRequest()` mints a scoped callback key for a request the edge will reject. `chat()` now calls `ensureConfig()` itself, so the eval entry points also consult the credential store.
  - Return `Metadata.Provider` rather than a `Metadata` instance from the SDK's provider getter. Every `getFieldDistinctValues()` call was failing with "provider.ExecuteSQL is not a function", so Skip received entity metadata with no database-derived possible values — which it needs to write functional queries and populate component spec filters.
  - Cap distinct value queries at 500 rows per field with platform-aware syntax (`TOP` for SQL Server, `LIMIT` for PostgreSQL) and quoted identifiers, now that these queries actually execute on every entity cache refresh.

- Updated dependencies [c7c024d]
- Updated dependencies [b102f36]
  - @askskip/types@0.0.12
  - @askskip/core@0.0.12

## 0.0.11

### Patch Changes

- 062d20f: Fix component registry 401 errors when the Skip API key is stored only in the encrypted credential store (not in ASK_SKIP_API_KEY env var). The middleware now resolves the key from the credential store at boot, matching the SDK's chat path.
  - @askskip/core@0.0.11
  - @askskip/types@0.0.11

## 0.0.10

### Patch Changes

- eaed166: Add structured error contract (SkipErrorDetail) to SkipAPIResponse, replacing the flat error string with machine-actionable error codes, retry guidance, and automatic callback key re-provisioning on invalid_callback_key errors.
- Updated dependencies [eaed166]
  - @askskip/types@0.0.10
  - @askskip/core@0.0.10

## 0.0.9

### Patch Changes

- fa69105: Fix component registry URI: use `/registry` (not `/registry/api/v1`) as the base URI — MJ's ComponentRegistryClient already appends `/api/v1/...` paths, so the previous value doubled the prefix. Centralizes URI construction in `getSkipRegistryURI()` to prevent future divergence. Existing installs self-heal the stale URI on next boot.
- Updated dependencies [fa69105]
  - @askskip/types@0.0.9
  - @askskip/core@0.0.9

## 0.0.8

### Patch Changes

- 4f79a46: Fix component registry URI: replace non-existent `registry.askskip.ai` with the actual production endpoint (`brain-prod.askskip.ai/registry/api/v1`). Existing installs self-heal the stale URI on next boot.
- Updated dependencies [4f79a46]
  - @askskip/types@0.0.8
  - @askskip/core@0.0.8

## 0.0.7

### Patch Changes

- 32a28ac: Add scope reconciliation for callback API keys and forward databasePlatform through the eval pipeline

  - Callback key provisioner now reconciles scopes on existing keys at startup, adding missing scopes and removing stale ones
  - Added narrowly-scoped entity CRUD scopes (entity:read/create/update/delete) restricted to query-family entities via resource patterns
  - Moved databasePlatform resolution into buildBaseRequest so it flows consistently through eval and all request builders

- Updated dependencies [32a28ac]
  - @askskip/types@0.0.7
  - @askskip/core@0.0.7

## 0.0.6

### Patch Changes

- b7ad610: Replace ASK_SKIP_CHAT_URL with ASK_SKIP_URL base URL — the /chat endpoint is now derived automatically. Remove env var summary from setup wizard and clean up documentation.
- Updated dependencies [b7ad610]
  - @askskip/types@0.0.6
  - @askskip/core@0.0.6

## 0.0.5

### Patch Changes

- 335782f: Remove legacy config (orgID, organizationInfo, legacyCallbackAPIKey, callingServerAccessToken), add skip.config.cjs entity-filtering support with setup wizard prompt, use strongly-typed MJ entity subclasses, auto-sync mjVersionRange in CI, and add CONFIGURATION.md docs
- Updated dependencies [335782f]
  - @askskip/types@0.0.5
  - @askskip/core@0.0.5
