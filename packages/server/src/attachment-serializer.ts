/**
 * Serializes MJ `InputArtifact[]` (already hydrated by `AgentRunner` for a conversation)
 * into the `SkipAPIAttachment[]` wire shape sent on `SkipAPIRequest.attachments`.
 *
 * Keeps non-component uploaded files and other agents' artifacts separate from
 * `SkipAPIRequest.artifacts` (which holds Skip's own Component specs and Data Snapshots), and applies
 * the organization's data-sharing level before any content leaves. Uploaded files always carry their
 * bytes: Skip parses them in code, and its `allowUploadedFileReads` flag decides whether a model may read them.
 */

import { createHash } from 'node:crypto';
import type { InputArtifact } from '@memberjunction/ai-core-plus';
import { DoesDataSharingAllowRows } from '@askskip/settings';
import type {
    SkipAPIArtifact,
    SkipAPIAttachment,
    SkipAPIAttachmentEncoding,
    SkipAPIAttachmentSource,
    SkipDataSharingLevel,
} from '@askskip/types';

/** Maximum size (unencoded bytes) for a single attachment to be inlined on the request body. */
export const MAX_INLINE_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

/** Maximum total unencoded bytes across all inlined attachments in a single request. */
export const MAX_TOTAL_INLINE_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

/** Hard ceiling for any attachment, including those fetched on demand via `GetSkipArtifactContent`. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB

const DATA_URL_BASE64_PREFIX = /^data:([^;,]+);base64,/i;

const DATA_SNAPSHOT_TYPE = 'data snapshot';

const OCTET_STREAM = 'application/octet-stream';

const EXTENSION_MIME_MAP: Readonly<Record<string, string>> = {
    pdf: 'application/pdf',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv',
    tsv: 'text/tab-separated-values',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword',
    txt: 'text/plain',
    md: 'text/markdown',
    json: 'application/json',
    xml: 'application/xml',
    html: 'text/html',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
};

const ARTIFACT_TYPE_MIME_MAP: Readonly<Record<string, string>> = {
    pdf: 'application/pdf',
    excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    spreadsheet: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    image: 'image/png',
    json: 'application/json',
    text: 'text/plain',
    markdown: 'text/markdown',
    html: 'text/html',
};

/**
 * Infers a MIME type from explicit metadata, filename extension, or MJ artifact type name.
 */
export function InferAttachmentMimeType(
    explicitMimeType: string | undefined,
    fileName: string | undefined,
    artifactTypeName: string | undefined,
): string {
    const trimmed = explicitMimeType?.trim();
    if (trimmed) return trimmed;

    if (fileName) {
        const dotIndex = fileName.lastIndexOf('.');
        if (dotIndex >= 0 && dotIndex < fileName.length - 1) {
            const ext = fileName.slice(dotIndex + 1).toLowerCase();
            if (EXTENSION_MIME_MAP[ext]) return EXTENSION_MIME_MAP[ext];
        }
    }

    const typeKey = artifactTypeName?.trim().toLowerCase();
    if (typeKey && ARTIFACT_TYPE_MIME_MAP[typeKey]) {
        return ARTIFACT_TYPE_MIME_MAP[typeKey];
    }

    return OCTET_STREAM;
}

/** Whether `content` is a `data:<mime>;base64,` URL; returns the MIME and the base64 body when it is. */
export function ParseBase64DataUrl(content: string): { MimeType: string; Base64Body: string } | null {
    const match = DATA_URL_BASE64_PREFIX.exec(content);
    if (!match) return null;
    return { MimeType: match[1], Base64Body: content.slice(match[0].length) };
}

/**
 * An attachment's content, measured but not yet encoded for the wire. `Body` is converted to its wire
 * form only after the size and policy checks pass, so an oversized or withheld file is never re-encoded.
 */
interface MeasuredContent {
    readonly SizeBytes: number;
    readonly Encoding: SkipAPIAttachmentEncoding;
    readonly Body: string | Buffer;
    readonly DetectedMimeType?: string;
}

