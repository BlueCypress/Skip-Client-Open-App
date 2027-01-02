/**
 * Skip Client Configuration
 *
 * Centralizes configuration the Skip client SDK needs, decoupled from the host
 * MJServer. Reads from environment variables, and resolves the Skip API key from
 * the MJ-core encrypted credential store when available (falling back to env).
 */

import { createRequire } from 'module';
import { resolve, dirname, parse } from 'path';
import { CredentialEngine } from '@memberjunction/credentials';
import { LogError, LogStatus } from '@memberjunction/core';
import type { UserInfo } from '@memberjunction/core';
import { DEFAULT_SKIP_REGISTRY_NAME, SKIP_EXPOSED_QUERY_CATEGORIES } from '@askskip/types';

/** Default Skip API base URL. Override with ASK_SKIP_URL env var for non-production environments. */
export const DEFAULT_SKIP_BASE_URL = 'https://brain-prod.askskip.ai';

/** Removes any trailing slashes so URIs concatenate predictably. */
function stripTrailingSlashes(url: string): string {
    return url.replace(/\/+$/, '');
}

/**
 * Builds the component registry base URI for a given Skip API base URL.
 * MJ's ComponentRegistryClient appends `/api/v1/...` paths itself, so the
 * base URI must end at `/registry` — NOT `/registry/api/v1`.
 */
export function getSkipRegistryURI(skipBaseURL: string = DEFAULT_SKIP_BASE_URL): string {
    return `${stripTrailingSlashes(skipBaseURL)}/registry`;
}

// The default registry name is shared with the Skip brain repository, so it is defined
// once in @askskip/types. Re-exported here so importers of @askskip/core are unaffected.
export { DEFAULT_SKIP_REGISTRY_NAME } from '@askskip/types';

/**
 * Converts a registry name into the suffix MJ uses for its per-registry environment
 * variables (`REGISTRY_URI_OVERRIDE_<SUFFIX>`, `REGISTRY_API_KEY_<SUFFIX>`).
 *
 * This transformation is not ours to choose — it mirrors
 * `ComponentRegistryResolver.getRegistryUri()`, which uppercases the registry record's
 * `Name` and replaces every non-alphanumeric character with an underscore. Diverging here
 * means MJ reads variables we never set.
 *
 * Lives in the SDK rather than in the shared types package because only the SDK derives
 * these variables — the brain never reads them. (If the brain ever validates a configured
 * registry name against the collision below, move this to @askskip/types then, not before.)
 *
 * Note the collision this admits: `Skip-Stage` and `Skip_Stage` both yield `SKIP_STAGE`.
 * Registry names must be distinct *after* this transformation, not merely as written.
 */
export function deriveRegistryEnvVarSuffix(registryName: string): string {
    return registryName.replace(/[^A-Za-z0-9]/g, '_').toUpperCase();
}

/** Environment variable MJ reads to override a given registry's URI. */
export function getRegistryURIOverrideEnvVar(registryName: string = DEFAULT_SKIP_REGISTRY_NAME): string {
    return `REGISTRY_URI_OVERRIDE_${deriveRegistryEnvVarSuffix(registryName)}`;
}

/**
 * Environment variable MJ reads for a given registry's API key.
 *
 * Deliberately NOT {@link deriveRegistryEnvVarSuffix}. MJ derives its two per-registry
 * variables by different rules, and mirroring the wrong one sets a variable it never reads:
 *
 *   URI      `registry.Name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()`  — all non-alphanumerics
 *   API key  `registry.Name?.replace(/-/g, '_').toUpperCase()`            — hyphens only
 *
 * They agree for hyphenated names (`Skip-Local` → `SKIP_LOCAL`) and diverge for anything
 * else (`Skip.v2` → `SKIP_V2` for the URI but `SKIP.V2` for the key). Keep registry names
 * to alphanumerics and hyphens and the distinction never bites; this function is faithful
 * to MJ either way.
 */
