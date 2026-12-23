---
"@askskip/server": patch
---

Describe Skip's artifacts by their component when Skip sends no description.

- `@askskip/server`: `mapArtifactRequestToDirective` fills in whatever Skip's `artifactRequest` leaves out from the component: the name from its title (else its name), the description from its description, else from its requirements' opening paragraph (a draft awaiting review has no description yet). When Skip sends no `artifactRequest` at all, the step carries a `version-source` directive without a target, which only names and describes the artifact: MJ still versions the run's `sourceArtifactId`, or follows its usual chain. MJ no longer describes these artifacts as "Payload returned by Skip".
