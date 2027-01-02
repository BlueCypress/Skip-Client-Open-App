import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    ManageSkipKnowledgeNotesOperation,
    type ManageSkipKnowledgeNotesOutput,
    type SkipAdminImpactedComponentItem,
    type SkipAdminKnowledgeLineageItem,
    type SkipAdminKnowledgeLinkItem,
    type SkipAdminKnowledgeNoteItem,
    type SkipAdminKnowledgeNoteStatus,
    type SkipAdminLegacyNoteItem,
} from '@askskip/core-entities';
import { Metadata } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { SharedGenericModule } from '@memberjunction/ng-shared-generic';
import {
    MJAlertComponent,
    MJButtonDirective,
    MJClickableDirective,
    MJConfirmService,
    MJDropdownComponent,
    MJEmptyStateComponent,
    MJPageBodyComponent,
    MJPageHeaderComponent,
    MJPageLayoutComponent,
    MJPageSearchComponent,
    MJRefreshButtonComponent,
    MJStatBadgeComponent,
    MJSwitchComponent,
    MJTabNavComponent,
    type TabConfig,
} from '@memberjunction/ng-ui-components';
import { DescribeError } from '../skip-admin.helpers.js';
import {
    BuildDraftFromKnowledgeForm,
    BuildEmptyKnowledgeForm,
    BuildKnowledgeFormFromNote,
    FilterKnowledgeNotes,
    FilterLegacyNotes,
    FindSupersededTargets,
    FormatKnowledgeLink,
    KNOWLEDGE_LINK_ROLE_OPTIONS,
    KNOWLEDGE_NOTE_TYPE_OPTIONS,
    KNOWLEDGE_STATUS_OPTIONS,
    KNOWLEDGE_TARGET_PHASE_OPTIONS,
    KNOWLEDGE_VERIFICATION_OPTIONS,
    TabForKnowledgeStatus,
    ValidateKnowledgeForm,
    type KnowledgeNoteFormModel,
    type KnowledgeTabKey,
} from './skip-knowledge-notes.logic.js';

@RegisterClass(BaseResourceComponent, 'SkipAdminKnowledgeResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-knowledge-resource',
    imports: [
        CommonModule,
        FormsModule,
        SharedGenericModule,
        MJAlertComponent,
        MJButtonDirective,
        MJClickableDirective,
        MJDropdownComponent,
        MJEmptyStateComponent,
        MJPageBodyComponent,
        MJPageHeaderComponent,
        MJPageLayoutComponent,
        MJPageSearchComponent,
        MJRefreshButtonComponent,
        MJStatBadgeComponent,
        MJSwitchComponent,
        MJTabNavComponent,
    ],
    templateUrl: './skip-admin-knowledge-resource.component.html',
    styleUrls: ['./skip-admin-knowledge-resource.component.css'],
})
export class SkipAdminKnowledgeResourceComponent extends BaseResourceComponent implements OnInit {
    private readonly confirmService = inject(MJConfirmService);

    public IsLoading = true;
    public IsSaving = false;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;
    public ActionError: string | null = null;
    public ActionSuccess: string | null = null;

    public ActiveTab: KnowledgeTabKey = 'active';
    public SearchTerm = '';

    public AllNotes: readonly SkipAdminKnowledgeNoteItem[] = [];
    public VisibleNotes: readonly SkipAdminKnowledgeNoteItem[] = [];
    public FilteredLegacyNotes: readonly SkipAdminLegacyNoteItem[] = [];
    public SelectedNote: SkipAdminKnowledgeNoteItem | null = null;
    public Tabs: TabConfig[] = [];

    public EditorVisible = false;
    public EditingNote: SkipAdminKnowledgeNoteItem | null = null;
    public Form: KnowledgeNoteFormModel = BuildEmptyKnowledgeForm();
    public EditorError: string | null = null;