export function getRegistryAPIKeyEnvVar(registryName: string = DEFAULT_SKIP_REGISTRY_NAME): string {
    return `REGISTRY_API_KEY_${registryName.replace(/-/g, '_').toUpperCase()}`;
}

/**
 * Environment variable MJ reads to override the production "Skip" registry's URI.
 *
 * Retained as the production-named constant; use {@link getRegistryURIOverrideEnvVar} when
 * the registry name is not necessarily the production default.
 */
export const SKIP_REGISTRY_URI_OVERRIDE_ENV_VAR = 'REGISTRY_URI_OVERRIDE_SKIP';

/**
 * Resolves the component registry URI this instance is actually configured for — the value
 * setup should persist on the Component Registry record. Layered so a developer can point the
 * registry somewhere other than the brain, without that being the common case:
 *
 *  1. `REGISTRY_URI_OVERRIDE_SKIP` — an explicit registry override wins outright, letting the
 *     registry live at a different host than the chat endpoint.
 *  2. `ASK_SKIP_URL` — with no explicit override, the configured brain serves its own registry,
 *     so the same URL backs both chat and components.
 *  3. `fallbackURI` — the value already on the Component Registry record, which is the
 *     production default on any instance that has never overridden it.
 *
 * This mirrors what MJ honors at runtime (`REGISTRY_URI_OVERRIDE_SKIP`, then the stored `URI`);
 * `ASK_SKIP_URL` slots in between because {@link SkipMiddleware} derives the override from it
 * at boot when it points off production.
 *
 * @param fallbackURI URI currently stored on the registry record, if any. Omit when creating a
 *                    record from scratch — the production default is used instead.
 */
export function getConfiguredSkipRegistryURI(
    fallbackURI?: string | null,
    registryName: string = DEFAULT_SKIP_REGISTRY_NAME,
): string {
    return resolveSkipRegistryURI(fallbackURI, registryName).uri;
}

/** Which tier of {@link resolveSkipRegistryURI} produced the URI. */
export type SkipRegistryURISource = 'override' | 'brain' | 'stored' | 'default';

/** A resolved registry URI plus the tier it came from, so callers can report *why*. */
export interface ResolvedSkipRegistryURI {
    uri: string;
    source: SkipRegistryURISource;
}

/**
 * {@link getConfiguredSkipRegistryURI} with the deciding tier attached.
 *
 * The `stored` tier is the one worth reporting: it means no environment variable had an
 * opinion and the record's existing value stands. That is correct on a normal production
 * instance, and also how a database restored from another environment keeps pointing at
 * that environment's brain — so callers surface it rather than resolving in silence.
 */
export function resolveSkipRegistryURI(
    fallbackURI?: string | null,
    registryName: string = DEFAULT_SKIP_REGISTRY_NAME,
): ResolvedSkipRegistryURI {
    const override = process.env[getRegistryURIOverrideEnvVar(registryName)]?.trim();
    if (override) {
        return { uri: stripTrailingSlashes(override), source: 'override' };
    }

    // Read ASK_SKIP_URL directly rather than through getSkipConfig(): only the URL matters here,
    // and getSkipConfig() also walks the filesystem for skip.config.cjs — a require() that would
    // let a malformed config file break registry resolution.
    const skipURL = process.env.ASK_SKIP_URL?.trim();
    if (skipURL) {
        return { uri: getSkipRegistryURI(skipURL), source: 'brain' };
    }

    const existing = fallbackURI?.trim();
    if (existing) {
        return { uri: stripTrailingSlashes(existing), source: 'stored' };
    }

    return { uri: getSkipRegistryURI(), source: 'default' };
}

/**
 * Asks the configured brain which registry name it publishes under.
 *
 * The brain is the single source of truth for this. Deriving it on the client from
 * `ASK_SKIP_URL` would be guessing: a URL is not an identity (two URLs can reach the same
 * brain, and one URL can be reassigned), and independent derivation on both sides lets
 * them disagree silently — producing `Registry not found: <name>` with no obvious cause.
 *
 * Returns `null` on any failure — unreachable brain, non-200, malformed body, or a brain
 * too old to report the field. Callers must treat `null` as "leave the record alone"
 * rather than substituting a default: creating a wrongly-named registry record is worse
 * than creating none, because it yields specs pointing at a registry nobody serves.
 */
