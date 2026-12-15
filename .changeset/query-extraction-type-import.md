---
"@askskip/server": patch
---

Build against MemberJunction 6.3.

- `@askskip/server`: `metadataHints` now imports the `ExtractedField` type from `@memberjunction/core-entities-server/dist/custom/query-extraction/index.js`, the same path as `EnrichFieldTypesFromEntityMetadata`, instead of from `.../query-extraction/types.js`. From 6.3 the package's `exports` map lists only that one `query-extraction` path, so TypeScript could not resolve the `types.js` import. MJ 6.1 and 6.2 have no `exports` map and resolve both paths as before.