    public readonly NoteTypeOptions = KNOWLEDGE_NOTE_TYPE_OPTIONS;
    public readonly TargetPhaseOptions = KNOWLEDGE_TARGET_PHASE_OPTIONS;
    public readonly StatusOptions = KNOWLEDGE_STATUS_OPTIONS;
    public readonly VerificationOptions = KNOWLEDGE_VERIFICATION_OPTIONS;
    public readonly LinkRoleOptions = KNOWLEDGE_LINK_ROLE_OPTIONS;

    private allLineages: readonly SkipAdminKnowledgeLineageItem[] = [];
    private allLegacyNotes: readonly SkipAdminLegacyNoteItem[] = [];
    private linksByNoteID = new Map<string, SkipAdminKnowledgeLinkItem[]>();
    private lineageByNoteID = new Map<string, SkipAdminKnowledgeLineageItem[]>();
    private impactedByNoteID = new Map<string, SkipAdminImpactedComponentItem[]>();
    private noteTitleMap = new Map<string, string>();
    private initialTabResolved = false;

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Knowledge Notes';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-book-open';
    }

    public get ReviewQueueCount(): number {
        return this.AllNotes.filter(n => n.status === 'Candidate' || n.status === 'Proposed').length;
    }

    public get GlobalPinCount(): number {
        return this.AllNotes.filter(n => n.status === 'Approved' && n.isGlobalPin).length;
    }

    public get ActiveTabTotalCount(): number {
        if (this.ActiveTab === 'legacy') return this.allLegacyNotes.length;
        return this.AllNotes.filter(n => TabForKnowledgeStatus(n.status) === this.ActiveTab).length;
    }

    public get VisibleCount(): number {
        return this.ActiveTab === 'legacy' ? this.FilteredLegacyNotes.length : this.VisibleNotes.length;
    }

    public OnTabChange(key: string): void {
        this.ActiveTab = key as KnowledgeTabKey;
        this.applyFilters();
        this.RefreshView();
    }

    public OnSearchChange(term: string): void {
        this.SearchTerm = term;
        this.applyFilters();
        this.RefreshView();
    }

    public SelectNote(note: SkipAdminKnowledgeNoteItem): void {
        this.SelectedNote = note;
        this.ActionError = null;
        this.RefreshView();
    }

    public SelectNoteByID(noteID: string): void {
        const target = this.AllNotes.find(n => n.id.toLowerCase() === noteID.toLowerCase());
        if (!target) return;
        this.ActiveTab = TabForKnowledgeStatus(target.status);
        this.applyFilters();
        this.SelectedNote = target;
        this.RefreshView();
    }

    public LinksForNote(noteID: string): readonly SkipAdminKnowledgeLinkItem[] {
        return this.linksByNoteID.get(noteID) ?? [];
    }

    public LineageForNote(noteID: string): readonly SkipAdminKnowledgeLineageItem[] {
        return this.lineageByNoteID.get(noteID) ?? [];
    }

    public ImpactedForNote(noteID: string): readonly SkipAdminImpactedComponentItem[] {
        return this.impactedByNoteID.get(noteID) ?? [];
    }

    public NoteTitleByID(noteID: string): string {
        return this.noteTitleMap.get(noteID) ?? noteID.slice(0, 8);
    }

    public FormatLink(link: SkipAdminKnowledgeLinkItem): string {
        return FormatKnowledgeLink(link);
    }

    public FormatDate(iso: string | null): string {
        if (!iso) return '';
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString();
    }

    public OpenCreateEditor(): void {
        this.EditingNote = null;
        this.Form = BuildEmptyKnowledgeForm();
        this.EditorError = null;
        this.EditorVisible = true;
        this.RefreshView();
    }

    public OpenEditEditor(note: SkipAdminKnowledgeNoteItem): void {
        this.EditingNote = note;
        this.Form = BuildKnowledgeFormFromNote(note, this.LinksForNote(note.id));
        this.EditorError = null;
        this.EditorVisible = true;
        this.RefreshView();
    }

    public CloseEditor(): void {
        this.EditorVisible = false;
        this.EditingNote = null;
        this.EditorError = null;
        this.RefreshView();
    }

    public AddLinkRow(): void {
        this.Form.Links = [
            ...this.Form.Links,
            { linkRole: 'AppliesTo', entityName: '', schemaName: '', fieldName: '', baseView: '' },
        ];
        this.RefreshView();
    }

    public RemoveLinkRow(index: number): void {
        this.Form.Links = this.Form.Links.filter((_, i) => i !== index);
        this.RefreshView();
    }

    public async CopyProvingSQL(sql: string): Promise<void> {
        try {
            await navigator.clipboard.writeText(sql);
            this.ActionSuccess = 'Proving SQL copied to clipboard.';
            this.ActionError = null;
        } catch {
            this.ActionError = 'Could not copy SQL to clipboard.';
        }
        this.RefreshView();
    }

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.ActionError = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            this.IsSkipAdministrator = HasSkipAdministratorRole(md.CurrentUser);
            if (!this.IsSkipAdministrator) return;

            const res = await new ManageSkipKnowledgeNotesOperation().Execute({ Action: 'list' });
            if (!res.Success || !res.Output) {
                this.LoadError = res.ErrorMessage || 'Could not load Skip Knowledge Notes.';
                return;
            }
            this.applySnapshot(res.Output);
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public async SaveEditor(forceCreateRejected = false): Promise<void> {
        if (this.IsSaving) return;
        const validationError = ValidateKnowledgeForm(this.Form);
        if (validationError) {
            this.EditorError = validationError;
            this.RefreshView();
            return;
        }

        this.IsSaving = true;
        this.EditorError = null;
        this.ActionError = null;
        this.ActionSuccess = null;
        this.RefreshView();

        try {
            const draft = BuildDraftFromKnowledgeForm(this.Form, forceCreateRejected);
            const res = await new ManageSkipKnowledgeNotesOperation().Execute(
                this.EditingNote
                    ? { Action: 'update', NoteID: this.EditingNote.id, Draft: draft }
                    : { Action: 'create', Draft: draft },
            );
            if (!res.Success || !res.Output) {
                this.EditorError = res.ErrorMessage || 'Failed to save knowledge note.';
                return;
            }
            if (res.Output.Conflict) {
                if (res.Output.Conflict.Code === 'rejected_claim_conflict' && !forceCreateRejected) {
                    const confirmed = await this.confirmService.Confirm({
                        title: 'Previously Rejected Rule',
                        message: res.Output.Conflict.Message,
                        detail: 'Rejected rules are kept so Skip does not propose them again. Saving creates a separate note.',
                        type: 'warning',
                        confirmText: 'Save Anyway',
                    });
                    if (confirmed) {
                        this.IsSaving = false;
                        await this.SaveEditor(true);
                        return;
                    }
                    return;
                }
                this.EditorError = res.Output.Conflict.Message;
                return;
            }

            const savedTitle = this.Form.Title.trim();
            const isCreate = !this.EditingNote;
            this.EditorVisible = false;
            this.EditingNote = null;
            this.applySnapshot(res.Output);
            if (res.Output.AffectedNoteID) {
                this.SelectNoteByID(res.Output.AffectedNoteID);
            }
            this.ActionSuccess = isCreate ? `Created "${savedTitle}".` : `Saved changes to "${savedTitle}".`;
        } catch (err: unknown) {
            this.EditorError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    public async ChangeStatus(note: SkipAdminKnowledgeNoteItem, nextStatus: SkipAdminKnowledgeNoteStatus): Promise<void> {
        if (this.IsSaving) return;
        const confirmed = await this.confirmStatusTransition(note, nextStatus);
        if (!confirmed) return;

        this.IsSaving = true;
        this.ActionError = null;
        this.ActionSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipKnowledgeNotesOperation().Execute({
                Action: 'changeStatus',
                NoteID: note.id,
                NextStatus: nextStatus,
            });
            if (!res.Success || !res.Output) {
                this.ActionError = res.ErrorMessage || 'Failed to update note status.';
                return;
            }
            if (res.Output.Conflict) {
                this.ActionError = res.Output.Conflict.Message;
                return;
            }
            this.applySnapshot(res.Output);
            const deprecatedCount = res.Output.DeprecatedNoteIDs?.length ?? 0;
            this.ActionSuccess =
                deprecatedCount > 0
                    ? `Updated "${note.title}" to ${nextStatus} and deprecated ${deprecatedCount} replaced note${deprecatedCount === 1 ? '' : 's'}.`
                    : `Updated "${note.title}" to ${nextStatus}.`;
        } catch (err: unknown) {
            this.ActionError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    public async DeleteNote(note: SkipAdminKnowledgeNoteItem): Promise<void> {
        if (this.IsSaving) return;
        const hasLocalBlockers = this.LineageForNote(note.id).length > 0 || this.ImpactedForNote(note.id).length > 0;
        if (!hasLocalBlockers) {
            const confirmed = await this.confirmService.ConfirmDelete({
                title: 'Delete Knowledge Note',
                message: `Delete "${note.title}" permanently?`,
                detail: 'Prefer Deprecating approved notes to preserve lineage history. Deletion cannot be undone.',
                confirmText: 'Delete',
            });
            if (!confirmed) return;
        }

        this.IsSaving = true;
        this.ActionError = null;
        this.ActionSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipKnowledgeNotesOperation().Execute({
                Action: 'delete',
                NoteID: note.id,
            });
            if (!res.Success || !res.Output) {
                this.ActionError = res.ErrorMessage || 'Failed to delete knowledge note.';
                return;
            }
            if (res.Output.DeleteBlockers) {
                this.IsSaving = false;
                await this.handleDeleteBlocked(note, res.Output.DeleteBlockers.Message);
                return;
            }
            this.SelectedNote = null;
            this.applySnapshot(res.Output);
            this.ActionSuccess = `Deleted "${note.title}".`;
        } catch (err: unknown) {
            this.ActionError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    private async confirmStatusTransition(
        note: SkipAdminKnowledgeNoteItem,
        nextStatus: SkipAdminKnowledgeNoteStatus,
    ): Promise<boolean> {
        if (nextStatus === 'Approved') {
            const superseded = FindSupersededTargets(note, this.AllNotes, this.allLineages);
            if (superseded.length === 0) return true;
            return this.confirmService.Confirm({
                title: 'Approve and Replace',
                message: `Approving "${note.title}" deprecates the note${superseded.length === 1 ? '' : 's'} it replaces.`,
                detail: `Will be deprecated: ${superseded.map(n => `"${n.title}"`).join(', ')}.`,
                type: 'warning',
                confirmText: 'Approve',
            });
        }
        if (nextStatus !== 'Rejected' && nextStatus !== 'Deprecated') return true;
        const isReject = nextStatus === 'Rejected';
        return this.confirmService.Confirm({
            title: `${isReject ? 'Reject' : 'Deprecate'} Knowledge Note`,
            message: `Are you sure you want to mark "${note.title}" as ${nextStatus}?`,
            detail: isReject
                ? 'Rejected notes are hidden from retrieval and suppressed from future candidate proposals.'
                : 'Deprecated notes are excluded from prompt retrieval and flagged on any linked components.',
            type: isReject ? 'danger' : 'warning',
            confirmText: isReject ? 'Reject' : 'Deprecate',
        });
    }

    private async handleDeleteBlocked(note: SkipAdminKnowledgeNoteItem, reason: string): Promise<void> {
        if (note.status === 'Deprecated' || note.status === 'Rejected') {
            this.ActionError = `${reason} It is already ${note.status} and is not used by Skip.`;
            this.RefreshView();
            return;
        }
        const retireStatus: SkipAdminKnowledgeNoteStatus = note.status === 'Approved' ? 'Deprecated' : 'Rejected';
        const verb = retireStatus === 'Deprecated' ? 'Deprecate' : 'Reject';
        const confirmed = await this.confirmService.Confirm({
            title: 'Cannot Delete Knowledge Note',
            message: reason,
            detail: `${verb} "${note.title}" instead? It stops being used by Skip and its history is kept.`,
            type: 'warning',
            confirmText: `${verb} Instead`,
        });
        if (!confirmed) return;
        await this.ChangeStatus(note, retireStatus);
    }

    private applySnapshot(output: ManageSkipKnowledgeNotesOutput): void {
        this.AllNotes = output.Notes;
        this.allLineages = output.Lineages;
        this.allLegacyNotes = output.LegacyNotes;

        this.noteTitleMap.clear();
        for (const n of output.Notes) this.noteTitleMap.set(n.id, n.title);

        this.linksByNoteID.clear();
        for (const link of output.Links) {
            const list = this.linksByNoteID.get(link.knowledgeNoteID) ?? [];
            list.push(link);
            this.linksByNoteID.set(link.knowledgeNoteID, list);
        }

        this.lineageByNoteID.clear();
        for (const lin of output.Lineages) {
            const src = this.lineageByNoteID.get(lin.sourceNoteID) ?? [];
            src.push(lin);
            this.lineageByNoteID.set(lin.sourceNoteID, src);
            if (lin.targetNoteID !== lin.sourceNoteID) {
                const tgt = this.lineageByNoteID.get(lin.targetNoteID) ?? [];
                tgt.push(lin);
                this.lineageByNoteID.set(lin.targetNoteID, tgt);
            }
        }

        this.impactedByNoteID.clear();
        for (const imp of output.Impacted) {
            const list = this.impactedByNoteID.get(imp.knowledgeNoteID) ?? [];
            list.push(imp);
            this.impactedByNoteID.set(imp.knowledgeNoteID, list);
        }

        if (!this.initialTabResolved) {
            this.ActiveTab = this.ReviewQueueCount > 0 ? 'review' : 'active';
            this.initialTabResolved = true;
        }

        this.rebuildTabs();
        this.applyFilters();
    }

    private rebuildTabs(): void {
        const reviewCount = this.ReviewQueueCount;
        const activeCount = this.AllNotes.filter(n => n.status === 'Approved').length;
        const archivedCount = this.AllNotes.filter(n => n.status === 'Deprecated' || n.status === 'Rejected').length;
        this.Tabs = [
            { key: 'review', label: 'Review Queue', icon: 'fa-solid fa-inbox', badge: reviewCount },
            { key: 'active', label: 'Active Knowledge', icon: 'fa-solid fa-circle-check', badge: activeCount },
            { key: 'archived', label: 'Archived', icon: 'fa-solid fa-box-archive', badge: archivedCount },
            { key: 'legacy', label: 'Legacy Notes', icon: 'fa-solid fa-clock-rotate-left', badge: this.allLegacyNotes.length },
        ];
    }

    private applyFilters(): void {
        this.FilteredLegacyNotes = FilterLegacyNotes(this.allLegacyNotes, this.SearchTerm);
        this.VisibleNotes = FilterKnowledgeNotes(this.AllNotes, this.linksByNoteID, this.ActiveTab, this.SearchTerm);
        if (this.SelectedNote) {
            const updated = this.VisibleNotes.find(n => n.id.toLowerCase() === this.SelectedNote!.id.toLowerCase());
            this.SelectedNote = updated ?? this.VisibleNotes[0] ?? null;
        } else {
            this.SelectedNote = this.VisibleNotes[0] ?? null;
        }
    }
}
