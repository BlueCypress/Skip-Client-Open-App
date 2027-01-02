import type {
    ManageKnowledgeNoteDraftInput,
    SkipAdminKnowledgeLineageItem,
    SkipAdminKnowledgeLinkDraft,
    SkipAdminKnowledgeLinkItem,
    SkipAdminKnowledgeLinkRole,
    SkipAdminKnowledgeNoteItem,
    SkipAdminKnowledgeNoteStatus,
    SkipAdminKnowledgeNoteType,
    SkipAdminKnowledgeTargetPhase,
    SkipAdminKnowledgeVerificationMethod,
    SkipAdminLegacyNoteItem,
} from '@askskip/core-entities';

export type KnowledgeTabKey = 'review' | 'active' | 'archived' | 'legacy';

export interface KnowledgeSelectOption<T extends string> {
    readonly Text: string;
    readonly Value: T;
}

export const KNOWLEDGE_NOTE_TYPE_OPTIONS: readonly KnowledgeSelectOption<SkipAdminKnowledgeNoteType>[] = [
    { Text: 'Domain Rule', Value: 'Domain' },
    { Text: 'Metric Definition', Value: 'Metric' },
    { Text: 'Business Policy', Value: 'Policy' },
    { Text: 'Glossary Term', Value: 'Term' },
    { Text: 'Business Process', Value: 'Process' },
    { Text: 'Role / Access Rule', Value: 'Role' },
    { Text: 'Agent Behavior', Value: 'AgentBehavior' },
];

export const KNOWLEDGE_TARGET_PHASE_OPTIONS: readonly KnowledgeSelectOption<SkipAdminKnowledgeTargetPhase | ''>[] = [
    { Text: 'None (Domain / All Phases)', Value: '' },
    { Text: 'Requirements', Value: 'Requirements' },
    { Text: 'Data', Value: 'Data' },
    { Text: 'Design', Value: 'Design' },
    { Text: 'Code', Value: 'Code' },
];

export const KNOWLEDGE_STATUS_OPTIONS: readonly KnowledgeSelectOption<SkipAdminKnowledgeNoteStatus>[] = [
    { Text: 'Approved', Value: 'Approved' },
    { Text: 'Proposed', Value: 'Proposed' },
    { Text: 'Candidate', Value: 'Candidate' },
    { Text: 'Deprecated', Value: 'Deprecated' },
    { Text: 'Rejected', Value: 'Rejected' },
];

export const KNOWLEDGE_VERIFICATION_OPTIONS: readonly KnowledgeSelectOption<SkipAdminKnowledgeVerificationMethod>[] = [
    { Text: 'Manual', Value: 'Manual' },
    { Text: 'Query (Proving SQL)', Value: 'Query' },
    { Text: 'Reconcile', Value: 'Reconcile' },
    { Text: 'None', Value: 'None' },
];

export const KNOWLEDGE_LINK_ROLE_OPTIONS: readonly KnowledgeSelectOption<SkipAdminKnowledgeLinkRole>[] = [
    { Text: 'Applies To', Value: 'AppliesTo' },
    { Text: 'Avoid', Value: 'Avoid' },
    { Text: 'Preferred Over', Value: 'PreferredOver' },
];

export interface KnowledgeNoteFormModel {
    Title: string;
    Body: string;
    NoteType: SkipAdminKnowledgeNoteType;
    TargetPhase: SkipAdminKnowledgeTargetPhase | '';
    Status: SkipAdminKnowledgeNoteStatus;
    IsGlobalPin: boolean;
    SynonymsText: string;
    VerificationMethod: SkipAdminKnowledgeVerificationMethod;
    VerificationSummary: string;
    ProvingSQL: string;
    GroundTruthQueryCategoryPath: string;
    GroundTruthQueryName: string;
    EffectiveFrom: string;
    EffectiveTo: string;
    Links: SkipAdminKnowledgeLinkDraft[];
}

export function TabForKnowledgeStatus(status: SkipAdminKnowledgeNoteStatus): KnowledgeTabKey {
    if (status === 'Candidate' || status === 'Proposed') return 'review';
    if (status === 'Approved') return 'active';
    return 'archived';
}

export function FilterKnowledgeNotes(
    notes: readonly SkipAdminKnowledgeNoteItem[],
    linksByNoteID: ReadonlyMap<string, readonly SkipAdminKnowledgeLinkItem[]>,
    tab: KnowledgeTabKey,
    searchTerm: string,
): SkipAdminKnowledgeNoteItem[] {
    if (tab === 'legacy') return [];
    const q = searchTerm.trim().toLowerCase();
    return notes.filter(note => {
        if (TabForKnowledgeStatus(note.status) !== tab) return false;
        if (!q) return true;
        const linkText = (linksByNoteID.get(note.id) ?? [])
            .map(l => `${l.entityName ?? ''} ${l.schemaName ?? ''} ${l.fieldName ?? ''} ${l.baseView ?? ''}`)
            .join(' ');
        const haystack = `${note.title} ${note.body} ${note.synonyms.join(' ')} ${note.noteType} ${linkText}`.toLowerCase();
        return haystack.includes(q);
    });
}

