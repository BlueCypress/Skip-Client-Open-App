---
"@askskip/server": minor
"@askskip/core-entities": minor
---

Add the `skip_client.ExposedQueryCategory` table: per-category overrides (`IsExposed`) applied on top of `exposedQueryCategories` in `skip.config.cjs` (or the built-in defaults), where the nearest ancestor's row wins and no rows means no change. Overrides are read as the Skip service account and take effect on the next request, without restarting MJAPI. The `SkipAdmin.GetExposedQueryCategoryResolution` Remote Operation returns each category's effective exposure and what decided it, for the Skip Admin queries page (#68).
