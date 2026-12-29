import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BaseEntity, BaseEntityEvent, UserInfo } from '@memberjunction/core';
import { SKIP_ADMINISTRATOR_ROLE_ID } from '@askskip/core-entities/skip-admin';
import {
    HandleSkipEntityLifecycleEventSync,
    WithExponentialBackoff,
} from '../../src/skip-membership-sync.js';
import {
    CallSkipAdminAPI,
    SKIP_SIGNING_PUBLIC_KEY_HEADER,
} from '../../src/skip-admin-client.js';
import {
    EnsureSkipCallbackSigningKeyRing,
    ResetSkipCallbackSigningKeyRingForTests,
} from '../../src/skip-callback-tokens.js';

vi.mock('@memberjunction/sqlserver-dataprovider', () => ({
    UserCache: {
        Instance: {
            GetSystemUser: () => ({ ID: 'SYS-1', Email: 'sys@mj.local' } as unknown as UserInfo),
            Users: [],
        },
    },
}));

describe('HandleSkipEntityLifecycleEventSync (`H7`)', () => {
    it('captures RoleID and UserID synchronously from OldValues on MJ: User Roles delete even after BaseEntity clears fields', async () => {
        const onRoleChange = vi.fn().mockResolvedValue(undefined);

        // Simulate MJ 6.2.2 BaseEntity.Delete() where OldValues holds deleted values and entity.Get() returns null
        const wipedEntity = {
            EntityInfo: { Name: 'MJ: User Roles' },
            Get: () => null,
        } as unknown as BaseEntity;

        const deleteEvent = {
            type: 'delete',
            baseEntity: wipedEntity,
            payload: {
                OldValues: [
                    { Key: 'RoleID', Value: SKIP_ADMINISTRATOR_ROLE_ID.toLowerCase() },
                    { Key: 'UserID', Value: 'USER-99' },
                ],
            },
        } as unknown as BaseEntityEvent;

        HandleSkipEntityLifecycleEventSync(deleteEvent, { onRoleChange });
        expect(onRoleChange).toHaveBeenCalledWith('USER-99', false);
    });

    it('fires deactivation hook ONLY when IsActive is in ChangedFieldNames and new IsActive is false (`H7.1`)', () => {
        const onUserDeactivated = vi.fn().mockResolvedValue(undefined);

        const inactiveUserEntity = {
            EntityInfo: { Name: 'MJ: Users' },
            Get: (field: string) => (field === 'IsActive' ? false : field === 'Email' ? 'former@acme.org' : null),
        } as unknown as BaseEntity;

        // Editing Name on an already-inactive user -> must NOT fire deactivation!
        HandleSkipEntityLifecycleEventSync(
            {
                type: 'save',
                saveSubType: 'update',
                ChangedFieldNames: ['Name'],
                baseEntity: inactiveUserEntity,
            } as unknown as BaseEntityEvent,
            { onUserDeactivated },
        );
        expect(onUserDeactivated).not.toHaveBeenCalled();

        // IsActive changed to false -> fires deactivation!
        HandleSkipEntityLifecycleEventSync(
            {
                type: 'save',
                saveSubType: 'update',
                ChangedFieldNames: ['IsActive'],
                baseEntity: inactiveUserEntity,
            } as unknown as BaseEntityEvent,
            { onUserDeactivated },
        );
        expect(onUserDeactivated).toHaveBeenCalledWith('former@acme.org');
    });

    it('retries transient hook failures with backoff and resolves when a retry succeeds', async () => {
        let calls = 0;
        const result = await WithExponentialBackoff(
            async () => {
                calls += 1;
                if (calls < 3) throw new Error('temporary 503');
                return 'ok';
            },
            'TestHook',
            [1, 1],
        );
        expect(result).toBe('ok');
        expect(calls).toBe(3);
    });
});

describe('CallSkipAdminAPI (`C4` / Q2 Option A)', () => {
    const originalFetch = globalThis.fetch;

    beforeEach(async () => {
        ResetSkipCallbackSigningKeyRingForTests(null);
        await EnsureSkipCallbackSigningKeyRing();
    });

    afterEach(() => {
        globalThis.fetch = originalFetch;
    });

    it('attaches X-API-Key, ES256 x-skip-admin-token, and retries once with x-skip-signing-public-key on HTTP 428', async () => {
        const seenHeaders: Array<Record<string, string>> = [];
        let callCount = 0;
        globalThis.fetch = vi.fn(async (_url, init) => {
            callCount += 1;
            const hdrs = (init?.headers ?? {}) as Record<string, string>;
            seenHeaders.push({ ...hdrs });
            if (callCount === 1) {
                // Confirm first unconfirmed call sends public key header, then simulate 428 on a second unpinned replica
                return new Response(JSON.stringify({ code: 'missing_signing_key', message: 'Send public key' }), {
                    status: 428,
                });
            }
            return new Response(JSON.stringify({ members: [] }), { status: 200 });
        }) as typeof fetch;

        const out = await CallSkipAdminAPI<{ members: unknown[] }>({
            method: 'GET',
            path: '/members',
            actingUser: { email: 'admin@acme.org', mjUserID: 'ADMIN-1' },
            apiKeyOverride: 'skip-test-key',
        });

        expect(out).toEqual({ members: [] });
        expect(callCount).toBe(2);
        expect(seenHeaders[1]['X-API-Key']).toBe('skip-test-key');
        expect(seenHeaders[1]['x-skip-admin-token']).toMatch(/^eyJ/);
        expect(seenHeaders[1][SKIP_SIGNING_PUBLIC_KEY_HEADER]).toBeTruthy();
    });
});
