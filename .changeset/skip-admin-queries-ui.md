---
"@askskip/ng-client": minor
"@askskip/core-entities": minor
"@askskip/server": minor
---

Add Skip Admin Queries page domain logic in `@askskip/ng-client/admin` (`BuildSkipAdminQueryCatalogView`, `BuildPromotedQueryPayload`, `CheckQueryPageCapabilities`, `GetSkipQueryMutationGuard`, and `ComputeExposedCategoryOverrideDiff`) for #68. `SkipAdmin.GetExposedQueryCategoryResolution` now also returns the `exposedQueryCategories` config entries that name no existing category.
