/**
 * Skip Admin — Access page domain logic (#66).
 *
 * Manages `MJ: AI Agent Permissions` (`CanRun`) by **role only** for the Skip agent
 * and any installed Skip Local sub-agents. MJ enforces `CanRun` server-side in
 * `BaseAgent.Execute` across every entry point (RunAIAgent, conversations, sub-agents, handoffs).
 */

export const AI_AGENT_PERMISSIONS_ENTITY_NAME = 'MJ: AI Agent Permissions';

/** Skip agents managed on the Access page (Skip proxy agent + Skip Local sub-agents when installed). */
export const SKIP_MANAGED_AGENT_NAMES: readonly string[] = [
    'Skip',
    'Skip: Data Answerer',
    'Skip: Analyst',
    'Skip: Schema Guide',
    'Skip: Visualizer',
] as const;

/** Warning displayed before saving the very first role restriction row for an agent (#66). */
export const OWNER_NON_EXEMPT_WARNING =
    'No role restrictions are currently configured for this agent — everyone can run it. ' +
    'Once you save your first role restriction, ONLY users holding a listed role will be able to run it. ' +
    'Owner-type users are NOT exempt.';

export interface SkipManagedAgent {
    readonly ID: string;
    readonly Name: string;
    readonly Description?: string | null;
}

export interface MJRoleSummary {
    readonly ID: string;
    readonly Name: string;
}

export interface AIAgentPermissionRecord {
    readonly ID: string;
    readonly AgentID: string;
    readonly RoleID?: string | null;
    readonly UserID?: string | null;
    readonly CanRun: boolean;
}

export interface EntityPermissionCheck {
    readonly CanCreate: boolean;
    readonly CanRead: boolean;
    readonly CanUpdate: boolean;
    readonly CanDelete: boolean;
}

export interface AccessPageEditCapability {
    readonly CanEdit: boolean;
    readonly MissingPermissions: readonly string[];
    readonly DisabledReason: string | null;
}

export interface RoleGrantState {
    readonly RoleID: string;
    readonly RoleName: string;
    readonly CanRun: boolean;
    readonly PermissionID: string | null;
}

export interface AgentRoleAccessRow {
    readonly AgentID: string;
    readonly AgentName: string;
    readonly AgentDescription: string | null;
    /** True when at least one role-based permission row exists (restrictive mode). */
    readonly HasAnyRestrictions: boolean;
    /** True when saving the first restriction requires showing {@link OWNER_NON_EXEMPT_WARNING}. */
    readonly RequiresFirstRowWarning: boolean;
    readonly RoleGrants: readonly RoleGrantState[];
}

export interface RoleAccessDiff {
    readonly ToCreate: ReadonlyArray<{ readonly AgentID: string; readonly RoleID: string; readonly CanRun: true }>;
    readonly ToUpdate: ReadonlyArray<{ readonly PermissionID: string; readonly CanRun: boolean }>;
    readonly ToDelete: readonly string[];
    /** True when this save transitions the agent from open (0 rows) to restricted (>= 1 row). */
    readonly TransitionsFromOpenToRestricted: boolean;
}

/**
 * Checks whether the signed-in user holds the MJ permissions on `MJ: AI Agent Permissions`
 * needed to edit role access. When false, the UI disables editing and shows `DisabledReason`.
 */
export function CheckAgentPermissionCapabilities(perms: EntityPermissionCheck | null | undefined): AccessPageEditCapability {
    if (!perms) {
        return {
            CanEdit: false,
            MissingPermissions: ['Create', 'Read', 'Update', 'Delete'],
            DisabledReason: `You lack permissions on "${AI_AGENT_PERMISSIONS_ENTITY_NAME}" (Create, Read, Update, Delete). Contact an MJ Administrator to edit Skip role access.`,
        };
    }

    const missing: string[] = [];
    if (!perms.CanRead) missing.push('Read');
    if (!perms.CanCreate) missing.push('Create');
    if (!perms.CanUpdate) missing.push('Update');
    if (!perms.CanDelete) missing.push('Delete');

    if (missing.length > 0) {
        return {
            CanEdit: false,
            MissingPermissions: missing,
            DisabledReason: `Editing is disabled: missing ${missing.join(', ')} permission(s) on "${AI_AGENT_PERMISSIONS_ENTITY_NAME}".`,
        };
    }

    return { CanEdit: true, MissingPermissions: [], DisabledReason: null };
}

