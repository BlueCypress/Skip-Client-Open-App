---
"@askskip/server": patch
---

Name Skip's artifacts after the component when Skip sends no name or description.

- `@askskip/server`: `mapArtifactRequestToDirective` falls back to the component's title (else its name) and its description for whatever Skip's `artifactRequest` leaves out. When Skip sends no `artifactRequest` at all, the step carries a `version-source` directive without a target, which only names the artifact: MJ still versions the run's `sourceArtifactId`, or follows its usual chain. MJ no longer shows these artifacts as "Skip Payload - <date>" / "Payload returned by Skip".
