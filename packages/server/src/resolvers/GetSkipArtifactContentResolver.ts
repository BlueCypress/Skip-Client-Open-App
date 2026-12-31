/**
 * `GetSkipArtifactContent` — on-demand callback resolver for conversation attachments
 * that exceeded the inline wire cap (5 MB) on `SkipAPIRequest.attachments`.
 *
 * Only Skip calls it: the caller must use an API key with the `agent:artifact_read` scope that belongs to the Skip
 * service account. Every read is bounded four ways:
 * - the version must be linked (`MJ: Conversation Detail Artifacts`) to a message of the named conversation;
 * - a Skip request must be running on that conversation (a `Running` Skip agent run), so Skip can only read
 *   attachments of the conversation it is answering right now;
 * - the version and its file are read as the conversation's owner, so the owner's permissions are the ceiling;
 * - the organization's data-sharing level applies exactly as it does when the request is built
 *   ({@link CanSendAttachmentContent}), so a fetch never returns withheld content.
 *
 * What is fetchable: MJ's `AgentRunner.gatherConversationArtifacts` (6.2) builds every input artifact that
 * carries a `versionId` from a `MJ: Conversation Detail Artifacts` row; uploaded files reach it the same way,
 * because MJ stores each upload as an artifact version linked to the user's message as `Input`. So every
 * attachment the serializer marks `fetchByReference` passes the link check.
 */

import { Arg, Ctx, Field, InputType, Int, ObjectType, Query, Resolver } from 'type-graphql';
import { LogError, RunView, type UserInfo } from '@memberjunction/core';
import { UUIDsEqual } from '@memberjunction/global';
import { AppContext, ResolverBase } from '@memberjunction/server';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import { SKIP_AGENT_ID } from '@askskip/core';
import type {
    GetSkipArtifactContentInput as GetSkipArtifactContentInputContract,
    GetSkipArtifactContentResult as GetSkipArtifactContentResultContract,
    SkipAPIAttachmentEncoding,
} from '@askskip/types';
import {
    CanSendAttachmentContent,
    UserUploadVersionIDsFromLinks,
    InferAttachmentMimeType,
    MAX_ATTACHMENT_BYTES,
    ParseBase64DataUrl,
} from '../attachment-serializer.js';
import { LoadSkipClientSettings } from '../skip-settings.js';
import { GetSkipCallbackContext } from '../skip-callback-context.js';
import { FindSkipServiceUser } from '../skip-service-user.js';
import { isValidUUID } from '../uuid-guard.js';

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

/** One row of the conversation-scope batch; each view fills the columns it selects. */
interface ScopeRow {
    ID?: string;
    UserID?: string;
    ConversationDetailID?: string;
    ArtifactVersionID?: string;
    Direction?: string;
}

/** The pieces of an MJ storage driver this resolver uses (`FileStorageBase`). */
interface StorageDriver {
    GetObject(params: { fullPath: string }): Promise<Buffer | string>;
    GetObjectMetadata(params: { fullPath: string }): Promise<{ size: number }>;
}

interface ResolvedStorageObject {
    Driver: StorageDriver;
    ObjectKey: string;
}

/**
 * `FileStorageEngine.ResolveFileObject` (MJ 6.2+): resolves a file row to its driver and object key and
 * refuses when the user may not use the storage account. MJ 6.1.x has no such gate, so reads fail closed there.
 */
interface GatedFileStorage {
    ResolveFileObject(file: FileRecordRow, contextUser: UserInfo, access: 'Read'): Promise<ResolvedStorageObject | null>;
}

interface ValidatedIDs {
    VersionID: string;
    ConversationID: string;
}

interface ConversationScope {
    OwnerUserID: string;
    IsUserUpload: boolean;
}

type Outcome<T> = { Value: T } | { Error: string };

@InputType()
export class GetSkipArtifactContentInput implements GetSkipArtifactContentInputContract {
    @Field(() => String, { description: 'UUID of the MJ: Artifact Versions record to fetch' })
    ArtifactVersionID: string;

