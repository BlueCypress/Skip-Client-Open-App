---
"@askskip/types": minor
"@askskip/settings": minor
"@askskip/core-entities": minor
"@askskip/core": minor
"@askskip/server": minor
"@askskip/ng-client": minor
---

Add conversation attachments support (Skip-Brain#502):

- `@askskip/types`: add `SkipAPIAttachment`, `SkipAPIRequest.attachments`, `SkipAPIRequest.allowUploadedFileReads`, `SkipClientCapability.ConversationAttachments`, and `GetSkipArtifactContent` input/result contracts.
- `@askskip/settings` & `@askskip/ng-client`: add the org-wide `allowUploadedFileReads` boolean setting (default `true`, fail-closed `false`) and its toggle in Skip Admin's Settings page.
- `@askskip/server`: forward hydrated `params.inputArtifacts` on `SkipAPIRequest.attachments` (5 MB per-file / 15 MB total inline cap, reference fetch for 5–25 MB), add the `GetSkipArtifactContent` callback resolver guarded by the new `agent:artifact_read` API scope, scope `buildInputArtifacts()` to Data Snapshots, and fix the Turn-1 early-return bug in `SkipSDK.buildArtifacts()`.
- Migrations (SQL Server & PostgreSQL, DML-only): seed the `agent:artifact_read` API scope and its `MJAPI` application ceiling grant.
