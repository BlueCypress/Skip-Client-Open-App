/**
 * @fileoverview `SkipAdmin.GetEntityCatalogResolution` on the server: who may call it, and that it answers from the
 * config, the rule rows and the same resolution the catalog uses.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { IMetadataProvider } from '@memberjunction/core';
import type { SkipEntitiesToSendConfig } from '@askskip/core';

const mocks = vi.hoisted(() => ({
    entityByName: vi.fn(),
    entitiesToSend: undefined as SkipEntitiesToSendConfig | undefined,
    loadRules: vi.fn(),
}));

vi.mock('@memberjunction/core', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@memberjunction/core')>()),
    Metadata: class {
        EntityByName(name: string) {
            return mocks.entityByName(name);
        }
    },
}));

vi.mock('@askskip/core', () => ({
    getSkipConfig: () => ({ entitiesToSend: mocks.entitiesToSend }),
}));

vi.mock('../../src/skip-service-user.js', () => ({ GetSkipServiceUser: vi.fn() }));

vi.mock('../../src/entity-catalog-rules.js', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../src/entity-catalog-rules.js')>()),
    LoadEntityCatalogRules: mocks.loadRules,
}));

import { BaseRemotableOperation, UserInfo } from '@memberjunction/core';
import { MJGlobal } from '@memberjunction/global';
import { GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY, SKIP_ADMINISTRATOR_ROLE_ID, type GetEntityCatalogResolutionInput } from '@askskip/core-entities';
import { GetEntityCatalogResolutionOperationServer } from '../../src/operations/GetEntityCatalogResolutionOperationServer.js';

const ADMIN = new UserInfo(undefined, {
    ID: 'u-admin',
    Email: 'admin@example.org',
    UserRoles: [{ RoleID: SKIP_ADMINISTRATOR_ROLE_ID, Role: 'Skip Administrator' }],
});
const NON_ADMIN = new UserInfo(undefined, { ID: 'u-dev', Email: 'dev@example.org', UserRoles: [{ RoleID: 'r-dev', Role: 'Developer' }] });
const PROVIDER = {
    Entities: [
        { ID: 'E-MEMBERS', Name: 'Members', SchemaName: 'dbo', ScopeDefault: null, Fields: [
            { ID: 'F-NAME', Name: 'Name', ScopeDefault: null },
            { ID: 'F-SSN', Name: 'SSN', ScopeDefault: null },
            { ID: 'F-INTERNAL', Name: 'Internal', ScopeDefault: 'Users' },
        ] },
        { ID: 'E-SALARIES', Name: 'Salaries', SchemaName: 'hr', ScopeDefault: null, Fields: [] },
        { ID: 'E-SETTINGS', Name: 'Skip Client: Settings', SchemaName: 'skip_client', ScopeDefault: null, Fields: [] },
        { ID: 'E-TAGS', Name: 'MJ: Tags', SchemaName: '__mj', ScopeDefault: null, Fields: [] },
        { ID: 'E-USERS', Name: 'MJ: Users', SchemaName: '__mj', ScopeDefault: null, Fields: [] },
    ],
} as unknown as IMetadataProvider;

function execute(input: GetEntityCatalogResolutionInput = {}, user: UserInfo = ADMIN) {
    return new GetEntityCatalogResolutionOperationServer().ExecuteServer(input, { provider: PROVIDER, user, emitProgress: () => undefined });
}

/** The caller's read permission on each rule entity; `denied` names the ones it cannot read. */
function grantRead(denied: string[] = []): void {
    mocks.entityByName.mockImplementation((name: string) => ({ GetUserPermisions: () => ({ CanRead: !denied.includes(name) }) }));
}

