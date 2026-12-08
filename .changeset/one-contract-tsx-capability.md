---
"@askskip/types": patch
"@askskip/core": patch
"@askskip/server": patch
---

Add `SkipClientCapability.OneContractTsx` (`'oneContractTsx'`) and declare it in `SkipSDK`'s outbound `clientCapabilities` so Skip Brain can negotiate MemberJunction One Contract typed TSX, MJ UI Primitives, and Remote Operations per request while keeping older clients on legacy JSX.