    @Field(() => String, { description: 'UUID of the MJ: Conversations record the version is linked to' })
    ConversationID: string;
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

const SIZE_LIMIT_MESSAGE = `Attachment exceeds the ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB maximum size limit.`;

function validateIDs(input: GetSkipArtifactContentInput): Outcome<ValidatedIDs> {
    const versionId = input.ArtifactVersionID?.trim();
    if (!isValidUUID(versionId)) return { Error: 'Invalid ArtifactVersionID.' };
    const conversationId = input.ConversationID?.trim();
    if (!isValidUUID(conversationId)) return { Error: 'Invalid ConversationID.' };
    return { Value: { VersionID: versionId, ConversationID: conversationId } };
}

function hasGatedFileResolution(engine: object): engine is GatedFileStorage {
    return 'ResolveFileObject' in engine && typeof engine.ResolveFileObject === 'function';
}

/**
 * Accepts either:
 *  - an `askskip-callback` user-token callback (validated with `x-skip-callback-key` carrying `agent:artifact_read`),
 *    reading the attachment under the requesting user's own permissions (`M3`), or
 *  - the legacy Skip Service Account callback API key.
 */
function callerRefusal(context: AppContext): string | null {
    const cbCtx = GetSkipCallbackContext();
    if (cbCtx?.AuthMode === 'user-token') {
        if (!cbCtx.GrantedScopes.has('agent:artifact_read')) {
            return 'Skip callback key lacks required scope "agent:artifact_read".';
        }
        if (!context.userPayload?.userRecord?.ID) {
            return 'GetSkipArtifactContent requires an authenticated user.';
        }
        return null;
    }

    if (!context.userPayload?.apiKeyHash) return 'GetSkipArtifactContent requires an API key.';
    const serviceUser = FindSkipServiceUser();
    if (!serviceUser || !UUIDsEqual(context.userPayload.userRecord?.ID, serviceUser.ID)) {
        return "GetSkipArtifactContent is only available to Skip's service account.";
    }
    return null;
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
            const callerError = callerRefusal(context);
            if (callerError) return failure(callerError);
            await this.CheckAPIKeyScopeAuthorization('agent:artifact_read', '*', context.userPayload);

            const ids = validateIDs(input);
            if ('Error' in ids) return failure(ids.Error);

            const owner = await this.resolveReadAs(ids.Value, context.userPayload.userRecord);
            if ('Error' in owner) return failure(owner.Error);

            return await this.readVersion(ids.Value.VersionID, owner.Value);
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[GetSkipArtifactContentResolver] Failed: ${msg}`);
            return failure(`GetSkipArtifactContent failed: ${msg}`);
        }
    }

    /**
     * Confirms the version belongs to the conversation and that the content policy allows it, then
     * returns the conversation's owner, the user every content read runs as.
     */
    private async resolveReadAs(ids: ValidatedIDs, caller: UserInfo): Promise<Outcome<UserInfo>> {
        const isUserCallback = GetSkipCallbackContext()?.AuthMode === 'user-token';
        const scope = await this.loadConversationScope(ids, caller, isUserCallback);
        if ('Error' in scope) return scope;

        const policyError = await this.checkContentPolicy(scope.Value.IsUserUpload);
        if (policyError) return { Error: policyError };

        if (isUserCallback) {
            // Under user-token callbacks (`M3`), read the file as the requesting user rather than escalating to the owner.
            return { Value: caller };
        }

        const owner = UserCache.Instance.Users.find((u) => UUIDsEqual(u.ID, scope.Value.OwnerUserID));
        if (!owner) return { Error: 'The conversation owner was not found.' };
        return { Value: owner };
    }

    /**
     * Loads, in one batch, the conversation, its messages, the version's junction rows and any running Skip run on
     * the conversation, and checks the version is linked to one of its messages while Skip is answering in it.
     * The links also say whether the version is an upload.
     */
    private async loadConversationScope(
        ids: ValidatedIDs,
        caller: UserInfo,
        isUserCallback = false,
    ): Promise<Outcome<ConversationScope>> {
        const rv = new RunView();
        // When `caller` is an end-user (`isUserCallback`), verify conversation & message visibility as `caller`.
        // `Skip Service Account` does not hold MJ's `UI` role (`3.8`), so internal provenance checks on
        // `MJ: AI Agent Runs` (and legacy service-key scope checks) use MJ's system user when available.
        const systemUser = UserCache.Instance?.GetSystemUser?.() ?? undefined;
        const scopeReader = isUserCallback ? caller : (systemUser ?? caller);
        const runCheckUser = systemUser ?? FindSkipServiceUser() ?? caller;
        const [[conversation, details, links], activeRuns] = await Promise.all([
            rv.RunViews<ScopeRow>([
                { EntityName: 'MJ: Conversations', ExtraFilter: `ID='${ids.ConversationID}'`, Fields: ['ID', 'UserID'], ResultType: 'simple' },
                { EntityName: 'MJ: Conversation Details', ExtraFilter: `ConversationID='${ids.ConversationID}'`, Fields: ['ID'], ResultType: 'simple' },
                {
                    EntityName: 'MJ: Conversation Detail Artifacts',
                    ExtraFilter: `ArtifactVersionID='${ids.VersionID}'`,
                    Fields: ['ConversationDetailID', 'ArtifactVersionID', 'Direction'],
                    ResultType: 'simple',
                },
            ], scopeReader),
            rv.RunView<ScopeRow>({
                EntityName: 'MJ: AI Agent Runs',
                ExtraFilter: `ConversationID='${ids.ConversationID}' AND AgentID='${SKIP_AGENT_ID}' AND Status='Running'`,
                Fields: ['ID'],
                ResultType: 'simple',
            }, runCheckUser),
        ]);

        const failed = [conversation, details, links, activeRuns].find((r) => !r?.Success);
        if (failed) return { Error: `Could not verify the artifact's conversation: ${failed?.ErrorMessage ?? 'the lookup returned no result'}` };

        const ownerUserID = conversation.Results?.[0]?.UserID;
        if (!ownerUserID) return { Error: 'Conversation does not exist or you do not have access to it.' };
        if ((activeRuns.Results ?? []).length === 0) return { Error: 'No Skip request is running on this conversation.' };

        const detailIDs = new Set((details.Results ?? []).map((d) => d.ID?.toLowerCase() ?? ''));
        const inConversation = (row: ScopeRow): boolean => {
            const detailID = row.ConversationDetailID?.toLowerCase();
            return Boolean(detailID) && detailIDs.has(detailID);
        };
        const linkRows = links.Results ?? [];
        if (!linkRows.some(inConversation)) {
            return { Error: 'Artifact version is not linked to this conversation.' };
        }
        return { Value: { OwnerUserID: ownerUserID, IsUserUpload: UserUploadVersionIDsFromLinks(linkRows).has(ids.VersionID.toLowerCase()) } };
    }

