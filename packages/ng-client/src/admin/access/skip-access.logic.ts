/**
 * Skip Admin — Access page domain logic (#66).
 *
 * Manages `MJ: AI Agent Permissions` (`CanRun`) by role for the Skip agent and any
 * installed Skip Local sub-agents. MJ enforces `CanRun` server-side in `BaseAgent.Execute`
 * across every entry point (RunAIAgent, conversations, sub-agents, handoffs).
 *
 * Mirrors MJ's permission hierarchy (`Delete` -> `Edit` -> `Run` -> `View`, OR'd across
 * matching user/role rows; 0 rows = open to all; agent `OwnerUserID` always has full access;
 * no deny rows). When Angular components land, delegate runtime checks to MJ's
 * `AgentPermissionsService` (`@memberjunction/ng-agents`).
 */

export const AI_AGENT_PERMISSIONS_ENTITY_NAME = 'MJ: AI Agent Permissions';
export const AI_AGENTS_ENTITY_NAME = 'MJ: AI Agents';
export const ROLES_ENTITY_NAME = 'MJ: Roles';

/** Stable ID of the Skip agent seeded by `@askskip/core` (`skip-records.ts`). */
export const SKIP_AGENT_ID = 'A829FAAC-9E64-440C-B650-83F92A37E990';

/** Driver classes identifying the primary Skip agent (proxy or Skip Local router). */
export const SKIP_MANAGED_DRIVER_CLASSES = ['SkipProxyAgent', 'SkipLocalAgent'] as const;

/** Warning displayed before saving the first restriction row on an open agent (#66). */
export const OPEN_TO_RESTRICTED_WARNING =
    'Everyone can run this agent today. After you save, only these users can run it: users in a role you allow, ' +
    'users in a role that can edit or delete the agent, users with their own grant, and the agent\'s owner. ' +
    'Users of type Owner get no exception: they need an allowed role like everyone else.';

/** Confirmation prompt displayed before removing the last permission row on a restricted agent (#66). */
export const RESTRICTED_TO_OPEN_WARNING =
    'This removes the last restriction on this agent, so everyone will be able to run it. ' +
    'Confirm that you want to open it to all users.';

export interface SkipManagedAgent {
    readonly ID: string;
    readonly Name: string;
    readonly Description?: string | null;
    readonly DriverClass?: string | null;
    readonly OwnerUserID?: string | null;
    readonly ParentID?: string | null;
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
    // All four flags are required: a row loaded without them would read as "Run only" and be deleted on revoke.
    readonly CanView: boolean;
    readonly CanRun: boolean;
    readonly CanEdit: boolean;
    readonly CanDelete: boolean;
}

export interface EntityPermissionCheck {
    readonly CanCreate: boolean;
    readonly CanRead: boolean;
    readonly CanUpdate: boolean;
    readonly CanDelete: boolean;
}

export interface AccessPageCapabilities {
    /** False when the signed-in user cannot read required entities and the page cannot load at all. */
    readonly CanLoad: boolean;
    /** False when the signed-in user can view the matrix read-only but cannot save changes. */
    readonly CanEdit: boolean;
    readonly MissingReadEntities: readonly string[];
    readonly MissingEditPermissions: readonly string[];
    readonly DisabledReason: string | null;
}

export interface RoleGrantState {
    readonly RoleID: string;
    readonly RoleName: string;
    /** True when this role can run the agent under MJ's hierarchy (`CanRun || CanEdit || CanDelete`). */
    readonly EffectiveCanRun: boolean;
    /** True when `CanEdit` or `CanDelete` is set on any row for this role (still grants Run even if `CanRun = false`). */
    readonly ImpliedByEditOrDelete: boolean;
    /** All permission rows currently attached to this role for this agent (may contain > 1 row). */
    readonly Rows: readonly AIAgentPermissionRecord[];
}

export interface AgentRoleAccessRow {
    readonly AgentID: string;
    readonly AgentName: string;
    readonly AgentDescription: string | null;
    readonly OwnerUserID: string | null;
    /** True when ANY permission row (role OR user-specific) exists for this agent. */
    readonly HasAnyRestrictions: boolean;
    /** User-specific grants on this agent, shown read-only ("N user-specific grant(s), managed in MJ"). */
    readonly UserSpecificGrants: readonly AIAgentPermissionRecord[];
    readonly UserSpecificGrantsSummary: string | null;
    readonly RoleGrants: readonly RoleGrantState[];
}

