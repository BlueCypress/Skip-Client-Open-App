import 'reflect-metadata';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { UserInfo } from '@memberjunction/core';
import { SkipDataSharingLevel } from '@askskip/types';

let currentLevel: SkipDataSharingLevel = SkipDataSharingLevel.SchemaProfilesAndSampleRows;

vi.mock('../../src/skip-settings.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../src/skip-settings.js')>();
    return {
        ...actual,
        LoadSkipClientSettings: vi.fn(async () => ({
            DataSharingLevel: currentLevel,
            IncludeAgentNotes: true,
        })),
    };
});

vi.mock('../../src/skip-service-user.js', () => ({
    SKIP_SERVICE_EMAIL: 'skip-service@skip.internal',
    FindSkipServiceUser: vi.fn(() => ({ ID: 'svc-1', Email: 'skip-service@skip.internal' }) as unknown as UserInfo),
}));

vi.mock('../../src/sql-catalog-guard.js', () => ({
    CheckSQLAgainstSkipCatalogRules: vi.fn(async () => ({ Allowed: true, Violations: [] })),
}));

vi.mock('@memberjunction/server', () => ({
    AppContext: class {},
    GetReadOnlyProvider: vi.fn(() => ({ PlatformKey: 'sqlserver' })),
    ResolverBase: class {
        protected async CheckAPIKeyScopeAuthorization() {
            return true;
        }
    },
}));

const mockEntityAllowed = vi.fn();
const mockExcludedFields = vi.fn();
vi.mock('../../src/entity-catalog-rules.js', () => ({
    IsEntityAllowedInSkipCatalog: (...args: unknown[]) => mockEntityAllowed(...args),
    GetFieldsExcludedFromSkipCatalog: (...args: unknown[]) => mockExcludedFields(...args),
}));

const mockExecuteFromSpec = vi.fn();
vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        LogError: vi.fn(),
        LogStatus: vi.fn(),
        Metadata: class {
            EntityByName() {
                return {
                    Name: 'Orders',
                    SchemaName: 'dbo',
                    BaseTable: 'Order',
                    BaseView: 'vwOrders',
                    VirtualEntity: false,
                    GetUserPermisions: () => ({ CanRead: true }),
                };
            }
        },
        RunQuery: class {
            ExecuteFromSpec = mockExecuteFromSpec;
        },
    };
});

const mockGetProfile = vi.fn();
vi.mock('../../src/resolvers/entity-profile/entityProfileService.js', () => ({
    EntityProfileService: {
        GetProfile: (...args: unknown[]) => mockGetProfile(...args),
    },
}));

import { ProfileEntityFieldsResolver } from '../../src/resolvers/ProfileEntityFieldsResolver.js';
import { TestAndProfileQuerySQLResolver } from '../../src/resolvers/TestAndProfileQuerySQLResolver.js';

const FAKE_CONTEXT = {
    userPayload: {
        apiKeyHash: 'svc-key-hash',
        userRecord: { ID: 'svc-1', Email: 'skip-service@skip.internal' } as unknown as UserInfo,
    },
    providers: [],
};

const ORDINARY_USER_CONTEXT = {
    userPayload: {
        userRecord: { ID: 'u-1', Email: 'user@example.com', UserRoles: [{ Role: 'UI' }] } as unknown as UserInfo,
    },
    providers: [],
};

const SKIP_ADMIN_CONTEXT = {
    userPayload: {
        userRecord: { ID: 'admin-1', Email: 'admin@example.com', UserRoles: [{ Role: 'Skip Administrator' }] } as unknown as UserInfo,
    },
    providers: [],
};

