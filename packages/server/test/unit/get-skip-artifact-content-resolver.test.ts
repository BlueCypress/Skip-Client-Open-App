import 'reflect-metadata';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { RunViewParams, UserInfo } from '@memberjunction/core';
import type { AppContext } from '@memberjunction/server';
import { SkipDataSharingLevel } from '@askskip/types';

const CONVERSATION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_CONVERSATION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const VERSION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DETAIL_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const OTHER_DETAIL_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const FILE_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const { OWNER_ID, SERVICE_USER, OWNER } = vi.hoisted(() => {
    const ownerId = '12345678-1234-4234-8234-123456789012';
    return {
        OWNER_ID: ownerId,
        SERVICE_USER: { ID: 'svc-1', Email: 'skip-service@skip.internal' } as UserInfo,
        OWNER: { ID: ownerId, Email: 'owner@example.com' } as UserInfo,
    };
});

interface Settings {
    DataSharingLevel: SkipDataSharingLevel;
    AllowUploadedFileReads: boolean;
}
let settings: Settings;

/** What each view returns, keyed by entity name; the test sets these per case. */
let viewRows: Record<string, Array<Record<string, string | number | null>>>;
const runViewUsers: Array<{ Entity: string; UserID: string }> = [];
/** The last `ExtraFilter` each entity was read with. */
const viewFilters: Record<string, string> = {};

vi.mock('../../src/skip-settings.js', () => ({
    LoadSkipClientSettings: vi.fn(async () => settings),
}));

vi.mock('../../src/skip-service-user.js', () => ({
    FindSkipServiceUser: vi.fn(() => SERVICE_USER),
}));

vi.mock('@memberjunction/sqlserver-dataprovider', () => ({
    UserCache: { Instance: { Users: [SERVICE_USER, OWNER] } },
}));

vi.mock('@memberjunction/server', () => ({
    AppContext: class {},
    ResolverBase: class {
        protected async CheckAPIKeyScopeAuthorization() {
            return;
        }
    },
}));

function viewResult(params: RunViewParams, user: UserInfo) {
    runViewUsers.push({ Entity: params.EntityName ?? '', UserID: user.ID });
    viewFilters[params.EntityName ?? ''] = params.ExtraFilter ?? '';
    return { Success: true, Results: viewRows[params.EntityName ?? ''] ?? [], ErrorMessage: '' };
}

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        LogError: vi.fn(),
        RunView: class {
            async RunView(params: RunViewParams, user: UserInfo) {
                return viewResult(params, user);
            }
            async RunViews(params: RunViewParams[], user: UserInfo) {
                return params.map((p) => viewResult(p, user));
            }
        },
    };
});

const getObject = vi.fn();
const getObjectMetadata = vi.fn();
const resolveFileObject = vi.fn();
vi.mock('@memberjunction/storage', () => ({
    FileStorageEngine: {
        Instance: {
            Config: vi.fn(async () => undefined),
            ResolveFileObject: (...args: [unknown, UserInfo, string]) => resolveFileObject(...args),
        },
    },
}));

import { GetSkipArtifactContentResolver } from '../../src/resolvers/GetSkipArtifactContentResolver.js';
import { MAX_ATTACHMENT_BYTES } from '../../src/attachment-serializer.js';
import { SKIP_AGENT_ID } from '@askskip/core';

function context(apiKeyHash: string | undefined, userRecord: UserInfo = SERVICE_USER) {
    return { userPayload: { userRecord, apiKeyHash }, providers: [] } as AppContext;
}

function input(conversationId = CONVERSATION_ID) {
    return { ArtifactVersionID: VERSION_ID, ConversationID: conversationId };
}

function linkedConversation(options: { Upload: boolean }) {
    viewRows['MJ: Conversations'] = [{ ID: CONVERSATION_ID, UserID: OWNER_ID }];
    viewRows['MJ: Conversation Details'] = [{ ID: DETAIL_ID }];
    viewRows['MJ: Conversation Detail Artifacts'] = [
        { ConversationDetailID: DETAIL_ID, ArtifactVersionID: VERSION_ID, Direction: options.Upload ? 'Input' : 'Output' },
    ];
    viewRows['MJ: AI Agent Runs'] = [{ ID: 'skip-run-1' }];
}

function inlineVersion(content: string, contentSizeBytes: number | null = null) {
    viewRows['MJ: Artifact Versions'] = [{
        ID: VERSION_ID, ArtifactID: 'art-1', ContentMode: 'Inline', Content: content,
        FileID: null, FileName: 'notes.txt', MimeType: null, ContentSizeBytes: contentSizeBytes,
    }];
}

function fileVersion(contentSizeBytes: number | null) {
    viewRows['MJ: Artifact Versions'] = [{
        ID: VERSION_ID, ArtifactID: 'art-1', ContentMode: 'File', Content: null,
        FileID: FILE_ID, FileName: 'big.pdf', MimeType: 'application/pdf', ContentSizeBytes: contentSizeBytes,
    }];
    viewRows['MJ: Files'] = [{ ID: FILE_ID, Name: 'big.pdf', ContentType: 'application/pdf', ProviderID: 'p-1', ProviderKey: 'k-1' }];
    resolveFileObject.mockResolvedValue({ Driver: { GetObject: getObject, GetObjectMetadata: getObjectMetadata }, ObjectKey: 'k-1' });
}

