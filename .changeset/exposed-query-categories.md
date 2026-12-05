---
"@askskip/server": minor
---

Add `skip_client.ExposedQueryCategory` table (keyed by `QueryCategoryID` with descendant expansion) and 3-tier runtime precedence (`skip_client.ExposedQueryCategory` > `skip.config.cjs` > built-in defaults) with short-TTL caching so category exposure changes apply without restarting MJAPI (#68).
