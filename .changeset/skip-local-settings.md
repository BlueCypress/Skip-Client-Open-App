---
"@askskip/core": minor
"@askskip/server": minor
"@askskip/settings": minor
---

Add and enforce the opt-in Skip Local settings (`#67` L1/L3/L4/L5): `enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`, `skipLocalMaxRows` (default 100, 1-500), and `skipLocalColumnMaxLength` (50-250). Both tools stay off unless Skip Local is on and the data-sharing level allows rows.

Wire runtime enforcement into `SkipLocalAgent` (routing directly to `Skip: Component Builder` when Skip Local is off, applying `subAgentChanges` and `actionChanges` per run, and redirecting unavailable sub-agent routes) and add the three bounded wrapper actions (`Skip Local: Run Stored Query`, `Skip Local: Get Records`, `Skip Local: Run Ad-hoc Query`) seeded and bound by `@askskip/core` to enforce `MaxRows`, `ColumnMaxLength`, and tool switches in code.

New package `@askskip/settings` holds the setting keys, defaults and bounds and the one parser and validator the server and the Skip Admin Settings page share. Setting keys match in any letter case when read, and every `Skip Client: Settings` row is now validated on save (known key, written exactly as defined, valid value).
