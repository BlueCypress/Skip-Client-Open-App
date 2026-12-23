import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EntityFieldInfo, UserInfo } from '@memberjunction/core';

const mockRunViews = vi.fn();
const mockEntityByName = vi.fn();
const mockLogError = vi.fn();
const mockGetSkipServiceUser = vi.fn();

vi.mock('@memberjunction/core', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@memberjunction/core')>();
    return {
        ...actual,
        LogError: (...args: unknown[]) => mockLogError(...args),
        Metadata: class {
            EntityByName(name: string) {
                return mockEntityByName(name);
            }
        },
        RunView: class {
            RunViews = mockRunViews;
        },
    };
});

vi.mock('../../src/skip-service-user.js', () => ({
    SKIP_SERVICE_EMAIL: 'skip-service@skip.internal',
    GetSkipServiceUser: () => mockGetSkipServiceUser(),
}));

import {
    EMPTY_ENTITY_CATALOG_RULES,
    EvaluateEntityInclusion,
    EvaluateFieldInclusion,
    EvaluateSchemaInclusion,
    GetFieldsExcludedFromSkipCatalog,
    InvalidateEntityCatalogRulesCache,
    LoadEntityCatalogRules,
    ResetEntityCatalogRulesStateForTests,
} from '../../src/entity-catalog-rules.js';

const FAKE_SVC = new UserInfo(undefined, { ID: 'svc-1', Email: 'skip-service@skip.internal' });

