import { describe, it, expect, vi } from 'vitest';
import type { IMetadataProvider, IRunViewProvider, UserInfo } from '@memberjunction/core';
import { SKIP_ADMINISTRATOR_ROLE_ID } from '@askskip/core-entities';
import {
    BuildClientCanonSnapshot,
    EvaluateCallerKnowledgePermissions,
} from '../../src/knowledge-permissions.js';

function makeUser(
    roles: ReadonlyArray<string | { Role?: string | null; RoleID?: string | null }>,
    email?: string,
): UserInfo {
    return {
        ID: 'user-1',
        Email: email ?? '',
        Name: 'Test User',
        UserRoles: roles.map(r => (typeof r === 'string' ? { Role: r } : r)),
    } as unknown as UserInfo;
}

describe('EvaluateCallerKnowledgePermissions', () => {
    it('grants Skip Administrator and knowledge approval when caller holds Skip Administrator by name (case-insensitive)', () => {
        const perms = EvaluateCallerKnowledgePermissions(makeUser(['UI', 'skip administrator'], 'admin@org.test'));
        expect(perms).toEqual({
            isSkipAdministrator: true,
            canApproveKnowledge: true,
            callerEmail: 'admin@org.test',
        });
    });

    it('grants Skip Administrator and knowledge approval when caller holds SKIP_ADMINISTRATOR_ROLE_ID', () => {
        const perms = EvaluateCallerKnowledgePermissions(
            makeUser([{ RoleID: SKIP_ADMINISTRATOR_ROLE_ID.toLowerCase(), Role: null }], 'admin-id@org.test'),
        );
        expect(perms).toEqual({
            isSkipAdministrator: true,
            canApproveKnowledge: true,
            callerEmail: 'admin-id@org.test',
        });
    });

    it('denies Skip Administrator and knowledge approval for non-Skip-Administrator roles', () => {
        const perms = EvaluateCallerKnowledgePermissions(
            makeUser(['UI', 'Analyst', 'Data Steward'], 'analyst@org.test'),
        );
        expect(perms).toEqual({
            isSkipAdministrator: false,
            canApproveKnowledge: false,
            callerEmail: 'analyst@org.test',
        });
    });

    it('omits callerEmail when user email is empty', () => {
        const perms = EvaluateCallerKnowledgePermissions(makeUser(['UI']));
        expect(perms).toEqual({
            isSkipAdministrator: false,
            canApproveKnowledge: false,
        });
    });
});

describe('BuildClientCanonSnapshot', () => {
    it('returns undefined cleanly on MJ 6.2 hosts without Graph Concept entities', async () => {
        const provider = {
            Entities: [{ Name: 'MJ: Users' }, { Name: 'MJ: Queries' }],
        } as unknown as IMetadataProvider;

        const snapshot = await BuildClientCanonSnapshot(provider, makeUser(['Skip Administrator'], 'svc@org.test'));
        expect(snapshot).toBeUndefined();
    });

    it('exports approved concepts, matching edges, and active agent notes with a deterministic hash using the passed contextUser', async () => {
        const runViews = vi.fn().mockResolvedValue([
            {
                Success: true,
                Results: [
                    {
                        ID: 'C-1',
                        Name: 'Active Member',
                        Description: 'Paid through current year',
                        ConceptType: 'Metric',
                        Aliases: '["Current Member"]',
                        IsGlobalPin: true,
                    },
                ],
            },
            {
                Success: true,
                Results: [
                    { FromConceptID: 'c-1', EdgeType: 'Describes', TargetEntityName: 'Members' },
                    { FromConceptID: 'unapproved-id', EdgeType: 'Describes', TargetEntityName: 'Ignored' },
                ],
            },
            {
                Success: true,
                Results: [
                    { ID: 'N-1', Title: 'Date Formatting', Note: 'Use fiscal year start July 1.' },
                ],
            },
        ]);
        const provider = {
            Entities: [
                { Name: 'MJ: Graph Concepts' },
                { Name: 'MJ: Graph Edges' },
                { Name: 'MJ: AI Agent Notes' },
            ],
            RunView: vi.fn(),
            RunViews: runViews,
        } as unknown as IMetadataProvider & IRunViewProvider;

        const serviceUser = makeUser(['UI'], 'skip-service@org.test');
        const snapshot = await BuildClientCanonSnapshot(provider, serviceUser);

        expect(runViews).toHaveBeenCalledWith(expect.any(Array), serviceUser);
        expect(snapshot).toBeDefined();
        expect(snapshot?.hash).toMatch(/^[a-f0-9]{64}$/);
        expect(snapshot?.concepts).toEqual([
            {
                id: 'C-1',
                name: 'Active Member',
                description: 'Paid through current year',
                conceptType: 'Metric',
                aliases: ['Current Member'],
                isGlobalPin: true,
            },
        ]);
        expect(snapshot?.edges).toEqual([
            { fromConceptID: 'c-1', edgeType: 'Describes', targetEntityName: 'Members' },
        ]);
        expect(snapshot?.agentNotes).toEqual([
            { id: 'N-1', title: 'Date Formatting', body: 'Use fiscal year start July 1.' },
        ]);
    });
});
