import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    ManageSkipMembersOperation,
    type SkipAdminLocalCandidateUserItem,
    type SkipAdminMemberItem,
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
    CanToggleMemberAdminRole,
    DescribeMemberSource,
    FilterAddableLocalAdmins,
} from './skip-members.logic.js';

@RegisterClass(BaseResourceComponent, 'SkipAdminMembersResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-members-resource',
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
    templateUrl: './skip-admin-members-resource.component.html',
    styleUrls: ['./skip-admin-members-resource.component.css'],
})
export class SkipAdminMembersResourceComponent extends BaseResourceComponent implements OnInit {
    public IsLoading = true;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;

    public Members: readonly SkipAdminMemberItem[] = [];
    public AddableLocalUsers: readonly SkipAdminLocalCandidateUserItem[] = [];
    public SelectedUserIDToPromote = '';

    public IsSaving = false;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Members';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-users';
    }

    public DescribeSource(member: SkipAdminMemberItem): string {
        return DescribeMemberSource(member);
    }

    public CanToggleAdmin(member: SkipAdminMemberItem): boolean {
        return CanToggleMemberAdminRole(member);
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

            const res = await new ManageSkipMembersOperation().Execute({ Action: 'list' });
            if (!res.Success || !res.Output) {
                this.LoadError = res.ErrorMessage || 'Could not load organization members.';
                return;
            }
            this.Members = res.Output.Members;
            this.AddableLocalUsers = FilterAddableLocalAdmins(res.Output.LocalUsers);
            this.SelectedUserIDToPromote = this.AddableLocalUsers[0]?.UserID ?? '';
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public async PromoteSelectedLocalUser(): Promise<void> {
        if (!this.SelectedUserIDToPromote || this.IsSaving) return;
        await this.setAdministrator(this.SelectedUserIDToPromote, true);
    }

    public async ToggleMemberAdmin(member: SkipAdminMemberItem): Promise<void> {
        if (!member.LocalMJUserID || !this.CanToggleAdmin(member) || this.IsSaving) return;
        await this.setAdministrator(member.LocalMJUserID, !member.LocalIsSkipAdministrator);
    }

    private async setAdministrator(userId: string, grantAdmin: boolean): Promise<void> {
        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.RefreshView();

        try {
            const res = await new ManageSkipMembersOperation().Execute({
                Action: 'setAdministrator',
                UserID: userId,
                IsSkipAdministrator: grantAdmin,
            });
            if (!res.Success || !res.Output) {
                this.SaveError = res.ErrorMessage || 'Failed to update Skip Administrator assignment.';
                return;
            }
            this.Members = res.Output.Members;
            this.AddableLocalUsers = FilterAddableLocalAdmins(res.Output.LocalUsers);
            this.SelectedUserIDToPromote = this.AddableLocalUsers[0]?.UserID ?? '';
            this.SaveSuccess = grantAdmin
                ? 'Assigned Skip Administrator role and synced organization membership.'
                : 'Removed Skip Administrator role and updated organization membership.';
        } catch (err: unknown) {
            this.SaveError = DescribeError(err);
        } finally {
            this.IsSaving = false;
            this.RefreshView();
        }
    }
}
