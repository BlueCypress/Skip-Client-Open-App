import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    ManageSkipAIConfigurationOperation,
    type ManageSkipAIConfigurationOutput,
    type SkipAdminAIConfigOptionItem,
    type SkipAdminCredentialReadinessItem,
} from '@askskip/core-entities';
import { Metadata } from '@memberjunction/core';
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
import { DescribeError } from '../skip-admin.helpers.js';
import { BuildAIConfigViewState } from './skip-ai-config.logic.js';

@RegisterClass(BaseResourceComponent, 'SkipAdminAIConfigResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-ai-config-resource',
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
    templateUrl: './skip-admin-ai-config-resource.component.html',
    styleUrls: ['./skip-admin-ai-config-resource.component.css'],
})
export class SkipAdminAIConfigResourceComponent extends BaseResourceComponent implements OnInit {
    public IsLoading = true;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;

    public AvailableConfigurations: readonly SkipAdminAIConfigOptionItem[] = [];
    public ActiveConfigurationID: string | null = null;
    public SelectedConfigurationID: string | null = null;
    public UpdatedAt: string | null = null;
    public Readiness: SkipAdminCredentialReadinessItem | null = null;

    public IsSaving = false;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'AI Configuration';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-sliders';
    }

    public get HasPendingChange(): boolean {
        return Boolean(
            this.SelectedConfigurationID &&
                this.SelectedConfigurationID !== this.ActiveConfigurationID,
        );
    }

    public OnSelectConfiguration(configId: string): void {
        this.SelectedConfigurationID = configId;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();
    }

    public ResetSelection(): void {
        this.SelectedConfigurationID = this.ActiveConfigurationID;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();
    }

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            this.IsSkipAdministrator = HasSkipAdministratorRole(md.CurrentUser);
            if (!this.IsSkipAdministrator) return;

            const res = await new ManageSkipAIConfigurationOperation().Execute({ Action: 'get' });
            if (!res.Success || !res.Output) {
                this.LoadError = res.ErrorMessage || 'Could not load organization AI configuration.';
                return;
            }
            this.applyOutput(res.Output);
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public async SaveConfiguration(): Promise<void> {
        if (!this.IsSkipAdministrator || !this.SelectedConfigurationID || !this.HasPendingChange || this.IsSaving) {
            return;
        }
        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipAIConfigurationOperation().Execute({
                Action: 'update',
                ConfigurationID: this.SelectedConfigurationID,
                ExpectedUpdatedAt: this.UpdatedAt,
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || 'Failed to update AI configuration.';
                return;
            }
            this.applyOutput(res.Output);
            this.SaveSuccess = 'Updated organization AI configuration.';
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    private applyOutput(output: ManageSkipAIConfigurationOutput): void {
        const view = BuildAIConfigViewState(output, null);
        this.AvailableConfigurations = view.Options;
        this.ActiveConfigurationID = view.StoredConfigurationID;
        this.SelectedConfigurationID = view.SelectedConfigurationID;
        this.UpdatedAt = view.UpdatedAt;
        this.Readiness = output.Readiness;
    }
}