export interface RoleAccessDiff {
    readonly ToCreate: ReadonlyArray<{ readonly AgentID: string; readonly RoleID: string; readonly CanRun: true }>;
    readonly ToUpdate: ReadonlyArray<{ readonly PermissionID: string; readonly CanRun: boolean }>;
    readonly ToDelete: readonly string[];
    /** Warnings when revoking `CanRun` leaves a role able to run via `CanEdit` or `CanDelete`. */
    readonly RevokeWarnings: readonly string[];
    /** True when this save transitions the agent from open (0 rows) to restricted (>= 1 row). */
    readonly TransitionsFromOpenToRestricted: boolean;
    /** True when this save removes the last row (no user grants or retained rows remain), opening the agent to everyone. */
    readonly TransitionsFromRestrictedToOpen: boolean;
    /**
     * Names of listed roles that will lose access when transitioning from open (0 rows) to restricted.
     * Empty when the agent is not transitioning from open to restricted.
     */
    readonly RolesLosingAccess: readonly string[];
}

/** True when a single permission row grants effective Run under MJ's hierarchy (`Delete -> Edit -> Run -> View`). */
export function RowGrantsEffectiveRun(row: AIAgentPermissionRecord): boolean {
    return row.CanRun || row.CanEdit || row.CanDelete;
}

/** True when a permission row carries any flag other than `CanRun` and therefore must be updated, not deleted, on revoke. */
function rowHasOtherFlags(row: AIAgentPermissionRecord): boolean {
    return row.CanView || row.CanEdit || row.CanDelete;
}

/**
 * Checks whether the signed-in user holds the MJ permissions needed to load and edit the Access page.
 * Separates load-blocking Read requirements (`MJ: AI Agent Permissions`, `MJ: AI Agents`, `MJ: Roles`)
 * from edit-blocking Create/Update/Delete permissions on `MJ: AI Agent Permissions`.
 * A missing permission object (the entity or the user's permissions on it could not be found) counts as no access.
 */
export function CheckAgentPermissionCapabilities(
    agentPermRights: EntityPermissionCheck | null | undefined,
    agentsReadRight: Pick<EntityPermissionCheck, 'CanRead'> | null | undefined,
    rolesReadRight: Pick<EntityPermissionCheck, 'CanRead'> | null | undefined,
): AccessPageCapabilities {
    const missingRead: string[] = [];
    if (!agentPermRights?.CanRead) missingRead.push(AI_AGENT_PERMISSIONS_ENTITY_NAME);
    if (!agentsReadRight?.CanRead) missingRead.push(AI_AGENTS_ENTITY_NAME);
    if (!rolesReadRight?.CanRead) missingRead.push(ROLES_ENTITY_NAME);

    if (!agentPermRights || missingRead.length > 0) {
        return {
            CanLoad: false,
            CanEdit: false,
            MissingReadEntities: missingRead,
            MissingEditPermissions: [],
            DisabledReason:
                `Cannot load the Access page: missing Read permission on ${missingRead.map((e) => `"${e}"`).join(', ')}. ` +
                `The Skip Administrator role only grants access to skip_client tables; pair it with an MJ role that grants Read (such as UI) or full management permissions (such as Developer).`,
        };
    }

    const missingEdit: string[] = [];
    if (!agentPermRights.CanCreate) missingEdit.push('Create');
    if (!agentPermRights.CanUpdate) missingEdit.push('Update');
    if (!agentPermRights.CanDelete) missingEdit.push('Delete');

    if (missingEdit.length > 0) {
        return {
            CanLoad: true,
            CanEdit: false,
            MissingReadEntities: [],
            MissingEditPermissions: missingEdit,
            DisabledReason:
                `Editing is disabled: missing ${missingEdit.join(', ')} permission(s) on "${AI_AGENT_PERMISSIONS_ENTITY_NAME}". ` +
                `The Skip Administrator role intentionally only grants access to skip_client tables; assign an MJ role with Create, Update, and Delete permissions on "${AI_AGENT_PERMISSIONS_ENTITY_NAME}" (such as Developer) to manage agent access.`,
        };
    }

    return {
        CanLoad: true,
        CanEdit: true,
        MissingReadEntities: [],
        MissingEditPermissions: [],
        DisabledReason: null,
    };
}

/**
 * Filters a list of MJ agents to the Skip-managed set:
 * - Primary Skip agent matched by stable `SKIP_AGENT_ID` or `DriverClass` (`SkipProxyAgent` / `SkipLocalAgent`), NOT by name.
 * - Any direct sub-agents whose `ParentID` matches the primary Skip agent's ID (Skip Local sub-agents).
 * Orders the primary Skip agent first, followed by sub-agents alphabetically.
 */
