/**
 * This file contains the fundamental API request and response types used for communication
 * between client applications and the Skip API server. These types define the core data
 * structures for:
 * 
 * - Main API requests and responses (SkipAPIRequest, SkipAPIResponse)
 * - API result wrapper for MJ API server responses (MJAPISkipResult)
 * - Request and response phase enumerations
 * - Special API request types (SkipAPIRunScriptRequest)
 * 
 * These types form the foundation of the Skip API communication protocol and are used
 * across all Skip API interactions regardless of the specific functionality being invoked.
 */

import { DataContext } from '@memberjunction/data-context';
import type { EntityInfo } from '@memberjunction/core';
import type { SkipMessage } from './conversation-types.js';
import type { SkipQueryInfo, SkipQueryCatalogEntry } from './query-types.js';
import type { SkipAPIRequestAPIKey } from './auth-types.js';
import type { SkipAPIArtifact } from './artifact-types.js';
import type { SkipAPIAgentNote, SkipAPIAgentNoteType } from './agent-types.js';
import type { SkipErrorDetail } from './error-types.js';
import type { SkipCatalogItems, SkipCatalogManifests, SkipCatalogRefs } from './catalog-types.js';
import type { DatabasePlatform } from '@memberjunction/sql-dialect';

/**
 * Describes the different request phases that are used to communicate with the Skip API Server
 * The phase of the conversation, defined as follows:
 * * initial_request: The initial request from the user - when a new conversation gets started or after a report is created, pass in this value
 * * clarify_question_response: Sometimes the Skip API server responds back to your request with a responsePhase of 'clarifying_question' - in this situation, the MJAPI server needs to communicate with the UI to ask the follow up question to the user. When you have that feedback from the user gathered and are providing the response to the clarifying question back to Skip API, use this requestPhase
 * * data_gathering_response: Sometimes the Skip API server responds back to your request with a responsePhase of 'data_request' - in this situation, the MJAPI server needs to process the data request, gather whatever additional data the Skip API has asked for, and then return it in the dataContext property of the SkipAPIRequest object. When you are finished gathering data and returning it to the Skip API server, use this requestPhase
 * * data_gathering_failure: When you send an API request to the Skip API server saying there was a data_gathering_failure that means that you attempted to retrieve data Skip requested but there was (typically) an error in the SQL statement that Skip generated and it needs to be regenerated. The MJAPI server code handles this scenario automatically.
 * * run_existing_script: Use this to run an existing script that was already processed. When this option is used, the script provided is run and the results are provided in the response.
 * * chat_with_a_record: This is used for the simple record chatting feature that is separate from other Skip API features. This is used for having a chat conversation with Skip about a specific record in the database that the user is typically looking at in a UI.
 */
export const SkipRequestPhase = {
    initial_request: 'initial_request',
    clarify_question_response: 'clarify_question_response',
    data_gathering_response: 'data_gathering_response',
    data_gathering_failure: 'data_gathering_failure',
    run_existing_script: 'run_existing_script',
    chat_with_a_record: 'chat_with_a_record'
} as const;
export type SkipRequestPhase = typeof SkipRequestPhase[keyof typeof SkipRequestPhase];

/**
 * Describes the different response phases that are used by the Skip API Server to respond back to the caller (usually the MJAPI server but can be anyone)
 * The response phase indicates if the Skip API server is asking for additional data, a clarifying question, or if the analysis is complete and the information has been provided
 * * queued: The request is waiting in the queue (sent by queue infrastructure, not Skip API) - indicates queue position and estimated wait time
 * * status_update: The Skip API server is providing a status update during processing
 * * clarifying_question: The Skip API server is asking for a clarifying question to be asked to the user - typecast the response to SkipAPIClarifyingQuestionResponse for all of the additional properties that are available in this response phase
 * * data_request: The Skip API server is asking for additional data to be gathered - typecast the response to SkipAPIDataRequestResponse for all of the additional properties that are available in this response phase
 * * analysis_complete: The Skip API server has completed the analysis and is providing the results - typecast the response to SkipAPIAnalysisCompleteResponse for all of the additional properties that are available in this response phase
 * * chat_with_a_record_complete: The Skip API server has completed the chat with a record and is providing the results - typecast the response to SkipAPIChatWithRecordResponse for all of the additional properties that are available in this response phase
 */
