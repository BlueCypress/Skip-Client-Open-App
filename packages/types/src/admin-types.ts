/**
 * Wire contracts for client-signed P-256 public keys, per-caller entity readability,
 * and `/admin/v1` organization administration routes between `@askskip/server` and Skip Brain.
 */

/** Issuer claim (`iss`) on per-request user callback JWTs. */
export const SKIP_CALLBACK_TOKEN_ISSUER = 'askskip-callback' as const;

/** Issuer claim (`iss`) on per-request `/admin/v1` client-signed admin assertions. */
export const SKIP_ADMIN_TOKEN_ISSUER = 'askskip-admin' as const;

/** Issuer claim (`iss`) on `POST /callback/v1/register` ES256 proof headers (`3.1`, `3.2`). */
export const SKIP_CALLBACK_REGISTER_TOKEN_ISSUER = 'askskip-callback-register' as const;

/** Scope claim (`scope`) on per-request user callback JWTs. */
export const SKIP_CALLBACK_READ_SCOPE = 'skip:callback:read' as const;

/** HTTP header carrying the scoped Skip callback API key alongside a user `Authorization: Bearer` JWT. */
export const SKIP_CALLBACK_KEY_HEADER = 'x-skip-callback-key' as const;

/** HTTP header carrying the short-lived ES256 client-signed assertion on `/admin/v1` requests. */
export const SKIP_ADMIN_TOKEN_HEADER = 'x-skip-admin-token' as const;

/** HTTP header carrying the ES256 key-possession / rotation signature on `POST /callback/v1/register`. */
export const SKIP_REGISTRATION_PROOF_HEADER = 'x-skip-registration-proof' as const;

/** Prefix stamped onto `sessionId` inside `askskip-callback` JWTs so MJ's `AuthCache` preserves callback provenance. */
export const SKIP_CALLBACK_SESSION_PREFIX = 'askskip-callback:' as const;

/** Public EC P-256 JWK exported by the client MJAPI for ES256 token verification. */
export interface SkipPublicJwk {
    kty: 'EC';
    crv: 'P-256';
    x: string;
    y: string;
    kid: string;
    alg?: 'ES256';
    use?: 'sig';
    /** Optional ISO-8601 expiry timestamp set on rotated-out previous keys during the overlap window. */
    expiresAt?: string;
}

/**
 * Per-API-key P-256 public key ring registered via `POST /callback/v1/register` so Skip Brain can
 * verify `askskip-callback` user tokens and `x-skip-admin-token` ES256 assertions (`3.1`, `3.10`).
 */
export interface SkipSigningPublicKey {
    /** Active key (first) plus any previous key still within its overlap window. */
    keys: SkipPublicJwk[];
}

/**
 * Per-caller entity access constraints evaluated on the client MJAPI from `contextUser`'s MJ roles,
 * keeping the organization's `SkipCatalog` shared while preventing metadata/profile leaks and dead-end SQL plans.
 */
export interface SkipCallerEntityAccess {
    /** Exposed entity IDs where `contextUser` lacks `CanRead`. */
    unreadableEntityIDs: string[];
    /** Exposed entity IDs where `contextUser` has an active Row-Level Security filter (ad-hoc SQL refused on MJ 6.2.2; `RunView` allowed). */
    rlsFilteredEntityIDs: string[];
    /** Exposed entity IDs where `contextUser` has Field-Level Security denied columns (ad-hoc SQL refused on MJ 6.2.2; `RunView` strips denied columns). */
    flsRestrictedEntityIDs: string[];
}

/** JWT claims carried inside an `askskip-callback` user-identity callback token. */
export interface SkipCallbackTokenClaims {
    iss: typeof SKIP_CALLBACK_TOKEN_ISSUER;
    /** Registered Skip API key ID (`apiKeyID`, returned by `POST /callback/v1/register` — `3.10`). */
    aud: string;
    sub: string;
    email: string;
    /** Signed `Skip Administrator` flag evaluated on the client MJAPI (`3.4`). */
    isSkipAdministrator: boolean;
    sessionId: string;
    jti: string;
    scope: typeof SKIP_CALLBACK_READ_SCOPE;
    iat: number;
    exp: number;
}

