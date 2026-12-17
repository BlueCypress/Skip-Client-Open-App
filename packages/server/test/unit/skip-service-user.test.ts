import { describe, it, expect, beforeEach } from 'vitest';
import { UserCache } from '@memberjunction/sqlserver-dataprovider';
import type { UserInfo } from '@memberjunction/core';
import { FindSkipServiceUser, GetSkipServiceUser, SKIP_SERVICE_EMAIL } from '../../src/skip-service-user.js';

describe('GetSkipServiceUser (#64)', () => {
    const fakeServiceUser = {
        ID: '0199FC9E-1468-57FC-8A4E-EF1131DA76EB',
        Email: SKIP_SERVICE_EMAIL,
        Name: 'Skip Service Account',
    } as unknown as UserInfo;

    beforeEach(() => {
        (UserCache as unknown as { _instance?: { Users: UserInfo[] } })._instance = { Users: [] };
    });

    it('returns the Skip Service Account when present (case-insensitive email)', () => {
        Object.defineProperty(UserCache, 'Instance', {
            configurable: true,
            get: () => ({
                Users: [
                    { ID: 'other', Email: 'admin@example.com' } as unknown as UserInfo,
                    { ...fakeServiceUser, Email: 'Skip-Service@Skip.Internal' } as unknown as UserInfo,
                ],
            }),
        });

        expect(FindSkipServiceUser()?.ID).toBe(fakeServiceUser.ID);
        expect(GetSkipServiceUser().ID).toBe(fakeServiceUser.ID);
    });

    it('throws loudly when the Skip Service Account is missing from UserCache', () => {
        Object.defineProperty(UserCache, 'Instance', {
            configurable: true,
            get: () => ({
                Users: [{ ID: 'other', Email: 'admin@example.com' } as unknown as UserInfo],
            }),
        });

        expect(FindSkipServiceUser()).toBeUndefined();
        expect(() => GetSkipServiceUser()).toThrow(SKIP_SERVICE_EMAIL);
    });
});
