---
"@askskip/types": major
"@askskip/core": major
"@askskip/core-entities": major
"@askskip/server": major
"@askskip/ng-client": major
---

Callbacks run as the requesting user (`callingServerAccessToken` ES256 user JWTs + `SkipCallbackAuthProvider` + HTTP POST/root-field allowlist gate + per-caller entity access metadata) and organization administration moves into Skip Admin (`AI Configuration`, `Credentials`, `API Keys`, and `Members` pages, Remote Operations, `x-skip-admin-token` client-signed assertions, role/deactivation hooks, and daily administrator reconcile).
