/**
 * `GetSkipArtifactContent` — on-demand callback resolver for conversation attachments
 * that exceeded the inline wire cap (5 MB) on `SkipAPIRequest.attachments`.
 *
 * Guarded by the app-owned `agent:artifact_read` API scope so Skip can fetch a specific
 * `MJ: Artifact Versions` record (including binary files stored in MJStorage via `FileID`)
 * only when a tool or gated model-read explicitly requests it.
 */

import { Arg, Ctx, Field, InputType, Int, ObjectType, Query, Resolver } from 'type-graphql';
import { LogError, RunView, type UserInfo } from '@memberjunction/core';
import { AppContext, ResolverBase } from '@memberjunction/server';
import type {
    GetSkipArtifactContentInput as GetSkipArtifactContentInputContract,
    GetSkipArtifactContentResult as GetSkipArtifactContentResultContract,
    SkipAPIAttachmentEncoding,
} from '@askskip/types';
import {
    InferAttachmentMimeType,
    IsTextMimeType,
    MAX_ATTACHMENT_BYTES,
} from '../attachment-serializer.js';
import { isValidUUID } from '../uuid-guard.js';

const DATA_URL_BASE64_PREFIX = /^data:([^;,]+);base64,/i;

interface ArtifactVersionRow {
    ID: string;
    ArtifactID: string;
    ContentMode: string | null;
    Content: string | null;
    FileID: string | null;
    FileName: string | null;
    MimeType: string | null;
    ContentSizeBytes: number | null;
}

interface FileRecordRow {
    ID: string;
    Name: string;
    ContentType: string;
    ProviderID: string;
    ProviderKey: string;
}

@InputType()
export class GetSkipArtifactContentInput implements GetSkipArtifactContentInputContract {
    @Field(() => String, { description: 'UUID of the MJ: Artifact Versions record to fetch' })
    ArtifactVersionID: string;
}

@ObjectType()
export class GetSkipArtifactContentResult implements GetSkipArtifactContentResultContract {
    @Field(() => Boolean)
    Success: boolean;

    @Field(() => String, { nullable: true })
    ErrorMessage?: string;

    @Field(() => String, { nullable: true })
    ArtifactVersionID?: string;

    @Field(() => String, { nullable: true })
    FileName?: string;

    @Field(() => String, { nullable: true })
    MimeType?: string;

    @Field(() => Int, { nullable: true })
    SizeBytes?: number;

    @Field(() => String, { nullable: true })
    ContentEncoding?: SkipAPIAttachmentEncoding;

    @Field(() => String, { nullable: true })
    Content?: string;
}

function failure(message: string): GetSkipArtifactContentResult {
    return { Success: false, ErrorMessage: message };
}

