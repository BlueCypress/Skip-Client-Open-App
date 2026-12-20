import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HasSkipAdministratorRole } from '@askskip/core-entities';
import { Metadata, RunView, type RunViewParams } from '@memberjunction/core';
import { MJAIAgentPermissionEntity, ResourceData } from '@memberjunction/core-entities';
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
    type EntityDiffResult,
    type EntityDiffWriters,
} from '../skip-admin.helpers.js';
import {
    AI_AGENT_PERMISSIONS_ENTITY_NAME,
    AI_AGENTS_ENTITY_NAME,
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    DescribeAgentAccess,
    GetEffectiveRunRoleIDs,
    IsAgentOpenToEveryone,
    OPEN_TO_RESTRICTED_WARNING,
    ReconcileRoleSelectionsAfterReload,
    RESTRICTED_TO_OPEN_WARNING,
    ROLES_ENTITY_NAME,
    type AccessPageCapabilities,
    type AgentRoleAccessRow,
    type AIAgentPermissionRecord,
    type MJRoleSummary,
    type RoleAccessDiff,
    type SkipManagedAgent,
} from './skip-access.logic.js';

type RoleCreate = RoleAccessDiff['ToCreate'][number];
type RoleUpdate = RoleAccessDiff['ToUpdate'][number];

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

    /** Header Refresh: reloads every agent and discards all unsaved selections. */
    public async LoadData(): Promise<void> {
        await this.loadMatrix(() => this.resetSelectionsFromRows());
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

    /**
     * True while an open agent (no permission rows, so everyone can run it) has no roles selected.
     * The template then shows each role as "everyone" rather than as unchecked, without changing what Save writes.
     */
    public ShowsOpenToEveryone(agentRow: AgentRoleAccessRow): boolean {
        const selection = this.selectedRolesByAgent.get(agentRow.AgentID.toLowerCase());
        return IsAgentOpenToEveryone(agentRow) && (selection?.size ?? 0) === 0;
    }

    public ResetAgent(agentRow: AgentRoleAccessRow): void {
        this.selectedRolesByAgent.set(agentRow.AgentID.toLowerCase(), GetEffectiveRunRoleIDs(agentRow));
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

    private async loadMatrix(applySelections: (previousRows: readonly AgentRoleAccessRow[]) => void): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.ConfirmOpenAgentID = null;
        this.ConfirmRestrictAgentID = null;
        this.NotifyLoadStarted();

        try {
            const previousRows = this.AgentRows;
            const rows = this.canLoadPage(new Metadata()) ? await this.fetchAgentRows() : [];
            if (rows === null) return;
            this.AgentRows = rows;
            applySelections(previousRows);
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    /** Sets the role and permission flags; false when the user cannot see the matrix at all. */
    private canLoadPage(md: Metadata): boolean {
        const currentUser = md.CurrentUser;
        this.IsSkipAdministrator = HasSkipAdministratorRole(currentUser);
        if (!this.IsSkipAdministrator) return false;

        this.Capabilities = CheckAgentPermissionCapabilities(
            md.EntityByName(AI_AGENT_PERMISSIONS_ENTITY_NAME)?.GetUserPermisions(currentUser),
            md.EntityByName(AI_AGENTS_ENTITY_NAME)?.GetUserPermisions(currentUser),
            md.EntityByName(ROLES_ENTITY_NAME)?.GetUserPermisions(currentUser),
        );
        return this.Capabilities.CanLoad;
    }

    /** Loads agents, roles and permission rows; `null` (with `LoadError` set) when a view fails. */
    private async fetchAgentRows(): Promise<AgentRoleAccessRow[] | null> {
        const [agentsResult, rolesResult, permsResult] = await new RunView().RunViews(this.buildMatrixViews());
        const failed = [
            { Result: agentsResult, EntityName: AI_AGENTS_ENTITY_NAME },
            { Result: rolesResult, EntityName: ROLES_ENTITY_NAME },
            { Result: permsResult, EntityName: AI_AGENT_PERMISSIONS_ENTITY_NAME },
        ].find((v) => !v.Result.Success);
        if (failed) {
            this.LoadError = failed.Result.ErrorMessage || `Failed to load ${failed.EntityName}.`;
            return null;
        }

        const agents = (agentsResult.Results ?? []) as SkipManagedAgent[];
        const roles = (rolesResult.Results ?? []) as MJRoleSummary[];
        const permissions = this.mapPermissionRows((permsResult.Results ?? []) as Array<Record<string, unknown>>);
        return BuildRoleAccessMatrix(agents, roles, permissions);
    }

    private buildMatrixViews(): RunViewParams[] {
        return [
            {
                EntityName: AI_AGENTS_ENTITY_NAME,
                Fields: ['ID', 'Name', 'Description', 'DriverClass', 'OwnerUserID', 'ParentID'],
                OrderBy: 'Name ASC',
                ResultType: 'simple',
            },
            { EntityName: ROLES_ENTITY_NAME, Fields: ['ID', 'Name'], OrderBy: 'Name ASC', ResultType: 'simple' },
            {
                EntityName: AI_AGENT_PERMISSIONS_ENTITY_NAME,
                // Load all four flags so revoking CanRun never deletes a row holding CanView/CanEdit/CanDelete (#66).
                Fields: ['ID', 'AgentID', 'RoleID', 'UserID', 'CanView', 'CanRun', 'CanEdit', 'CanDelete'],
                ResultType: 'simple',
            },
        ];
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
            this.selectedRolesByAgent.set(row.AgentID.toLowerCase(), GetEffectiveRunRoleIDs(row));
        }
    }

    /**
     * Saves one agent's diff. Rows are written one at a time, creates before deletes, so a failure part-way
     * never leaves fewer roles able to run the agent than the admin chose (see `ApplyEntityDiff`).
     * Afterwards only the saved agent resets to the server state (on success); every other agent keeps its
     * unsaved selection, and after a failure the saved agent keeps its selection too so the admin can retry.
     */
    private async saveAgentDiff(agentRow: AgentRoleAccessRow, diff: RoleAccessDiff): Promise<void> {
        this.SavingAgentID = agentRow.AgentID;
        this.ConfirmOpenAgentID = null;
        this.ConfirmRestrictAgentID = null;
        this.SaveErrorByAgent.delete(agentRow.AgentID);
        this.SaveSuccessByAgent.delete(agentRow.AgentID);
        this.RefreshView();

        const result = await ApplyEntityDiff(diff, this.permissionWriters(agentRow));
        this.SavingAgentID = null;

        const previousSelections = new Map(this.selectedRolesByAgent);
        await this.loadMatrix((previousRows) => {
            this.selectedRolesByAgent = ReconcileRoleSelectionsAfterReload(
                previousRows,
                previousSelections,
                this.AgentRows,
                result.Success ? agentRow.AgentID : null,
            );
        });
        this.reportSaveResult(agentRow, result);
    }

    private reportSaveResult(agentRow: AgentRoleAccessRow, result: EntityDiffResult): void {
        if (result.Success) {
            this.SaveSuccessByAgent.set(agentRow.AgentID, `Saved role access changes for ${agentRow.AgentName}.`);
        } else {
            const freshRow = this.AgentRows.find((r) => r.AgentID.toLowerCase() === agentRow.AgentID.toLowerCase());
            const access = freshRow ? ` ${DescribeAgentAccess(freshRow)}` : '';
            this.SaveErrorByAgent.set(agentRow.AgentID, `${FormatEntityDiffFailure(result)}${access}`);
        }
        this.RefreshView();
    }

    /** Entity writes for `MJ: AI Agent Permissions`, naming each row by its role in save messages. */
    private permissionWriters(agentRow: AgentRoleAccessRow): EntityDiffWriters<MJAIAgentPermissionEntity, RoleCreate, RoleUpdate> {
        const roleNameByRoleID = new Map(agentRow.RoleGrants.map((g) => [g.RoleID.toLowerCase(), g.RoleName]));
        const roleNameByRowID = new Map(
            agentRow.RoleGrants.flatMap((g) => g.Rows.map((r): [string, string] => [r.ID.toLowerCase(), g.RoleName])),
        );
        const md = new Metadata();
        return {
            CreateEntity: () => md.GetEntityObject<MJAIAgentPermissionEntity>(AI_AGENT_PERMISSIONS_ENTITY_NAME),
            SetCreateFields: (entity, item) => {
                entity.AgentID = item.AgentID;
                entity.RoleID = item.RoleID;
                entity.CanView = false;
                entity.CanRun = true;
                entity.CanEdit = false;
                entity.CanDelete = false;
            },
            GetUpdateID: (item) => item.PermissionID,
            SetUpdateFields: (entity, item) => {
                entity.CanRun = item.CanRun;
            },
            DescribeCreate: (item) => roleNameByRoleID.get(item.RoleID.toLowerCase()) ?? item.RoleID,
            DescribeUpdate: (item) => roleNameByRowID.get(item.PermissionID.toLowerCase()) ?? `permission ${item.PermissionID}`,
            DescribeDelete: (id) => roleNameByRowID.get(id.toLowerCase()) ?? `permission ${id}`,
        };
    }
}