export const SkipResponsePhase = {
    queued: "queued",
    status_update: "status_update",
    clarifying_question: "clarifying_question",
    data_request: "data_request",
    analysis_complete: "analysis_complete",
    chat_with_a_record_complete: "chat_with_a_record_complete"
} as const;
export type SkipResponsePhase = typeof SkipResponsePhase[keyof typeof SkipResponsePhase];

/**
 * This type defines the shape of data that is passed back from the MJ API server to callers, typically the MJ Explorer UI
 */
export class MJAPISkipResult {
    /**
     * Indicates if the API request was successful or not, true if successful, false if not
     */
    Success: boolean;
  
    /**
     * Contains a more detailed status of the API request. This is typically used to provide additional information about the request, such as an error message if the request was not successful
     */
    Status: string; // required
  
    /**
     * The phase of the conversation, defined in the SkipResponsePhase type
     */
    ResponsePhase: SkipResponsePhase;

    /**
     * Contains the JSON data that is returned from the Skip API server. 
     * This can be a SkipAPIAnalysisCompleteResponse, SkipAPIClarifyingQuestionResponse, or SkipAPIDataRequestResponse.
     * To determine which type it is and to access the properties of the response, you will need to typecast 
     * this property to the appropriate type. For example:
     * 
     * if (result.ResponsePhase === 'analysis_complete') {
     *    // typecast the MJAPISkipResult object Result property
     *    const resultData = <SkipAPIAnalysisCompleteResponse>JSON.parse(result.Result);
     *    // now you can access the properties of the SkipAPIAnalysisCompleteResponse type in a strongly typed manner
     *    // and do whatever you want to do.
     * }
     */
    Result: string;
  
    /**
     * The MemberJunction Conversation ID assigned to this conversation. This is used to track the 
     * conversation in the database, used for conversation history, and will be generated by the MJ API server if
     * no existing Conversation ID was passed in with the request.
     */
    ConversationId: string;
  
    /**
     * The Conversation Detail ID for the inbound user message that was passed in with the request. 
     */
    UserMessageConversationDetailId: string;
  
    /**
     * The Conversation Detail ID for the outbound system message that was generated by the Skip API server, stored in the database by the MJ API server, 
     * and is being passed back here.
     */
    AIMessageConversationDetailId: string;
}

/**
 * Defines the shape of the data that is expected by the Skip API Server when making a request
 */
export class SkipAPIRequest {
    /**
     * An array of 1 or more messages that are part of the conversation. The Skip API server will use these messages to understand the context of the conversation. 
     * When Skip responds to a request, he provides a messages array as well that will include the input messages as well as additional messages that he has generated as part of the conversation.
     * In future requests for the same conversation it is important to include ALL of the messages that have been part of the conversation so far, so that Skip can understand the full context of the conversation.
     */
    messages: SkipMessage[];

    /**
     * @deprecated Organization context is now provided via Skip Agent Notes.
     * This field is retained for backward compatibility but is no longer used.
     */
    organizationInfo?: string;
    
    /**
     * The data context, use this to provide all of the data you have in a data context to Skip. You should provide this from cache or refreshed based on the parameters provided by the user.
     */
    dataContext?: DataContext;
    /**
     * Summary entity metadata that is passed into the Skip Server so that Skip has knowledge of the schema of the calling MJAPI environment.
     * Uses MemberJunction's native EntityInfo type directly — no intermediate conversion needed.
     * Serialized via EntityInfo.toJSON() and reconstructed via new EntityInfo(data) on the receiving side.
     */
    entities: EntityInfo[];
    /**
     * Stored queries in the MJ metadata that Skip can use and learn from
     */
    queries: SkipQueryInfo[];

    /**
     * @deprecated Not sent since Skip SDK 0.3.10, and ignored by Skip: it learns category paths from the queries it
     * can see and from its own creates, and asks the client for the `Skip/` tree when it names a query. Older SDKs
     * still send the name and category path of every query here.
     */
    queryCatalog?: SkipQueryCatalogEntry[];