export function FilterSkipManagedAgents(agents: readonly SkipManagedAgent[]): SkipManagedAgent[] {
    const skipIdLower = SKIP_AGENT_ID.toLowerCase();
    const driverSet = new Set(SKIP_MANAGED_DRIVER_CLASSES.map((d) => d.toLowerCase()));

    const primaries = agents.filter(
        (a) =>
            a.ID.toLowerCase() === skipIdLower ||
            (a.DriverClass != null && driverSet.has(a.DriverClass.trim().toLowerCase())),
    );
    const primaryIds = new Set(primaries.map((a) => a.ID.toLowerCase()));
    const subAgents = agents
        .filter((a) => !primaryIds.has(a.ID.toLowerCase()) && a.ParentID != null && primaryIds.has(a.ParentID.toLowerCase()))
        .sort((a, b) => a.Name.localeCompare(b.Name));

    return [...primaries, ...subAgents];
}

/**
 * Builds the per-agent × per-role access matrix from ALL `MJ: AI Agent Permissions` rows.
 * - Counts both role rows and user-specific rows when determining `HasAnyRestrictions`.
 * - Groups multiple rows per role into a list so duplicate rows are never silently ignored.
 * - Surfaces permission rows for unlisted roles alongside listed roles.
 * - Surfaces user-specific grants read-only.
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
        const allAgentPerms = existingPermissions.filter((p) => p.AgentID.toLowerCase() === agentIdLower);
        const userGrants = allAgentPerms.filter((p) => Boolean(p.UserID));
        const rolePerms = allAgentPerms.filter((p) => Boolean(p.RoleID) && !p.UserID);

        const rowsByRoleId = new Map<string, AIAgentPermissionRecord[]>();
        for (const p of rolePerms) {
            const key = p.RoleID!.toLowerCase();
            const list = rowsByRoleId.get(key) ?? [];
            list.push(p);
            rowsByRoleId.set(key, list);
        }

        const listedRoleIds = new Set(sortedRoles.map((r) => r.ID.toLowerCase()));
        const unlistedRoles: MJRoleSummary[] = [];
        for (const [roleIdLower, rows] of rowsByRoleId.entries()) {
            if (!listedRoleIds.has(roleIdLower)) {
                unlistedRoles.push({ ID: rows[0].RoleID!, Name: `Unlisted role (${rows[0].RoleID!})` });
            }
        }

        const effectiveRoles = [...sortedRoles, ...unlistedRoles];
        const roleGrants: RoleGrantState[] = effectiveRoles.map((role) => {
            const rows = rowsByRoleId.get(role.ID.toLowerCase()) ?? [];
            const effectiveCanRun = rows.some((r) => RowGrantsEffectiveRun(r));
            const impliedByEditOrDelete = rows.some((r) => r.CanEdit || r.CanDelete);
            return {
                RoleID: role.ID,
                RoleName: role.Name,
                EffectiveCanRun: effectiveCanRun,
                ImpliedByEditOrDelete: impliedByEditOrDelete,
                Rows: rows,
            };
        });

        const userSummary =
            userGrants.length > 0
                ? `${userGrants.length} user-specific grant${userGrants.length === 1 ? '' : 's'}, managed in MJ`
                : null;

        return {
            AgentID: agent.ID,
            AgentName: agent.Name,
            AgentDescription: agent.Description ?? null,
            OwnerUserID: agent.OwnerUserID ?? null,
            HasAnyRestrictions: allAgentPerms.length > 0,
            UserSpecificGrants: userGrants,
            UserSpecificGrantsSummary: userSummary,
            RoleGrants: roleGrants,
        };
    });
}

/**
 * Computes the minimal create/update/delete operations on `MJ: AI Agent Permissions`
 * to move `agentRow` to the desired set of allowed `RoleID`s while preserving MJ's
 * permission hierarchy:
 * - On revoke, rows holding `CanView`/`CanEdit`/`CanDelete` are updated to `CanRun = false`
 *   (never deleted), and a warning is emitted whenever `CanEdit`/`CanDelete` still permits running.
 * - All duplicate rows for a revoked role are handled.
 * - Flags both open->restricted and restricted->open transitions so the UI requires explicit confirmation.
 */