export async function fetchSkipRegistryName(
    options: { skipURL?: string; apiKey?: string; timeoutMs?: number } = {},
): Promise<string | null> {
    const baseURL = stripTrailingSlashes(options.skipURL ?? process.env.ASK_SKIP_URL ?? DEFAULT_SKIP_BASE_URL);
    const url = `${baseURL}/registry/api/v1/registry`;

    try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (options.apiKey) {
            headers.Authorization = `Bearer ${options.apiKey}`;
        }

        const response = await fetch(url, {
            headers,
            signal: AbortSignal.timeout(options.timeoutMs ?? 10000),
        });
        if (!response.ok) {
            LogError(`[skip-config] Registry info request to ${url} returned HTTP ${response.status}.`);
            return null;
        }

        const body = (await response.json()) as { registryName?: unknown };
        const name = typeof body.registryName === 'string' ? body.registryName.trim() : '';
        if (!name) {
            // A brain predating per-environment naming omits the field entirely. That is
            // not an error — it simply cannot tell us, so the caller leaves things as they are.
            return null;
        }
        return name;
    } catch (error: unknown) {
        LogError(
            `[skip-config] Could not read the registry name from ${url}: ` +
            `${error instanceof Error ? error.message : String(error)}`,
        );
        return null;
    }
}

/**
 * Entity-filtering configuration loaded from `skip.config.cjs` (or defaults).
 * Controls which MJ entities are included in the metadata payload sent to the
 * Skip Brain API on each request.
 */
export interface SkipEntitiesToSendConfig {
    /** Schemas whose entities are excluded from the Skip payload (e.g. `['__mj']`). */
    excludeSchemas: string[];
    /** Specific entity names to include even when their schema is in `excludeSchemas`. */
    includeEntitiesFromExcludedSchemas: string[];
}

/**
 * Configuration shape consumed by the Skip client SDK.
 */
export interface SkipClientConfig {
    /** Skip API base URL (e.g. `https://brain-prod.askskip.ai`). Endpoints like `/chat` are derived from this. */
    skipURL?: string;
    apiKey?: string;
    baseUrl?: string;
    publicUrl?: string;
    graphqlPort?: number;
    graphqlRootPath?: string;
    entitiesToSend?: SkipEntitiesToSendConfig;
    /**
     * When true, the `/eval/run` and `/eval/run-prompt` proxy endpoints are
     * registered on the client MJAPI server. Only enable on environments that
     * serve as eval targets (e.g. More Cheese staging).
     *
     * Set in `skip.config.cjs`:
     * ```js
     * module.exports = { enableEval: true, entitiesToSend: { ... } };
     * ```
     *
     * @default false
     */
    enableEval?: boolean;
    /**
     * How long `/eval/run` waits for the Skip API's `/eval/run-agent` response, in
     * milliseconds. Agent evals run the whole pipeline before responding, so a hard case
     * can take well over five minutes.
     *
     * Without this, Node's fetch gives up after its 300 s default wait for response headers
     * and the eval is reported as `fetch failed` while Skip is still working.
     *
     * Set in `skip.config.cjs`:
     * ```js
     * module.exports = { enableEval: true, evalRunAgentTimeoutMs: 15 * 60 * 1000 };
     * ```
     *
     * @default 600000 (10 minutes)
     */
    evalRunAgentTimeoutMs?: number;
    /**
     * When true, chat requests send the entity and query catalogs by reference (one manifest hash per kind)
     * and resend items only when Skip reports a `catalog_miss`. Set to false to always send the full
     * catalogs, as SDKs before this setting did. Requires a Skip Brain that understands `catalogRefs`.
     *
     * Set in `skip.config.cjs`:
     * ```js
     * module.exports = { catalogByReference: false };
     * ```
     *
     * @default true
     */
    catalogByReference?: boolean;
    /**
     * Category roots whose queries the SDK sends in its query catalog: a query is sent when its category path
     * equals a root or sits under it. Skip fetches any other query it needs on demand. Defaults to ground truth
     * queries and the MJ feature categories (`SKIP_EXPOSED_QUERY_CATEGORIES` in `@askskip/types`).
     *
     * Set in `skip.config.cjs`:
     * ```js
     * module.exports = { exposedQueryCategories: ['Golden-Queries', 'MJ/Lists', 'MJ/Tags', 'Reports/Finance'] };
     * ```
     */
    exposedQueryCategories?: string[];
    /**
     * Lifetime in seconds for per-request user callback JWTs (`callingServerAccessToken`).
     * Skip Brain cannot refresh a token mid-run, so this must outlast queue wait + pipeline execution.
     *
     * @default 3600 (1 hour)
     */
    callbackTokenLifetimeSeconds?: number;
}

