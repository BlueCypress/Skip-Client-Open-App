/**
 * Structured error types for Skip API responses.
 *
 * Provides machine-actionable error classification so clients can programmatically
 * handle specific failure scenarios (e.g., re-provisioning a callback key) instead
 * of parsing human-readable error strings.
 *
 * Design follows a two-level taxonomy inspired by Stripe's error model:
 * - `SkipErrorType` — broad category for coarse branching (stable, rarely extended)
 * - `SkipErrorCode` — specific code for precise programmatic responses (extensible)
 *
 * Both use the `const + typeof` pattern matching SkipRequestPhase/SkipResponsePhase.
 */

import type { SkipCatalogKind, SkipCatalogMissingItems } from './catalog-types.js';

/**
 * Broad error classification. Maps 1:1 to the server's internal ErrorCategory.
 * Clients can switch on this for coarse handling; unknown values should be
 * treated as 'unknown'.
 */
export const SkipErrorType = {
    /** Database connectivity or query execution failure */
    database: 'database',
    /** AI model invocation failure (rate limit, context overflow, etc.) */
    ai_model: 'ai_model',
    /** Request validation failure (missing fields, invalid format) */
    validation: 'validation',
    /** Component generation or execution failure */
    component: 'component',
    /** Authentication or authorization failure */
    authentication: 'authentication',
    /** Calling server (MJAPI) unreachable or offline */
    server_unreachable: 'server_unreachable',
    /** Query generation or execution failure */
    query: 'query',
    /** The request ran past Skip's time limit and was stopped */
    timeout: 'timeout',
    /** The request reached one of the organization's Skip spending limits */
    spend_limit: 'spend_limit',
    /** Unclassified error */
    unknown: 'unknown',
} as const;
export type SkipErrorType = typeof SkipErrorType[keyof typeof SkipErrorType];

/**
 * Specific, machine-actionable error codes. Clients switch on these for precise
 * programmatic responses (e.g., re-provisioning a callback key on `invalid_callback_key`).
 *
 * Codes are globally unique. New codes can be added without a breaking change —
 * clients should fall back to the `type` for handling unknown codes.
 */
export const SkipErrorCode = {
    // ── authentication ──────────────────────────────────────────────────
    /** The scoped callback API key Skip uses to call back to MJAPI is invalid or expired */
    invalid_callback_key: 'invalid_callback_key',
    /** The Skip API key (x-api-key header) is invalid */
    invalid_api_key: 'invalid_api_key',
    /** The access token (JWT) has expired */
    token_expired: 'token_expired',
    /** The per-request user callback JWT (`callingServerAccessToken`) expired mid-run */
    callback_token_expired: 'callback_token_expired',
    /** Skip Brain does not yet hold a registered callback credential / P-256 signing key ring for this `(OrganizationID, APIKeyID)` */
    missing_signing_key: 'missing_signing_key',
    /** Optimistic concurrency conflict (`expectedUpdatedAt` did not match current record) */
    concurrency_conflict: 'concurrency_conflict',
    /** User lacks required permissions for the requested operation */
    insufficient_permissions: 'insufficient_permissions',
    /** User lacks read permission on an entity required to answer the request */
    entity_access_denied: 'entity_access_denied',

    // ── server_unreachable ──────────────────────────────────────────────
    /** MJAPI server URL or API key is not configured */
    missing_configuration: 'missing_configuration',
    /** MJAPI endpoint could not be reached (DNS, network, firewall) */
    endpoint_unreachable: 'endpoint_unreachable',
    /** MJAPI endpoint is offline (404, 502, 503) */
    endpoint_offline: 'endpoint_offline',

    // ── validation ──────────────────────────────────────────────────────
    /** The calling Skip Client SDK version is below `SKIP_MIN_SDK_VERSION` (HTTP 426) */
    upgrade_required: 'upgrade_required',
    /** A required request field is missing */
    missing_required_field: 'missing_required_field',
    /** A request field has an invalid format or value */
    invalid_request_format: 'invalid_request_format',
    /**
     * Skip doesn't hold a catalog the request referenced by hash (`catalogRefs`), or still lacks some of its
     * items after a retry. Resend per `retryAction: resend_catalog`: the manifest and the items listed in
     * `missingItems`, or the manifest and every changed item for the kinds in `missingKinds`.
     */
    catalog_miss: 'catalog_miss',

    // ── ai_model ────────────────────────────────────────────────────────
    /** AI provider rate limit exceeded */
    rate_limit_exceeded: 'rate_limit_exceeded',
    /** AI model context window exceeded */
    context_overflow: 'context_overflow',
    /** AI provider returned an error */
    model_error: 'model_error',

    // ── database ────────────────────────────────────────────────────────
    /** Database connection failed or timed out */
    connection_failed: 'connection_failed',
    /** Query execution timed out */
    query_timeout: 'query_timeout',

    // ── component ───────────────────────────────────────────────────────
    /** Component code generation failed */
    generation_failed: 'generation_failed',
    /** Component code execution failed in sandbox */
    execution_failed: 'execution_failed',

    // ── query ───────────────────────────────────────────────────────────
    /** Generated SQL was invalid or could not be executed */
    invalid_sql: 'invalid_sql',
    /** Query returned no results */
    empty_result: 'empty_result',

    // ── timeout ─────────────────────────────────────────────────────────
    /**
     * Skip stopped the request because it exceeded its processing time limit or its maximum
     * age. Retrying the same request will usually time out again; narrow it first.
     */
    request_timeout: 'request_timeout',

    // ── spend_limit ─────────────────────────────────────────────────────
    /**
     * Skip stopped the request because it reached the organization's cost cap for a single request
     * (`skip.usage.maxCostPerRequest`). Retrying the same request will usually reach it again; narrow it
     * first, or an administrator raises the cap.
     */
    request_cost_cap_reached: 'request_cost_cap_reached',
    /**
     * Skip refused the request before running it because the organization has reached its monthly spend limit
     * (`skip.usage.monthlySpendLimit`). Nothing was spent on it. Requests are refused until the limit resets on
     * the 1st (UTC) or an administrator raises it.
     */
    monthly_spend_limit_reached: 'monthly_spend_limit_reached',

    // ── unknown ─────────────────────────────────────────────────────────
    /** Catch-all for unclassified errors */
    internal_error: 'internal_error',
} as const;
export type SkipErrorCode = typeof SkipErrorCode[keyof typeof SkipErrorCode];

