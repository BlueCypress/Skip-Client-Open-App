---
"@askskip/types": minor
"@askskip/settings": minor
"@askskip/core-entities": minor
"@askskip/core": minor
"@askskip/server": minor
"@askskip/ng-client": minor
---

Add conversation attachments support (Skip-Brain#502):

- `@askskip/types`: add `SkipAPIAttachment` (with `contentWithheld`), `SkipAPIRequest.attachments`, `SkipAPIRequest.allowUploadedFileReads`, `SkipClientCapability.ConversationAttachments`, and the `GetSkipArtifactContent` input/result contracts.
- `@askskip/settings` & `@askskip/ng-client`: add the org-wide `allowUploadedFileReads` boolean setting (default `true`, fail-closed `false`) and its toggle in Skip Admin's Settings page. When it is off, uploads are still sent: Skip parses them in code and keeps their contents from AI models.
- `@askskip/server`: forward hydrated `params.inputArtifacts` on `SkipAPIRequest.attachments` (5 MB per-file / 15 MB total inline cap, reference fetch for 5–25 MB), scope `buildInputArtifacts()` to Data Snapshots, and fix the Turn-1 early-return bug in `SkipSDK.buildArtifacts()`.
- **Data sharing:** below full sharing (`schema-profiles-and-sample-rows`), other agents' outputs and SQL-backed data artifacts are sent as metadata only, marked `contentWithheld: 'data-sharing'`, and Data Snapshot rows are withheld from `artifacts`. A version counts as a user upload when it is linked to a message as `Input` and never as `Output` (`MJ: Conversation Detail Artifacts`; the deprecated `MJ: Conversation Detail Attachments` is not used).
- **`GetSkipArtifactContent` callback resolver** (new `agent:artifact_read` API scope): only the Skip service account's API key may call it. The required `ConversationID` input must name a conversation the version is linked to and that has a `Running` Skip agent run, and the content is read as the conversation's owner under the same data-sharing rule. **Breaking for Skip-Brain:** a Skip-Brain without Skip-Brain#804 sends no `ConversationID`, so its fetches fail closed.
- Migrations (SQL Server & PostgreSQL, DML-only): seed the `agent:artifact_read` API scope and its `MJAPI` application ceiling grant.
