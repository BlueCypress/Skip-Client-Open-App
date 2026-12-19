import { describe, expect, it } from 'vitest';
import { SkipDataSharingLevel, type SkipAPIArtifact } from '@askskip/types';
import {
    InferAttachmentMimeType,
    SerializeAttachmentsForRequest,
    WithholdDataSnapshotContent,
    type AttachmentContentPolicy,
    type HydratedInputArtifact,
    UserUploadVersionIDsFromLinks,
} from '../../src/attachment-serializer.js';

const UPLOAD_V1 = '11111111-1111-4111-8111-111111111111';
const UPLOAD_V2 = '22222222-2222-4222-8222-222222222222';
const AGENT_V1 = '33333333-3333-4333-8333-333333333333';
const AGENT_V2 = '44444444-4444-4444-8444-444444444444';

function policy(overrides: Partial<AttachmentContentPolicy> = {}): AttachmentContentPolicy {
    return {
        DataSharingLevel: SkipDataSharingLevel.SchemaProfilesAndSampleRows,
        UserUploadVersionIDs: new Set([UPLOAD_V1, UPLOAD_V2]),
        ...overrides,
    };
}

describe('InferAttachmentMimeType', () => {
    it('prefers explicit mimeType when provided', () => {
        expect(InferAttachmentMimeType('application/pdf', 'file.txt', 'Text')).toBe('application/pdf');
    });

    it('falls back to filename extension', () => {
        expect(InferAttachmentMimeType(undefined, 'Q3_Revenue.xlsx', 'File')).toBe(
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        expect(InferAttachmentMimeType(undefined, 'screenshot.png', 'File')).toBe('image/png');
        expect(InferAttachmentMimeType(undefined, 'roster.csv', 'File')).toBe('text/csv');
    });

    it('falls back to artifact type name when extension is absent', () => {
        expect(InferAttachmentMimeType(undefined, 'Event Summary', 'PDF')).toBe('application/pdf');
        expect(InferAttachmentMimeType(undefined, 'Untitled', 'Unknown')).toBe('application/octet-stream');
    });
});

describe('SerializeAttachmentsForRequest', () => {
    it('excludes Component and Data Snapshot artifacts and already-loaded IDs', () => {
        const inputs: HydratedInputArtifact[] = [
            { name: 'Sales Dashboard', typeName: 'Component', content: '{}', artifactId: 'comp-1', versionId: AGENT_V1 },
            { name: 'Snapshot', typeName: 'Data Snapshot', content: '[]', artifactId: 'snap-1', versionId: AGENT_V2 },
            { name: 'Already Loaded', typeName: 'PDF', content: Buffer.from('%PDF-1.4'), artifactId: 'dup-1', versionId: UPLOAD_V2 },
            { name: 'Event.pdf', typeName: 'PDF', content: Buffer.from('%PDF-1.4'), artifactId: 'pdf-1', versionId: UPLOAD_V1, mimeType: 'application/pdf' },
        ];

        const result = SerializeAttachmentsForRequest(inputs, {
            Policy: policy(),
            ExcludeArtifactIDs: new Set(['dup-1']),
        });

        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
            id: 'pdf-1',
            versionId: UPLOAD_V1,
            name: 'Event.pdf',
            mimeType: 'application/pdf',
            contentEncoding: 'base64',
            content: Buffer.from('%PDF-1.4').toString('base64'),
            source: 'user_upload',
        });
    });

    it('keeps UTF-8 text attachments as utf8 and strips base64 data URLs on binaries', () => {
        const pngBytes = Buffer.from([137, 80, 78, 71]);
        const inputs: HydratedInputArtifact[] = [
            { name: 'locations.csv', typeName: 'CSV', content: 'City,State\nDallas,TX', artifactId: 'csv-1', versionId: UPLOAD_V1, mimeType: 'text/csv' },
            { name: 'mockup.png', typeName: 'Image', content: `data:image/png;base64,${pngBytes.toString('base64')}`, artifactId: 'img-1', versionId: AGENT_V1 },
        ];

        const result = SerializeAttachmentsForRequest(inputs, { Policy: policy() });
        expect(result).toHaveLength(2);
        expect(result[0]).toMatchObject({ id: 'csv-1', contentEncoding: 'utf8', content: 'City,State\nDallas,TX', source: 'user_upload' });
        expect(result[1]).toMatchObject({
            id: 'img-1',
            mimeType: 'image/png',
            contentEncoding: 'base64',
            content: pngBytes.toString('base64'),
            sizeBytes: 4,
            source: 'agent_output',
        });
    });

    it('labels a plain string of unknown type as utf8 text sized by its UTF-8 bytes', () => {
        const text = 'Résumé notes';
        const result = SerializeAttachmentsForRequest(
            [{ name: 'Notes', typeName: 'Mystery', content: text, artifactId: 'a-1', versionId: UPLOAD_V1 }],
            { Policy: policy() },
        );
        expect(result[0]).toMatchObject({
            contentEncoding: 'utf8',
            content: text,
            mimeType: 'text/plain',
            sizeBytes: Buffer.byteLength(text, 'utf8'),
        });
    });

    it('sends Buffers as base64, including text MIME types', () => {
        const csv = Buffer.from('a,b\n1,2', 'utf8');
        const result = SerializeAttachmentsForRequest(
            [{ name: 'data.csv', typeName: 'CSV', content: csv, artifactId: 'a-1', versionId: UPLOAD_V1, mimeType: 'text/csv' }],
            { Policy: policy() },
        );
        expect(result[0]).toMatchObject({ contentEncoding: 'base64', content: csv.toString('base64'), sizeBytes: csv.byteLength });
    });

    it('marks files over inline cap as fetchByReference and files over hard cap as exceedsSizeLimit', () => {
        const inputs: HydratedInputArtifact[] = [
            { name: 'small.pdf', typeName: 'PDF', content: Buffer.alloc(60, 65), artifactId: 'a-1', versionId: UPLOAD_V1, mimeType: 'application/pdf' },
            { name: 'medium.pdf', typeName: 'PDF', content: Buffer.alloc(120, 66), artifactId: 'a-2', versionId: UPLOAD_V2, mimeType: 'application/pdf' },
            { name: 'huge.pdf', typeName: 'PDF', content: Buffer.alloc(250, 67), artifactId: 'a-3', versionId: AGENT_V1, mimeType: 'application/pdf' },
        ];

        const result = SerializeAttachmentsForRequest(inputs, {
            Policy: policy(),
            MaxInlineBytes: 100,
            MaxTotalInlineBytes: 150,
            MaxBytes: 200,
        });

        expect(result).toHaveLength(3);
        expect(result[0].content).toBeDefined();
        expect(result[0].fetchByReference).toBeUndefined();

        expect(result[1].content).toBeUndefined();
        expect(result[1].fetchByReference).toBe(true);
        expect(result[1].exceedsSizeLimit).toBeUndefined();

        expect(result[2].content).toBeUndefined();
        expect(result[2].fetchByReference).toBeUndefined();
        expect(result[2].exceedsSizeLimit).toBe(true);
    });

    describe('MJ 6.1 shape (no artifactId / versionId)', () => {
        const inputs: HydratedInputArtifact[] = [
            { name: 'first.txt', typeName: 'Text', content: 'one' },
            { name: 'second.txt', typeName: 'Text', content: 'two' },
        ];

        it('gives each attachment a content-derived ID that does not depend on its position', () => {
            const forward = SerializeAttachmentsForRequest(inputs, { Policy: policy() });
            const reversed = SerializeAttachmentsForRequest([...inputs].reverse(), { Policy: policy() });

            expect(forward[0].id).toMatch(/^inline-attachment-[0-9a-f]{32}$/);
            expect(forward[0].id).not.toBe(forward[1].id);
            expect(reversed.find((a) => a.name === 'first.txt')?.id).toBe(forward[0].id);
            expect(forward[0].versionId).toBe(forward[0].id);
        });

        it('never advertises fetchByReference without a real versionId', () => {
            const result = SerializeAttachmentsForRequest(
                [{ name: 'big.txt', typeName: 'Text', content: 'x'.repeat(120) }],
                { Policy: policy(), MaxInlineBytes: 100, MaxBytes: 200 },
            );
            expect(result[0].fetchByReference).toBeUndefined();
            expect(result[0].content).toBeUndefined();
            expect(result[0].exceedsSizeLimit).toBe(true);
        });

        it('withholds content of unknown provenance below full data sharing, since it may be row data', () => {
            const belowFull = SerializeAttachmentsForRequest(inputs, {
                Policy: policy({ DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles }),
            });
            expect(belowFull.every((a) => a.content === undefined)).toBe(true);
        });
    });

    describe('content policy', () => {
        const inputs: HydratedInputArtifact[] = [
            { name: 'upload.csv', typeName: 'CSV', content: 'a,b\n1,2', artifactId: 'up-1', versionId: UPLOAD_V1, mimeType: 'text/csv' },
            { name: 'Revenue Data', typeName: 'Data', content: '{"rows":[{"Amount":5}]}', artifactId: 'ag-1', versionId: AGENT_V1 },
            { name: 'Big Agent Output', typeName: 'JSON', content: 'y'.repeat(120), artifactId: 'ag-2', versionId: AGENT_V2 },
        ];

        it('below full data sharing sends agent output as metadata only, with no fetch, and keeps upload content', () => {
            const result = SerializeAttachmentsForRequest(inputs, {
                Policy: policy({ DataSharingLevel: SkipDataSharingLevel.SchemaAndProfiles }),
                MaxInlineBytes: 100,
            });

            expect(result[0]).toMatchObject({ id: 'up-1', source: 'user_upload', content: 'a,b\n1,2' });
            for (const agentOutput of result.slice(1)) {
                expect(agentOutput.source).toBe('agent_output');
                expect(agentOutput.content).toBeUndefined();
                expect(agentOutput.contentEncoding).toBeUndefined();
                expect(agentOutput.fetchByReference).toBeUndefined();
                expect(agentOutput.contentWithheld).toBe('data-sharing');
                expect(agentOutput.sizeBytes).toBeGreaterThan(0);
            }
        });

        it('sends uploaded-file content at schema-only sharing, for Skip to parse in code', () => {
            const result = SerializeAttachmentsForRequest(inputs, {
                Policy: policy({ DataSharingLevel: SkipDataSharingLevel.Schema }),
                MaxInlineBytes: 100,
            });

            expect(result[0]).toMatchObject({ id: 'up-1', source: 'user_upload', content: 'a,b\n1,2' });
            expect(result[0].contentWithheld).toBeUndefined();
            expect(result[1].content).toBeUndefined();
            expect(result[2].fetchByReference).toBeUndefined();
        });

        it('treats MJ provenance (sourceName / trustLevel) as agent output, never an upload', () => {
            const result = SerializeAttachmentsForRequest(
                [{ name: 'results.json', typeName: 'JSON', content: '{}', artifactId: 'w-1', versionId: UPLOAD_V1, sourceName: 'action:Web Search', trustLevel: 'untrusted' }],
                { Policy: policy({ DataSharingLevel: SkipDataSharingLevel.Schema }) },
            );
            expect(result[0].source).toBe('agent_output');
            expect(result[0].content).toBeUndefined();
        });
    });
});