/** JWT claims carried inside an `askskip-admin` `/admin/v1` assertion header (`x-skip-admin-token`). */
export interface SkipAdminTokenClaims {
    iss: typeof SKIP_ADMIN_TOKEN_ISSUER;
    /** Registered Skip API key ID (`apiKeyID`, returned by `POST /callback/v1/register` — `3.10`). */
    aud: string;
    /** Calling MJ User ID for interactive admin operations, or `'system-hook'` for entity/startup hooks. */
    sub: string;
    /** Authenticated email of the acting `Skip Administrator` (present on interactive operations). */
    email?: string;
    /** True when the caller was verified to hold `Skip Administrator` on the client MJAPI (or `'system-hook'`). */
    isSkipAdministrator: boolean;
    iat: number;
    exp: number;
    jti: string;
}

/** JWT claims carried inside `x-skip-registration-proof` on `POST /callback/v1/register` (`3.1`, `3.2`). */
export interface SkipCallbackRegistrationProofClaims {
    iss: typeof SKIP_CALLBACK_REGISTER_TOKEN_ISSUER;
    sub: 'callback-register';
    /** Required when updating/rotating an already-pinned `(OrganizationID, APIKeyID)` registration (`aud === apiKeyID`). */
    aud?: string;
    /** Hex SHA-256 digest of canonical `{ callingServerURL, callingServerAPIKey: callingServerAPIKey ?? '', kids }`. */
    bodySha256: string;
    iat: number;
    exp: number;
    jti: string;
}

/** Request payload for `POST /callback/v1/register` (`skip:callback:register` scope). */
export interface SkipCallbackRegistrationRequest {
    callingServerURL: string;
    /** Required on initial registration or callback key rotation; omitted when rotating signing keys only. */
    callingServerAPIKey?: string;
    signingPublicKey: SkipSigningPublicKey;
    /** Reserved slot for organization data-sharing level once reduced modes are re-enabled (`3.5`). */
    dataSharingLevel?: string;
}

/** Response returned by `POST /callback/v1/register`. */
export interface SkipCallbackRegistrationResponse {
    /** Canonical Skip `APIKeyID` to use as JWT `aud` on `askskip-callback` and `askskip-admin` tokens (`3.10`). */
    apiKeyID: string;
    callbackUrl: string;
    activeKid: string;
}

/** Interactive human administrator performing an `/admin/v1` action from the client Skip Admin UI. */
export interface SkipAdminActingUser {
    email: string;
    mjUserID?: string;
}

// ── Members (`/admin/v1/members`) ───────────────────────────────────────────

export type SkipAdminOrgRoleName = 'Owner' | 'Admin' | 'Member' | 'Read Only';
export type SkipAdminMembershipSource = 'Client' | 'Portal';

export interface SkipAdminMemberSummary {
    personID: string;
    email: string;
    name: string;
    role: SkipAdminOrgRoleName;
    managedBy: SkipAdminMembershipSource;
    lastSeenAt: string | null;
    addedAt: string;
}

export interface SkipAdminListMembersResponse {
    members: SkipAdminMemberSummary[];
}

export interface SkipAdminSetAdministratorRequest {
    isSkipAdministrator: boolean;
}

export interface SkipAdminSetAdministratorResponse {
    member: SkipAdminMemberSummary | null;
    skippedReason?: string;
}

export interface SkipAdminDeactivateMemberRequest {
    email: string;
}

export interface SkipAdminDeactivateMemberResponse {
    deactivated: boolean;
    skippedReason?: string;
}

export interface SkipAdminReconcileRequest {
    administratorEmails: string[];
    inactiveEmails?: string[];
}

export interface SkipAdminReconcileResponse {
    promoted: number;
    demoted: number;
    deactivated: number;
}

// ── AI Configuration (`/admin/v1/ai-configuration`) ─────────────────────────

export interface SkipAdminAIConfigurationOption {
    id: string;
    name: string;
    description: string | null;
    status: string;
    minimumPlanLevel: number;
    isCurrentlyAvailable: boolean;
}

export interface SkipAdminVendorRequirementStatus {
    vendorID: string;
    vendorName: string;
    credentialTypeName: string | null;
    isPreferred: boolean;
    hasCredential: boolean;
}

export interface SkipAdminCredentialReadiness {
    status: 'ready' | 'warning' | 'blocked';
    message: string;
    requirements: SkipAdminVendorRequirementStatus[];
}

