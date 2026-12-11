# Skip Client Configuration

This document covers all configuration options for the Skip Client Open App.

## Environment Variables

Set these in your MJAPI environment (`.env` file or hosting platform).

### Required

| Variable | Purpose |
|---|---|
| `ASK_SKIP_API_KEY` | Outbound API key for authenticating with the Skip API. Stored encrypted by the setup wizard; env var is a fallback. |
| `MJ_BASE_ENCRYPTION_KEY` | Encryption key for the MJ credential store. Generate with `openssl rand -base64 32`. |

Organization identification is handled automatically via the Skip API key -- no separate org ID or info variables are needed.

### Optional

| Variable | Default | Purpose |
|---|---|---|
| `ASK_SKIP_URL` | `https://brain-prod.askskip.ai` | Skip API base URL. Only set this when pointing at a non-production Skip instance. The `/chat` and `/eval/*` endpoints are derived automatically. |
| `GRAPHQL_BASE_URL` | `http://localhost` | MJAPI base URL used to construct the callback URL that Skip Brain calls back to. |
| `MJAPI_PUBLIC_URL` | _(none)_ | Public-facing callback URL. When set, takes precedence over `GRAPHQL_BASE_URL:GRAPHQL_PORT`. Use this when MJAPI is behind a reverse proxy or tunnel (e.g., ngrok). |
| `GRAPHQL_PORT` | `4000` | MJAPI port, appended to `GRAPHQL_BASE_URL` when `MJAPI_PUBLIC_URL` is not set. |
| `GRAPHQL_ROOT_PATH` | `/` | GraphQL endpoint path, appended to the callback URL. |
| `DB_PLATFORM` | _(none)_ | Database platform. Set to `postgresql` if running against PostgreSQL; otherwise SQL Server is assumed. Uses the same env var as MJ's `resolveDbPlatformFromEnv()`. Legacy `DB_PROVIDER` is still accepted as a fallback. Tells Skip Brain which SQL dialect to generate. |
| `REGISTRY_URI_OVERRIDE_SKIP` | _(derived from `ASK_SKIP_URL`)_ | Component registry base URI, e.g. `https://brain-dev.askskip.ai/registry`. Only needed when the registry lives somewhere other than the brain in `ASK_SKIP_URL`. Read directly by MJ's `ComponentRegistryResolver`. |
| `REGISTRY_API_KEY_SKIP` | _(derived from the Skip API key)_ | API key for the component registry. Only needed when the registry requires a different key than `ASK_SKIP_API_KEY`. |

### Component Registry URI

Skip components are served from a registry whose base URI is stored on a `MJ: Component Registries` record. **Which record depends on the brain**: at boot this client asks the configured brain which registry name it publishes under (`GET /registry/api/v1/registry`), and manages the record with that name. Production brains report `Skip`; other environments report their own name, such as `Skip-Stage` or `Skip-Local`.

You do not configure that name here. It is set on the **brain** via `SKIP_REGISTRY_NAME`, and the client learns it — a URL is not an identity (two URLs can reach the same brain, and one URL can be reassigned), and deriving the name independently on both sides lets them disagree silently. Setting `SKIP_REGISTRY_NAME` in *this* server's environment does nothing, and is reported at boot so it does not read as the feature being broken.

The URI is then resolved in this order, and the resolved value is what setup persists on that record:

1. **`REGISTRY_URI_OVERRIDE_SKIP`** — an explicit registry override wins outright. Use it to point the registry at a different host than the chat endpoint.
2. **`ASK_SKIP_URL`** — with no explicit override, the configured brain serves its own registry, so `<ASK_SKIP_URL>/registry` is used.
3. **The stored record value** — with neither variable set, the record is left as-is. On an instance that has never overridden it, that is the production default `https://brain-prod.askskip.ai/registry`.

