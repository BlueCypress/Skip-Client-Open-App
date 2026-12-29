import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    ManageSkipCredentialsOperation,
    type SkipAdminVendorCredentialItem,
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
import {
    ValidateVendorCredentialDraft,
    type VendorCredentialDraft,
} from './skip-credentials.logic.js';

@RegisterClass(BaseResourceComponent, 'SkipAdminCredentialsResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-credentials-resource',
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
    templateUrl: './skip-admin-credentials-resource.component.html',
    styleUrls: ['./skip-admin-credentials-resource.component.css'],
})
export class SkipAdminCredentialsResourceComponent extends BaseResourceComponent implements OnInit {
    public IsLoading = true;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;

    public Vendors: readonly SkipAdminVendorCredentialItem[] = [];
    public EditingVendorName: string | null = null;
    public DraftValues: Record<string, string> = {};
    public DraftDescription = '';

    public IsSaving = false;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Credentials';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-key';
    }

    public BeginEdit(vendor: SkipAdminVendorCredentialItem): void {
        this.EditingVendorName = vendor.VendorName;
        this.DraftValues = {};
        for (const f of vendor.Fields) {
            this.DraftValues[f.Name] = '';
        }
        this.DraftDescription = vendor.Description ?? '';
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();
    }

    public CancelEdit(): void {
        this.EditingVendorName = null;
        this.DraftValues = {};
        this.DraftDescription = '';
        this.SaveError = null;
        this.RefreshView();
    }

    public OnFieldChange(fieldName: string, value: string): void {
        this.DraftValues = { ...this.DraftValues, [fieldName]: value };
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

            const res = await new ManageSkipCredentialsOperation().Execute({ Action: 'list' });
            if (!res.Success || !res.Output) {
                this.LoadError = res.ErrorMessage || 'Could not load vendor credentials.';
                return;
            }
            this.Vendors = res.Output.Vendors;
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public async SaveVendor(vendor: SkipAdminVendorCredentialItem): Promise<void> {
        if (this.IsSaving) return;
        const draft: VendorCredentialDraft = {
            VendorName: vendor.VendorName,
            Values: this.DraftValues,
            Description: this.DraftDescription,
        };
        const validationError = ValidateVendorCredentialDraft(vendor, draft);
        if (validationError) {
            this.SaveError = validationError;
            this.RefreshView();
            return;
        }

        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipCredentialsOperation().Execute({
                Action: 'upsert',
                VendorName: vendor.VendorName,
                Values: this.DraftValues,
                Description: this.DraftDescription.trim() || null,
                ExpectedUpdatedAt: vendor.UpdatedAt,
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || `Failed to save ${vendor.VendorName} credential.`;
                return;
            }
            this.Vendors = res.Output.Vendors;
            this.EditingVendorName = null;
            this.DraftValues = {};
            this.SaveSuccess = `Saved encrypted ${vendor.VendorName} credential in Skip Brain.`;
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    public async DeleteVendor(vendor: SkipAdminVendorCredentialItem): Promise<void> {
        if (this.IsSaving || !vendor.IsConfigured) return;
        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipCredentialsOperation().Execute({
                Action: 'delete',
                VendorName: vendor.VendorName,
                ExpectedUpdatedAt: vendor.UpdatedAt,
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || `Failed to remove ${vendor.VendorName} credential.`;
                return;
            }
            this.Vendors = res.Output.Vendors;
            if (this.EditingVendorName === vendor.VendorName) {
                this.EditingVendorName = null;
                this.DraftValues = {};
            }
            this.SaveSuccess = `Removed ${vendor.VendorName} credential.`;
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }
}