    /**
     * The entity and query catalogs by reference: one manifest hash per kind. When a kind has a ref, its
     * `entities` / `queries` array is sent empty and Skip resolves the catalog from its own cache. Skip answers
     * `catalog_miss` when it doesn't hold a manifest; the client then retries with `catalogManifests` and
     * `catalogItems`. Absent: the arrays carry the full catalogs (the original protocol).
     */
    catalogRefs?: SkipCatalogRefs;

    /** Sent only on a retry after `catalog_miss`: the full manifest of each kind Skip reported missing. */
    catalogManifests?: SkipCatalogManifests;

    /** Sent only on a retry after `catalog_miss`: the items Skip is expected to lack, as canonical strings. */
    catalogItems?: SkipCatalogItems;

    /**
     * The conversation ID
     */
    conversationID: string;

    /**
     * The user email of the person making the request - this is part of the Skip API Authentication Request, along with the bearer token in the header
     */
    userEmail: string;  

    /**
     * @deprecated Organization is now resolved from the API key on the server side.
     * This field is retained for backward compatibility but is no longer required.
     */
    organizationID?: string;

    /**
     * The request phase, defined within the SkipRequestPhase type
     */
    requestPhase: SkipRequestPhase;

    /**
     * @deprecated Never send AI provider keys here. Skip ignores this field: it runs every request with the
     * organization's own AI credentials, which are stored in Skip. The Skip SDK stopped sending it in 0.3.10.
     * Retained only so older clients still type-check.
     */
    apiKeys?: SkipAPIRequestAPIKey[];

    /**
     * Optional, array of artifacts that already exist for the given conversation. 
     */
    artifacts?: SkipAPIArtifact[];

    /**
     * Optional notes that can be passed to Skip for additional context
     */
    notes?: SkipAPIAgentNote[];

    /**
     * Optional, list of the possible types of notes that an agent can store in the source MJ system
     */
    noteTypes?: SkipAPIAgentNoteType[];

    /**
     * Optional, if the calling server wants to enable the AI agent to call back to interact and request data or otherwise, this is the URL that the AI agent can use to call back to the source server
     */
    callingServerURL?: string

    /**
     * Optional, if the calling server wants to enable the AI agent to call back to interact and request data or otherwise, this is the API key that the AI agent can use to call back to the source server
     */
    callingServerAPIKey?: string

    /**
     * Optional, if the calling server requires the use of an additional short-lived access token beyond the API key, this is the token that the AI agent can use to call back to the source server during the lifecycle
     * of the request
     */
    callingServerAccessToken?: string;

    /**
     * Optional payload data that was returned from a previous response. When the Skip API returns a response
     * with a payload (e.g., a PRD from Requirements Expert), the client should pass that payload back in the
     * next request so the agent can continue building on it.
     *
     * This enables incremental artifact building where structured data accumulates throughout the conversation.
     * The payload is separate from artifacts - it represents work-in-progress data that hasn't been finalized yet.
     */
    payload?: Record<string, any>;

    /**
     * Optional reference ID from the calling system. When the MJ API proxies a request
     * to Skip, this contains the MJ-side Agent Run ID, enabling correlation between
     * the caller's execution tracking and Skip's execution tracking.
     */
    externalReferenceID?: string;

    /**
     * The database platform used by the calling MJ environment. This tells Skip which SQL dialect
     * to use when generating queries (e.g., SQL Server vs PostgreSQL syntax differences).
     * If not provided, Skip should default to 'sqlserver' for backward compatibility.
     */
    databasePlatform?: DatabasePlatform;

    /**
     * Optional features the calling Skip SDK can act on, from {@link SkipClientCapability}.
     * Absent means none: Skip must not rely on a feature the request does not declare.
     */
    clientCapabilities?: string[];

    /**
     * Version of the calling `@askskip/server` package. Informational only, for correlating
     * a Skip run to a client build — gate behavior on `clientCapabilities`, not on this.
     */
    skipSDKVersion?: string;

    /**
     * Optional governed Canon metadata from the client's `"MJ Canon"` semantic graph
     * (`MJ: Graph Concepts`, `MJ: Graph Edges`, `MJ: Entity Alternate Base Views`, and
     * optional deterministic Markdown domain document from `CanonGraphEngine.RenderCanonDocument`).
     */
    canon?: SkipCanonMetadata;