/**
 * Measures content without converting it. A `Buffer` is sent as base64; a `data:` URL string is already
 * base64; any other string is UTF-8 text. MJ's `AgentRunner` turns binary data URLs into `Buffer`s
 * (`ExtractBase64FromDataUrl`), so a plain string is never raw base64 bytes.
 */
function measureContent(raw: string | Buffer): MeasuredContent {
    if (Buffer.isBuffer(raw)) {
        return { SizeBytes: raw.byteLength, Encoding: 'base64', Body: raw };
    }
    const dataUrl = ParseBase64DataUrl(raw);
    if (dataUrl) {
        return {
            SizeBytes: Buffer.byteLength(dataUrl.Base64Body, 'base64'),
            Encoding: 'base64',
            Body: dataUrl.Base64Body,
            DetectedMimeType: dataUrl.MimeType,
        };
    }
    return { SizeBytes: Buffer.byteLength(raw, 'utf8'), Encoding: 'utf8', Body: raw };
}

/** A plain string MJ could not type is still text, so it is labelled `text/plain`, not `application/octet-stream`. */
function resolveMimeType(artifact: HydratedInputArtifact, measured: MeasuredContent): string {
    if (measured.DetectedMimeType) return measured.DetectedMimeType;
    const inferred = InferAttachmentMimeType(artifact.mimeType, artifact.name, artifact.typeName);
    return inferred === OCTET_STREAM && measured.Encoding === 'utf8' ? 'text/plain' : inferred;
}

function encodeForWire(measured: MeasuredContent): string {
    return Buffer.isBuffer(measured.Body) ? measured.Body.toString('base64') : measured.Body;
}

/** Excluded artifact types that belong on `SkipAPIRequest.artifacts`, not `attachments`. */
function isExcludedArtifactType(typeName: string | undefined): boolean {
    const lower = typeName?.trim().toLowerCase();
    return lower === 'component' || lower === DATA_SNAPSHOT_TYPE;
}

/**
 * Superset of MJ's `InputArtifact` including metadata fields added after MJ 6.1
 * (`artifactId`, `versionId`, `versionNumber` in 6.2; `trustLevel`, `sourceName` in `next`) so this
 * package compiles against `@memberjunction/ai-core-plus` >= 6.1.5 while reading the full metadata
 * at runtime on newer MJ hosts.
 */
export interface HydratedInputArtifact extends InputArtifact {
    artifactId?: string;
    versionId?: string;
    versionNumber?: number;
    /** MJ `next`: output trust classification when the artifact came from an action or external source. */
    trustLevel?: string;
    /** MJ `next`: provenance of untrusted content, e.g. `'action:Web Search'`. */
    sourceName?: string;
}

/**
 * What the client lets leave it for a conversation's attachments. Below full data sharing only real
 * user uploads may carry content; everything else (other agents' outputs, SQL-backed data artifacts)
 * is sent as metadata only. Uploads are not gated here: Skip still parses them in code when
 * `allowUploadedFileReads` is off, and keeps their contents away from models itself.
 */
export interface AttachmentContentPolicy {
    readonly DataSharingLevel: SkipDataSharingLevel;
    /**
     * Lower-cased `MJ: Artifact Versions` IDs of the user's uploads (see {@link UserUploadVersionIDsFromLinks}).
     * Any other version is treated as agent output.
     */
    readonly UserUploadVersionIDs: ReadonlySet<string>;
}

/** A `MJ: Conversation Detail Artifacts` junction row: how a version is linked to a message. */
export interface ConversationArtifactLink {
    readonly ArtifactVersionID?: string | null;
    readonly Direction?: string | null;
}

/**
 * The versions that are a user's uploads, from their `MJ: Conversation Detail Artifacts` rows. MJ links an
 * upload to the user's message as `Input` (the deprecated `MJ: Conversation Detail Attachments` table is no
 * longer the record of uploads); an agent links what it produced as `Output`. A version linked as `Output`
 * anywhere is agent output even when a user attached it again, so its rows stay gated by data sharing.
 */
