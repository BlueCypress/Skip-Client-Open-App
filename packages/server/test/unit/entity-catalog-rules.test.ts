import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { UserInfo } from '@memberjunction/core';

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
    InvalidateEntityCatalogRulesCache,
    LoadEntityCatalogRules,
    ResetEntityCatalogRulesStateForTests,
} from '../../src/entity-catalog-rules.js';

const FAKE_SVC = { ID: 'svc-1', Email: 'skip-service@skip.internal' } as unknown as UserInfo;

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
        expect(afterError).toEqual(a);
        expect(mockLogError).toHaveBeenCalledTimes(1);
    });
});
