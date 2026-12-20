import { describe, it, expect } from 'vitest';
import {
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    FilterSkipManagedAgents,
    OPEN_TO_RESTRICTED_WARNING,
    RESTRICTED_TO_OPEN_WARNING,
    SKIP_AGENT_ID,
    type AIAgentPermissionRecord,
    type MJRoleSummary,
    type SkipManagedAgent,
} from '../../src/public-api.js';

const AGENTS: SkipManagedAgent[] = [
    { ID: 'a-impostor', Name: 'Skip', DriverClass: 'SomeOtherAgent' },
    { ID: 'a-other', Name: 'Some Unrelated Agent', DriverClass: 'OtherAgent' },
    { ID: 'a-analyst', Name: 'Skip: Analyst', Description: 'Local SQL analyst', ParentID: SKIP_AGENT_ID },
    { ID: SKIP_AGENT_ID, Name: 'Skip', Description: 'Skip AI assistant', DriverClass: 'SkipProxyAgent', OwnerUserID: 'u-system' },
];

/** A permission row with only the given flags set. */
function row(fields: Pick<AIAgentPermissionRecord, 'ID'> & Partial<AIAgentPermissionRecord>): AIAgentPermissionRecord {
    return { AgentID: SKIP_AGENT_ID, CanView: false, CanRun: false, CanEdit: false, CanDelete: false, ...fields };
}

const ROLES: MJRoleSummary[] = [
    { ID: 'r-ui', Name: 'UI' },
    { ID: 'r-dev', Name: 'Developer' },
    { ID: 'r-exec', Name: 'Executives' },
];