export function UserUploadVersionIDsFromLinks(links: readonly ConversationArtifactLink[]): Set<string> {
    const inputs = new Set<string>();
    const outputs = new Set<string>();
    for (const link of links) {
        const id = link.ArtifactVersionID?.trim().toLowerCase();
        if (!id) continue;
        if (link.Direction === 'Output') outputs.add(id);
        else if (link.Direction === 'Input') inputs.add(id);
    }
    return new Set([...inputs].filter((id) => !outputs.has(id)));
}

export interface SerializeAttachmentsOptions {
    /** Which attachments may carry content on the wire. */
    readonly Policy: AttachmentContentPolicy;
    /** Artifact IDs already sent in `SkipAPIRequest.artifacts` (Skip Components & Data Snapshots). */
    readonly ExcludeArtifactIDs?: ReadonlySet<string>;
    /** Override inline per-file cap (bytes) — defaults to {@link MAX_INLINE_ATTACHMENT_BYTES}. */
    readonly MaxInlineBytes?: number;
    /** Override inline total cap (bytes) — defaults to {@link MAX_TOTAL_INLINE_ATTACHMENT_BYTES}. */
    readonly MaxTotalInlineBytes?: number;
    /** Override hard per-file cap (bytes) — defaults to {@link MAX_ATTACHMENT_BYTES}. */
    readonly MaxBytes?: number;
}

interface AttachmentSourceClassification {
    readonly Source: SkipAPIAttachmentSource;
    /** False when MJ gave no `versionId` (MJ 6.1.x), so the client cannot tell an upload from agent output. */
    readonly Known: boolean;
}

/**
 * Classifies an attachment by where its version came from. MJ's `sourceName`/`trustLevel` mark untrusted
 * action output (never an upload); otherwise a version is a user upload only when an upload row points at it.
 */
function classifySource(artifact: HydratedInputArtifact, policy: AttachmentContentPolicy): AttachmentSourceClassification {
    if (artifact.trustLevel || artifact.sourceName) return { Source: 'agent_output', Known: true };
    const versionId = artifact.versionId?.trim().toLowerCase();
    if (!versionId) return { Source: 'agent_output', Known: false };
    return { Source: policy.UserUploadVersionIDs.has(versionId) ? 'user_upload' : 'agent_output', Known: true };
}

/**
 * Whether the policy lets an attachment's content leave the client. Uploads always go; agent output
 * and content of unknown provenance (which may be row data) need full data sharing. Shared with the
 * `GetSkipArtifactContent` resolver so a fetch can never return what the request withheld.
 */
export function CanSendAttachmentContent(
    source: SkipAPIAttachmentSource,
    provenanceKnown: boolean,
    policy: Pick<AttachmentContentPolicy, 'DataSharingLevel'>,
): boolean {
    if (provenanceKnown && source === 'user_upload') return true;
    return DoesDataSharingAllowRows(policy.DataSharingLevel);
}

/**
 * An ID that stays the same across turns for an attachment MJ sent without an `artifactId`
 * (MJ 6.1.x): a truncated sha256 of its name, type and content, never its position in the list.
 */
function stableFallbackID(artifact: HydratedInputArtifact): string {
    const hash = createHash('sha256');
    hash.update(artifact.name ?? '');
    hash.update('\0');
    hash.update(artifact.typeName ?? '');
    hash.update('\0');
    hash.update(artifact.content ?? '');
    return `inline-attachment-${hash.digest('hex').slice(0, 32)}`;
}

interface SerializeState {
    TotalInlineBytes: number;
    readonly SeenKeys: Set<string>;
}

interface ResolvedLimits {
    readonly MaxInline: number;
    readonly MaxTotalInline: number;
    readonly MaxBytes: number;
}

/**
 * Converts hydrated MJ `InputArtifact[]` into `SkipAPIAttachment[]`, enforcing the content policy and
 * the per-file and per-request inline wire caps. `fetchByReference` is set only for an attachment with
 * a real `versionId` whose content the policy allows, since `GetSkipArtifactContent` reads by version.
 */
