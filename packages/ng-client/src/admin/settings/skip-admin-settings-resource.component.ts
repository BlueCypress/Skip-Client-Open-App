import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    GetSkipLocalModelSummariesOperation,
    skipclientSettingEntity,
    type SkipLocalSubAgentModelsOutputItem,
} from '@askskip/core-entities';
import {
    DEFAULT_SKIP_CLIENT_SETTINGS,
    DoesDataSharingAllowRows,
    SKIP_CLIENT_SETTING_ENTITY_NAME,
    SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS,
    SKIP_LOCAL_MAX_ROWS_BOUNDS,
    SkipDataSharingLevel,
} from '@askskip/settings';
import { CompositeKey, Metadata, RunView } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { SharedGenericModule } from '@memberjunction/ng-shared-generic';
import {
    MJButtonDirective,
    MJPageBodyComponent,
    MJPageHeaderComponent,
    MJPageLayoutComponent,
    MJRefreshButtonComponent,
} from '@memberjunction/ng-ui-components';
import {
    ApplyEntityDiff,
    DescribeError,
    FormatEntityDiffFailure,
    type EntityDiffWriters,
} from '../skip-admin.helpers.js';
import {
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    DATA_SHARING_LEVEL_OPTIONS,
    GetSkipLocalDataSharingNotice,
    NormalizeSkipLocalDependencies,
    ParseSettingsFormState,
    ReconcileSettingsFormAfterReload,
    ValidateSettingsFormState,
    type SettingsPageCapabilities,
    type SettingsSaveDiff,
    type SkipAdminSettingsFormState,
    type SkipSettingRowRecord,
} from './skip-settings.logic.js';

type SettingCreate = SettingsSaveDiff['ToCreate'][number];
type SettingUpdate = SettingsSaveDiff['ToUpdate'][number];