/**
 * Filters a list of MJ agents to the Skip-managed set (Skip + installed Skip Local sub-agents),
 * ordered canonically with `Skip` first.
 */
export function FilterSkipManagedAgents(agents: readonly SkipManagedAgent[]): SkipManagedAgent[] {
    const order = new Map(SKIP_MANAGED_AGENT_NAMES.map((name, idx) => [name.toLowerCase(), idx]));
    return agents
        .filter((a) => order.has(a.Name.trim().toLowerCase()))
        .sort((a, b) => (order.get(a.Name.trim().toLowerCase()) ?? 999) - (order.get(b.Name.trim().toLowerCase()) ?? 999));
}

/**
 * Builds the per-agent × per-role access matrix from role-based `MJ: AI Agent Permissions` rows.
 * User-specific rows (`UserID != null`) are ignored — this page manages access by role only.
 */
export function BuildRoleAccessMatrix(
    agents: readonly SkipManagedAgent[],
    roles: readonly MJRoleSummary[],
    existingPermissions: readonly AIAgentPermissionRecord[],
): AgentRoleAccessRow[] {
    const sortedRoles = [...roles].sort((a, b) => a.Name.localeCompare(b.Name));
    const managedAgents = FilterSkipManagedAgents(agents);

    return managedAgents.map((agent) => {
        const agentIdLower = agent.ID.toLowerCase();
        // Role-only rows for this agent
        const rolePerms = existingPermissions.filter(
            (p) => p.AgentID.toLowerCase() === agentIdLower && !!p.RoleID && !p.UserID,
        );
        const byRoleId = new Map<string, AIAgentPermissionRecord>();
        for (const p of rolePerms) {
            if (p.RoleID) byRoleId.set(p.RoleID.toLowerCase(), p);
        }

        const hasAnyRestrictions = rolePerms.length > 0;
        const roleGrants: RoleGrantState[] = sortedRoles.map((role) => {
            const existing = byRoleId.get(role.ID.toLowerCase());
            return {
                RoleID: role.ID,
                RoleName: role.Name,
                CanRun: existing ? existing.CanRun === true : false,
                PermissionID: existing ? existing.ID : null,
            };
        });

        return {
            AgentID: agent.ID,
            AgentName: agent.Name,
            AgentDescription: agent.Description ?? null,
            HasAnyRestrictions: hasAnyRestrictions,
            RequiresFirstRowWarning: !hasAnyRestrictions,
            RoleGrants: roleGrants,
        };
    });
}

/**
 * Computes the minimal create/update/delete operations on `MJ: AI Agent Permissions`
 * to move `agentRow` to the desired set of allowed `RoleID`s.
 *
 * Revoking all roles deletes all role rows for that agent so MJ returns to open-to-all mode.
 */
export function ComputeRoleAccessDiff(
    agentRow: AgentRoleAccessRow,
    desiredAllowedRoleIDs: readonly string[],
): RoleAccessDiff {
    const desired = new Set(desiredAllowedRoleIDs.map((id) => id.trim().toLowerCase()).filter(Boolean));

    const toCreate: Array<{ AgentID: string; RoleID: string; CanRun: true }> = [];
    const toUpdate: Array<{ PermissionID: string; CanRun: boolean }> = [];
    const toDelete: string[] = [];

    for (const grant of agentRow.RoleGrants) {
        const want = desired.has(grant.RoleID.toLowerCase());
        if (want && !grant.PermissionID) {
            toCreate.push({ AgentID: agentRow.AgentID, RoleID: grant.RoleID, CanRun: true });
        } else if (want && grant.PermissionID && !grant.CanRun) {
            toUpdate.push({ PermissionID: grant.PermissionID, CanRun: true });
        } else if (!want && grant.PermissionID) {
            toDelete.push(grant.PermissionID);
        }
    }

    return {
        ToCreate: toCreate,
        ToUpdate: toUpdate,
        ToDelete: toDelete,
        TransitionsFromOpenToRestricted: !agentRow.HasAnyRestrictions && toCreate.length > 0,
    };
}