    /**
     * Optional routing hint passed from `SkipLocalAgent` when escalating to Skip Brain.
     */
    routingHint?: SkipRoutingHint;

    /**
     * Optional validated query and findings context carried when `SkipLocalAgent` escalates
     * a local answer to `Skip: Component Builder` so Skip Brain does not repeat completed work.
     */
    promotionContext?: SkipPromotionContext;

    /**
     * Client-configured data-sharing level governing what client data Skip's AI may see (#69 / Skip-Brain#758).
     * Defaults to `'schema-profiles-and-sample-rows'` when omitted (older clients).
     */
    dataSharingLevel?: SkipDataSharingLevel;
}

/**
 * Routing hint passed from `SkipLocalAgent` to Skip Brain.
 */
export interface SkipRoutingHint {
    intent: 'build' | 'modify' | 'approve' | 'analyze';
    confidence: 'high' | 'medium' | 'low';
    targetArtifactId?: string;
}

/**
 * Validated query and summary context carried when a local answer is promoted to
 * `Skip: Component Builder`.
 */
export interface SkipPromotionContext {
    queryName?: string;
    categoryPath?: string;
    sql?: string;
    title?: string;
    summary?: string;
    sourceSubAgent?: string | null;
}

/**
 * Shipped `MJ: Graph Concepts` concept types (per MJ #6675 Decision 5).
 */
export type SkipCanonConceptType = 'Policy' | 'Metric' | 'Process' | 'Role' | 'Domain' | 'Term' | (string & {});

/**
 * Shipped `MJ: Graph Concepts` statuses (per MJ #6675 Decision 5 & Canon Wave 8 D40).
 */
export type SkipCanonConceptStatus =
    | 'Draft'
    | 'Proposed'
    | 'Provisional'
    | 'Approved'
    | 'Deprecated'
    | 'Rejected'
    | (string & {});

/** Explicit Canon resolution outcome surfaced to Skip per Decision D40 / Wave 8 Slice 8.3. */
export type SkipCanonResolutionStatus =
    | 'Matched'
    | 'NO_MATCH'
    | 'AMBIGUOUS_CONCEPT'
    | 'ACCESS_DENIED';

/** Disambiguation candidate surfaced when CanonContextResolver reports `AMBIGUOUS_CONCEPT`. */
export interface SkipCanonAmbiguousCandidate {
    term: string;
    conceptId: string;
    name: string;
    graphId: string;
    graphName: string;
    status?: SkipCanonConceptStatus | null;
    statusLabel?: string;
    score: number;
    citationToken: string;
}

/** Summary of a governed concept in the client's `"MJ Canon"` graph. */
export interface SkipCanonConceptSummary {
    id: string;
    name: string;
    displayName?: string | null;
    conceptType: SkipCanonConceptType;
    status: SkipCanonConceptStatus;
    /** Explicit D40 governance label (`[Approved Canon]`, `[Provisional Canon — Unratified]`, `[Proposed — Not Canon]`). */
    statusLabel?: string;
    /** Canonical inline wiki citation token (`[[MJ: Graph Concepts|ID|Name]]`). */
    citationToken?: string;
    definition: string;
    antiDefinition?: string | null;
    synonyms?: string[];
    authorityTier?: string | null;
    ownerEntityName?: string | null;
    precedenceRank: number;
    confidenceScore?: number | null;
}

/** Summary of a semantic edge in the client's `"MJ Canon"` graph. */
export interface SkipCanonEdgeSummary {
    id: string;
    edgeType: string;
    sourceEntityName: string;
    sourceRecordID: string;
    targetEntityName: string;
    targetRecordID: string;
    direction: string;
    weight: number;
    confidenceScore?: number | null;
    status: string;
    rationale?: string | null;
    predicate?: string | null;
    origin: string;
}

/** Summary of an alternate base view (ABV) in the client's `"MJ Canon"` graph. */
export interface SkipCanonAlternateBaseViewSummary {
    id: string;
    entityID: string;
    entityName?: string;
    name: string;
    viewName: string;
    viewSchema: string;
    description?: string | null;
    filterSummary: string;
    priority: number;
    isDefaultForAI: boolean;
    status: string;
}