export interface SkipAdminAIConfigurationResponse {
    availableConfigurations: SkipAdminAIConfigurationOption[];
    activeConfigurationID: string | null;
    updatedAt: string | null;
    readiness: SkipAdminCredentialReadiness | null;
}

export interface SkipAdminUpdateAIConfigurationRequest {
    actingUser: SkipAdminActingUser;
    configurationID: string;
    expectedUpdatedAt: string | null;
}

// ── Vendor Credentials (`/admin/v1/credentials`) ────────────────────────────

export interface SkipAdminCredentialFieldSchema {
    name: string;
    label: string;
    description?: string;
    isSecret: boolean;
    required: boolean;
}

export interface SkipAdminVendorCredentialStatus {
    vendorName: string;
    credentialUseID: string;
    credentialTypeName: string;
    fields: SkipAdminCredentialFieldSchema[];
    isConfigured: boolean;
    orgCredentialID: string | null;
    description: string | null;
    updatedAt: string | null;
    lastUsedAt: string | null;
    expiresAt: string | null;
}

export interface SkipAdminListCredentialsResponse {
    vendors: SkipAdminVendorCredentialStatus[];
}

export interface SkipAdminUpsertCredentialRequest {
    actingUser: SkipAdminActingUser;
    /** Secret key/value pairs to encrypt in Skip Brain. Never returned by any `GET` route. */
    values: Record<string, string>;
    description?: string | null;
    expiresAt?: string | null;
    expectedUpdatedAt: string | null;
}

export interface SkipAdminDeleteCredentialRequest {
    actingUser: SkipAdminActingUser;
    expectedUpdatedAt: string | null;
}

// ── API Keys (`/admin/v1/api-keys`) ─────────────────────────────────────────

export interface SkipAdminGrantableScope {
    id: string;
    scopePath: string;
    displayName: string;
    description: string | null;
    accessLevel: string;
}

export interface SkipAdminAPIKeySummary {
    apiKeyID: string;
    label: string;
    description: string | null;
    status: 'Active' | 'Revoked';
    createdAt: string;
    lastUsedAt: string | null;
    expiresAt: string | null;
    scopePaths: string[];
    isCurrentKey: boolean;
}

export interface SkipAdminListAPIKeysResponse {
    keys: SkipAdminAPIKeySummary[];
    callerAPIKeyID: string;
    callerScopePaths: string[];
    grantableScopes: SkipAdminGrantableScope[];
}

export interface SkipAdminCreateAPIKeyRequest {
    actingUser: SkipAdminActingUser;
    label: string;
    description?: string;
    expiresAt?: string | null;
    /** Requested scope paths; must be a subset of the calling key's granted scopes. Defaults to caller's scopes. */
    scopePaths?: string[];
}

export interface SkipAdminCreateAPIKeyResponse {
    key: SkipAdminAPIKeySummary;
    /** Shown once at creation time; never stored in plaintext or returned again. */
    rawKey: string;
}

export interface SkipAdminRevokeAPIKeyRequest {
    actingUser: SkipAdminActingUser;
    /**
     * Optional overlap grace window in seconds (e.g. `300` during multi-replica key rotation).
     * When `> 0`, sets `ExpiresAt = now + graceWindowSeconds` instead of immediate revocation;
     * when `0` or omitted, revokes the key immediately.
     */
    graceWindowSeconds?: number;
}

export interface SkipAdminRevokeAPIKeyResponse {
    revoked: boolean;
    expiresAt: string | null;
}

// ── Knowledge Notes (`/admin/v1/knowledge-notes`) ───────────────────────────

export type SkipAdminKnowledgeNoteType =
    | 'Domain'
    | 'Metric'
    | 'Policy'
    | 'Term'
    | 'Process'
    | 'Role'
    | 'AgentBehavior';

export type SkipAdminKnowledgeTargetPhase = 'Requirements' | 'Data' | 'Design' | 'Code';

export type SkipAdminKnowledgeNoteStatus =
    | 'Candidate'
    | 'Proposed'
    | 'Approved'
    | 'Deprecated'
    | 'Rejected';

export type SkipAdminKnowledgeVerificationMethod = 'Manual' | 'Query' | 'Reconcile' | 'None';

