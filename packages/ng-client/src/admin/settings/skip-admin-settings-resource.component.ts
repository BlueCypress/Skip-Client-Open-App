import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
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
import { ButtonsModule } from '@progress/kendo-angular-buttons';
import { HasSkipAdministratorRole } from '../skip-admin.helpers.js';
import {
    CheckSettingsPageCapabilities,
    ComputeSettingsDiff,
    DATA_SHARING_LEVEL_OPTIONS,
    GetSkipLocalDataSharingNotice,
    NormalizeSkipLocalDependencies,
    ParseSettingsFormState,
    ValidateSettingsFormState,
    type SettingsPageCapabilities,
    type SettingsSaveDiff,
    type SkipAdminSettingsFormState,
    type SkipSettingRowRecord,
} from './skip-settings.logic.js';

/**
 * Skip Admin — Settings page (`SkipAdminSettingsResource`, #69 / #67 / #80).
 *
 * Thin Angular resource component over `skip-settings.logic.ts` and `@askskip/settings`.
 * - Reads and writes `Skip Client: Settings` exclusively via MJ `RunView` and `skipclientSettingEntity`
 *   (rewriting `Key` as well as `Value` on updates so case-mismatched keys are normalized on save).
 * - Fetches Skip Local sub-agent model summaries read-only via `SkipAdmin.GetSkipLocalModelSummaries`
 *   with direct links to edit the underlying `MJ: AI Prompts` records in MJ Explorer.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminSettingsResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-settings-resource',
    imports: [CommonModule, FormsModule, ButtonsModule],
    templateUrl: './skip-admin-settings-resource.component.html',
    styleUrls: ['./skip-admin-settings-resource.component.css'],
})
export class SkipAdminSettingsResourceComponent extends BaseResourceComponent implements OnInit {
    public readonly DataSharingOptions = DATA_SHARING_LEVEL_OPTIONS;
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

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.ModelsLoadError = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            const currentUser = md.CurrentUser;

            this.IsSkipAdministrator = HasSkipAdministratorRole(currentUser);
            if (!this.IsSkipAdministrator) {
                this.existingRows = [];
                this.SubAgentModels = [];
                return;
            }

            const settingPerms = md.EntityByName(SKIP_CLIENT_SETTING_ENTITY_NAME)?.GetUserPermisions(currentUser);
            this.Capabilities = CheckSettingsPageCapabilities(settingPerms);
            if (!this.Capabilities.CanView) {
                this.existingRows = [];
                this.SubAgentModels = [];
                return;
            }

            const rv = new RunView();
            const [settingsResult, modelsResult] = await Promise.all([
                rv.RunView<Record<string, unknown>>({
                    EntityName: SKIP_CLIENT_SETTING_ENTITY_NAME,
                    Fields: ['ID', 'Key', 'Value'],
                    ResultType: 'simple',
                }),
                new GetSkipLocalModelSummariesOperation().Execute({}),
            ]);

            if (!settingsResult.Success) {
                this.LoadError = settingsResult.ErrorMessage || `Failed to load ${SKIP_CLIENT_SETTING_ENTITY_NAME}.`;
                return;
            }

            this.existingRows = (settingsResult.Results ?? []).map((row): SkipSettingRowRecord => ({
                ID: String(row['ID'] ?? ''),
                Key: String(row['Key'] ?? ''),
                Value: row['Value'] != null ? String(row['Value']) : null,
            }));

            const parsed = ParseSettingsFormState(this.existingRows);
            this.FormState = { ...parsed.State };
            this.ParseWarnings = parsed.Warnings;

            if (modelsResult.Success && modelsResult.Output) {
                this.SubAgentModels = modelsResult.Output.SubAgents ?? [];
            } else {
                this.SubAgentModels = [];
                this.ModelsLoadError =
                    modelsResult.ErrorMessage || 'Could not load Skip Local model summaries.';
            }
        } catch (err: unknown) {
            this.LoadError = err instanceof Error ? err.message : String(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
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

        let failedMessage: string | null = null;
        try {
            failedMessage = await this.applySettingsDiff(diff);
        } catch (err: unknown) {
            failedMessage = err instanceof Error ? err.message : String(err);
        } finally {
            this.IsSaving = false;
        }

        await this.LoadData();

        if (failedMessage) {
            this.SaveError = failedMessage;
        } else {
            this.SaveSuccess = 'Saved Skip settings.';
        }
        this.RefreshView();
    }

    private async applySettingsDiff(diff: SettingsSaveDiff): Promise<string | null> {
        const md = new Metadata();
        for (const create of diff.ToCreate) {
            const entity = await md.GetEntityObject<skipclientSettingEntity>(SKIP_CLIENT_SETTING_ENTITY_NAME);
            entity.NewRecord();
            entity.Key = create.Key;
            entity.Value = create.Value;
            entity.Description = create.Description;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || `Failed to create setting "${create.Key}".`;
            }
        }
        for (const update of diff.ToUpdate) {
            const entity = await md.GetEntityObject<skipclientSettingEntity>(SKIP_CLIENT_SETTING_ENTITY_NAME);
            if (!(await entity.Load(update.ID))) {
                return `Failed to load setting row ${update.ID} for update.`;
            }
            // Write Key as well as Value so rows stored in another letter case are normalized (#80).
            entity.Key = update.Key;
            entity.Value = update.Value;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || `Failed to update setting "${update.Key}".`;
            }
        }
        for (const deleteId of diff.ToDelete) {
            const entity = await md.GetEntityObject<skipclientSettingEntity>(SKIP_CLIENT_SETTING_ENTITY_NAME);
            if (!(await entity.Load(deleteId))) {
                return `Failed to load setting row ${deleteId} for deletion.`;
            }
            if (!(await entity.Delete())) {
                return entity.LatestResult?.CompleteMessage || `Failed to reset setting row ${deleteId}.`;
            }
        }
        return null;
    }

    private clearStatus(): void {
        this.SaveError = null;
        this.SaveSuccess = null;
    }
}