describe('entity-catalog-rules (#24)', () => {
    beforeEach(() => {
        ResetEntityCatalogRulesStateForTests();
        vi.clearAllMocks();
        mockEntityByName.mockReturnValue({ Name: 'Installed' });
        mockGetSkipServiceUser.mockReturnValue(FAKE_SVC);
    });

    it('follows exact entity precedence: Entity row > Schema row > config > ScopeDefault > default', () => {
        const entity = { ID: 'e-1', Name: 'Users', SchemaName: '__mj', ScopeDefault: 'UI' };
        const config = { excludeSchemas: ['__mj'], includeEntitiesFromExcludedSchemas: [] };

        // Config excludes __mj
        expect(EvaluateEntityInclusion(entity, EMPTY_ENTITY_CATALOG_RULES, config)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'config',
        });

        // Schema row overrides config
        const schemaOverride = { ...EMPTY_ENTITY_CATALOG_RULES, SchemaRules: [{ SchemaName: '__mj', IsIncluded: true }] };
        expect(EvaluateEntityInclusion(entity, schemaOverride, config)).toEqual({
            Included: true,
            InheritedIncluded: true,
            Source: 'schema-row',
        });

        // Entity row overrides Schema row
        const entityOverride = {
            ...schemaOverride,
            EntityRules: [{ EntityID: 'e-1', IsIncluded: false }],
        };
        expect(EvaluateEntityInclusion(entity, entityOverride, config)).toEqual({
            Included: false,
            InheritedIncluded: true,
            Source: 'entity-row',
        });

        // ScopeDefault applies when not overridden by schema/entity/config
        const appEntity = { ID: 'e-2', Name: 'Secrets', SchemaName: 'dbo', ScopeDefault: 'UI' };
        expect(EvaluateEntityInclusion(appEntity, EMPTY_ENTITY_CATALOG_RULES, config)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'scope-default',
        });
    });

    it('excludes skip_client entities and schema by default even when skip.config.cjs only excludes __mj, and allows explicit overrides', () => {
        const settingEntity = { ID: 'e-setting', Name: 'Skip Client: Settings', SchemaName: 'skip_client', ScopeDefault: null };
        const upperSchemaEntity = { ID: 'e-upper', Name: 'Skip Client: Rules', SchemaName: 'SKIP_CLIENT', ScopeDefault: null };
        const existingInstallConfig = { excludeSchemas: ['__mj'], includeEntitiesFromExcludedSchemas: [] };

        // Excluded with no DB rows and no config
        expect(EvaluateEntityInclusion(settingEntity, EMPTY_ENTITY_CATALOG_RULES, undefined)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'app-schema',
        });
        expect(EvaluateSchemaInclusion('skip_client', EMPTY_ENTITY_CATALOG_RULES, undefined)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'app-schema',
        });

        // Still excluded with an existing skip.config.cjs that only excludes ['__mj'] (case-insensitively)
        expect(EvaluateEntityInclusion(settingEntity, EMPTY_ENTITY_CATALOG_RULES, existingInstallConfig)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'app-schema',
        });
        expect(EvaluateEntityInclusion(upperSchemaEntity, EMPTY_ENTITY_CATALOG_RULES, existingInstallConfig)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'app-schema',
        });
        expect(EvaluateSchemaInclusion('SKIP_CLIENT', EMPTY_ENTITY_CATALOG_RULES, existingInstallConfig)).toEqual({
            Included: false,
            InheritedIncluded: false,
            Source: 'app-schema',
        });

        // Explicit schema Include row overrides the default app-schema exclusion
        const schemaIncluded = {
            ...EMPTY_ENTITY_CATALOG_RULES,
            SchemaRules: [{ SchemaName: 'skip_client', IsIncluded: true }],
        };
        expect(EvaluateEntityInclusion(settingEntity, schemaIncluded, existingInstallConfig)).toEqual({
            Included: true,
            InheritedIncluded: true,
            Source: 'schema-row',
        });
        expect(EvaluateSchemaInclusion('skip_client', schemaIncluded, existingInstallConfig)).toEqual({
            Included: true,
            InheritedIncluded: false,
            Source: 'schema-row',
        });

        // Explicit entity Include row overrides the default app-schema exclusion without a schema row
        const entityIncluded = {
            ...EMPTY_ENTITY_CATALOG_RULES,
            EntityRules: [{ EntityID: 'e-setting', IsIncluded: true }],
        };
        expect(EvaluateEntityInclusion(settingEntity, entityIncluded, existingInstallConfig)).toEqual({
            Included: true,
            InheritedIncluded: false,
            Source: 'entity-row',
        });
    });

    it('follows exact field precedence: Field row > ScopeDefault > default', () => {
        const ssnField = { ID: 'f-ssn', ScopeDefault: 'All' };
        expect(EvaluateFieldInclusion(ssnField, EMPTY_ENTITY_CATALOG_RULES)).toEqual({
            Included: true,
            InheritedIncluded: true,
            Source: 'scope-default',
        });

        const excluded = { ...EMPTY_ENTITY_CATALOG_RULES, FieldRules: [{ EntityFieldID: 'f-ssn', IsIncluded: false }] };
        expect(EvaluateFieldInclusion(ssnField, excluded)).toEqual({
            Included: false,
            InheritedIncluded: true,
            Source: 'field-row',
        });
    });

    it('loads via GetSkipServiceUser, deduplicates concurrent calls, and retains last known good on error', async () => {
        mockRunViews.mockResolvedValueOnce([
            { Success: true, Results: [{ ID: 'sr-1', SchemaName: 'hr', IsIncluded: 0 }] },
            { Success: true, Results: [{ ID: 'er-1', EntityID: 'e-1', IsIncluded: 1 }] },
            { Success: true, Results: [{ ID: 'fr-1', EntityFieldID: 'f-1', IsIncluded: 0 }] },
        ]);

        const [a, b] = await Promise.all([
            LoadEntityCatalogRules({ CacheTtlMs: 60_000 }),
            LoadEntityCatalogRules({ CacheTtlMs: 60_000 }),
        ]);
        expect(mockRunViews).toHaveBeenCalledTimes(1);
        expect(a).toEqual(b);
        expect(a.SchemaRules).toEqual([{ ID: 'sr-1', SchemaName: 'hr', IsIncluded: false }]);
        expect(a.EntityRules).toEqual([{ ID: 'er-1', EntityID: 'e-1', IsIncluded: true }]);
        expect(a.FieldRules).toEqual([{ ID: 'fr-1', EntityFieldID: 'f-1', IsIncluded: false }]);

        InvalidateEntityCatalogRulesCache();
        mockRunViews.mockRejectedValueOnce(new Error('DB unreachable'));
        const afterError = await LoadEntityCatalogRules({ CacheTtlMs: 60_000 });
        expect(afterError).toBe(a);
        expect(mockLogError).toHaveBeenCalledTimes(1);
    });

    it('throws when the rules cannot be read and none were read before, instead of sending an unfiltered catalog', async () => {
        mockRunViews.mockRejectedValueOnce(new Error('DB unreachable'));
        await expect(LoadEntityCatalogRules()).rejects.toThrow(/could not be read.*DB unreachable/);

        mockRunViews.mockResolvedValueOnce([{ Success: false, ErrorMessage: 'denied' }, { Success: true, Results: [] }, { Success: true, Results: [] }]);
        await expect(LoadEntityCatalogRules()).rejects.toThrow(/denied/);

        mockGetSkipServiceUser.mockImplementationOnce(() => { throw new Error('no service account'); });
        await expect(LoadEntityCatalogRules()).rejects.toThrow(/no service account/);
        expect(mockLogError).toHaveBeenCalledTimes(3);
    });

    it('returns no rules, without reading, while the rule entities are not installed', async () => {
        mockEntityByName.mockReturnValue(undefined);
        expect(await LoadEntityCatalogRules()).toBe(EMPTY_ENTITY_CATALOG_RULES);
        expect(mockRunViews).not.toHaveBeenCalled();
    });

    it('returns the same object while the rows are unchanged and a new one when they change', async () => {
        const rows = (included: boolean) => [
            { Success: true, Results: [{ ID: 'sr-1', SchemaName: 'hr', IsIncluded: included }] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
        ];
        mockRunViews.mockResolvedValueOnce(rows(false)).mockResolvedValueOnce(rows(false)).mockResolvedValueOnce(rows(true));

        const first = await LoadEntityCatalogRules({ CacheTtlMs: 0 });
        const second = await LoadEntityCatalogRules({ CacheTtlMs: 0 });
        const third = await LoadEntityCatalogRules({ CacheTtlMs: 0 });
        expect(second).toBe(first);
        expect(third).not.toBe(first);
        expect(third.SchemaRules[0].IsIncluded).toBe(true);
    });

    it('does not cache a load that an invalidation overtook', async () => {
        let release: (value: unknown) => void = () => undefined;
        mockRunViews.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
        const stale = LoadEntityCatalogRules({ CacheTtlMs: 60_000 });
        InvalidateEntityCatalogRulesCache();
        release([{ Success: true, Results: [] }, { Success: true, Results: [] }, { Success: true, Results: [] }]);
        await stale;

        mockRunViews.mockResolvedValueOnce([
            { Success: true, Results: [{ ID: 'sr-1', SchemaName: 'hr', IsIncluded: false }] },
            { Success: true, Results: [] },
            { Success: true, Results: [] },
        ]);
        const fresh = await LoadEntityCatalogRules({ CacheTtlMs: 60_000 });
        expect(fresh.SchemaRules).toHaveLength(1);
    });

    it('lists the fields a resolver must leave out', async () => {
        mockRunViews.mockResolvedValueOnce([
            { Success: true, Results: [] },
            { Success: true, Results: [] },
            { Success: true, Results: [{ ID: 'fr-1', EntityFieldID: 'F-SSN', IsIncluded: false }, { ID: 'fr-2', EntityFieldID: 'F-NOTES', IsIncluded: true }] },
        ]);
        const excluded = await GetFieldsExcludedFromSkipCatalog({
            Fields: [
                new EntityFieldInfo({ ID: 'f-ssn', Name: 'SSN', ScopeDefault: null }),
                new EntityFieldInfo({ ID: 'f-notes', Name: 'Notes', ScopeDefault: 'Users' }),
                new EntityFieldInfo({ ID: 'f-internal', Name: 'Internal', ScopeDefault: 'Users' }),
                new EntityFieldInfo({ ID: 'f-name', Name: 'Name', ScopeDefault: null }),
            ],
        });
        expect([...excluded].sort()).toEqual(['internal', 'ssn']);
    });
});
