import { describe, it, expect } from 'vitest';
import {
    BuildRoleAccessMatrix,
    CheckAgentPermissionCapabilities,
    ComputeRoleAccessDiff,
    OWNER_NON_EXEMPT_WARNING,
    type AIAgentPermissionRecord,
    type MJRoleSummary,
    type SkipManagedAgent,
} from '../../src/public-api.js';

const AGENTS: SkipManagedAgent[] = [
    { ID: 'a-other', Name: 'Some Unrelated Agent' },
    { ID: 'a-analyst', Name: 'Skip: Analyst', Description: 'Local SQL analyst' },
    { ID: 'a-skip', Name: 'Skip', Description: 'Skip AI assistant' },
];

const ROLES: MJRoleSummary[] = [
    { ID: 'r-ui', Name: 'UI' },
    { ID: 'r-exec', Name: 'Executives' },
    { ID: 'r-admin', Name: 'Administrator' },
];

describe('Skip Admin Access page — role-based AI Agent Permissions (#66)', () => {
    it('flags open-to-all state and Owner-non-exempt warning when no rows exist', () => {
        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, []);
        expect(matrix.map((m) => m.AgentName)).toEqual(['Skip', 'Skip: Analyst']);
        expect(matrix[0].HasAnyRestrictions).toBe(false);
        expect(matrix[0].RequiresFirstRowWarning).toBe(true);
        expect(OWNER_NON_EXEMPT_WARNING).toContain('Owner-type users are NOT exempt');

        const diff = ComputeRoleAccessDiff(matrix[0], ['r-exec']);
        expect(diff.TransitionsFromOpenToRestricted).toBe(true);
        expect(diff.ToCreate).toEqual([{ AgentID: 'a-skip', RoleID: 'r-exec', CanRun: true }]);
        expect(diff.ToUpdate).toEqual([]);
        expect(diff.ToDelete).toEqual([]);
    });

    it('ignores user-specific rows, updates CanRun=false rows, and deletes revoked roles to restore open access', () => {
        const perms: AIAgentPermissionRecord[] = [
            // User-specific row must be ignored by role-only matrix
            { ID: 'p-user', AgentID: 'a-skip', UserID: 'u-1', RoleID: null, CanRun: true },
            { ID: 'p-exec', AgentID: 'a-skip', RoleID: 'r-exec', CanRun: true },
            { ID: 'p-ui', AgentID: 'a-skip', RoleID: 'r-ui', CanRun: false },
        ];

        const matrix = BuildRoleAccessMatrix(AGENTS, ROLES, perms);
        const skipRow = matrix[0];
        expect(skipRow.HasAnyRestrictions).toBe(true);
        expect(skipRow.RequiresFirstRowWarning).toBe(false);

        // Enable UI (updates existing CanRun=false row) and revoke Executives (deletes row)
        const diff = ComputeRoleAccessDiff(skipRow, ['r-ui']);
        expect(diff.TransitionsFromOpenToRestricted).toBe(false);
        expect(diff.ToCreate).toEqual([]);
        expect(diff.ToUpdate).toEqual([{ PermissionID: 'p-ui', CanRun: true }]);
        expect(diff.ToDelete).toEqual(['p-exec']);

        // Revoking all roles deletes every role row -> restores open-to-all mode
        const revokeAll = ComputeRoleAccessDiff(skipRow, []);
        expect(revokeAll.ToDelete.sort()).toEqual(['p-exec', 'p-ui']);
    });

    it('disables editing with a clear missing-permission message when user lacks AI Agent Permissions rights', () => {
        const full = CheckAgentPermissionCapabilities({ CanCreate: true, CanRead: true, CanUpdate: true, CanDelete: true });
        expect(full.CanEdit).toBe(true);
        expect(full.DisabledReason).toBeNull();

        const readOnly = CheckAgentPermissionCapabilities({ CanCreate: false, CanRead: true, CanUpdate: false, CanDelete: false });
        expect(readOnly.CanEdit).toBe(false);
        expect(readOnly.MissingPermissions).toEqual(['Create', 'Update', 'Delete']);
        expect(readOnly.DisabledReason).toContain('Create, Update, Delete');
        expect(readOnly.DisabledReason).toContain('MJ: AI Agent Permissions');
    });
});
