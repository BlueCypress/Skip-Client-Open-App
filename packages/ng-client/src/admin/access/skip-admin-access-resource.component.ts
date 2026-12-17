import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Metadata, RunView } from '@memberjunction/core';
import { MJAIAgentPermissionEntity, ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ButtonsModule } from '@progress/kendo-angular-buttons';
import { HasSkipAdministratorRole } from '../skip-admin.helpers.js';
import {
    AI_AGENT_PERMISSIONS_ENTITY_NAME,
    AI_AGENTS_ENTITY_NAME,
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    OPEN_TO_RESTRICTED_WARNING,
    RESTRICTED_TO_OPEN_WARNING,
    ROLES_ENTITY_NAME,
    type AccessPageCapabilities,
    type AgentRoleAccessRow,
    type AIAgentPermissionRecord,
    type MJRoleSummary,
    type RoleAccessDiff,
    type SkipManagedAgent,
} from './skip-access.logic.js';

/**
 * Skip Admin — Access page (`SkipAdminAccessResource`, #66 / #80).
 *
 * Thin Angular resource component over `skip-access.logic.ts`. Reads and writes
 * `MJ: AI Agent Permissions` exclusively through MJ `RunView` and `MJAIAgentPermissionEntity`
 * objects so MJAPI enforces entity permissions on every request.
 *
 * Requires explicit confirmation before both high-impact transitions:
 * - Restricted -> Open (`ConfirmOpenAgentID`): removing the last restriction opens Skip to everyone.
 * - Open -> Restricted (`ConfirmRestrictAgentID`): adding the first role restriction locks out
 *   every unselected role (explicitly named in the confirmation dialog).
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminAccessResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-access-resource',
    imports: [CommonModule, FormsModule, ButtonsModule],
    templateUrl: './skip-admin-access-resource.component.html',
    styleUrls: ['./skip-admin-access-resource.component.css'],
})
export class SkipAdminAccessResourceComponent extends BaseResourceComponent implements OnInit {
    public readonly OpenToRestrictedWarning = OPEN_TO_RESTRICTED_WARNING;
    public readonly RestrictedToOpenWarning = RESTRICTED_TO_OPEN_WARNING;

    public IsLoading = true;
    public IsSkipAdministrator = false;
    public Capabilities: AccessPageCapabilities = {
        CanLoad: false,
        CanEdit: false,
        MissingReadEntities: [],
        MissingEditPermissions: [],
        DisabledReason: null,
    };
    public LoadError: string | null = null;
    public AgentRows: AgentRoleAccessRow[] = [];

    public SavingAgentID: string | null = null;
    public ConfirmOpenAgentID: string | null = null;
    public ConfirmRestrictAgentID: string | null = null;
    public SaveErrorByAgent = new Map<string, string>();
    public SaveSuccessByAgent = new Map<string, string>();

    /** Desired allowed role IDs (lowercased) per agent ID (lowercased). */
    private selectedRolesByAgent = new Map<string, Set<string>>();

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Access';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-user-shield';
    }

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.ConfirmOpenAgentID = null;
        this.ConfirmRestrictAgentID = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            const currentUser = md.CurrentUser;

            this.IsSkipAdministrator = HasSkipAdministratorRole(currentUser);
            if (!this.IsSkipAdministrator) {
                this.AgentRows = [];
                return;
            }

            const agentPermRights = md.EntityByName(AI_AGENT_PERMISSIONS_ENTITY_NAME)?.GetUserPermisions(currentUser);
            const agentsReadRight = md.EntityByName(AI_AGENTS_ENTITY_NAME)?.GetUserPermisions(currentUser);
            const rolesReadRight = md.EntityByName(ROLES_ENTITY_NAME)?.GetUserPermisions(currentUser);

            this.Capabilities = CheckAgentPermissionCapabilities(agentPermRights, agentsReadRight, rolesReadRight);
            if (!this.Capabilities.CanLoad) {
                this.AgentRows = [];
                return;
            }

            const rv = new RunView();
            const [agentsResult, rolesResult, permsResult] = await rv.RunViews([
                {
                    EntityName: AI_AGENTS_ENTITY_NAME,
                    Fields: ['ID', 'Name', 'Description', 'DriverClass', 'OwnerUserID', 'ParentID'],
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                },
                {
                    EntityName: ROLES_ENTITY_NAME,
                    Fields: ['ID', 'Name'],
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                },
                {
                    EntityName: AI_AGENT_PERMISSIONS_ENTITY_NAME,
                    // Load all four flags so revoking CanRun never deletes a row holding CanView/CanEdit/CanDelete (#66).
                    Fields: ['ID', 'AgentID', 'RoleID', 'UserID', 'CanView', 'CanRun', 'CanEdit', 'CanDelete'],
                    ResultType: 'simple',
                },
            ]);

            if (!agentsResult.Success) {
                this.LoadError = agentsResult.ErrorMessage || `Failed to load ${AI_AGENTS_ENTITY_NAME}.`;
                return;
            }
            if (!rolesResult.Success) {
                this.LoadError = rolesResult.ErrorMessage || `Failed to load ${ROLES_ENTITY_NAME}.`;
                return;
            }
            if (!permsResult.Success) {
                this.LoadError = permsResult.ErrorMessage || `Failed to load ${AI_AGENT_PERMISSIONS_ENTITY_NAME}.`;
                return;
            }

            const agents = (agentsResult.Results ?? []) as SkipManagedAgent[];
            const roles = (rolesResult.Results ?? []) as MJRoleSummary[];
            const permissions = this.mapPermissionRows((permsResult.Results ?? []) as Array<Record<string, unknown>>);

            this.AgentRows = BuildRoleAccessMatrix(agents, roles, permissions);
            this.resetSelectionsFromRows();
        } catch (err: unknown) {
            this.LoadError = err instanceof Error ? err.message : String(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public IsRoleSelected(agentId: string, roleId: string): boolean {
        const set = this.selectedRolesByAgent.get(agentId.toLowerCase());
        return set ? set.has(roleId.toLowerCase()) : false;
    }

    public OnRoleToggle(agentId: string, roleId: string, checked: boolean): void {
        if (!this.Capabilities.CanEdit || this.SavingAgentID === agentId) return;

        const key = agentId.toLowerCase();
        const set = new Set(this.selectedRolesByAgent.get(key) ?? []);
        const roleKey = roleId.toLowerCase();
        if (checked) {
            set.add(roleKey);
        } else {
            set.delete(roleKey);
        }
        this.selectedRolesByAgent.set(key, set);

        if (this.ConfirmOpenAgentID === agentId) {
            this.ConfirmOpenAgentID = null;
        }
        if (this.ConfirmRestrictAgentID === agentId) {
            this.ConfirmRestrictAgentID = null;
        }
        this.SaveErrorByAgent.delete(agentId);
        this.SaveSuccessByAgent.delete(agentId);
    }

    public GetPendingDiff(agentRow: AgentRoleAccessRow): RoleAccessDiff {
        const desired = Array.from(this.selectedRolesByAgent.get(agentRow.AgentID.toLowerCase()) ?? []);
        return ComputeRoleAccessDiff(agentRow, desired);
    }

    public HasPendingChanges(agentRow: AgentRoleAccessRow): boolean {
        const diff = this.GetPendingDiff(agentRow);
        return diff.ToCreate.length > 0 || diff.ToUpdate.length > 0 || diff.ToDelete.length > 0;
    }

    public ResetAgent(agentRow: AgentRoleAccessRow): void {
        const set = new Set<string>();
        for (const grant of agentRow.RoleGrants) {
            if (grant.EffectiveCanRun) {
                set.add(grant.RoleID.toLowerCase());
            }
        }
        this.selectedRolesByAgent.set(agentRow.AgentID.toLowerCase(), set);
        if (this.ConfirmOpenAgentID === agentRow.AgentID) {
            this.ConfirmOpenAgentID = null;
        }
        if (this.ConfirmRestrictAgentID === agentRow.AgentID) {
            this.ConfirmRestrictAgentID = null;
        }
        this.SaveErrorByAgent.delete(agentRow.AgentID);
        this.SaveSuccessByAgent.delete(agentRow.AgentID);
    }

    public RequestSave(agentRow: AgentRoleAccessRow): void {
        if (!this.Capabilities.CanEdit || this.SavingAgentID !== null) return;
        const diff = this.GetPendingDiff(agentRow);
        if (diff.ToCreate.length === 0 && diff.ToUpdate.length === 0 && diff.ToDelete.length === 0) return;

        if (diff.TransitionsFromRestrictedToOpen && this.ConfirmOpenAgentID !== agentRow.AgentID) {
            this.ConfirmOpenAgentID = agentRow.AgentID;
            this.ConfirmRestrictAgentID = null;
            return;
        }

        if (diff.TransitionsFromOpenToRestricted && this.ConfirmRestrictAgentID !== agentRow.AgentID) {
            this.ConfirmRestrictAgentID = agentRow.AgentID;
            this.ConfirmOpenAgentID = null;
            return;
        }

        void this.saveAgentDiff(agentRow, diff);
    }

    public CancelOpenConfirmation(): void {
        this.ConfirmOpenAgentID = null;
    }

    public ConfirmAndSaveOpen(agentRow: AgentRoleAccessRow): void {
        if (!this.Capabilities.CanEdit || this.SavingAgentID !== null) return;
        const diff = this.GetPendingDiff(agentRow);
        void this.saveAgentDiff(agentRow, diff);
    }

    public CancelRestrictConfirmation(): void {
        this.ConfirmRestrictAgentID = null;
    }

    public ConfirmAndSaveRestricted(agentRow: AgentRoleAccessRow): void {
        if (!this.Capabilities.CanEdit || this.SavingAgentID !== null) return;
        const diff = this.GetPendingDiff(agentRow);
        void this.saveAgentDiff(agentRow, diff);
    }

    private mapPermissionRows(rows: readonly Record<string, unknown>[]): AIAgentPermissionRecord[] {
        return rows.map(
            (row): AIAgentPermissionRecord => ({
                ID: String(row['ID'] ?? ''),
                AgentID: String(row['AgentID'] ?? ''),
                RoleID: row['RoleID'] != null ? String(row['RoleID']) : null,
                UserID: row['UserID'] != null ? String(row['UserID']) : null,
                CanView: Boolean(row['CanView']),
                CanRun: Boolean(row['CanRun']),
                CanEdit: Boolean(row['CanEdit']),
                CanDelete: Boolean(row['CanDelete']),
            }),
        );
    }

    private resetSelectionsFromRows(): void {
        this.selectedRolesByAgent.clear();
        for (const row of this.AgentRows) {
            const set = new Set<string>();
            for (const grant of row.RoleGrants) {
                if (grant.EffectiveCanRun) {
                    set.add(grant.RoleID.toLowerCase());
                }
            }
            this.selectedRolesByAgent.set(row.AgentID.toLowerCase(), set);
        }
    }

    private async saveAgentDiff(agentRow: AgentRoleAccessRow, diff: RoleAccessDiff): Promise<void> {
        this.SavingAgentID = agentRow.AgentID;
        this.ConfirmOpenAgentID = null;
        this.ConfirmRestrictAgentID = null;
        this.SaveErrorByAgent.delete(agentRow.AgentID);
        this.SaveSuccessByAgent.delete(agentRow.AgentID);
        this.RefreshView();

        let failedMessage: string | null = null;
        try {
            const md = new Metadata();
            failedMessage =
                (await this.createAgentPermissions(md, diff.ToCreate)) ??
                (await this.updateAgentPermissions(md, diff.ToUpdate)) ??
                (await this.deleteAgentPermissions(md, diff.ToDelete));
        } catch (err: unknown) {
            failedMessage = err instanceof Error ? err.message : String(err);
        } finally {
            this.SavingAgentID = null;
        }

        await this.LoadData();

        if (failedMessage) {
            this.SaveErrorByAgent.set(agentRow.AgentID, failedMessage);
        } else {
            this.SaveSuccessByAgent.set(agentRow.AgentID, `Saved role access changes for ${agentRow.AgentName}.`);
        }
        this.RefreshView();
    }

    private async createAgentPermissions(
        md: Metadata,
        toCreate: RoleAccessDiff['ToCreate'],
    ): Promise<string | null> {
        for (const create of toCreate) {
            const entity = await md.GetEntityObject<MJAIAgentPermissionEntity>(AI_AGENT_PERMISSIONS_ENTITY_NAME);
            entity.NewRecord();
            entity.AgentID = create.AgentID;
            entity.RoleID = create.RoleID;
            entity.CanView = false;
            entity.CanRun = true;
            entity.CanEdit = false;
            entity.CanDelete = false;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to create agent permission row.';
            }
        }
        return null;
    }

    private async updateAgentPermissions(
        md: Metadata,
        toUpdate: RoleAccessDiff['ToUpdate'],
    ): Promise<string | null> {
        for (const update of toUpdate) {
            const entity = await md.GetEntityObject<MJAIAgentPermissionEntity>(AI_AGENT_PERMISSIONS_ENTITY_NAME);
            if (!(await entity.Load(update.PermissionID))) {
                return `Failed to load permission row ${update.PermissionID} for update.`;
            }
            entity.CanRun = update.CanRun;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to update agent permission row.';
            }
        }
        return null;
    }

    private async deleteAgentPermissions(md: Metadata, toDelete: readonly string[]): Promise<string | null> {
        for (const deleteId of toDelete) {
            const entity = await md.GetEntityObject<MJAIAgentPermissionEntity>(AI_AGENT_PERMISSIONS_ENTITY_NAME);
            if (!(await entity.Load(deleteId))) {
                return `Failed to load permission row ${deleteId} for deletion.`;
            }
            if (!(await entity.Delete())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to delete agent permission row.';
            }
        }
        return null;
    }
}