describe('dataSharingLevel enforcement in client profile resolvers (#69)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentLevel = SkipDataSharingLevel.SchemaProfilesAndSampleRows;
        mockEntityAllowed.mockResolvedValue(true);
        mockExcludedFields.mockResolvedValue(new Set<string>());
    });

    it('ProfileEntityFieldsResolver refuses an entity excluded from the Skip catalog', async () => {
        mockEntityAllowed.mockResolvedValue(false);
        const res = await new ProfileEntityFieldsResolver().ProfileEntityFields({ EntityName: 'Orders' }, FAKE_CONTEXT as never);

        expect(res.Success).toBe(false);
        expect(res.UnavailableReason).toBe('not-authorized');
        expect(mockGetProfile).not.toHaveBeenCalled();
    });

    it('ProfileEntityFieldsResolver leaves out columns excluded from the Skip catalog', async () => {
        mockExcludedFields.mockResolvedValue(new Set(['ssn']));
        mockGetProfile.mockResolvedValue({ EntityName: 'Orders', RowCount: 42, Columns: [{ Name: 'Total' }, { Name: 'SSN' }] });
        const res = await new ProfileEntityFieldsResolver().ProfileEntityFields({ EntityName: 'Orders' }, FAKE_CONTEXT as never);

        expect(res.Success).toBe(true);
        expect(JSON.parse(res.Profile ?? '{}').Columns).toEqual([{ Name: 'Total' }]);
    });

    it('ProfileEntityFieldsResolver returns an error, not a profile, when the catalog rules cannot be read', async () => {
        mockEntityAllowed.mockRejectedValue(new Error('rules could not be read'));
        const res = await new ProfileEntityFieldsResolver().ProfileEntityFields({ EntityName: 'Orders' }, FAKE_CONTEXT as never);

        expect(res.Success).toBe(false);
        expect(res.UnavailableReason).toBe('error');
        expect(mockGetProfile).not.toHaveBeenCalled();
    });

    it('ProfileEntityFieldsResolver returns not-authorized at schema level without calling EntityProfileService', async () => {
        currentLevel = SkipDataSharingLevel.Schema;
        const resolver = new ProfileEntityFieldsResolver();
        const res = await resolver.ProfileEntityFields({ EntityName: 'Orders' }, FAKE_CONTEXT as never);

        expect(res.Success).toBe(false);
        expect(res.UnavailableReason).toBe('not-authorized');
        expect(mockGetProfile).not.toHaveBeenCalled();
    });

    it('ProfileEntityFieldsResolver returns profile at schema-and-profiles level', async () => {
        currentLevel = SkipDataSharingLevel.SchemaAndProfiles;
        mockGetProfile.mockResolvedValue({ EntityName: 'Orders', RowCount: 42, Columns: [] });
        const resolver = new ProfileEntityFieldsResolver();
        const res = await resolver.ProfileEntityFields({ EntityName: 'Orders' }, FAKE_CONTEXT as never);

        expect(res.Success).toBe(true);
        expect(res.Profile).toContain('"RowCount":42');
        expect(mockGetProfile).toHaveBeenCalledTimes(1);
    });

    it('TestAndProfileQuerySQLResolver strips rows and disables profile at schema level', async () => {
        currentLevel = SkipDataSharingLevel.Schema;
        mockExecuteFromSpec.mockResolvedValue({
            Success: true,
            Results: [{ ID: 1, Name: 'Secret' }],
            RowCount: 1,
            ExecutionTime: 12,
        });

        const resolver = new TestAndProfileQuerySQLResolver();
        const res = await resolver.TestAndProfileQuerySQL(
            { SQL: 'SELECT TOP 1 ID, Name FROM dbo.vwOrders', Profile: true },
            FAKE_CONTEXT as never,
        );

        expect(res.Success).toBe(true);
        expect(res.Results).toBeUndefined();
        expect(res.RowCount).toBe(1);
        expect(res.Profile).toBeUndefined();
        expect(res.ProfileUnavailableReason).toBe('not-authorized');
    });

    it('TestAndProfileQuerySQLResolver returns profile but strips rows at schema-and-profiles level', async () => {
        currentLevel = SkipDataSharingLevel.SchemaAndProfiles;
        mockExecuteFromSpec.mockResolvedValue({
            Success: true,
            Results: [
                { ID: 1, Total: 100 },
                { ID: 2, Total: 250 },
            ],
            RowCount: 2,
            ExecutionTime: 15,
        });

        const resolver = new TestAndProfileQuerySQLResolver();
        const res = await resolver.TestAndProfileQuerySQL(
            { SQL: 'SELECT ID, Total FROM dbo.vwOrders', Profile: true },
            FAKE_CONTEXT as never,
        );

        expect(res.Success).toBe(true);
        expect(res.Results).toBeUndefined();
        expect(res.RowCount).toBe(2);
        expect(res.Profile).toBeDefined();
        expect(res.ProfileUnavailableReason).toBeUndefined();
    });

    it('TestAndProfileQuerySQLResolver returns both rows and profile at schema-profiles-and-sample-rows level', async () => {
        currentLevel = SkipDataSharingLevel.SchemaProfilesAndSampleRows;
        mockExecuteFromSpec.mockResolvedValue({
            Success: true,
            Results: [{ ID: 1, Total: 100 }],
            RowCount: 1,
            ExecutionTime: 10,
        });

        const resolver = new TestAndProfileQuerySQLResolver();
        const res = await resolver.TestAndProfileQuerySQL(
            { SQL: 'SELECT ID, Total FROM dbo.vwOrders', Profile: true },
            FAKE_CONTEXT as never,
        );

        expect(res.Success).toBe(true);
        expect(res.Results).toContain('"Total":100');
        expect(res.RowCount).toBe(1);
        expect(res.Profile).toBeDefined();
    });

    it('refuses ordinary signed-in users on ProfileEntityFields and TestAndProfileQuerySQL', async () => {
        const profileRes = await new ProfileEntityFieldsResolver().ProfileEntityFields(
            { EntityName: 'Orders' },
            ORDINARY_USER_CONTEXT as never,
        );
        expect(profileRes.Success).toBe(false);
        expect(profileRes.UnavailableReason).toBe('not-authorized');
        expect(mockGetProfile).not.toHaveBeenCalled();

        const queryRes = await new TestAndProfileQuerySQLResolver().TestAndProfileQuerySQL(
            { SQL: 'SELECT 1' },
            ORDINARY_USER_CONTEXT as never,
        );
        expect(queryRes.Success).toBe(false);
        expect(queryRes.ErrorMessage).toContain('Skip service account or Skip Administrators');
        expect(mockExecuteFromSpec).not.toHaveBeenCalled();
    });

    it('allows Skip Administrators on ProfileEntityFields and clamps MaxRows to 1..1000 on TestAndProfileQuerySQL', async () => {
        mockGetProfile.mockResolvedValue({ EntityName: 'Orders', RowCount: 1, Columns: [{ Name: 'ID' }] });
        const adminProfile = await new ProfileEntityFieldsResolver().ProfileEntityFields(
            { EntityName: 'Orders' },
            SKIP_ADMIN_CONTEXT as never,
        );
        expect(adminProfile.Success).toBe(true);

        mockExecuteFromSpec.mockResolvedValue({ Success: true, Results: [], RowCount: 0, ExecutionTime: 1 });
        await new TestAndProfileQuerySQLResolver().TestAndProfileQuerySQL(
            { SQL: 'SELECT 1', MaxRows: 99999 },
            FAKE_CONTEXT as never,
        );
        expect(mockExecuteFromSpec.mock.calls[0][0].MaxRows).toBe(1000);

        await new TestAndProfileQuerySQLResolver().TestAndProfileQuerySQL(
            { SQL: 'SELECT 1', MaxRows: 0 },
            FAKE_CONTEXT as never,
        );
        expect(mockExecuteFromSpec.mock.calls[1][0].MaxRows).toBe(100);
    });
});
