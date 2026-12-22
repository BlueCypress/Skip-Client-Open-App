---
"@askskip/server": minor
"@askskip/settings": minor
---

Add the opt-in Skip Local settings (`#67` L1/L3/L4/L5): `enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`, `skipLocalMaxRows` (default 100, 1-500) and `skipLocalColumnMaxLength` (50-250), with the policy helpers that decide which sub-agents and tools may run and that cap returned rows. Both tools stay off unless Skip Local is on and the data-sharing level allows rows. The helpers are not wired into `SkipLocalAgent` yet; that follows `#50`.

New package `@askskip/settings` holds the setting keys, defaults and bounds and the one parser and validator the server and the Skip Admin Settings page share. Setting keys match in any letter case when read, and every `Skip Client: Settings` row is now validated on save (known key, written exactly as defined, valid value).
