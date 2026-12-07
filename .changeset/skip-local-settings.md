---
"@askskip/server": minor
---

Add opt-in Skip Local settings definitions and runtime policy helpers (`#67` L1/L3/L4/L5): `enableSkipLocal`, `allowRunAdHocQuery`, `allowExecuteCode`, `skipLocalMaxRows` (default 100, bounds 1-500), `skipLocalColumnMaxLength` (50-250), `BuildSkipLocalExecutionOverrides`, and result limit enforcement. Router wiring into `SkipLocalAgent` follows once `#50` merges.
