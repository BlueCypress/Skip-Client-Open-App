import { describe, expect, it } from 'vitest';
import {
    InferAttachmentMimeType,
    SerializeAttachmentsForRequest,
    type HydratedInputArtifact,
} from '../../src/attachment-serializer.js';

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
            { name: 'Sales Dashboard', typeName: 'Component', content: '{}', artifactId: 'comp-1', versionId: 'v-1' },
            { name: 'Snapshot', typeName: 'Data Snapshot', content: '[]', artifactId: 'snap-1', versionId: 'v-2' },
            { name: 'Already Loaded', typeName: 'PDF', content: Buffer.from('%PDF-1.4'), artifactId: 'dup-1', versionId: 'v-3' },
            { name: 'Event.pdf', typeName: 'PDF', content: Buffer.from('%PDF-1.4'), artifactId: 'pdf-1', versionId: 'v-4', mimeType: 'application/pdf' },
        ];

        const result = SerializeAttachmentsForRequest(inputs, {
            ExcludeArtifactIDs: new Set(['dup-1']),
        });

        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
            id: 'pdf-1',
            versionId: 'v-4',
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
            { name: 'locations.csv', typeName: 'CSV', content: 'City,State\nDallas,TX', artifactId: 'csv-1', versionId: 'v-1', mimeType: 'text/csv' },
            { name: 'mockup.png', typeName: 'Image', content: `data:image/png;base64,${pngBytes.toString('base64')}`, artifactId: 'img-1', versionId: 'v-2', sourceName: 'Design Agent' },
        ];

        const result = SerializeAttachmentsForRequest(inputs);
        expect(result).toHaveLength(2);
        expect(result[0]).toMatchObject({
            id: 'csv-1',
            contentEncoding: 'utf8',
            content: 'City,State\nDallas,TX',
            source: 'user_upload',
        });
        expect(result[1]).toMatchObject({
            id: 'img-1',
            mimeType: 'image/png',
            contentEncoding: 'base64',
            content: pngBytes.toString('base64'),
            sizeBytes: 4,
            source: 'agent_output',
        });
    });

    it('marks files over inline cap as fetchByReference and files over hard cap as exceedsSizeLimit', () => {
        const small = Buffer.alloc(60, 65);
        const medium = Buffer.alloc(120, 66);
        const huge = Buffer.alloc(250, 67);

        const inputs: HydratedInputArtifact[] = [
            { name: 'small.pdf', typeName: 'PDF', content: small, artifactId: 'a-1', versionId: 'v-1', mimeType: 'application/pdf' },
            { name: 'medium.pdf', typeName: 'PDF', content: medium, artifactId: 'a-2', versionId: 'v-2', mimeType: 'application/pdf' },
            { name: 'huge.pdf', typeName: 'PDF', content: huge, artifactId: 'a-3', versionId: 'v-3', mimeType: 'application/pdf' },
        ];

        const result = SerializeAttachmentsForRequest(inputs, {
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
});
