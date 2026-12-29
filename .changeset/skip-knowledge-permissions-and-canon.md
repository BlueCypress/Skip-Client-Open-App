---
"@askskip/types": patch
"@askskip/core-entities": patch
"@askskip/server": patch
---

Add server-evaluated `callerPermissions` (`isSkipAdministrator`, `canApproveKnowledge`, `callerEmail`) gated strictly on `Skip Administrator` for Skip Knowledge & Note Taker, plus MJ 6.3+ Canon export remote operation (`SkipAdmin.ExportSkipKnowledgeToCanon`) and service-account Canon snapshot catalog sync.