describe('WithholdDataSnapshotContent', () => {
    function artifact(typeName: string): SkipAPIArtifact {
        const now = new Date();
        return {
            id: `${typeName}-1`,
            name: typeName,
            description: '',
            conversationId: 'c-1',
            sharingScope: 'None',
            comments: '',
            createdAt: now,
            updatedAt: now,
            artifactType: { id: 't-1', name: typeName, description: '', contentType: 'application/json', enabled: true, createdAt: now, updatedAt: now },
            versions: [{ id: 'v-1', artifactId: `${typeName}-1`, version: 1, configuration: '{}', content: '{"rows":[1]}', comments: '', createdAt: now, updatedAt: now }],
        };
    }

    it('empties Data Snapshot content below full data sharing and leaves components alone', () => {
        const result = WithholdDataSnapshotContent([artifact('Data Snapshot'), artifact('Component')], SkipDataSharingLevel.SchemaAndProfiles);
        expect(result[0].versions[0].content).toBe('');
        expect(result[1].versions[0].content).toBe('{"rows":[1]}');
    });

    it('keeps Data Snapshot content at full data sharing', () => {
        const result = WithholdDataSnapshotContent([artifact('Data Snapshot')], SkipDataSharingLevel.SchemaProfilesAndSampleRows);
        expect(result[0].versions[0].content).toBe('{"rows":[1]}');
    });
});

describe('UserUploadVersionIDsFromLinks', () => {
    it('treats a version linked only as Input as an upload, case-insensitively', () => {
        const ids = UserUploadVersionIDsFromLinks([{ ArtifactVersionID: UPLOAD_V1.toUpperCase(), Direction: 'Input' }]);
        expect([...ids]).toEqual([UPLOAD_V1]);
    });

    it('treats a version linked as Output anywhere as agent output, even when also attached as Input', () => {
        const ids = UserUploadVersionIDsFromLinks([
            { ArtifactVersionID: AGENT_V1, Direction: 'Output' },
            { ArtifactVersionID: AGENT_V1, Direction: 'Input' },
            { ArtifactVersionID: AGENT_V2, Direction: 'Output' },
        ]);
        expect(ids.size).toBe(0);
    });

    it('ignores rows with no version or an unknown direction', () => {
        const ids = UserUploadVersionIDsFromLinks([{ ArtifactVersionID: null, Direction: 'Input' }, { ArtifactVersionID: UPLOAD_V2, Direction: null }]);
        expect(ids.size).toBe(0);
    });
});