describe('SkipAdmin.GetEntityCatalogResolution (server)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.entitiesToSend = { excludeSchemas: ['__mj'], includeEntitiesFromExcludedSchemas: ['MJ: Tags'] };
        mocks.loadRules.mockResolvedValue({ SchemaRules: [], EntityRules: [], FieldRules: [] });
        grantRead();
    });

    it('is the class MJ dispatches for the operation key', () => {
        const registration = MJGlobal.Instance.ClassFactory.GetRegistration(BaseRemotableOperation, GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY);
        expect(registration?.SubClass).toBe(GetEntityCatalogResolutionOperationServer);
    });

    it('refuses a caller who cannot read all three rule entities, without loading anything', async () => {
        grantRead(['Skip Client: Entity Field Catalog Rules']);
        const denied = await execute();
        expect(denied.Success).toBe(false);
        expect(denied.Output).toBeUndefined();

        mocks.entityByName.mockReturnValue(undefined);
        expect((await execute()).Success).toBe(false);
        expect(mocks.loadRules).not.toHaveBeenCalled();
    });

    it('refuses a caller without the Skip Administrator role, without loading anything', async () => {
        const denied = await execute({}, NON_ADMIN);
        expect(denied.Success).toBe(false);
        expect(denied.Output).toBeUndefined();
        expect(mocks.loadRules).not.toHaveBeenCalled();
    });

    it('resolves schemas and entities from the config and excludes skip_client with app-schema when no rows exist', async () => {
        const result = await execute();
        expect(result.Success).toBe(true);
        expect(result.Output?.Schemas.map((s) => [s.Name, s.EffectiveIncluded, s.Source, s.OverrideState])).toEqual([
            ['__mj', false, 'config', 'inherit'],
            ['dbo', true, 'default', 'inherit'],
            ['hr', true, 'default', 'inherit'],
            ['skip_client', false, 'app-schema', 'inherit'],
        ]);
        expect(result.Output?.Entities.map((e) => [e.Name, e.EffectiveIncluded, e.Source])).toEqual([
            ['MJ: Tags', true, 'config'],
            ['MJ: Users', false, 'config'],
            ['Members', true, 'default'],
            ['Salaries', true, 'default'],
            ['Skip Client: Settings', false, 'app-schema'],
        ]);
        expect(result.Output?.Fields).toEqual([]);
    });

    it('includes skip_client schema and entities consistently when an explicit skip_client schema Include row exists', async () => {
        mocks.loadRules.mockResolvedValue({
            SchemaRules: [{ ID: 'sr-skip', SchemaName: 'skip_client', IsIncluded: true }],
            EntityRules: [],
            FieldRules: [],
        });

        const result = await execute();
        expect(result.Success).toBe(true);
        const skipSchema = result.Output?.Schemas.find((s) => s.Name === 'skip_client');
        expect(skipSchema).toMatchObject({
            EffectiveIncluded: true,
            InheritedIncluded: false,
            Source: 'schema-row',
            OverrideState: 'include',
            OverrideRowID: 'sr-skip',
        });
        const settingsEntity = result.Output?.Entities.find((e) => e.Name === 'Skip Client: Settings');
        expect(settingsEntity).toMatchObject({
            EffectiveIncluded: true,
            InheritedIncluded: true,
            Source: 'schema-row',
            OverrideState: 'inherit',
            OverrideRowID: null,
        });
    });

    it('applies rule rows on top and reports each row', async () => {
        mocks.loadRules.mockResolvedValue({
            SchemaRules: [{ ID: 'sr-hr', SchemaName: 'HR', IsIncluded: false }],
            EntityRules: [{ ID: 'er-users', EntityID: 'e-users', IsIncluded: true }],
            FieldRules: [],
        });

        const result = await execute();
        const hr = result.Output?.Schemas.find((s) => s.Name === 'hr');
        expect(hr).toMatchObject({ EffectiveIncluded: false, InheritedIncluded: true, Source: 'schema-row', OverrideState: 'exclude', OverrideRowID: 'sr-hr' });
        const byName = new Map(result.Output?.Entities.map((e) => [e.Name, e]));
        expect(byName.get('Salaries')).toMatchObject({ EffectiveIncluded: false, Source: 'schema-row', OverrideState: 'inherit', OverrideRowID: null });
        expect(byName.get('MJ: Users')).toMatchObject({ EffectiveIncluded: true, InheritedIncluded: false, Source: 'entity-row', OverrideState: 'include', OverrideRowID: 'er-users' });
    });

    it('returns the fields of the requested entity only', async () => {
        mocks.loadRules.mockResolvedValue({ SchemaRules: [], EntityRules: [], FieldRules: [{ ID: 'fr-ssn', EntityFieldID: 'f-ssn', IsIncluded: false }] });

        const result = await execute({ EntityID: 'e-members' });
        expect(result.Output?.Fields.map((f) => [f.Name, f.EffectiveIncluded, f.Source, f.OverrideState, f.OverrideRowID])).toEqual([
            ['Name', true, 'default', 'inherit', null],
            ['SSN', false, 'field-row', 'exclude', 'fr-ssn'],
            ['Internal', false, 'scope-default', 'inherit', null],
        ]);
        expect((await execute({ EntityID: 'no-such-entity' })).Output?.Fields).toEqual([]);
    });
});
