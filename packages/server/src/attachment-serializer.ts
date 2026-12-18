/**
 * Serializes MJ `InputArtifact[]` (already hydrated by `AgentRunner` for a conversation)
 * into the `SkipAPIAttachment[]` wire shape sent on `SkipAPIRequest.attachments`.
 *
 * Keeps non-component uploaded files and other agents' artifacts separate from
 * `SkipAPIRequest.artifacts` (which holds Skip's own Component specs and Data Snapshots).
 */

import type { InputArtifact } from '@memberjunction/ai-core-plus';
import type {
    SkipAPIAttachment,
    SkipAPIAttachmentEncoding,
    SkipAPIAttachmentSource,
} from '@askskip/types';

/** Maximum size (unencoded bytes) for a single attachment to be inlined on the request body. */
export const MAX_INLINE_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

/** Maximum total unencoded bytes across all inlined attachments in a single request. */
export const MAX_TOTAL_INLINE_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

/** Hard ceiling for any attachment, including those fetched on demand via `GetSkipArtifactContent`. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB

const DATA_URL_BASE64_PREFIX = /^data:([^;,]+);base64,/i;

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

const TEXT_MIME_PREFIXES = ['text/', 'application/json', 'application/xml', 'application/javascript'];

export interface SerializeAttachmentsOptions {
    /** Artifact IDs already sent in `SkipAPIRequest.artifacts` (Skip Components & Data Snapshots). */
    readonly ExcludeArtifactIDs?: ReadonlySet<string>;
    /** Override inline per-file cap (bytes) — defaults to {@link MAX_INLINE_ATTACHMENT_BYTES}. */
    readonly MaxInlineBytes?: number;
    /** Override inline total cap (bytes) — defaults to {@link MAX_TOTAL_INLINE_ATTACHMENT_BYTES}. */
    readonly MaxTotalInlineBytes?: number;
    /** Override hard per-file cap (bytes) — defaults to {@link MAX_ATTACHMENT_BYTES}. */
    readonly MaxBytes?: number;
}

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

    return 'application/octet-stream';
}

/** True when a MIME type represents UTF-8 text rather than binary bytes. */
export function IsTextMimeType(mimeType: string): boolean {
    const lower = mimeType.toLowerCase().split(';')[0].trim();
    return TEXT_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix)) || lower.endsWith('+json') || lower.endsWith('+xml');
}

/**
 * Normalizes an `InputArtifact`'s content into `{ content, encoding, sizeBytes, detectedMimeType }`.
 * Handles raw `Buffer`s, `data:<mime>;base64,...` strings, and plain UTF-8 strings.
 */
function normalizeContent(
    raw: string | Buffer,
    mimeType: string,
): { Content: string; Encoding: SkipAPIAttachmentEncoding; SizeBytes: number; DetectedMimeType?: string } {
    if (Buffer.isBuffer(raw)) {
        if (IsTextMimeType(mimeType)) {
            const text = raw.toString('utf8');
            return { Content: text, Encoding: 'utf8', SizeBytes: raw.byteLength };
        }
        return { Content: raw.toString('base64'), Encoding: 'base64', SizeBytes: raw.byteLength };
    }

    const dataUrlMatch = DATA_URL_BASE64_PREFIX.exec(raw);
    if (dataUrlMatch) {
        const base64Body = raw.slice(dataUrlMatch[0].length);
        const decodedSize = Buffer.byteLength(base64Body, 'base64');
        return {
            Content: base64Body,
            Encoding: 'base64',
            SizeBytes: decodedSize,
            DetectedMimeType: dataUrlMatch[1],
        };
    }

    if (!IsTextMimeType(mimeType)) {
        // Binary MIME stored as raw base64 string (e.g. after ExtractBase64FromDataUrl).
        const decodedSize = Buffer.byteLength(raw, 'base64');
        return { Content: raw, Encoding: 'base64', SizeBytes: decodedSize };
    }

    return {
        Content: raw,
        Encoding: 'utf8',
        SizeBytes: Buffer.byteLength(raw, 'utf8'),
    };
}