/** Default for {@link SkipClientConfig.evalRunAgentTimeoutMs}: 10 minutes. */
export const DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS = 10 * 60 * 1000;

/** Default for {@link SkipClientConfig.callbackTokenLifetimeSeconds}: 1 hour. */
export const DEFAULT_CALLBACK_TOKEN_LIFETIME_SECONDS = 60 * 60;

/** MJ Credential name storing the per-install P-256 ES256 callback signing key ring and `installId`. */
export const SKIP_CALLBACK_SIGNING_CREDENTIAL_NAME = 'Skip Callback Signing Keys';

/** Stable ID of the seeded `MJ: Authentication Providers` row for `askskip-callback` user tokens. */
export const SKIP_CALLBACK_AUTH_PROVIDER_ID = 'A5FEBB36-2D1E-4456-A8A2-E1FE95DD2A48';

/**
 * Default entity-filtering config. Excludes internal MJ metadata schemas while
 * explicitly including a handful of __mj entities that Skip needs for context.
 * Exported so the setup wizard can generate a skip.config.cjs with these defaults.
 */
export const DEFAULT_ENTITIES_TO_SEND: SkipEntitiesToSendConfig = {
    excludeSchemas: ['__mj'],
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
};

/** One-shot flag so on-demand loads don't repeat the "loaded from <path>" status line. */
let configLoadLogged = false;

/**
 * True when `error` is Node's MODULE_NOT_FOUND for the `./skip.config.cjs` probe itself —
 * i.e. no config file exists at this directory level. A MODULE_NOT_FOUND raised while
 * *evaluating* an existing config (a broken `require()` inside it) names the other module
 * in its message and lists the config file in its `requireStack`, so it is NOT not-found.
 */
function isConfigFileNotFound(error: unknown, configPath: string): boolean {
    if (!(error instanceof Error)) {
        return false;
    }
    const err = error as Error & { code?: string; requireStack?: string[] };
    return (
        err.code === 'MODULE_NOT_FOUND' &&
        err.message.startsWith(`Cannot find module './skip.config.cjs'`) &&
        !(err.requireStack ?? []).includes(configPath)
    );
}

/**
 * Loads the `skip.config.cjs` file, searching from `startDir` (the MJAPI working
 * directory by default) up to and including the filesystem root. This handles mono-repo
 * layouts where `skip.config.cjs` lives at the repo root but the MJAPI process CWD is a
 * nested `apps/MJAPI` directory.
 *
 * Uses `createRequire` for ESM compatibility — the config file is CommonJS (.cjs)
 * so it must be loaded via require(), not import().
 *
 * A config file that exists but fails to evaluate (syntax error, broken internal
 * require) stops the search: loading a *different* skip.config.cjs from an ancestor
 * directory would silently apply the wrong configuration. The failure is logged loudly
 * and `null` is returned so built-in defaults apply — boot paths must survive.
 */
