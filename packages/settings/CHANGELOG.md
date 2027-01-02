# @askskip/settings

## 1.0.0

### Patch Changes

- Updated dependencies [5672875]
- Updated dependencies [c808299]
  - @askskip/types@1.0.0

## 0.4.2

### Patch Changes

- @askskip/types@0.4.2

## 0.4.1

### Patch Changes

- Updated dependencies [6f28f48]
  - @askskip/types@0.4.1

## 0.4.0

### Minor Changes

- bbffe0c: Add conversation attachments support (Skip-Brain#502):

  - `@askskip/types`: add `SkipAPIAttachment` (with `contentWithheld`), `SkipAPIRequest.attachments`, `SkipAPIRequest.allowUploadedFileReads`, `SkipClientCapability.ConversationAttachments`, and the `GetSkipArtifactContent` input/result contracts.
  - `@askskip/settings` & `@askskip/ng-client`: add the org-wide `allowUploadedFileReads` boolean setting (default `true`, fail-closed `false`) and its toggle in Skip Admin's Settings page. When it is off, uploads are still sent: Skip parses them in code and keeps their contents from AI models.
  - `@askskip/server`: forward hydrated `params.inputArtifacts` on `SkipAPIRequest.attachments` (5 MB per-file / 15 MB total inline cap, reference fetch for 5–25 MB), scope `buildInputArtifacts()` to Data Snapshots, and fix the Turn-1 early-return bug in `SkipSDK.buildArtifacts()`.
  - **Data sharing:** below full sharing (`schema-profiles-and-sample-rows`), other agents' outputs and SQL-backed data artifacts are sent as metadata only, marked `contentWithheld: 'data-sharing'`, and Data Snapshot rows are withheld from `artifacts`. A version counts as a user upload when it is linked to a message as `Input` and never as `Output` (`MJ: Conversation Detail Artifacts`; the deprecated `MJ: Conversation Detail Attachments` is not used).
  - **`GetSkipArtifactContent` callback resolver** (new `agent:artifact_read` API scope): only the Skip service account's API key may call it. The required `ConversationID` input must name a conversation the version is linked to and that has a `Running` Skip agent run, and the content is read as the conversation's owner under the same data-sharing rule. **Breaking for Skip-Brain:** a Skip-Brain without Skip-Brain#804 sends no `ConversationID`, so its fetches fail closed.
  - Migrations (SQL Server & PostgreSQL, DML-only): seed the `agent:artifact_read` API scope and its `MJAPI` application ceiling grant.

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
- Updated dependencies [882c6b2]
- Updated dependencies [5798793]
  - @askskip/types@0.4.0