Both variable names are derived by MemberJunction from the registry record's `Name`, so a brain reporting `Skip-Local` is configured with `REGISTRY_URI_OVERRIDE_SKIP_LOCAL`, not `REGISTRY_URI_OVERRIDE_SKIP`. Note MJ uses two *different* rules:

| Variable | Derivation from `Name` |
|---|---|
| `REGISTRY_URI_OVERRIDE_<NAME>` | uppercase, every non-alphanumeric → `_` |
| `REGISTRY_API_KEY_<NAME>` | uppercase, **hyphens only** → `_` |

They agree for hyphenated names (`Skip-Local` → `SKIP_LOCAL`) and diverge for anything else (`Skip.v2` → `SKIP_V2` for the URI but `SKIP.V2` for the key), so keep registry names to letters, digits and hyphens.

Setup runs on install, on every `mj app upgrade`, and on every MJAPI boot (middleware self-heal). Because step 3 falls back to the stored value, a manually corrected row survives those re-runs — but setting either env var makes the environment authoritative and rewrites the row to match.

Step 3 is the one case setup cannot verify, so it logs a warning whenever the stored value stands and is not the production default:

```
⚠ "Skip" component registry URI is https://brain-dev.askskip.ai/registry, not the production
  default (https://brain-prod.askskip.ai/registry). Neither REGISTRY_URI_OVERRIDE_SKIP nor
  ASK_SKIP_URL is set, so this stored value stands and Skip components will load from that host.
```

That is expected on an instance deliberately pointed at another brain with its env vars since removed. It is a red flag on a database restored or cloned from another environment — that instance will keep serving Skip components from the source environment's brain until you set `ASK_SKIP_URL` (or `REGISTRY_URI_OVERRIDE_SKIP`) or correct the record.

### Callback URL Construction

The callback URL is how Skip Brain reaches back to your MJAPI to run views, queries, and other operations. It is constructed as:

- **If `MJAPI_PUBLIC_URL` is set:** uses that value directly
- **Otherwise:** `${GRAPHQL_BASE_URL}:${GRAPHQL_PORT}${GRAPHQL_ROOT_PATH}`

Examples:
```
# Behind ngrok:
MJAPI_PUBLIC_URL=https://abc123.ngrok.io

# Direct access (default):
# http://localhost:4000/
```

## skip.config.cjs

An optional configuration file placed in the MJAPI working directory (next to `mj.config.cjs`). Controls which entity metadata is included in the payload sent to the Skip Brain API.

The setup wizard (`mj app install`) offers to create this file with sensible defaults. If the file is absent, built-in defaults are used (identical to what the wizard generates).

### Full Example

```javascript
/**
 * Skip Client configuration.
 *
 * Controls which MJ entity metadata is sent to the Skip Brain API.
 * Edit the lists below to include/exclude entities from the Skip payload.
 */
module.exports = {
    entitiesToSend: {
        // Schemas whose entities are excluded from the Skip metadata payload.
        // The __mj schema contains internal MJ infrastructure entities that
        // Skip generally doesn't need (and that add noise to the AI context).
        excludeSchemas: ['__mj'],

        // Specific entity names to include even when their schema is excluded
        // above. These are __mj entities that Skip uses for context -- tags,
        // lists, and content management entities.
        includeEntitiesFromExcludedSchemas: [
            'MJ: Tags',
            'MJ: Tagged Items',
            'MJ: Lists',
            'MJ: List Details',
            'MJ: Content Items',
            'MJ: Content Item Tags',
            'MJ: Content Item Attributes',
            'MJ: Content Sources',
            'MJ: Content Types',
            'MJ: Content Process Runs',
        ],
    },
};
```

### Configuration Properties

#### `entitiesToSend.excludeSchemas`

**Type:** `string[]`
**Default:** `['__mj']`

Database schemas to exclude from the entity metadata payload. Entities belonging to these schemas are not sent to Skip unless they appear in `includeEntitiesFromExcludedSchemas`.