export function loadSkipConfigFile(startDir: string = process.cwd()): Record<string, unknown> | null {
    const root = parse(startDir).root;
    let dir = startDir;

    for (;;) {
        const configPath = resolve(dir, 'skip.config.cjs');
        try {
            const req = createRequire(resolve(dir, '__placeholder.js'));
            const cfg = req('./skip.config.cjs') as Record<string, unknown>;
            if (!configLoadLogged) {
                configLoadLogged = true;
                LogStatus(`[skip-config] Loaded skip.config.cjs from ${configPath}`);
            }
            return cfg;
        } catch (error: unknown) {
            if (!isConfigFileNotFound(error, configPath)) {
                LogError(
                    `[skip-config] skip.config.cjs exists at ${configPath} but failed to load: ` +
                    `${error instanceof Error ? error.message : String(error)}. ` +
                    `Built-in defaults will be used until the file is fixed or removed.`,
                );
                return null;
            }
        }
        if (dir === root) {
            return null;
        }
        dir = dirname(dir);
    }
}

/**
 * Extracts the `entitiesToSend` section from the loaded config,
 * falling back to {@link DEFAULT_ENTITIES_TO_SEND}.
 */
function resolveEntitiesToSend(cfg: Record<string, unknown> | null): SkipEntitiesToSendConfig {
    const section = cfg?.entitiesToSend as Partial<SkipEntitiesToSendConfig> | undefined;
    if (section) {
        return {
            excludeSchemas: section.excludeSchemas ?? DEFAULT_ENTITIES_TO_SEND.excludeSchemas,
            includeEntitiesFromExcludedSchemas:
                section.includeEntitiesFromExcludedSchemas ?? DEFAULT_ENTITIES_TO_SEND.includeEntitiesFromExcludedSchemas,
        };
    }
    return DEFAULT_ENTITIES_TO_SEND;
}

/**
 * Extracts `evalRunAgentTimeoutMs` from the loaded config, falling back to
 * {@link DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS} when it is absent or not a positive number.
 * An invalid value is logged rather than thrown: boot paths must survive a bad config.
 */
export function resolveEvalRunAgentTimeoutMs(cfg: Record<string, unknown> | null): number {
    const value = cfg?.evalRunAgentTimeoutMs;
    if (value === undefined || value === null) {
        return DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS;
    }
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value;
    }
    LogError(
        `[skip-config] evalRunAgentTimeoutMs must be a positive number of milliseconds; got ${JSON.stringify(value)}. ` +
        `Using the default of ${DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS} ms.`,
    );
    return DEFAULT_EVAL_RUN_AGENT_TIMEOUT_MS;
}

/**
 * Extracts `exposedQueryCategories` from the loaded config, falling back to the default exposed set when it is
 * absent or not a list of non-empty strings. An invalid value is logged rather than thrown: boot paths must survive
 * a bad config.
 */
export function resolveExposedQueryCategories(cfg: Record<string, unknown> | null): string[] {
    const value = cfg?.exposedQueryCategories;
    if (value === undefined || value === null) {
        return [...SKIP_EXPOSED_QUERY_CATEGORIES];
    }
    if (Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim().length > 0)) {
        return value.map((v: string) => v.trim());
    }
    LogError(
        `[skip-config] exposedQueryCategories must be a list of category paths; got ${JSON.stringify(value)}. ` +
        `Using the default: ${SKIP_EXPOSED_QUERY_CATEGORIES.join(', ')}.`,
    );
    return [...SKIP_EXPOSED_QUERY_CATEGORIES];
}

/** The parts of the MJAPI address that make up the URL Skip calls back to. */
export interface SkipCallbackURLParts {
    baseUrl?: string;
    publicUrl?: string;
    graphqlPort?: number;
    graphqlRootPath?: string;
}

/**
 * Builds the URL Skip Brain calls back to (`callingServerURL`): this MJAPI's GraphQL endpoint.
 *
 * With `MJAPI_PUBLIC_URL` set, that is the public URL. When the public URL is a bare origin
 * (no path) and GraphQL is served under a root path (`GRAPHQL_ROOT_PATH`, e.g. `/api/` behind a
 * CDN that routes `/api/*` to MJAPI), the root path is appended: the bare origin serves the web
 * app, so a callback to it gets HTML back. A public URL that already carries a path is used as
 * given, so an operator can still name the exact endpoint. Without a public URL the address is
 * `baseUrl:graphqlPort` plus the root path, as before.
 */