export function FilterLegacyNotes(
    legacyNotes: readonly SkipAdminLegacyNoteItem[],
    searchTerm: string,
): SkipAdminLegacyNoteItem[] {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [...legacyNotes];
    return legacyNotes.filter(l => `${l.phase} ${l.status} ${l.source} ${l.note}`.toLowerCase().includes(q));
}

export function FindSupersededTargets(
    note: SkipAdminKnowledgeNoteItem,
    allNotes: readonly SkipAdminKnowledgeNoteItem[],
    lineages: readonly SkipAdminKnowledgeLineageItem[],
): SkipAdminKnowledgeNoteItem[] {
    if (note.status !== 'Candidate' && note.status !== 'Proposed') return [];
    const sourceKey = note.id.toLowerCase();
    const targetIDs = new Set(
        lineages
            .filter(l => l.sourceNoteID.toLowerCase() === sourceKey)
            .map(l => l.targetNoteID.toLowerCase()),
    );
    return allNotes.filter(n => n.status === 'Approved' && targetIDs.has(n.id.toLowerCase()));
}

export function FormatKnowledgeLink(link: Pick<SkipAdminKnowledgeLinkItem, 'entityName' | 'schemaName' | 'fieldName' | 'baseView'>): string {
    if (link.entityName) {
        return link.fieldName ? `${link.entityName}.${link.fieldName}` : link.entityName;
    }
    if (link.schemaName) {
        return link.baseView ? `schema:${link.schemaName}.${link.baseView}` : `schema:${link.schemaName}`;
    }
    return 'Organization-wide';
}

export function BuildEmptyKnowledgeForm(): KnowledgeNoteFormModel {
    return {
        Title: '',
        Body: '',
        NoteType: 'Domain',
        TargetPhase: '',
        Status: 'Approved',
        IsGlobalPin: false,
        SynonymsText: '',
        VerificationMethod: 'Manual',
        VerificationSummary: '',
        ProvingSQL: '',
        GroundTruthQueryCategoryPath: '',
        GroundTruthQueryName: '',
        EffectiveFrom: '',
        EffectiveTo: '',
        Links: [],
    };
}

export function BuildKnowledgeFormFromNote(
    note: SkipAdminKnowledgeNoteItem,
    links: readonly SkipAdminKnowledgeLinkItem[],
): KnowledgeNoteFormModel {
    return {
        Title: note.title,
        Body: note.body,
        NoteType: note.noteType,
        TargetPhase: note.targetPhase ?? '',
        Status: note.status,
        IsGlobalPin: note.isGlobalPin,
        SynonymsText: note.synonyms.join(', '),
        VerificationMethod: note.verificationMethod,
        VerificationSummary: note.verificationSummary ?? '',
        ProvingSQL: note.provingSQL ?? '',
        GroundTruthQueryCategoryPath: note.groundTruthQueryCategoryPath ?? '',
        GroundTruthQueryName: note.groundTruthQueryName ?? '',
        EffectiveFrom: toDateInputValue(note.effectiveFrom),
        EffectiveTo: toDateInputValue(note.effectiveTo),
        Links: links.map(l => ({
            id: l.id,
            linkRole: l.linkRole,
            entityName: l.entityName ?? '',
            schemaName: l.schemaName ?? '',
            fieldName: l.fieldName ?? '',
            baseView: l.baseView ?? '',
        })),
    };
}

export function ValidateKnowledgeForm(form: KnowledgeNoteFormModel): string | null {
    const title = form.Title.trim();
    const body = form.Body.trim();
    if (!title) return 'Title is required.';
    if (title.length > 255) return 'Title must be 255 characters or fewer.';
    if (!body) return 'Rule body is required.';
    return null;
}

export function BuildDraftFromKnowledgeForm(
    form: KnowledgeNoteFormModel,
    forceCreateRejected = false,
): ManageKnowledgeNoteDraftInput {
    const synonyms = form.SynonymsText.split(',')
        .map(s => s.trim())
        .filter(Boolean);
    const links = form.Links.filter(l => l.entityName.trim() || l.schemaName.trim()).map(l => ({
        ...(l.id ? { id: l.id } : {}),
        linkRole: l.linkRole,
        entityName: l.entityName.trim(),
        schemaName: l.schemaName.trim(),
        fieldName: l.fieldName.trim(),
        baseView: l.baseView.trim(),
    }));
    return {
        Title: form.Title.trim(),
        Body: form.Body.trim(),
        NoteType: form.NoteType,
        TargetPhase: form.NoteType === 'AgentBehavior' && form.TargetPhase ? form.TargetPhase : null,
        Status: form.Status,
        IsGlobalPin: form.IsGlobalPin,
        Synonyms: synonyms,
        VerificationMethod: form.VerificationMethod,
        VerificationSummary: form.VerificationSummary.trim() || null,
        ProvingSQL: form.ProvingSQL.trim() || null,
        GroundTruthQueryCategoryPath: form.GroundTruthQueryCategoryPath.trim() || null,
        GroundTruthQueryName: form.GroundTruthQueryName.trim() || null,
        EffectiveFrom: form.EffectiveFrom.trim() || null,
        EffectiveTo: form.EffectiveTo.trim() || null,
        Links: links,
        ...(forceCreateRejected ? { ForceCreateRejected: true } : {}),
    };
}

function toDateInputValue(iso: string | null): string {
    if (!iso) return '';
    return iso.length >= 10 ? iso.slice(0, 10) : iso;
}