    /** Applies the same data-sharing rule the request builder applied. Returns the refusal, if any. */
    private async checkContentPolicy(isUserUpload: boolean): Promise<string | null> {
        const settings = await LoadSkipClientSettings(FindSkipServiceUser());
        if (CanSendAttachmentContent(isUserUpload ? 'user_upload' : 'agent_output', true, settings)) return null;
        return "This organization's data-sharing level does not allow Skip to read this artifact's content.";
    }

    private async readVersion(versionId: string, owner: UserInfo): Promise<GetSkipArtifactContentResult> {
        const versionRow = await this.loadArtifactVersion(versionId, owner);
        if (!versionRow) {
            return failure('Artifact version does not exist or the conversation owner does not have access to it.');
        }
        if (typeof versionRow.ContentSizeBytes === 'number' && versionRow.ContentSizeBytes > MAX_ATTACHMENT_BYTES) {
            return failure(SIZE_LIMIT_MESSAGE);
        }

        const mimeType = InferAttachmentMimeType(versionRow.MimeType ?? undefined, versionRow.FileName ?? undefined, undefined);
        if (versionRow.ContentMode === 'File' && versionRow.FileID) {
            return this.loadFromStorage(versionRow, mimeType, owner);
        }
        return this.formatInlineContent(versionRow, mimeType);
    }

    private async loadArtifactVersion(versionId: string, owner: UserInfo): Promise<ArtifactVersionRow | null> {
        const rv = new RunView();
        const result = await rv.RunView<ArtifactVersionRow>({
            EntityName: 'MJ: Artifact Versions',
            ExtraFilter: `ID='${versionId}'`,
            Fields: ['ID', 'ArtifactID', 'ContentMode', 'Content', 'FileID', 'FileName', 'MimeType', 'ContentSizeBytes'],
            ResultType: 'simple',
        }, owner);

        if (!result.Success || !result.Results || result.Results.length === 0) {
            return null;
        }
        return result.Results[0];
    }

