---
"@askskip/types": minor
"@askskip/server": minor
---

Add `SkipDataSharingLevel` / `SkipAPIRequest.dataSharingLevel` and the `skip_client.Setting` table. Org-wide Skip Client settings are read as the Skip service account on each Skip request, and the client's profile resolvers honor the data-sharing level (#69).