export function ComputeRoleAccessDiff(
    agentRow: AgentRoleAccessRow,
    desiredAllowedRoleIDs: readonly string[],
): RoleAccessDiff {
    const desired = new Set(desiredAllowedRoleIDs.map((id) => id.trim().toLowerCase()).filter(Boolean));

    const toCreate: Array<{ AgentID: string; RoleID: string; CanRun: true }> = [];
    const toUpdate: Array<{ PermissionID: string; CanRun: boolean }> = [];
    const toDelete: string[] = [];
    const revokeWarnings: string[] = [];

    let retainedRoleRows = 0;

    for (const grant of agentRow.RoleGrants) {
        const want = desired.has(grant.RoleID.toLowerCase());
        if (want) {
            if (grant.Rows.length === 0) {
                toCreate.push({ AgentID: agentRow.AgentID, RoleID: grant.RoleID, CanRun: true });
            } else {
                retainedRoleRows += grant.Rows.length;
                if (!grant.EffectiveCanRun) {
                    toUpdate.push({ PermissionID: grant.Rows[0].ID, CanRun: true });
                }
            }
        } else if (grant.Rows.length > 0) {
            let roleStillRunsViaEditOrDelete = false;
            for (const row of grant.Rows) {
                if (rowHasOtherFlags(row)) {
                    retainedRoleRows += 1;
                    if (row.CanRun) {
                        toUpdate.push({ PermissionID: row.ID, CanRun: false });
                    }
                    if (row.CanEdit || row.CanDelete) {
                        roleStillRunsViaEditOrDelete = true;
                    }
                } else {
                    toDelete.push(row.ID);
                }
            }
            if (roleStillRunsViaEditOrDelete) {
                revokeWarnings.push(
                    `Role "${grant.RoleName}" retains Edit or Delete permission on "${agentRow.AgentName}", which still permits running Skip.`,
                );
            }
        }
    }

    const totalRemainingRows = agentRow.UserSpecificGrants.length + retainedRoleRows + toCreate.length;
    const transitionsFromOpenToRestricted = !agentRow.HasAnyRestrictions && toCreate.length > 0;
    const rolesLosingAccess = transitionsFromOpenToRestricted
        ? agentRow.RoleGrants.filter((grant) => !desired.has(grant.RoleID.toLowerCase())).map((grant) => grant.RoleName)
        : [];

    return {
        ToCreate: toCreate,
        ToUpdate: toUpdate,
        ToDelete: toDelete,
        RevokeWarnings: revokeWarnings,
        TransitionsFromOpenToRestricted: transitionsFromOpenToRestricted,
        TransitionsFromRestrictedToOpen: agentRow.HasAnyRestrictions && totalRemainingRows === 0,
        RolesLosingAccess: rolesLosingAccess,
    };
}

/** Lowercased IDs of the roles that can run the agent today: the page's starting selection for it. */
export function GetEffectiveRunRoleIDs(agentRow: AgentRoleAccessRow): Set<string> {
    return new Set(agentRow.RoleGrants.filter((g) => g.EffectiveCanRun).map((g) => g.RoleID.toLowerCase()));
}

/** True when an agent has no permission rows at all, so every user can run it. */
export function IsAgentOpenToEveryone(agentRow: AgentRoleAccessRow): boolean {
    return !agentRow.HasAnyRestrictions;
}

/** Who can run the agent according to the server rows, for messages after a save ("now open to everyone", "now restricted to: ..."). */
export function DescribeAgentAccess(agentRow: AgentRoleAccessRow): string {
    if (IsAgentOpenToEveryone(agentRow)) return `"${agentRow.AgentName}" is now open to everyone.`;
    const roles = agentRow.RoleGrants.filter((g) => g.EffectiveCanRun).map((g) => g.RoleName);
    const users = agentRow.UserSpecificGrantsSummary ? ` (plus ${agentRow.UserSpecificGrantsSummary})` : '';
    return `"${agentRow.AgentName}" is now restricted to: ${roles.length > 0 ? roles.join(', ') : 'no roles'}${users}.`;
}

/**
 * Rebuilds the per-agent role selections (keyed by lowercase agent ID) after a reload.
 * An agent whose selection differed from its previous server state has unsaved edits, which are kept;
 * every other agent, and `resetAgentID` (the agent that was just saved), takes its fresh server state.
 */
export function ReconcileRoleSelectionsAfterReload(
    previousRows: readonly AgentRoleAccessRow[],
    previousSelections: ReadonlyMap<string, ReadonlySet<string>>,
    nextRows: readonly AgentRoleAccessRow[],
    resetAgentID: string | null,
): Map<string, Set<string>> {
    const previousById = new Map(previousRows.map((r) => [r.AgentID.toLowerCase(), r]));
    const resetKey = resetAgentID?.toLowerCase() ?? null;
    const next = new Map<string, Set<string>>();
    for (const row of nextRows) {
        const key = row.AgentID.toLowerCase();
        const previousRow = previousById.get(key);
        const previousSelection = previousSelections.get(key);
        const hasEdits =
            key !== resetKey &&
            previousRow !== undefined &&
            previousSelection !== undefined &&
            !sameRoleSet(previousSelection, GetEffectiveRunRoleIDs(previousRow));
        next.set(key, hasEdits && previousSelection ? new Set(previousSelection) : GetEffectiveRunRoleIDs(row));
    }
    return next;
}

function sameRoleSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every((id) => b.has(id));
}