export type SkipAdminKnowledgeLinkRole = 'AppliesTo' | 'Avoid' | 'PreferredOver';

export type SkipAdminKnowledgeLineageType = 'Supersedes' | 'SplitFrom' | 'MergedInto' | 'Refines';

export interface SkipAdminKnowledgeNoteItem {
    id: string;
    organizationID: string;
    title: string;
    body: string;
    noteType: SkipAdminKnowledgeNoteType;
    targetPhase: SkipAdminKnowledgeTargetPhase | null;
    status: SkipAdminKnowledgeNoteStatus;
    isGlobalPin: boolean;
    synonyms: string[];
    verificationMethod: SkipAdminKnowledgeVerificationMethod;
    verificationSummary: string | null;
    provingSQL: string | null;
    groundTruthQueryCategoryPath: string | null;
    groundTruthQueryName: string | null;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    claimHash: string;
    seenCount: number;
    proposedByEmail: string | null;
    approvedByEmail: string | null;
    approvedAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface SkipAdminKnowledgeLinkItem {
    id: string;
    knowledgeNoteID: string;
    linkRole: SkipAdminKnowledgeLinkRole;
    entityName: string | null;
    schemaName: string | null;
    fieldName: string | null;
    baseView: string | null;
}

export interface SkipAdminKnowledgeLinkDraft {
    id?: string;
    linkRole: SkipAdminKnowledgeLinkRole;
    entityName: string;
    schemaName: string;
    fieldName: string;
    baseView: string;
}

export interface SkipAdminKnowledgeLineageItem {
    id: string;
    sourceNoteID: string;
    targetNoteID: string;
    relationshipType: SkipAdminKnowledgeLineageType;
    createdAt: string;
}

export interface SkipAdminImpactedComponentItem {
    id: string;
    knowledgeNoteID: string;
    userComponentVersionID: string;
    source: string;
    createdAt: string;
}

export interface SkipAdminLegacyNoteItem {
    id: string;
    organizationID: string;
    phase: string;
    status: string;
    source: string;
    note: string;
    updatedAt: string;
}

export interface SkipAdminKnowledgeSnapshotResponse {
    notes: SkipAdminKnowledgeNoteItem[];
    links: SkipAdminKnowledgeLinkItem[];
    lineages: SkipAdminKnowledgeLineageItem[];
    impacted: SkipAdminImpactedComponentItem[];
    legacyNotes: SkipAdminLegacyNoteItem[];
}

export interface SkipAdminSaveKnowledgeNoteRequest {
    actingUser: SkipAdminActingUser;
    title: string;
    body: string;
    noteType: SkipAdminKnowledgeNoteType;
    targetPhase: SkipAdminKnowledgeTargetPhase | null;
    status: SkipAdminKnowledgeNoteStatus;
    isGlobalPin: boolean;
    synonyms: string[];
    verificationMethod: SkipAdminKnowledgeVerificationMethod;
    verificationSummary: string | null;
    provingSQL: string | null;
    groundTruthQueryCategoryPath: string | null;
    groundTruthQueryName: string | null;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    links: SkipAdminKnowledgeLinkDraft[];
    /** Set true after the user confirms saving a rule whose claim matches a previously Rejected note. */
    forceCreateRejected?: boolean;
    expectedUpdatedAt?: string | null;
}

export interface SkipAdminSaveKnowledgeNoteResponse {
    noteID: string;
    deprecatedNoteIDs: string[];
    snapshot: SkipAdminKnowledgeSnapshotResponse;
}

export interface SkipAdminChangeKnowledgeNoteStatusRequest {
    actingUser: SkipAdminActingUser;
    nextStatus: SkipAdminKnowledgeNoteStatus;
}

export interface SkipAdminChangeKnowledgeNoteStatusResponse {
    noteID: string;
    status: SkipAdminKnowledgeNoteStatus;
    deprecatedNoteIDs: string[];
    snapshot: SkipAdminKnowledgeSnapshotResponse;
}

export interface SkipAdminDeleteKnowledgeNoteRequest {
    actingUser: SkipAdminActingUser;
}

export interface SkipAdminDeleteKnowledgeNoteResponse {
    deleted: boolean;
    snapshot: SkipAdminKnowledgeSnapshotResponse;
}
