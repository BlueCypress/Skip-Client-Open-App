import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    ManageSkipAPIKeysOperation,
    type ManageSkipAPIKeysOutput,
    type SkipAdminAPIKeyItem,
    type SkipAdminGrantableScopeItem,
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
    CanRevokeAPIKeyItem,
    FilterAllowedGrantableScopes,
} from './skip-api-keys.logic.js';

@RegisterClass(BaseResourceComponent, 'SkipAdminAPIKeysResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-api-keys-resource',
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
    templateUrl: './skip-admin-api-keys-resource.component.html',
    styleUrls: ['./skip-admin-api-keys-resource.component.css'],
})
export class SkipAdminAPIKeysResourceComponent extends BaseResourceComponent implements OnInit {
    public IsLoading = true;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;

    public Keys: readonly SkipAdminAPIKeyItem[] = [];
    public CallerAPIKeyID = '';
    public CallerScopePaths: readonly string[] = [];
    public AvailableScopes: readonly SkipAdminGrantableScopeItem[] = [];

    public NewKeyLabel = '';
    public NewKeyDescription = '';
    public SelectedScopes = new Set<string>();
    public NewlyCreatedRawKey: string | null = null;

    public IsSaving = false;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'API Keys';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-shield-halved';
    }

    public CanRevoke(key: SkipAdminAPIKeyItem): boolean {
        return CanRevokeAPIKeyItem(key);
    }

    public IsScopeSelected(scopePath: string): boolean {
        return this.SelectedScopes.has(scopePath);
    }

    public ToggleScope(scopePath: string, checked: boolean): void {
        const next = new Set(this.SelectedScopes);
        if (checked) next.add(scopePath);
        else next.delete(scopePath);
        this.SelectedScopes = next;
    }

    public DismissRawKey(): void {
        this.NewlyCreatedRawKey = null;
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

            const res = await new ManageSkipAPIKeysOperation().Execute({ Action: 'list' });
            if (!res.Success || !res.Output) {
                this.LoadError = res.ErrorMessage || 'Could not load organization API keys.';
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

    public async CreateKey(): Promise<void> {
        const label = this.NewKeyLabel.trim();
        if (!label || this.IsSaving) return;

        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.NewlyCreatedRawKey = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipAPIKeysOperation().Execute({
                Action: 'create',
                Label: label,
                Description: this.NewKeyDescription.trim() || undefined,
                ScopePaths: Array.from(this.SelectedScopes),
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || 'Failed to create API key.';
                return;
            }
            this.applyOutput(res.Output);
            this.NewlyCreatedRawKey = res.Output.NewlyCreatedRawKey ?? null;
            this.NewKeyLabel = '';
            this.NewKeyDescription = '';
            this.SaveSuccess = 'Created new API key. Copy the secret below now — it will not be shown again.';
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    public async RevokeKey(key: SkipAdminAPIKeyItem): Promise<void> {
        if (!this.CanRevoke(key) || this.IsSaving) return;
        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipAPIKeysOperation().Execute({
                Action: 'revoke',
                APIKeyID: key.APIKeyID,
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || 'Failed to revoke API key.';
                return;
            }
            this.applyOutput(res.Output);
            this.SaveSuccess = `Revoked API key "${key.Label}".`;
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    public async RotateCurrentKey(): Promise<void> {
        if (this.IsSaving) return;
        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.NewlyCreatedRawKey = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipAPIKeysOperation().Execute({ Action: 'rotateCurrentKey' });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || 'Failed to rotate this server\'s Skip API key.';
                return;
            }
            this.applyOutput(res.Output);
            this.SaveSuccess =
                'Rotated this MemberJunction server\'s Skip API key in MJ Credentials. The previous key expires automatically after a 5-minute overlap window.';
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }

    private applyOutput(output: ManageSkipAPIKeysOutput): void {
        this.Keys = output.Keys;
        this.CallerAPIKeyID = output.CallerAPIKeyID;
        this.CallerScopePaths = output.CallerScopePaths;
        this.AvailableScopes = FilterAllowedGrantableScopes(output.GrantableScopes, output.CallerScopePaths);
        if (this.SelectedScopes.size === 0) {
            this.SelectedScopes = new Set(this.AvailableScopes.map(s => s.ScopePath));
        }
    }
}