Excluding the `__mj` schema filters out hundreds of internal MJ infrastructure entities (migrations, audit logs, system tables) that are irrelevant to data analysis and would inflate the AI context window.

#### `entitiesToSend.includeEntitiesFromExcludedSchemas`

**Type:** `string[]`
**Default:** See example above

Specific entity names to include in the payload even if their schema is in `excludeSchemas`. Use MJ entity display names (e.g., `'MJ: Tags'`, not table names).

Add entities here when Skip needs visibility into MJ infrastructure entities for your use case. For example, if you want Skip to query Content Items or work with Tags/Lists, those must be included here since they live in the `__mj` schema.

#### `evalRunAgentTimeoutMs`

**Type:** `number` (milliseconds)
**Default:** `600000` (10 minutes)

This only matters on eval targets, where `enableEval: true` registers the `/eval/run` endpoint. It
sets how long `/eval/run` waits for the Skip API to finish an agent eval. Skip runs the whole agent
pipeline before it responds, and a hard case can take more than five minutes.

The SDK also raises Node's fetch header and body timeouts to this value. Without that, fetch gives up
after 300 seconds whatever this setting says, and the run is reported as `fetch failed`.

When the limit is hit, the eval returns
`The Skip eval run did not respond within N s. Raise evalRunAgentTimeoutMs in skip.config.cjs if runs legitimately take longer.`
A value that is not a positive number is logged and replaced with the default.

```javascript
module.exports = {
    enableEval: true,
    evalRunAgentTimeoutMs: 15 * 60 * 1000, // 15 minutes
};
```

### How It's Loaded

1. On MJAPI startup, `@askskip/core` attempts to `require('./skip.config.cjs')` from the working directory
2. If found, the `entitiesToSend` section is merged with defaults (missing properties fall back to defaults)
3. If not found, built-in defaults are used silently -- no error, no warning
4. The entity filter is applied in `SkipSDK.refreshSkipEntities()` before each request

### Creating the File

**During install:**
```bash
mj app install https://github.com/BlueCypress/Skip-Client-Open-App --verbose
# The wizard will prompt: "Create a skip.config.cjs file with default entity-filtering settings?"
```

**Manually:**
Create `skip.config.cjs` in your MJAPI working directory using the example above.

**After creating or editing `skip.config.cjs`:** restart MJAPI for file changes to take effect (the entity cache has no periodic timer — runtime changes made via Skip Admin's Data Access tables or entity `ScopeDefault` metadata invalidate the cache immediately via MJGlobal events).

### Catalog rules set in Skip Admin

Skip Administrators can include or exclude a schema, an entity or a single field on the Skip Admin **Data Access** page. Each choice is a row in `skip_client.SchemaCatalogRule`, `EntityCatalogRule` or `EntityFieldCatalogRule`. The first match decides:

1. the entity's (or field's) own rule
2. its schema's rule
3. `entitiesToSend` in `skip.config.cjs`
4. the entity's or field's `ScopeDefault` in MJ metadata
5. otherwise it is sent

With no rules, the catalog is what `skip.config.cjs` and `ScopeDefault` already produce. Rule changes need no restart. Excluded entities and fields are also left out of entity profiles. If the rules cannot be read and MJAPI has not read them before, Skip requests fail rather than send a catalog that ignores them.

## API Key Management

### Skip API Key (outbound)

The key sent to the Skip Brain API (`x-api-key` header). Two storage options:

1. **Encrypted credential store (preferred):** The setup wizard stores the key as `"Skip API Key"` in the MJ credential store, encrypted with `MJ_BASE_ENCRYPTION_KEY`. The SDK resolves it via `CredentialEngine` at runtime.
2. **Environment variable (fallback):** Set `ASK_SKIP_API_KEY` in the MJAPI environment. Used when the credential store is unavailable or the key hasn't been stored yet.

### Callback Key (inbound)

