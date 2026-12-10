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
        expect(OPEN_TO_RESTRICTED_WARNING).toContain('OwnerUserID');
        expect(OPEN_TO_RESTRICTED_WARNING).toContain('Edit/Delete');

        const diff = ComputeRoleAccessDiff(matrix[0], ['r-exec']);
        expect(diff.TransitionsFromOpenToRestricted).toBe(true);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(false);
        expect(diff.ToCreate).toEqual([{ AgentID: SKIP_AGENT_ID, RoleID: 'r-exec', CanRun: true }]);
    });

    it('follows MJ hierarchy: CanEdit/CanDelete implies Run, and revoking keeps the row + warns', () => {
        const perms: AIAgentPermissionRecord[] = [
            { ID: 'p-dev', AgentID: SKIP_AGENT_ID, RoleID: 'r-dev', CanRun: false, CanEdit: true, CanDelete: false },
            { ID: 'p-exec', AgentID: SKIP_AGENT_ID, RoleID: 'r-exec', CanRun: true },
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
            { ID: 'p-user', AgentID: SKIP_AGENT_ID, UserID: 'u-1', RoleID: null, CanRun: true },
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
            { ID: 'p-exec-1', AgentID: SKIP_AGENT_ID, RoleID: 'r-exec', CanRun: true },
            { ID: 'p-exec-2', AgentID: SKIP_AGENT_ID, RoleID: 'r-exec', CanRun: true },
            { ID: 'p-unlisted', AgentID: SKIP_AGENT_ID, RoleID: 'r-mystery', CanRun: true },
        ];
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, perms);
        const skipRow = matrix[0];

        expect(skipRow.RoleGrants.some((g) => g.RoleID === 'r-mystery')).toBe(true);

        // Unchecking all roles deletes both duplicate rows AND the unlisted role row -> flags restricted-to-open
        const diff = ComputeRoleAccessDiff(skipRow, []);
        expect(diff.ToDelete.sort()).toEqual(['p-exec-1', 'p-exec-2', 'p-unlisted']);
        expect(diff.TransitionsFromRestrictedToOpen).toBe(true);
        expect(RESTRICTED_TO_OPEN_WARNING).toContain('open-to-everyone');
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
