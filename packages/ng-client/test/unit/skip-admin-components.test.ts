/**
 * @fileoverview Behavioral tests for the four Skip Admin Angular resource components:
 * - Access: open-to-restricted confirmation flow naming roles losing access (no one-click save)
 * - Data Access: preserving unsaved edits in untouched sections when saving one section + app-schema source label
 * - Queries: Promote-as-Copy delegating to `SkipAdmin.PromoteSkipQuery` and surfacing server failures
 * - Settings: displaying `ModelsLoadError` on `GetSkipLocalModelSummaries` failure and passing real `CompositeKey`
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { CompositeKey } from '@memberjunction/core';
import type {
    GetEntityCatalogResolutionOutput,
    GetExposedQueryCategoryResolutionOutput,
    GetSkipLocalModelSummariesOutput,
    PromoteSkipQueryOutput,
} from '@askskip/core-entities';
import { SKIP_ADMIN_ROLE_ID } from '../../src/shared/skip-client-ui.constants.js';

interface MockRemoteOpResult<T> {
    Success: boolean;
    Output?: T;
    ErrorMessage?: string;
}

const mocks = vi.hoisted(() => ({
    currentUser: {
        ID: 'u-admin',
        Type: 'Owner',
        UserRoles: [{ RoleID: 'A7C2F1E8-4B6D-4E9A-8C31-9F5B2D4E7A10', Role: 'Skip Administrator' }],
    },
    entityPerms: {} as Record<string, { CanRead: boolean; CanCreate: boolean; CanUpdate: boolean; CanDelete: boolean }>,
    getEntityObject: vi.fn(),
    runView: vi.fn(),
    runViews: vi.fn(),
    openEntityRecord: vi.fn(),
    execEntityCatalogResolution: vi.fn<() => Promise<MockRemoteOpResult<GetEntityCatalogResolutionOutput>>>(),
    execExposedCategoryResolution: vi.fn<() => Promise<MockRemoteOpResult<GetExposedQueryCategoryResolutionOutput>>>(),
    execPromoteSkipQuery: vi.fn<(input: unknown) => Promise<MockRemoteOpResult<PromoteSkipQueryOutput>>>(),
    execGetLocalModelSummaries: vi.fn<() => Promise<MockRemoteOpResult<GetSkipLocalModelSummariesOutput>>>(),
}));

vi.mock('@memberjunction/ng-shared', () => ({
    BaseResourceComponent: class MockBaseResourceComponent {
        protected navigationService = { OpenEntityRecord: mocks.openEntityRecord };
        ngOnInit(): void {}
        protected NotifyLoadStarted(): void {}
        protected NotifyLoadComplete(): void {}
        protected RefreshView(): void {}
    },
}));

vi.mock('@memberjunction/core', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@memberjunction/core')>()),
    Metadata: class MockMetadata {
        get CurrentUser() {
            return mocks.currentUser;
        }
        get Queries() {
            return [];
        }
        EntityByName(name: string) {
            const perms = mocks.entityPerms[name] ?? {
                CanRead: true,
                CanCreate: true,
                CanUpdate: true,
                CanDelete: true,
            };
            return { GetUserPermisions: () => perms };
        }
        GetEntityObject(entityName: string) {
            return mocks.getEntityObject(entityName);
        }
    },
    RunView: class MockRunView {
        RunView = mocks.runView;
        RunViews = mocks.runViews;
    },
}));

vi.mock('@askskip/core-entities', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@askskip/core-entities')>()),
    GetEntityCatalogResolutionOperation: class {
        Execute(input: unknown) {
            return mocks.execEntityCatalogResolution(input as never);
        }
    },
    GetExposedQueryCategoryResolutionOperation: class {
        Execute() {
            return mocks.execExposedCategoryResolution();
        }
    },
    PromoteSkipQueryOperation: class {
        Execute(input: unknown) {
            return mocks.execPromoteSkipQuery(input);
        }
    },
    GetSkipLocalModelSummariesOperation: class {
        Execute() {
            return mocks.execGetLocalModelSummaries();
        }
    },
}));

import { SkipAdminAccessResourceComponent } from '../../src/admin/access/skip-admin-access-resource.component.js';
import { SkipAdminDataAccessResourceComponent } from '../../src/admin/data-access/skip-admin-data-access-resource.component.js';
import { SkipAdminQueriesResourceComponent } from '../../src/admin/queries/skip-admin-queries-resource.component.js';
import { SkipAdminSettingsResourceComponent } from '../../src/admin/settings/skip-admin-settings-resource.component.js';
import { SKIP_AGENT_ID } from '../../src/admin/access/skip-access.logic.js';

function createFakeWritableEntity() {
    const record: Record<string, unknown> = {
        NewRecord: vi.fn(),
        Load: vi.fn(async () => true),
        Save: vi.fn(async () => true),
        Delete: vi.fn(async () => true),
        LatestResult: null,
    };
    return record;
}

describe('Skip Admin Angular resource component behaviors (#85)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.currentUser = {
            ID: 'u-admin',
            Type: 'Owner',
            UserRoles: [{ RoleID: SKIP_ADMIN_ROLE_ID, Role: 'Skip Administrator' }],
        };
        mocks.entityPerms = {};
    });

    describe('SkipAdminAccessResourceComponent — open-to-restricted confirmation', () => {
        it('requires explicit confirmation naming roles losing access before restricting an open agent', async () => {
            const openAgentRunViews = [
                {
                    Success: true,
                    Results: [
                        { ID: SKIP_AGENT_ID, Name: 'Skip', Description: 'Skip assistant', DriverClass: 'SkipProxyAgent', OwnerUserID: 'u-owner', ParentID: null },
                    ],
                },
                {
                    Success: true,
                    Results: [
                        { ID: 'r-dev', Name: 'Developer' },
                        { ID: 'r-exec', Name: 'Executives' },
                        { ID: 'r-ui', Name: 'UI' },
                    ],
                },
                { Success: true, Results: [] },
            ];
            mocks.runViews.mockResolvedValue(openAgentRunViews);

            const createdEntities: Array<Record<string, unknown>> = [];
            mocks.getEntityObject.mockImplementation(async () => {
                const entity = createFakeWritableEntity();
                createdEntities.push(entity);
                return entity;
            });

            const component = new SkipAdminAccessResourceComponent();
            await component.LoadData();

            expect(component.AgentRows).toHaveLength(1);
            const skipRow = component.AgentRows[0];
            expect(skipRow.HasAnyRestrictions).toBe(false);

            // Check only Executives -> transitions open -> restricted
            component.OnRoleToggle(skipRow.AgentID, 'r-exec', true);
            const diff = component.GetPendingDiff(skipRow);
            expect(diff.TransitionsFromOpenToRestricted).toBe(true);
            expect(diff.RolesLosingAccess).toEqual(['Developer', 'UI']);

            // First click on Save must NOT persist — must open confirmation dialog instead
            component.RequestSave(skipRow);
            expect(component.ConfirmRestrictAgentID).toBe(skipRow.AgentID);
            expect(component.ConfirmOpenAgentID).toBeNull();
            expect(mocks.getEntityObject).not.toHaveBeenCalled();

            // Cancel dismisses confirmation without saving
            component.CancelRestrictConfirmation();
            expect(component.ConfirmRestrictAgentID).toBeNull();
            expect(mocks.getEntityObject).not.toHaveBeenCalled();

            // Trigger confirmation again, then toggle another role -> confirmation resets so stale dialog can't save
            component.RequestSave(skipRow);
            expect(component.ConfirmRestrictAgentID).toBe(skipRow.AgentID);
            component.OnRoleToggle(skipRow.AgentID, 'r-dev', true);
            expect(component.ConfirmRestrictAgentID).toBeNull();
            expect(component.GetPendingDiff(skipRow).RolesLosingAccess).toEqual(['UI']);

            // RequestSave opens confirmation for the updated selection; ConfirmAndSaveRestricted persists
            component.RequestSave(skipRow);
            expect(component.ConfirmRestrictAgentID).toBe(skipRow.AgentID);
            expect(mocks.getEntityObject).not.toHaveBeenCalled();

            component.ConfirmAndSaveRestricted(skipRow);
            await vi.waitFor(() => {
                expect(component.SaveSuccessByAgent.get(skipRow.AgentID)).toContain('Skip');
            });

            expect(createdEntities).toHaveLength(2);
            expect(createdEntities.map((e) => e['RoleID']).sort()).toEqual(['r-dev', 'r-exec']);
            expect(component.ConfirmRestrictAgentID).toBeNull();
        });
    });

    describe('SkipAdminDataAccessResourceComponent — preserving unsaved edits across sections', () => {
        it('preserves pending edits in untouched sections when saving one section and formats app-schema label', async () => {
            let schemaDboOverride: 'inherit' | 'exclude' = 'inherit';
            let entityE2Override: 'inherit' | 'exclude' = 'inherit';
            let fieldF1Override: 'inherit' | 'exclude' = 'inherit';

            mocks.execEntityCatalogResolution.mockImplementation(async () => ({
                Success: true,
                Output: {
                    Schemas: [
                        { TargetKey: '__mj', Name: '__mj', SchemaName: null, EffectiveIncluded: false, InheritedIncluded: false, Source: 'config', OverrideState: 'inherit', OverrideRowID: null },
                        { TargetKey: 'dbo', Name: 'dbo', SchemaName: null, EffectiveIncluded: schemaDboOverride === 'inherit', InheritedIncluded: true, Source: schemaDboOverride === 'exclude' ? 'schema-row' : 'default', OverrideState: schemaDboOverride, OverrideRowID: schemaDboOverride === 'exclude' ? 'sr-dbo' : null },
                        { TargetKey: 'skip_client', Name: 'skip_client', SchemaName: null, EffectiveIncluded: false, InheritedIncluded: false, Source: 'app-schema', OverrideState: 'inherit', OverrideRowID: null },
                    ],
                    Entities: [
                        { TargetKey: 'e-1', Name: 'Members', SchemaName: 'dbo', EffectiveIncluded: true, InheritedIncluded: true, Source: 'default', OverrideState: 'inherit', OverrideRowID: null },
                        { TargetKey: 'e-2', Name: 'Secrets', SchemaName: 'dbo', EffectiveIncluded: entityE2Override === 'inherit', InheritedIncluded: true, Source: entityE2Override === 'exclude' ? 'entity-row' : 'default', OverrideState: entityE2Override, OverrideRowID: entityE2Override === 'exclude' ? 'er-2' : null },
                    ],
                    Fields: [
                        { TargetKey: 'f-1', Name: 'SSN', SchemaName: null, EffectiveIncluded: fieldF1Override === 'inherit', InheritedIncluded: true, Source: fieldF1Override === 'exclude' ? 'field-row' : 'default', OverrideState: fieldF1Override, OverrideRowID: fieldF1Override === 'exclude' ? 'fr-1' : null },
                        { TargetKey: 'f-2', Name: 'Name', SchemaName: null, EffectiveIncluded: true, InheritedIncluded: true, Source: 'default', OverrideState: 'inherit', OverrideRowID: null },
                    ],
                },
            }));

            mocks.getEntityObject.mockImplementation(async (entityName: string) => {
                const entity = createFakeWritableEntity();
                entity['Save'] = vi.fn(async () => {
                    if (entityName === 'Skip Client: Schema Catalog Rules' && entity['SchemaName'] === 'dbo') {
                        schemaDboOverride = 'exclude';
                    } else if (entityName === 'Skip Client: Entity Catalog Rules' && entity['EntityID'] === 'e-2') {
                        entityE2Override = 'exclude';
                    } else if (entityName === 'Skip Client: Entity Field Catalog Rules' && entity['EntityFieldID'] === 'f-1') {
                        fieldF1Override = 'exclude';
                    }
                    return true;
                });
                return entity;
            });

            const component = new SkipAdminDataAccessResourceComponent();
            expect(component.FormatSourceLabel('app-schema')).toBe('Skip Client app schema');

            await component.LoadData();
            await component.InspectEntityFields(component.Entities[0]);

            // Make unsaved edits in all three sections
            component.OnSchemaOverrideChange('dbo', 'exclude');
            component.OnEntityOverrideChange('e-2', 'exclude');
            component.OnFieldOverrideChange('f-1', 'exclude');

            // 1. Save Schemas -> Entities and Fields edits MUST survive
            await component.SaveSchemaOverrides();
            expect(component.SchemaSaveSuccess).toContain('Saved schema');
            expect(component.HasSchemaChanges()).toBe(false);
            expect(component.GetEntityOverride('e-2')).toBe('exclude');
            expect(component.HasEntityChanges()).toBe(true);
            expect(component.GetFieldOverride('f-1')).toBe('exclude');
            expect(component.HasFieldChanges()).toBe(true);

            // 2. Save Entities -> Field edit MUST survive
            await component.SaveEntityOverrides();
            expect(component.EntitySaveSuccess).toContain('Saved entity');
            expect(component.HasEntityChanges()).toBe(false);
            expect(component.GetFieldOverride('f-1')).toBe('exclude');
            expect(component.HasFieldChanges()).toBe(true);

            // 3. Edit a schema again, then save Fields -> new Schema edit MUST survive
            component.OnSchemaOverrideChange('skip_client', 'include');
            await component.SaveFieldOverrides();
            expect(component.FieldSaveSuccess).toContain('Saved field');
            expect(component.HasFieldChanges()).toBe(false);
            expect(component.GetSchemaOverride('skip_client')).toBe('include');
            expect(component.HasSchemaChanges()).toBe(true);

            // 4. Explicit Refresh (LoadData with no ResetSection) clears pending edits
            await component.LoadData();
            expect(component.GetSchemaOverride('skip_client')).toBe('inherit');
            expect(component.HasSchemaChanges()).toBe(false);
        });
    });

    describe('SkipAdminQueriesResourceComponent — server-side Promote-as-Copy', () => {
        it('delegates ConfirmPromote to PromoteSkipQueryOperation and surfaces server failures without clearing the panel', async () => {
            mocks.execExposedCategoryResolution.mockResolvedValue({
                Success: true,
                Output: {
                    Categories: [
                        { CategoryID: 'cat-golden', CategoryPath: 'Golden-Queries', EffectiveExposed: true, InheritedExposed: true, Source: 'default', OverrideState: 'inherit', OverrideRowID: null },
                        { CategoryID: 'cat-skip', CategoryPath: 'Skip/Sales', EffectiveExposed: false, InheritedExposed: false, Source: 'none', OverrideState: 'inherit', OverrideRowID: null },
                    ],
                    UnmatchedConfiguredCategories: [],
                },
            });
            mocks.runView.mockResolvedValue({
                Success: true,
                Results: [
                    { ID: 'q-skip-1', Name: 'Monthly Sales', CategoryID: 'cat-skip', Category: 'Skip/Sales', SQL: 'SELECT 1', SQLDialectID: 'd-1', Status: 'Approved', Reusable: true },
                ],
            });

            const component = new SkipAdminQueriesResourceComponent();
            await component.LoadData();

            const skipRow = component.CatalogView.SkipReviewQueries[0];
            component.StartPromote(skipRow);
            component.PromoteTargetCategoryID = 'cat-golden';
            component.PromoteQueryName = 'Curated Monthly Sales';
            component.PromoteApproveImmediately = true;

            // Failure path: server aborts promote and returns error
            mocks.execPromoteSkipQuery.mockResolvedValueOnce({
                Success: false,
                ErrorMessage: 'Permission save failed; rolled back Pending copy',
            });

            await component.ConfirmPromote();
            expect(mocks.execPromoteSkipQuery).toHaveBeenCalledWith({
                SourceQueryID: 'q-skip-1',
                TargetCategoryID: 'cat-golden',
                Name: 'Curated Monthly Sales',
                ApproveImmediately: true,
            });
            expect(component.PromoteError).toContain('Permission save failed');
            expect(component.PromoteSuccess).toBeNull();
            expect(component.PromotingRow).toBe(skipRow);

            // Happy path: server promotes atomically and component reloads
            mocks.execPromoteSkipQuery.mockResolvedValueOnce({
                Success: true,
                Output: {
                    PromotedQueryID: 'q-new-1',
                    Name: 'Curated Monthly Sales',
                    TargetCategoryID: 'cat-golden',
                    Status: 'Approved',
                    CopiedPermissionCount: 1,
                    CopiedQuerySQLCount: 1,
                },
            });

            await component.ConfirmPromote();
            expect(component.PromoteError).toBeNull();
            expect(component.PromoteSuccess).toContain('Curated Monthly Sales');
            expect(component.PromoteSuccess).toContain('Approved');
            expect(component.PromotingRow).toBeNull();
        });
    });

    describe('SkipAdminSettingsResourceComponent — model load error & typed CompositeKey navigation', () => {
        it('surfaces ModelsLoadError when GetSkipLocalModelSummaries fails and navigates with a real CompositeKey', async () => {
            mocks.runView.mockResolvedValueOnce({ Success: true, Results: [] });
            mocks.execGetLocalModelSummaries.mockResolvedValueOnce({
                Success: false,
                ErrorMessage: 'Failed to load MJ: AI Prompt Models: DB timeout',
            });

            const component = new SkipAdminSettingsResourceComponent();
            await component.LoadData();

            expect(component.LoadError).toBeNull();
            expect(component.SubAgentModels).toEqual([]);
            expect(component.ModelsLoadError).toBe('Failed to load MJ: AI Prompt Models: DB timeout');

            component.OpenPromptRecord('prompt-123');
            expect(mocks.openEntityRecord).toHaveBeenCalledTimes(1);
            const [entityName, key] = mocks.openEntityRecord.mock.calls[0] as [string, CompositeKey];
            expect(entityName).toBe('MJ: AI Prompts');
            expect(key.GetValueByFieldName('ID')).toBe('prompt-123');
        });
    });
});