/** Excluded artifact types that belong on `SkipAPIRequest.artifacts`, not `attachments`. */
function isExcludedArtifactType(typeName: string | undefined): boolean {
    const lower = typeName?.trim().toLowerCase();
    return lower === 'component' || lower === 'data snapshot';
}

/**
 * Superset of MJ's `InputArtifact` including metadata fields added in MJ 6.2+
 * (`artifactId`, `versionId`, `versionNumber`, `sourceName`) so this package
 * compiles cleanly against `@memberjunction/ai-core-plus` >= 6.1.5 while reading
 * the full metadata at runtime on newer MJ hosts.
 */
export interface HydratedInputArtifact extends InputArtifact {
    artifactId?: string;
    versionId?: string;
    versionNumber?: number;
    sourceName?: string;
}

function resolveAttachmentSource(artifact: HydratedInputArtifact): SkipAPIAttachmentSource {
    // MJ tags agent-created artifacts with `sourceName` when produced by another agent.
    return artifact.sourceName ? 'agent_output' : 'user_upload';
}

/**
 * Converts hydrated MJ `InputArtifact[]` into `SkipAPIAttachment[]`, enforcing
 * per-file and per-request inline wire caps and flagging oversized files for
 * reference fetch (`GetSkipArtifactContent`) or hard rejection.
 */
export function SerializeAttachmentsForRequest(
    inputArtifacts: readonly HydratedInputArtifact[] | undefined,
    options: SerializeAttachmentsOptions = {},
): SkipAPIAttachment[] {
    if (!inputArtifacts || inputArtifacts.length === 0) return [];

    const excluded = options.ExcludeArtifactIDs;
    const maxInline = options.MaxInlineBytes ?? MAX_INLINE_ATTACHMENT_BYTES;
    const maxTotalInline = options.MaxTotalInlineBytes ?? MAX_TOTAL_INLINE_ATTACHMENT_BYTES;
    const maxBytes = options.MaxBytes ?? MAX_ATTACHMENT_BYTES;

    const result: SkipAPIAttachment[] = [];
    let totalInlineBytes = 0;
    const seenKeys = new Set<string>();

    for (let i = 0; i < inputArtifacts.length; i++) {
        const artifact = inputArtifacts[i];
        if (!artifact) continue;
        if (isExcludedArtifactType(artifact.typeName)) continue;
        if (artifact.artifactId && excluded?.has(artifact.artifactId.toLowerCase())) continue;

        const id = artifact.artifactId || `inline-attachment-${i + 1}`;
        const versionId = artifact.versionId || id;
        const dedupKey = `${id.toLowerCase()}:${versionId.toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);

        const initialMime = InferAttachmentMimeType(artifact.mimeType, artifact.name, artifact.typeName);
        const normalized = normalizeContent(artifact.content ?? '', initialMime);
        const mimeType = normalized.DetectedMimeType || initialMime;
        const sizeBytes = normalized.SizeBytes;

        const base: SkipAPIAttachment = {
            id,
            versionId,
            versionNumber: artifact.versionNumber ?? 1,
            name: artifact.name || 'Attachment',
            fileName: artifact.name || undefined,
            artifactTypeName: artifact.typeName || 'File',
            mimeType,
            sizeBytes,
            source: resolveAttachmentSource(artifact),
        };

        if (sizeBytes > maxBytes) {
            result.push({ ...base, exceedsSizeLimit: true });
            continue;
        }

        const fitsInline = sizeBytes <= maxInline && (totalInlineBytes + sizeBytes) <= maxTotalInline;
        if (fitsInline) {
            totalInlineBytes += sizeBytes;
            result.push({
                ...base,
                contentEncoding: normalized.Encoding,
                content: normalized.Content,
            });
        } else if (artifact.versionId) {
            result.push({ ...base, fetchByReference: true });
        } else {
            result.push({ ...base, exceedsSizeLimit: true });
        }
    }

    return result;
}