/** Canonical domain knowledge payload carried in the `canon` request field. */
export interface SkipCanonMetadata {
    concepts: SkipCanonConceptSummary[];
    edges: SkipCanonEdgeSummary[];
    alternateBaseViews?: SkipCanonAlternateBaseViewSummary[];
    /** Deterministic collapsed Markdown domain document rendered by CanonGraphEngine. */
    domainDocument?: string;
    /** Explicit D40 resolution outcome from `CanonContextResolver` (`BuildSkipCanonContextPayload`). */
    resolutionStatus?: SkipCanonResolutionStatus;
    /** Disambiguation candidates when `resolutionStatus === 'AMBIGUOUS_CONCEPT'`. */
    ambiguousCandidates?: SkipCanonAmbiguousCandidate[];
    /** Prompt text guiding Skip to ask the user to disambiguate when `AMBIGUOUS_CONCEPT`. */
    disambiguationPrompt?: string | null;
    /** Prompt guidance when `resolutionStatus === 'NO_MATCH'`. */
    noMatchGuidance?: string | null;
    /** Pre-rendered status-labelled Markdown section produced by `BuildSkipCanonContextPayload`. */
    renderedPromptNote?: string;
    /** True when resolved per-question via MJ Core's `CanonContextResolver` (Decision D40). */
    resolvedViaContextResolver?: boolean;
}

/** Data-sharing levels governing what client data Skip's AI may receive (#69 / Skip-Brain#758). */
export const SkipDataSharingLevel = {
    /** Entity and field metadata only. */
    Schema: 'schema',
    /** Metadata plus aggregate entity/query statistics (including min/max). */
    SchemaAndProfiles: 'schema-and-profiles',
    /** Metadata, profiles, and sample rows (default). */
    SchemaProfilesAndSampleRows: 'schema-profiles-and-sample-rows',
} as const;

export type SkipDataSharingLevel = typeof SkipDataSharingLevel[keyof typeof SkipDataSharingLevel];

/** Optional features a Skip SDK declares in {@link SkipAPIRequest.clientCapabilities}. */
export const SkipClientCapability = {
    /** The client forwards a response's `artifactRequest` to MJ as an `artifactDirective`. */
    ArtifactDirective: 'artifactDirective',
    /** The client runs `SkipLocalAgent` for local data answers, schema guide, analysis, and quick charts. */
    SkipLocal: 'skipLocal',
} as const;

export type SkipClientCapability = typeof SkipClientCapability[keyof typeof SkipClientCapability];

/**
 * Defines the shape of the data that is returned by the Skip API Server
 */
export class SkipAPIResponse {
    /**
     * Used for all response phases, to indicate if the API request was successful or not
     */
    success: boolean;
    /**
     * The Skip API server response phase, defined within the SkipResponsePhase type
     */
    responsePhase: SkipResponsePhase;
    /**
     * An array of messages including the messaged passed in with the SkipAPIRequest object as well as
     * any additional messages that Skip generates as part of the conversation.
     */
    messages: SkipMessage[];

    /**
     * Optional payload data from the agent. When provided, the calling application can render this
     * payload as an artifact for the user to review/edit. This enables incremental artifact building
     * where the payload is passed back and forth between the user and agent, accumulating structured
     * data throughout the conversation.
     *
     * Common use case: Requirements Expert emits a PRD with functionalRequirements, title, type,
     * userExplanation etc. in the payload. The client renders this as an artifact for user review.
     * When user responds, the client passes the payload back in the next SkipAPIRequest.payload field.
     */
    payload?: Record<string, any>;

    /**
     * Structured error information. Present when `success` is false.
     * Provides machine-actionable error codes, retry guidance, and user-facing
     * suggested actions. The human-readable error message is in `errorDetail.message`.
     */
    errorDetail?: SkipErrorDetail;
}

/**
 * Special API request type that extends the base SkipAPIRequest to include script execution capabilities.
 * Used when the requestPhase is 'run_existing_script' to execute pre-defined script text.
 */
export class SkipAPIRunScriptRequest extends SkipAPIRequest {
    /**
     * The script text to run
     */
    scriptText: string;
}