A scoped API key that Skip Brain uses to call back into your MJAPI. Managed automatically:

1. On the first Skip request, the callback-key provisioner creates a scoped key for the `skip-service@skip.internal` service account
2. The raw key is sent to Skip once; Skip stores it encrypted in its own credential store
3. On subsequent requests (and after MJAPI restarts), the key is not re-sent -- Skip already has it

The callback key is granted exactly these scopes: `view:run`, `view:batch`, `query:run`, `query:create`, `query:update`, `query:delete`, `query:test`, `search:execute`, `prompt:execute`, `agent:execute`, `embedding:generate`.

### Registry Key (outbound, component fetches)

Every Skip registry route requires authentication, so MemberJunction needs a key to fetch components. It resolves one in this order:

1. `REGISTRY_API_KEY_<REGISTRY_ID>`
2. `REGISTRY_API_KEY_<REGISTRY_NAME>` — derived and set at boot from the Skip API key
3. `componentRegistries[].apiKey` in `mj.config.cjs`
4. A credential named **`Component Registry: <Name>`** in the encrypted MJ credential store

Steps 1–2 are process environment, and this client only sets them when it reached the brain at startup — which would make *rendering* depend on boot order. So setup also writes step 4, which is read at fetch time and survives restarts. A client that booted while the brain was down still renders existing components correctly.

The credential is reconciled rather than created once, so correcting a wrong `ASK_SKIP_API_KEY` is not shadowed by a stale stored value. Environment still outranks it, so an explicit override is never fought.

## Exposed Query Categories

Skip receives `Approved` queries from the client's exposed query categories in its catalog (and can compose from those that are also `Reusable`). Resolution combines a base set with per-category database overrides:

1. **Base set:** `exposedQueryCategories` in `skip.config.cjs` (an array of category paths such as `['Golden-Queries', 'Reports/Finance']`), or the built-in defaults (`Golden-Queries`, `MJ/Lists`, `MJ/Tags`) when `exposedQueryCategories` is unset.
2. **Per-category overrides (`skip_client.ExposedQueryCategory`):** Managed in Skip Admin (stored by `QueryCategoryID` so renames stay intact). Each row carries `IsExposed` (`1` = expose this category and its descendants, `0` = hide this category and its descendants). When multiple ancestors have rows, the **nearest ancestor** wins. With no rows, behavior is unchanged from the base set.

Overrides are read as the Skip Service account (`skip-service@skip.internal`) and invalidated immediately when an admin saves or deletes a `Skip Client: Exposed Query Categories` row (with a 5-second TTL backstop).

The `SkipAdmin.GetExposedQueryCategoryResolution` Remote Operation (`GetExposedQueryCategoryResolutionOperation` in `@askskip/core-entities`) returns, for every query category, whether it is exposed and what decided that: the defaults, the config list, its own row, or an ancestor's row. It also lists the `exposedQueryCategories` entries that name no existing category. It is open to anyone who can read `Skip Client: Exposed Query Categories` (Skip Administrator), and it uses the same resolution as the catalog, so the Skip Admin page shows what Skip actually receives.

## Source Files

| File | Purpose |
|---|---|
| [`packages/core/src/skip-config.ts`](packages/core/src/skip-config.ts) | Config interfaces, defaults, `getSkipConfig()`, `resolveSkipApiKey()` |
| [`packages/core/src/setup.ts`](packages/core/src/setup.ts) | Interactive setup wizard, skip.config.cjs generation |
| [`packages/server/src/skip-sdk.ts`](packages/server/src/skip-sdk.ts) | SDK that consumes config and builds Skip API requests |
| [`packages/server/src/skip-callback-key-provisioner.ts`](packages/server/src/skip-callback-key-provisioner.ts) | Auto-provisions scoped callback keys |
| [`packages/server/src/skip-middleware.ts`](packages/server/src/skip-middleware.ts) | Server middleware that validates prerequisites at boot |
