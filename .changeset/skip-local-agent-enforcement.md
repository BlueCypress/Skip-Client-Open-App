---
"@askskip/core": minor
"@askskip/server": minor
---

Enforce Skip Local settings (`#67` L1/L3/L4) and entity/field catalog exclusions (`#24`, `#86`) at runtime:

- Wire `SkipLocalAgent` to route directly to `Skip: Component Builder` when Skip Local is off or overrides cannot be resolved, apply `subAgentChanges` and `actionChanges` per run, and redirect unavailable sub-agent routes (both singular and parallel `subAgents`).
- Seed and bind three thin wrapper actions (`Skip Local: Run Stored Query`, `Skip Local: Get Records`, `Skip Local: Run Ad-hoc Query`) in `@askskip/core` and enforce `MaxRows`, `ColumnMaxLength`, tool switches, AST-based SQL/RunView catalog exclusions, and fail-closed metadata/query-catalog checks in `@askskip/server`.
- Filter excluded entities and excluded fields out of Canon payloads sent by `SkipSDK`, failing closed when exclusion rules are configured and entity metadata is unloaded.