@Resolver()
export class GetSkipArtifactContentResolver extends ResolverBase {
    @Query(() => GetSkipArtifactContentResult, {
        description: 'Fetch the content of a conversation attachment by ArtifactVersionID for files above the inline wire cap',
    })
    async GetSkipArtifactContent(
        @Arg('input', () => GetSkipArtifactContentInput) input: GetSkipArtifactContentInput,
        @Ctx() context: AppContext,
    ): Promise<GetSkipArtifactContentResult> {
        try {
            await this.CheckAPIKeyScopeAuthorization('agent:artifact_read', '*', context.userPayload);

            const versionId = input.ArtifactVersionID?.trim();
            if (!isValidUUID(versionId)) {
                return failure('Invalid ArtifactVersionID.');
            }

            const contextUser = context.userPayload.userRecord;
            const versionRow = await this.loadArtifactVersion(versionId, contextUser);
            if (!versionRow) {
                return failure('Artifact version does not exist or you do not have access to it.');
            }

            if (typeof versionRow.ContentSizeBytes === 'number' && versionRow.ContentSizeBytes > MAX_ATTACHMENT_BYTES) {
                return failure(`Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB maximum size limit.`);
            }

            const mimeType = InferAttachmentMimeType(versionRow.MimeType ?? undefined, versionRow.FileName ?? undefined, undefined);
            if (versionRow.ContentMode === 'File' && versionRow.FileID) {
                return this.loadFromStorage(versionRow, mimeType, contextUser);
            }

            return this.formatTextOrDataUrlContent(versionRow, mimeType);
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[GetSkipArtifactContentResolver] Failed: ${msg}`);
            return failure(`GetSkipArtifactContent failed: ${msg}`);
        }
    }

    private async loadArtifactVersion(versionId: string, contextUser: UserInfo): Promise<ArtifactVersionRow | null> {
        const rv = new RunView();
        const result = await rv.RunView<ArtifactVersionRow>({
            EntityName: 'MJ: Artifact Versions',
            ExtraFilter: `ID='${versionId}'`,
            Fields: ['ID', 'ArtifactID', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
            ResultType: 'simple',
        }, contextUser);

        if (!result.Success || !result.Results || result.Results.length === 0) {
            return null;
        }
        return result.Results[0];
    }

    private async loadFromStorage(
        row: ArtifactVersionRow,
        mimeType: string,
        contextUser: UserInfo,
    ): Promise<GetSkipArtifactContentResult> {
        const fileId = row.FileID?.trim();
        if (!isValidUUID(fileId)) {
            return failure('Artifact version references an invalid FileID.');
        }

        const rv = new RunView();
        const fileResult = await rv.RunView<FileRecordRow>({
            EntityName: 'MJ: Files',
            ExtraFilter: `ID='${fileId}'`,
            Fields: ['ID', 'Name', 'ContentType', 'ProviderID', 'ProviderKey'],
            ResultType: 'simple',
        }, contextUser);

        if (!fileResult.Success || !fileResult.Results || fileResult.Results.length === 0) {
            return failure('Referenced file does not exist or you do not have access to it.');
        }

        const fileRecord = fileResult.Results[0];
        const storageModuleName = '@memberjunction/storage';
        const storageModule = await import(storageModuleName) as {
            FileStorageEngine: {
                Instance: {
                    Config(forceRefresh: boolean, contextUser: UserInfo): Promise<void>;
                    ResolveFileObject(
                        file: FileRecordRow,
                        contextUser: UserInfo,
                        mode: 'Read' | 'Write',
                    ): Promise<{ Driver: { GetObject(args: { fullPath: string }): Promise<Buffer | string> }; ObjectKey: string } | null>;
                };
            };
        };

        await storageModule.FileStorageEngine.Instance.Config(false, contextUser);
        const resolved = await storageModule.FileStorageEngine.Instance.ResolveFileObject(fileRecord, contextUser, 'Read');
        if (!resolved) {
            return failure('Storage provider for referenced file is unavailable.');
        }

        const raw = await resolved.Driver.GetObject({ fullPath: resolved.ObjectKey });
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'utf8');
        if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
            return failure(`Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB maximum size limit.`);
        }

        const effectiveMime = InferAttachmentMimeType(fileRecord.ContentType || mimeType, row.FileName || fileRecord.Name, undefined);
        const isText = IsTextMimeType(effectiveMime);

        return {
            Success: true,
            ArtifactVersionID: row.ID,
            FileName: row.FileName || fileRecord.Name || undefined,
            MimeType: effectiveMime,
            SizeBytes: buf.byteLength,
            ContentEncoding: isText ? 'utf8' : 'base64',
            Content: isText ? buf.toString('utf8') : buf.toString('base64'),
        };
    }

    private formatTextOrDataUrlContent(
        row: ArtifactVersionRow,
        mimeType: string,
    ): GetSkipArtifactContentResult {
        const raw = row.Content ?? '';
        const dataUrlMatch = DATA_URL_BASE64_PREFIX.exec(raw);
        if (dataUrlMatch) {
            const base64Body = raw.slice(dataUrlMatch[0].length);
            const sizeBytes = Buffer.byteLength(base64Body, 'base64');
            if (sizeBytes > MAX_ATTACHMENT_BYTES) {
                return failure(`Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB maximum size limit.`);
            }
            return {
                Success: true,
                ArtifactVersionID: row.ID,
                FileName: row.FileName ?? undefined,
                MimeType: dataUrlMatch[1] || mimeType,
                SizeBytes: sizeBytes,
                ContentEncoding: 'base64',
                Content: base64Body,
            };
        }

        const isText = IsTextMimeType(mimeType);
        const sizeBytes = isText ? Buffer.byteLength(raw, 'utf8') : Buffer.byteLength(raw, 'base64');
        if (sizeBytes > MAX_ATTACHMENT_BYTES) {
            return failure(`Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB maximum size limit.`);
        }

        return {
            Success: true,
            ArtifactVersionID: row.ID,
            FileName: row.FileName ?? undefined,
            MimeType: mimeType,
            SizeBytes: sizeBytes,
            ContentEncoding: isText ? 'utf8' : 'base64',
            Content: raw,
        };
    }
}
