import { describe, it, expect } from 'vitest';
import type { SkipAdminKnowledgeLineageItem, SkipAdminKnowledgeLinkItem, SkipAdminKnowledgeNoteItem } from '@askskip/core-entities';
import {
    BuildDraftFromKnowledgeForm,
    BuildEmptyKnowledgeForm,
    FilterKnowledgeNotes,
    FindSupersededTargets,
    FormatKnowledgeLink,
    TabForKnowledgeStatus,
    ValidateKnowledgeForm,
} from '../../src/admin/knowledge-notes/skip-knowledge-notes.logic.js';

function makeNote(overrides: Partial<SkipAdminKnowledgeNoteItem> = {}): SkipAdminKnowledgeNoteItem {
    return {
        id: '11111111-1111-1111-1111-111111111111',
        organizationID: 'org-1',
        title: 'Active Member Rule',
        body: 'Status = Active',
        noteType: 'Domain',
        targetPhase: null,
        status: 'Approved',
        isGlobalPin: false,
        synonyms: ['current member'],
        verificationMethod: 'Manual',
        verificationSummary: null,
        provingSQL: null,
        groundTruthQueryCategoryPath: null,
        groundTruthQueryName: null,
        effectiveFrom: null,
        effectiveTo: null,
        claimHash: 'hash-1',
        seenCount: 1,
        proposedByEmail: null,
        approvedByEmail: null,
        approvedAt: null,
        createdAt: '2027-01-01T00:00:00Z',
        updatedAt: '2027-01-01T00:00:00Z',
        ...overrides,
    };
}

describe('skip-knowledge-notes.logic', () => {
    it('maps note statuses to the expected tabs', () => {
        expect(TabForKnowledgeStatus('Candidate')).toBe('review');
        expect(TabForKnowledgeStatus('Proposed')).toBe('review');
        expect(TabForKnowledgeStatus('Approved')).toBe('active');
        expect(TabForKnowledgeStatus('Deprecated')).toBe('archived');
        expect(TabForKnowledgeStatus('Rejected')).toBe('archived');
    });

    it('filters notes by tab and search term across title, synonyms, and entity links', () => {
        const n1 = makeNote({ id: 'n1', title: 'Member Rule', status: 'Approved' });
        const n2 = makeNote({ id: 'n2', title: 'Draft Event Rule', status: 'Proposed' });
        const links = new Map<string, SkipAdminKnowledgeLinkItem[]>([
            [
                'n1',
                [
                    {
                        id: 'l1',
                        knowledgeNoteID: 'n1',
                        linkRole: 'AppliesTo',
                        entityName: 'Members',
                        schemaName: 'AssociationDemo',
                        fieldName: 'Status',
                        baseView: 'vwMembers',
                    },
                ],
            ],
        ]);
        expect(FilterKnowledgeNotes([n1, n2], links, 'active', '').map(n => n.id)).toEqual(['n1']);
        expect(FilterKnowledgeNotes([n1, n2], links, 'review', '').map(n => n.id)).toEqual(['n2']);
        expect(FilterKnowledgeNotes([n1, n2], links, 'active', 'vwMembers').map(n => n.id)).toEqual(['n1']);
        expect(FilterKnowledgeNotes([n1, n2], links, 'active', 'current member').map(n => n.id)).toEqual(['n1']);
    });

    it('identifies Approved targets superseded by a Proposed note', () => {
        const v1 = makeNote({ id: 'v1', title: 'Rule V1', status: 'Approved' });
        const v2 = makeNote({ id: 'v2', title: 'Rule V2', status: 'Proposed' });
        const lineages: SkipAdminKnowledgeLineageItem[] = [
            { id: 'lin-1', sourceNoteID: 'v2', targetNoteID: 'v1', relationshipType: 'Supersedes', createdAt: '2027-01-01T00:00:00Z' },
        ];
        expect(FindSupersededTargets(v2, [v1, v2], lineages).map(n => n.id)).toEqual(['v1']);
        expect(FindSupersededTargets(v1, [v1, v2], lineages)).toEqual([]);
    });

    it('formats entity and schema links cleanly', () => {
        expect(FormatKnowledgeLink({ entityName: 'Members', schemaName: null, fieldName: 'Status', baseView: null })).toBe('Members.Status');
        expect(FormatKnowledgeLink({ entityName: null, schemaName: 'elevate', fieldName: null, baseView: 'vwOrders' })).toBe('schema:elevate.vwOrders');
        expect(FormatKnowledgeLink({ entityName: null, schemaName: null, fieldName: null, baseView: null })).toBe('Organization-wide');
    });

    it('validates form and builds normalized draft (clearing TargetPhase for non-AgentBehavior)', () => {
        const form = BuildEmptyKnowledgeForm();
        expect(ValidateKnowledgeForm(form)).toBe('Title is required.');
        form.Title = '  Test Rule  ';
        expect(ValidateKnowledgeForm(form)).toBe('Rule body is required.');
        form.Body = '  Body text  ';
        form.NoteType = 'Domain';
        form.TargetPhase = 'Data';
        form.SynonymsText = 'foo, bar, ';
        expect(ValidateKnowledgeForm(form)).toBeNull();

        const draft = BuildDraftFromKnowledgeForm(form);
        expect(draft.Title).toBe('Test Rule');
        expect(draft.TargetPhase).toBeNull();
        expect(draft.Synonyms).toEqual(['foo', 'bar']);
    });
});