/**
 * Machine-readable hint for what kind of retry the client should attempt.
 */
export const SkipRetryAction = {
    /** Retry the same request without changes */
    retry: 'retry',
    /** Re-provision credentials and retry the request */
    reprovision_and_retry: 'reprovision_and_retry',
    /** Modify the request (simplify, rephrase) and retry */
    modify_and_retry: 'modify_and_retry',
    /** Do not retry — requires user or admin intervention */
    do_not_retry: 'do_not_retry',
    /** Resend the referenced catalogs' manifests and missing items (see `catalog_miss`) */
    resend_catalog: 'resend_catalog',
    /** Resend the client's P-256 public key ring (`callingServerSigningPublicKey` / `signingPublicKey`) and retry */
    register_signing_key_and_retry: 'register_signing_key_and_retry',
} as const;
export type SkipRetryAction = typeof SkipRetryAction[keyof typeof SkipRetryAction];

/**
 * Structured error detail attached to SkipAPIResponse when `success` is false.
 *
 * Provides machine-actionable context so clients can handle specific error
 * scenarios programmatically rather than parsing the `error` string.
 *
 * The `message` field is always identical to `SkipAPIResponse.error` for
 * backward compatibility — old clients that only read `error` continue to work.
 */
export interface SkipErrorDetail {
    /**
     * Broad error category. Stable — new values are rare and additive.
     * Clients should handle unknown types gracefully (treat as 'unknown').
     */
    type: SkipErrorType;

    /**
     * Specific error code for machine-actionable responses. More granular
     * than `type`. New codes are added as needed without breaking changes.
     * Clients should fall back to `type` for unknown codes.
     */
    code: SkipErrorCode;

    /**
     * Human-readable error description.
     */
    message: string;

    /**
     * User-facing suggested action text. Can be displayed directly in UI.
     * Example: "Please verify your MJAPI server is running and accessible."
     */
    suggestedAction?: string;

    /**
     * Whether this error is likely transient and the request can be retried.
     */
    retryable: boolean;

    /**
     * Machine-readable hint for what kind of retry to attempt.
     * Only meaningful when `retryable` is true.
     */
    retryAction?: SkipRetryAction;

    /**
     * Optional technical details. Only populated when the error category
     * is configured to include details (e.g., validation errors).
     * Never contains sensitive information (credentials, internal IPs).
     */
    details?: string;

    /**
     * With `catalog_miss`: the catalog kinds whose manifest Skip doesn't hold. Resend each one's manifest and
     * the items that changed since the last manifest Skip accepted.
     */
    missingKinds?: SkipCatalogKind[];

    /**
     * With `catalog_miss`: the exact item IDs Skip still lacks after it stored a resent manifest. Resend these.
     */
    missingItems?: SkipCatalogMissingItems[];
}