describe('Skip Admin Access page — AI Agent Permissions hierarchy & full-row state (#66)', () => {
    it('matches Skip by SKIP_AGENT_ID / DriverClass (never arbitrary name) and includes sub-agents by ParentID', () => {
        const managed = FilterSkipManagedAgents(AGENTS);
        expect(managed.map((a) => a.ID)).toEqual([SKIP_AGENT_ID, 'a-analyst']);
    });

    it('flags open-to-restricted transition with accurate OwnerUserID warning when 0 rows exist', () => {
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, []);
        expect(matrix[0].HasAnyRestrictions).toBe(false);
        expect(matrix[0].OwnerUserID).toBe('u-system');
        expect(OPEN_TO_RESTRICTED_WARNING).toContain("the agent's owner");
        expect(OPEN_TO_RESTRICTED_WARNING).toContain('edit or delete');
        expect(OPEN_TO_RESTRICTED_WARNING).not.toContain('OwnerUserID');

        const diff = ComputeRoleAccessDiff(matrix[0], ['r-exec']);
        expect(diff.TransitionsFromOpenToRestricted).toBe(true);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(false);
        expect(diff.RolesLosingAccess).toEqual(['Developer', 'UI']);
        expect(diff.ToCreate).toEqual([{ AgentID: SKIP_AGENT_ID, RoleID: 'r-exec', CanRun: true }]);
    });

    it('follows MJ hierarchy: CanEdit/CanDelete implies Run, and revoking keeps the row + warns', () => {
        const perms: AIAgentPermissionRecord[] = [
            row({ ID: 'p-dev', RoleID: 'r-dev', CanEdit: true }),
            row({ ID: 'p-exec', RoleID: 'r-exec', CanRun: true }),
        ];
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, perms);
        const skipRow = matrix[0];

        const devGrant = skipRow.RoleGrants.find((g) => g.RoleID === 'r-dev')!;
        expect(devGrant.EffectiveCanRun).toBe(true);
        expect(devGrant.ImpliedByEditOrDelete).toBe(true);

        // Saving with only Executives allowed must NOT delete Developer's CanEdit row, and must warn
        const diff = ComputeRoleAccessDiff(skipRow, ['r-exec']);
        expect(diff.ToDelete).toEqual([]);
        expect(diff.ToUpdate).toEqual([]);
        expect(diff.RevokeWarnings).toHaveLength(1);
        expect(diff.RevokeWarnings[0]).toContain('Developer');
        expect(diff.TransitionsFromRestrictedToOpen).toBe(false);
    });

    it('counts user-specific rows in HasAnyRestrictions and never silently opens agent when user rows remain', () => {
        const perms: AIAgentPermissionRecord[] = [
            row({ ID: 'p-user', UserID: 'u-1', RoleID: null, CanRun: true }),
        ];
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, perms);
        const skipRow = matrix[0];

        expect(skipRow.HasAnyRestrictions).toBe(true);
        expect(skipRow.UserSpecificGrants).toHaveLength(1);
        expect(skipRow.UserSpecificGrantsSummary).toBe('1 user-specific grant, managed in MJ');

        // Revoking all roles leaves the user row in place -> still restricted, NOT open
        const diff = ComputeRoleAccessDiff(skipRow, []);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(false);
    });

    it('handles duplicate rows per role, unlisted roles, and flags restricted-to-open confirmation', () => {
        const perms: AIAgentPermissionRecord[] = [
            row({ ID: 'p-exec-1', RoleID: 'r-exec', CanRun: true }),
            row({ ID: 'p-exec-2', RoleID: 'r-exec', CanRun: true }),
            row({ ID: 'p-unlisted', RoleID: 'r-mystery', CanRun: true }),
        ];
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, perms);
        const skipRow = matrix[0];

        expect(skipRow.RoleGrants.some((g) => g.RoleID === 'r-mystery')).toBe(true);

        // Unchecking all roles deletes both duplicate rows AND the unlisted role row -> flags restricted-to-open
        const diff = ComputeRoleAccessDiff(skipRow, []);
        expect(diff.ToDelete.sort()).toEqual(['p-exec-1', 'p-exec-2', 'p-unlisted']);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(true);
        expect(RESTRICTED_TO_OPEN_WARNING).toContain('everyone will be able to run it');
    });

    it('on revoke, clears CanRun and keeps a row that also grants View, so the agent stays restricted', () => {
        const perms = [row({ ID: 'p-ui', RoleID: 'r-ui', CanView: true, CanRun: true })];
        const skipRow = BuildRoleAccessMatrix(AGENTS, ROLES, perms)[0];

        const diff = ComputeRoleAccessDiff(skipRow, []);
        expect(diff.ToDelete).toEqual([]);
        expect(diff.ToUpdate).toEqual([{ PermissionID: 'p-ui', CanRun: false }]);
        expect(diff.RevokeWarnings).toEqual([]);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(false);
    });

    it('treats a missing permission object on any of the three entities as no read access', () => {
        const full = { CanCreate: true, CanRead: true, CanUpdate: true, CanDelete: true };

        expect(CheckAgentPermissionCapabilities(full, null, { CanRead: true }).MissingReadEntities).toEqual(['MJ: AI Agents']);
        expect(CheckAgentPermissionCapabilities(full, { CanRead: true }, undefined).MissingReadEntities).toEqual(['MJ: Roles']);
        expect(CheckAgentPermissionCapabilities(null, { CanRead: true }, { CanRead: true }).CanLoad).toBe(false);
        expect(CheckAgentPermissionCapabilities(full, { CanRead: true }, { CanRead: true })).toMatchObject({ CanLoad: true, CanEdit: true });
    });

    it('separates load-blocking Read checks (across all 3 entities) from edit-blocking permissions', () => {
        const noRead = CheckAgentPermissionCapabilities(
            { CanCreate: false, CanRead: false, CanUpdate: false, CanDelete: false },
            { CanRead: true },
            { CanRead: false },
        );
        expect(noRead.CanLoad).toBe(false);
        expect(noRead.CanEdit).toBe(false);
        expect(noRead.MissingReadEntities).toEqual(['MJ: AI Agent Permissions', 'MJ: Roles']);
        expect(noRead.DisabledReason).toContain('Cannot load');

        const readOnly = CheckAgentPermissionCapabilities(
            { CanCreate: false, CanRead: true, CanUpdate: false, CanDelete: false },
            { CanRead: true },
            { CanRead: true },
        );
        expect(readOnly.CanLoad).toBe(true);
        expect(readOnly.CanEdit).toBe(false);
        expect(readOnly.MissingEditPermissions).toEqual(['Create', 'Update', 'Delete']);
        expect(readOnly.DisabledReason).toContain('Editing is disabled');
    });
});