/**
 * Skip Admin — Settings page (`SkipAdminSettingsResource`, #69 / #67 / #80).
 *
 * Thin Angular resource component over `skip-settings.logic.ts` and `@askskip/settings`.
 * - Reads and writes `Skip Client: Settings` exclusively via MJ `RunView` and `skipclientSettingEntity`
 *   (rewriting `Key` as well as `Value` on updates so case-mismatched keys are normalized on save).
 * - After a save (even a partly failed one) the form keeps the admin's values for settings that were not written;
 *   only the header Refresh resets the form to the stored values.
 * - Fetches Skip Local sub-agent model summaries read-only via `SkipAdmin.GetSkipLocalModelSummaries`
 *   with direct links to edit the underlying `MJ: AI Prompts` records in MJ Explorer.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminSettingsResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-settings-resource',
    imports: [
        CommonModule,
        FormsModule,
        SharedGenericModule,
        MJButtonDirective,
        MJPageBodyComponent,
        MJPageHeaderComponent,
        MJPageLayoutComponent,
        MJRefreshButtonComponent,
    ],
    templateUrl: './skip-admin-settings-resource.component.html',
    styleUrls: ['./skip-admin-settings-resource.component.css'],
})
export class SkipAdminSettingsResourceComponent extends BaseResourceComponent implements OnInit {
    public readonly DataSharingOptions = DATA_SHARING_LEVEL_OPTIONS;
    public readonly IsDataSharingLocked = true;
    public readonly FullDataSharingLevel = SkipDataSharingLevel.SchemaProfilesAndSampleRows;
    public readonly MaxRowsBounds = SKIP_LOCAL_MAX_ROWS_BOUNDS;
    public readonly ColumnMaxLengthBounds = SKIP_LOCAL_COLUMN_MAX_LENGTH_BOUNDS;

    public IsLoading = true;
    public IsSkipAdministrator = false;
    public Capabilities: SettingsPageCapabilities = { CanView: false, CanSave: false, DisabledReason: null };
    public LoadError: string | null = null;

    public ParseWarnings: readonly string[] = [];
    public FormState: SkipAdminSettingsFormState = { ...DEFAULT_SKIP_CLIENT_SETTINGS };
    public SubAgentModels: readonly SkipLocalSubAgentModelsOutputItem[] = [];
    public ModelsLoadError: string | null = null;

    public IsSaving = false;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;

    private existingRows: SkipSettingRowRecord[] = [];

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Settings';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-gear';
    }

    /** Header Refresh: reloads the stored settings and discards unsaved form edits. */
    public async LoadData(): Promise<void> {
        await this.loadPage(false);
    }

    public get AllowsRows(): boolean {
        return DoesDataSharingAllowRows(this.FormState.DataSharingLevel);
    }

    public get SkipLocalToolsAllowed(): boolean {
        return this.FormState.EnableSkipLocal && this.AllowsRows;
    }

    public get SkipLocalDataSharingNotice(): string | null {
        return GetSkipLocalDataSharingNotice(this.FormState);
    }

    public get ValidationErrors(): readonly string[] {
        return ValidateSettingsFormState(this.FormState).Errors;
    }

    public get HasPendingChanges(): boolean {
        if (!ValidateSettingsFormState(this.FormState).Valid) return true;
        const diff = ComputeSettingsDiff(this.existingRows, this.FormState);
        return diff.ToCreate.length > 0 || diff.ToUpdate.length > 0 || diff.ToDelete.length > 0;
    }

    public OnDataSharingLevelChange(level: SkipDataSharingLevel): void {
        if (this.IsDataSharingLocked) return;
        this.FormState = NormalizeSkipLocalDependencies({
            ...this.FormState,
            DataSharingLevel: level,
        });
        this.clearStatus();
    }

    public OnIncludeAgentNotesChange(checked: boolean): void {
        this.FormState = { ...this.FormState, IncludeAgentNotes: checked };
        this.clearStatus();
    }

    public OnAllowUploadedFileReadsChange(checked: boolean): void {
        this.FormState = { ...this.FormState, AllowUploadedFileReads: checked };
        this.clearStatus();
    }

    public OnEnableSkipLocalChange(checked: boolean): void {
        this.FormState = NormalizeSkipLocalDependencies({
            ...this.FormState,
            EnableSkipLocal: checked,
        });
        this.clearStatus();
    }

    public OnAllowRunAdHocQueryChange(checked: boolean): void {
        this.FormState = NormalizeSkipLocalDependencies({
            ...this.FormState,
            AllowRunAdHocQuery: checked,
        });
        this.clearStatus();
    }

    public OnAllowExecuteCodeChange(checked: boolean): void {
        this.FormState = NormalizeSkipLocalDependencies({
            ...this.FormState,
            AllowExecuteCode: checked,
        });
        this.clearStatus();
    }

    public OnMaxRowsChange(value: number | string): void {
        this.FormState = { ...this.FormState, SkipLocalMaxRows: Number(value) };
        this.clearStatus();
    }

    public OnColumnMaxLengthChange(value: number | string): void {
        this.FormState = { ...this.FormState, SkipLocalColumnMaxLength: Number(value) };
        this.clearStatus();
    }

    public ResetForm(): void {
        const parsed = ParseSettingsFormState(this.existingRows);
        this.FormState = { ...parsed.State };
        this.clearStatus();
    }

    public OpenPromptRecord(promptId: string): void {
        if (!promptId) return;
        this.navigationService.OpenEntityRecord('MJ: AI Prompts', CompositeKey.FromID(promptId));
    }

    public async SaveSettings(): Promise<void> {
        if (!this.Capabilities.CanSave || this.IsSaving) return;

        const validation = ValidateSettingsFormState(this.FormState);
        if (!validation.Valid) {
            this.SaveError = validation.Errors.join(' ');
            this.RefreshView();
            return;
        }

        const diff = ComputeSettingsDiff(this.existingRows, this.FormState);
        if (diff.ToCreate.length === 0 && diff.ToUpdate.length === 0 && diff.ToDelete.length === 0) return;

        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        const result = await ApplyEntityDiff(diff, this.settingWriters());
        this.IsSaving = false;

        await this.loadPage(true);
        this.SaveError = result.Success ? null : FormatEntityDiffFailure(result);
        this.SaveSuccess = result.Success ? 'Saved Skip settings.' : null;
        this.RefreshView();
    }

    /**
     * Loads stored settings and model summaries. `preserveEdits` (after a save) keeps the admin's unsaved form
     * values; the header Refresh passes false and resets the form to the stored values.
     */
    private async loadPage(preserveEdits: boolean): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.ModelsLoadError = null;
        this.NotifyLoadStarted();

        try {
            if (!this.canLoadPage(new Metadata())) {
                this.existingRows = [];
                this.SubAgentModels = [];
                return;
            }
            const [rows, modelsResult] = await Promise.all([this.fetchSettingRows(), new GetSkipLocalModelSummariesOperation().Execute({})]);
            if (rows === null) return;
            this.applySettingRows(rows, preserveEdits);
            this.applyModelSummaries(modelsResult);
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    /** Sets the role and permission flags; false when the user cannot view the settings. */
    private canLoadPage(md: Metadata): boolean {
        this.IsSkipAdministrator = HasSkipAdministratorRole(md.CurrentUser);
        if (!this.IsSkipAdministrator) return false;
        this.Capabilities = CheckSettingsPageCapabilities(
            md.EntityByName(SKIP_CLIENT_SETTING_ENTITY_NAME)?.GetUserPermisions(md.CurrentUser),
        );
        return this.Capabilities.CanView;
    }

    /** Loads the stored setting rows; `null` (with `LoadError` set) when the view fails. */
    private async fetchSettingRows(): Promise<SkipSettingRowRecord[] | null> {
        const settingsResult = await new RunView().RunView<Record<string, unknown>>({
            EntityName: SKIP_CLIENT_SETTING_ENTITY_NAME,
            Fields: ['ID', 'Key', 'Value'],
            ResultType: 'simple',
        });
        if (!settingsResult.Success) {
            this.LoadError = settingsResult.ErrorMessage || `Failed to load ${SKIP_CLIENT_SETTING_ENTITY_NAME}.`;
            return null;
        }
        return (settingsResult.Results ?? []).map((row): SkipSettingRowRecord => ({
            ID: String(row['ID'] ?? ''),
            Key: String(row['Key'] ?? ''),
            Value: row['Value'] != null ? String(row['Value']) : null,
        }));
    }

    private applySettingRows(rows: SkipSettingRowRecord[], preserveEdits: boolean): void {
        const previousRows = this.existingRows;
        const parsed = ParseSettingsFormState(rows);
        this.existingRows = rows;
        this.ParseWarnings = parsed.Warnings;
        this.FormState = preserveEdits
            ? ReconcileSettingsFormAfterReload(previousRows, this.FormState, rows)
            : { ...parsed.State };
    }

    private applyModelSummaries(modelsResult: Awaited<ReturnType<GetSkipLocalModelSummariesOperation['Execute']>>): void {
        if (modelsResult.Success && modelsResult.Output) {
            this.SubAgentModels = modelsResult.Output.SubAgents ?? [];
        } else {
            this.SubAgentModels = [];
            this.ModelsLoadError = modelsResult.ErrorMessage || 'Could not load Skip Local model summaries.';
        }
    }

    /** Entity writes for `Skip Client: Settings`, naming each row by its setting key in messages. */
    private settingWriters(): EntityDiffWriters<skipclientSettingEntity, SettingCreate, SettingUpdate> {
        const keyByRowID = new Map(this.existingRows.map((r) => [r.ID.toLowerCase(), r.Key]));
        const md = new Metadata();
        return {
            CreateEntity: () => md.GetEntityObject<skipclientSettingEntity>(SKIP_CLIENT_SETTING_ENTITY_NAME),
            SetCreateFields: (entity, item) => {
                entity.Key = item.Key;
                entity.Value = item.Value;
                entity.Description = item.Description;
            },
            GetUpdateID: (item) => item.ID,
            SetUpdateFields: (entity, item) => {
                // Write Key as well as Value so rows stored in another letter case are normalized (#80).
                entity.Key = item.Key;
                entity.Value = item.Value;
            },
            DescribeCreate: (item) => `"${item.Key}"`,
            DescribeUpdate: (item) => `"${item.Key}"`,
            DescribeDelete: (id) => `"${keyByRowID.get(id.toLowerCase()) ?? id}" (reset to default)`,
        };
    }

    private clearStatus(): void {
        this.SaveError = null;
        this.SaveSuccess = null;
    }
}