export function buildSkipCallbackURL(parts: SkipCallbackURLParts): string {
    const rootPath = parts.graphqlRootPath || '/';
    if (!parts.publicUrl) {
        return `${parts.baseUrl ?? 'http://localhost'}:${parts.graphqlPort ?? 4000}${rootPath}`;
    }
    let parsed: URL;
    try {
        parsed = new URL(parts.publicUrl);
    } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        LogError(`[skip-config] MJAPI_PUBLIC_URL is not a valid URL (${msg}); using it as given for the Skip callback.`);
        return parts.publicUrl;
    }
    if ((parsed.pathname === '' || parsed.pathname === '/') && rootPath !== '/') {
        return `${parsed.origin}${rootPath.startsWith('/') ? rootPath : `/${rootPath}`}`;
    }
    return parts.publicUrl;
}

/**
 * Reads Skip client configuration from environment variables and skip.config.cjs.
 */
export function getSkipConfig(): SkipClientConfig {
    const fileCfg = loadSkipConfigFile();
    return {
        skipURL: process.env.ASK_SKIP_URL ?? DEFAULT_SKIP_BASE_URL,
        apiKey: process.env.ASK_SKIP_API_KEY,
        // Defaults mirror MJServer's config.ts (baseUrl/publicUrl/graphqlPort/graphqlRootPath)
        // so the callback URL `${baseUrl}:${graphqlPort}${graphqlRootPath}` is well-formed even
        // when the env vars are unset (otherwise graphqlRootPath -> "undefined" in the URL).
        baseUrl: process.env.GRAPHQL_BASE_URL ?? 'http://localhost',
        publicUrl: process.env.MJAPI_PUBLIC_URL, // empty/undefined -> SDK falls back to baseUrl:port+rootPath
        graphqlPort: process.env.GRAPHQL_PORT ? parseInt(process.env.GRAPHQL_PORT, 10) : 4000,
        graphqlRootPath: process.env.GRAPHQL_ROOT_PATH ?? '/',
        entitiesToSend: resolveEntitiesToSend(fileCfg),
        enableEval: fileCfg?.enableEval === true,
        evalRunAgentTimeoutMs: resolveEvalRunAgentTimeoutMs(fileCfg),
        catalogByReference: fileCfg?.catalogByReference !== false,
        exposedQueryCategories: resolveExposedQueryCategories(fileCfg),
    };
}

/**
 * Resolves the Skip API key, preferring the MJ-core encrypted credential store
 * (credential name 'Skip API Key') and falling back to the ASK_SKIP_API_KEY env
 * var when the credential is not seeded yet or any error occurs.
 */
export async function resolveSkipApiKey(contextUser: UserInfo): Promise<string | undefined> {
    try {
        await CredentialEngine.Instance.Config(false, contextUser);
        const resolved = await CredentialEngine.Instance.getCredential<{ apiKey: string }>('Skip API Key', {
            contextUser,
            subsystem: 'SkipClient'
        });
        return resolved?.values?.apiKey ?? process.env.ASK_SKIP_API_KEY;
    } catch {
        return process.env.ASK_SKIP_API_KEY;
    }
}

/**
 * Returns the database platform Skip should target, derived from DB_PLATFORM.
 * Uses the same env var as MJ's resolveDbPlatformFromEnv() for consistency.
 * Falls back to DB_PROVIDER for backward compatibility.
 */
export function getDbType(): 'sqlserver' | 'postgresql' {
    const raw = (process.env.DB_PLATFORM ?? process.env.DB_PROVIDER ?? '').trim().toLowerCase();
    if (raw === 'postgresql' || raw === 'pg') {
        return 'postgresql';
    }
    return 'sqlserver';
}