export function SerializeAttachmentsForRequest(
    inputArtifacts: readonly HydratedInputArtifact[] | undefined,
    options: SerializeAttachmentsOptions,
): SkipAPIAttachment[] {
    if (!inputArtifacts || inputArtifacts.length === 0) return [];

    const limits: ResolvedLimits = {
        MaxInline: options.MaxInlineBytes ?? MAX_INLINE_ATTACHMENT_BYTES,
        MaxTotalInline: options.MaxTotalInlineBytes ?? MAX_TOTAL_INLINE_ATTACHMENT_BYTES,
        MaxBytes: options.MaxBytes ?? MAX_ATTACHMENT_BYTES,
    };
    const state: SerializeState = { TotalInlineBytes: 0, SeenKeys: new Set<string>() };
    const result: SkipAPIAttachment[] = [];

    for (const artifact of inputArtifacts) {
        if (!artifact || isExcludedArtifactType(artifact.typeName)) continue;
        if (artifact.artifactId && options.ExcludeArtifactIDs?.has(artifact.artifactId.toLowerCase())) continue;
        const attachment = serializeOne(artifact, options.Policy, limits, state);
        if (attachment) result.push(attachment);
    }
    return result;
}

function serializeOne(
    artifact: HydratedInputArtifact,
    policy: AttachmentContentPolicy,
    limits: ResolvedLimits,
    state: SerializeState,
): SkipAPIAttachment | null {
    const id = artifact.artifactId || stableFallbackID(artifact);
    const versionId = artifact.versionId || id;
    const dedupKey = `${id.toLowerCase()}:${versionId.toLowerCase()}`;
    if (state.SeenKeys.has(dedupKey)) return null;
    state.SeenKeys.add(dedupKey);

    const measured = measureContent(artifact.content ?? '');
    const classification = classifySource(artifact, policy);
    const base: SkipAPIAttachment = {
        id,
        versionId,
        versionNumber: artifact.versionNumber ?? 1,
        name: artifact.name || 'Attachment',
        fileName: artifact.name || undefined,
        artifactTypeName: artifact.typeName || 'File',
        mimeType: resolveMimeType(artifact, measured),
        sizeBytes: measured.SizeBytes,
        source: classification.Source,
    };
    const canSend = CanSendAttachmentContent(classification.Source, classification.Known, policy);
    return placeContent(base, measured, canSend, Boolean(artifact.versionId), limits, state);
}

/**
 * Decides how an attachment travels: over the hard cap it is flagged and empty; withheld by policy it is
 * metadata only (no content, no fetch) and says so in `contentWithheld`; otherwise inline when it fits, by reference when it has a real
 * version to fetch, and flagged as unavailable when it has neither.
 */
function placeContent(
    base: SkipAPIAttachment,
    measured: MeasuredContent,
    canSend: boolean,
    hasVersionId: boolean,
    limits: ResolvedLimits,
    state: SerializeState,
): SkipAPIAttachment {
    if (measured.SizeBytes > limits.MaxBytes) return { ...base, exceedsSizeLimit: true };
    if (!canSend) return { ...base, contentWithheld: 'data-sharing' };

    const fitsInline = measured.SizeBytes <= limits.MaxInline
        && (state.TotalInlineBytes + measured.SizeBytes) <= limits.MaxTotalInline;
    if (fitsInline) {
        state.TotalInlineBytes += measured.SizeBytes;
        return { ...base, contentEncoding: measured.Encoding, content: encodeForWire(measured) };
    }
    if (hasVersionId) return { ...base, fetchByReference: true };
    return { ...base, exceedsSizeLimit: true };
}

/**
 * Empties the content of Data Snapshot artifacts below full data sharing. A snapshot's content is the
 * rows a user captured, so it reaches Skip only when the organization shares sample rows.
 */
export function WithholdDataSnapshotContent(
    artifacts: SkipAPIArtifact[],
    dataSharingLevel: SkipDataSharingLevel,
): SkipAPIArtifact[] {
    if (DoesDataSharingAllowRows(dataSharingLevel)) return artifacts;
    return artifacts.map((artifact) => {
        if (artifact.artifactType?.name?.trim().toLowerCase() !== DATA_SNAPSHOT_TYPE) return artifact;
        return { ...artifact, versions: artifact.versions.map((version) => ({ ...version, content: '' })) };
    });
}