describe('GetSkipArtifactContentResolver', () => {
    const resolver = new GetSkipArtifactContentResolver();

    beforeEach(() => {
        vi.clearAllMocks();
        runViewUsers.length = 0;
        viewRows = {};
        settings = { DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows, AllowUploadedFileReads: true };
    });

    it('rejects a caller without an API key before reading anything', async () => {
        linkedConversation({ Upload: true });
        const result = await resolver.GetSkipArtifactContent(input(), context(undefined));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/requires an API key/);
        expect(runViewUsers).toHaveLength(0);
    });

    it('rejects an invalid ConversationID', async () => {
        const result = await resolver.GetSkipArtifactContent({ ArtifactVersionID: VERSION_ID, ConversationID: 'nope' }, context('hash'));
        expect(result).toMatchObject({ Success: false, ErrorMessage: 'Invalid ConversationID.' });
    });

    it('rejects a version that is not linked to any message of the conversation', async () => {
        linkedConversation({ Upload: true });
        viewRows['MJ: Conversation Detail Artifacts'] = [{ ConversationDetailID: OTHER_DETAIL_ID }];
        inlineVersion('hello');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result).toMatchObject({ Success: false, ErrorMessage: 'Artifact version is not linked to this conversation.' });
        expect(runViewUsers.some((r) => r.Entity === 'MJ: Artifact Versions')).toBe(false);
    });

    it('rejects a conversation the caller cannot see or that does not exist', async () => {
        linkedConversation({ Upload: true });
        viewRows['MJ: Conversations'] = [];
        const result = await resolver.GetSkipArtifactContent(input(OTHER_CONVERSATION_ID), context('hash'));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/Conversation does not exist/);
    });

    it('reads the version and file as the conversation owner, not the calling service account', async () => {
        linkedConversation({ Upload: true });
        fileVersion(4);
        getObject.mockResolvedValue(Buffer.from('%PDF'));
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));

        expect(result).toMatchObject({ Success: true, ContentEncoding: 'base64', Content: Buffer.from('%PDF').toString('base64'), SizeBytes: 4 });
        const ownerReads = runViewUsers.filter((r) => r.Entity === 'MJ: Artifact Versions' || r.Entity === 'MJ: Files');
        expect(ownerReads.map((r) => r.UserID)).toEqual([OWNER_ID, OWNER_ID]);
        expect(resolveFileObject.mock.calls[0][1]).toBe(OWNER);
    });

    it('refuses a file over the cap from its stored size before downloading it', async () => {
        linkedConversation({ Upload: true });
        fileVersion(null);
        getObjectMetadata.mockResolvedValue({ size: MAX_ATTACHMENT_BYTES + 1 });
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/maximum size limit/);
        expect(getObject).not.toHaveBeenCalled();
    });

    it('refuses a version whose recorded ContentSizeBytes is over the cap', async () => {
        linkedConversation({ Upload: true });
        fileVersion(MAX_ATTACHMENT_BYTES + 1);
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.ErrorMessage).toMatch(/maximum size limit/);
        expect(resolveFileObject).not.toHaveBeenCalled();
    });

    it('returns plain inline text as utf8', async () => {
        linkedConversation({ Upload: true });
        inlineVersion('plain notes');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result).toMatchObject({ Success: true, ContentEncoding: 'utf8', Content: 'plain notes', MimeType: 'text/plain' });
    });

    it('refuses agent output below full data sharing', async () => {
        settings.DataSharingLevel = SkipDataSharingLevel.SchemaAndProfiles;
        linkedConversation({ Upload: false });
        inlineVersion('{"rows":[]}');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/data-sharing level/);
    });

    it("refuses another user's API key even when it carries the scope", async () => {
        linkedConversation({ Upload: true });
        inlineVersion('a,b');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash', OWNER));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/only available to Skip's service account/);
        expect(runViewUsers).toHaveLength(0);
    });

    it('refuses when no Skip request is running on the conversation', async () => {
        linkedConversation({ Upload: true });
        viewRows['MJ: AI Agent Runs'] = [];
        inlineVersion('a,b');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/No Skip request is running on this conversation/);
        expect(runViewUsers.map((r) => r.Entity)).not.toContain('MJ: Artifact Versions');
    });

    it('looks for a Running Skip agent run on the named conversation', async () => {
        linkedConversation({ Upload: true });
        inlineVersion('a,b');
        await resolver.GetSkipArtifactContent(input(), context('hash'));
        const filter = viewFilters['MJ: AI Agent Runs'];
        expect(filter).toContain(`ConversationID='${CONVERSATION_ID}'`);
        expect(filter).toContain(`AgentID='${SKIP_AGENT_ID}'`);
        expect(filter).toContain("Status='Running'");
    });

    it('treats an agent output the user attached again (Input here, Output elsewhere) as agent output', async () => {
        settings = { DataSharingLevel: SkipDataSharingLevel.Schema, AllowUploadedFileReads: true };
        linkedConversation({ Upload: true });
        viewRows['MJ: Conversation Detail Artifacts'].push({ ConversationDetailID: 'other-detail', ArtifactVersionID: VERSION_ID, Direction: 'Output' });
        inlineVersion('{"rows":[]}');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.Success).toBe(false);
        expect(result.ErrorMessage).toMatch(/data-sharing level/);
    });

    it('never reads the deprecated MJ: Conversation Detail Attachments entity', async () => {
        linkedConversation({ Upload: true });
        inlineVersion('a,b');
        await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(runViewUsers.map((r) => r.Entity)).not.toContain('MJ: Conversation Detail Attachments');
    });

    it('returns an uploaded file at schema-only sharing with uploaded-file reads off (Skip parses it in code)', async () => {
        settings = { DataSharingLevel: SkipDataSharingLevel.Schema, AllowUploadedFileReads: false };
        linkedConversation({ Upload: true });
        inlineVersion('a,b');
        const result = await resolver.GetSkipArtifactContent(input(), context('hash'));
        expect(result.Success).toBe(true);
        expect(result.Content).toBe('a,b');
    });
});
