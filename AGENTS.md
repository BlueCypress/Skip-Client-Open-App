# Skip Client Open App

A MemberJunction Open App that installs Skip's client-side footprint onto an MJ instance.

## Repository Structure

```
mj-app.json                         # Open App manifest (version, mjVersionRange, hooks)
migrations/                         # SQL Server migration (Skip identity seed)
migrations-pg/                      # PostgreSQL counterpart
packages/types/                     # @askskip/types — Skip request/response TypeScript types
packages/settings/                  # @askskip/settings — Skip Client setting definitions, parser and validator (server + Skip Admin pages)
packages/core/                      # @askskip/core — config, record helpers, install/uninstall hooks
packages/server/                    # @askskip/server — SkipProxyAgent, SkipSDK, callback provisioner, middleware
CONFIGURATION.md                    # Full configuration reference (env vars, skip.config.cjs)
PUBLISHING.md                       # npm publishing guide (changesets workflow)
```

## Build

```bash
npm install
npm run build      # builds all packages in dependency order
```

Per-package watch: `npm run watch:types` / `npm run watch:core` / `npm run watch:server`.

## Versioning

This repo uses **[@changesets/cli](https://github.com/changesets/changesets)** for versioning. All `@askskip/*` packages are versioned in **lockstep** (via `"fixed"` in `.changeset/config.json`).

### Creating a changeset

```bash
npm run change     # interactive prompt
```

Or create `.changeset/<name>.md` manually:

```markdown
---
"@askskip/types": patch
"@askskip/core": patch
"@askskip/server": patch
---

Description of changes
```

Include the changeset file in your PR. The publish workflow consumes it on merge to `main`.

## Branch Workflow

- **Feature branches** target `next` via PR
- **`next`** merges to `main` for releases
- **`main`** auto-publishes via the publish workflow, then merges back to `next`
- A feature branch must track the **same-named** remote branch. A branch cut from `next` without
  `push -u origin <name>` tracks `origin/next`, and the next `git push` lands on `next` without review.

## Key Files

| File | Purpose |
|---|---|
| `packages/core/src/skip-config.ts` | Config interfaces, defaults, `getSkipConfig()`, `resolveSkipApiKey()`, `skip.config.cjs` loader |
| `packages/core/src/skip-records.ts` | Creates/removes the Skip AI Agent and component registry records |
| `packages/core/src/setup.ts` | Interactive post-install setup wizard |
| `packages/server/src/skip-sdk.ts` | SkipSDK — builds and sends requests to the Skip Brain API |
| `packages/server/src/skip-agent.ts` | SkipProxyAgent — MJ agent that delegates to Skip via the SDK |
| `packages/server/src/skip-middleware.ts` | Server middleware — validates prerequisites at boot |
| `packages/server/src/skip-callback-key-provisioner.ts` | Auto-provisions scoped API keys for Skip callbacks |

## Working Rules

These apply to every coding agent working in this repo.

- **No commits unless asked.** Never run `git commit` until the user asks, and each commit needs its own
  request. Commit only what the user staged; never add to or change it. Never edit the title or
  description of a merged PR without asking.
- **Check the branch first.** Before starting new work, confirm you're on a feature branch named for it,
  not `next` or `main`. If not, ask before creating and switching to one.

## Code Quality

- **No `any` types**: no `: any`, `as any`, `<any>`, and no `unknown` used to avoid finding the real type.
  If you think you need `any`, ask the user.
- **Use entity subclasses** (e.g., `MJAIAgentEntity`, `MJComponentRegistryEntity`) not `BaseEntity`
- **Use typed property accessors** (e.g., `agent.Name = 'Skip'`) not `.Set('Name', 'Skip')`
- **Build after changes**: `npm run build`
- **Create entity objects through the metadata provider**, never with `new`:
  `await provider.GetEntityObject<MJAIAgentEntity>('MJ: AI Agents', contextUser)`. On the server, always pass `contextUser`.
- **Spread `entity.GetAll()`**, not the entity: `{ ...entity }` drops the getter properties.
- **Batch reads** with `RunViews([...])`, never call `RunView` inside a loop, and always check `result.Success`.
- **Catch errors as `unknown`** and keep the real message; never fall back to `'Unknown error'`.

## Skills (Antigravity + Claude Code)

Skills live in `.agents/skills/<name>/SKILL.md`; each `.claude/skills/<name>` is a symlink to that folder, so both
tools read the same copy. Edit the files in `.agents/`. A new skill needs `name` and a quoted `description` in its
frontmatter, then `ln -s ../../.agents/skills/<name> .claude/skills/<name>`. A skill that acts only on request gets
`disable-model-invocation: true` (both tools honor it: the skill stays callable as `/name` but is never picked
automatically) and a description starting "Only when the user explicitly asks to …" as a second guard.

## Configuration

See [CONFIGURATION.md](CONFIGURATION.md) for:
- Environment variables (required and optional)
- `skip.config.cjs` entity-filtering options
- Callback URL construction
- API key management