    private async loadFromStorage(
        row: ArtifactVersionRow,
        mimeType: string,
        owner: UserInfo,
    ): Promise<GetSkipArtifactContentResult> {
        const fileRecord = await this.loadFileRecord(row.FileID, owner);
        if ('Error' in fileRecord) return failure(fileRecord.Error);

        const resolved = await this.resolveStorageObject(fileRecord.Value, owner);
        if ('Error' in resolved) return failure(resolved.Error);

        if (row.ContentSizeBytes === null && await this.storedSizeExceedsLimit(resolved.Value)) {
            return failure(SIZE_LIMIT_MESSAGE);
        }

        const raw = await resolved.Value.Driver.GetObject({ fullPath: resolved.Value.ObjectKey });
        const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'utf8');
        if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
            return failure(SIZE_LIMIT_MESSAGE);
        }

        return {
            Success: true,
            ArtifactVersionID: row.ID,
            FileName: row.FileName || fileRecord.Value.Name || undefined,
            MimeType: InferAttachmentMimeType(fileRecord.Value.ContentType || mimeType, row.FileName || fileRecord.Value.Name, undefined),
            SizeBytes: buf.byteLength,
            ContentEncoding: 'base64',
            Content: buf.toString('base64'),
        };
    }

    private async loadFileRecord(fileID: string | null, owner: UserInfo): Promise<Outcome<FileRecordRow>> {
        const fileId = fileID?.trim();
        if (!isValidUUID(fileId)) return { Error: 'Artifact version references an invalid FileID.' };

        const rv = new RunView();
        const fileResult = await rv.RunView<FileRecordRow>({
            EntityName: 'MJ: Files',
            ExtraFilter: `ID='${fileId}'`,
            Fields: ['ID', 'Name', 'ContentType', 'ProviderID', 'ProviderKey'],
            ResultType: 'simple',
        }, owner);

        if (!fileResult.Success || !fileResult.Results || fileResult.Results.length === 0) {
            return { Error: 'Referenced file does not exist or the conversation owner does not have access to it.' };
        }
        return { Value: fileResult.Results[0] };
    }

    /** Resolves the file through MJ's account-gated `ResolveFileObject`, as the conversation owner. */
    private async resolveStorageObject(fileRecord: FileRecordRow, owner: UserInfo): Promise<Outcome<ResolvedStorageObject>> {
        const { FileStorageEngine } = await import('@memberjunction/storage');
        const engine = FileStorageEngine.Instance;
        if (!hasGatedFileResolution(engine)) {
            return { Error: 'Reading stored files requires MemberJunction 6.2 or later (FileStorageEngine.ResolveFileObject).' };
        }
        await engine.Config(false, owner);
        const resolved = await engine.ResolveFileObject(fileRecord, owner, 'Read');
        if (!resolved) return { Error: 'Storage provider for referenced file is unavailable.' };
        return { Value: resolved };
    }

    /**
     * Asks the storage provider for the object's size so an oversized file is refused before it is
     * downloaded. A provider that cannot answer is not an error: the size is checked after download.
     */
    private async storedSizeExceedsLimit(resolved: ResolvedStorageObject): Promise<boolean> {
        try {
            const metadata = await resolved.Driver.GetObjectMetadata({ fullPath: resolved.ObjectKey });
            return typeof metadata?.size === 'number' && metadata.size > MAX_ATTACHMENT_BYTES;
        } catch (error: unknown) {
            const msg = error instanceof Error ? error.message : String(error);
            LogError(`[GetSkipArtifactContentResolver] Storage size lookup failed; checking after download: ${msg}`);
            return false;
        }
    }

    /** Inline content: a `data:` URL is base64 bytes; any other string is UTF-8 text. */
    private formatInlineContent(row: ArtifactVersionRow, mimeType: string): GetSkipArtifactContentResult {
        const raw = row.Content ?? '';
        const dataUrl = ParseBase64DataUrl(raw);
        const content = dataUrl ? dataUrl.Base64Body : raw;
        const sizeBytes = dataUrl ? Buffer.byteLength(content, 'base64') : Buffer.byteLength(content, 'utf8');
        if (sizeBytes > MAX_ATTACHMENT_BYTES) {
            return failure(SIZE_LIMIT_MESSAGE);
        }

        return {
            Success: true,
            ArtifactVersionID: row.ID,
            FileName: row.FileName ?? undefined,
            MimeType: dataUrl?.MimeType || (mimeType === 'application/octet-stream' ? 'text/plain' : mimeType),
            SizeBytes: sizeBytes,
            ContentEncoding: dataUrl ? 'base64' : 'utf8',
            Content: content,
        };
    }
}
