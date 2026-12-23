/**
 * @fileoverview Behavioral tests for the four Skip Admin Angular resource components:
 * - Access: open-to-restricted confirmation flow naming roles losing access (no one-click save)
 * - Data Access: preserving unsaved edits in untouched sections when saving one section + app-schema source label
 * - Queries: Promote-as-Copy delegating to `SkipAdmin.PromoteSkipQuery` and surfacing server failures
 * - Settings: displaying `ModelsLoadError` on `GetSkipLocalModelSummaries` failure and passing real `CompositeKey`
 * - Saves keep unsaved edits elsewhere (Access per agent, Queries across promote/delete) and, after a partly failed
 *   save, keep the rows that were not written and say exactly what was saved (Access, Data Access, Settings)
 * - Data Access drops stale fields responses and keeps field edits per entity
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
                    Warnings: [],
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

    describe('SkipAdminAccessResourceComponent — saving one agent keeps the others\' edits; partial failures say what was saved', () => {
        it('resets only the saved agent, keeps other agents pending, and reports a partly failed save precisely', async () => {
            const perms: Array<Record<string, unknown>> = [
                { ID: 'p-1', AgentID: SKIP_AGENT_ID, RoleID: 'r-dev', UserID: null, CanView: false, CanRun: true, CanEdit: false, CanDelete: false },
                { ID: 'p-2', AgentID: 'a-sub', RoleID: 'r-dev', UserID: null, CanView: false, CanRun: true, CanEdit: false, CanDelete: false },
            ];
            let nextPermID = 3;
            mocks.runViews.mockImplementation(async () => [
                {
                    Success: true,
                    Results: [
                        { ID: SKIP_AGENT_ID, Name: 'Skip', Description: null, DriverClass: 'SkipProxyAgent', OwnerUserID: null, ParentID: null },
                        { ID: 'a-sub', Name: 'Skip Local Data', Description: null, DriverClass: 'LoopAgent', OwnerUserID: null, ParentID: SKIP_AGENT_ID },
                    ],
                },
                {
                    Success: true,
                    Results: [
                        { ID: 'r-dev', Name: 'Developer' },
                        { ID: 'r-exec', Name: 'Executives' },
                        { ID: 'r-fin', Name: 'Finance' },
                        { ID: 'r-ui', Name: 'UI' },
                    ],
                },
                { Success: true, Results: perms.map((p) => ({ ...p })) },
            ]);
            mocks.getEntityObject.mockImplementation(async () => {
                const entity = createFakeWritableEntity();
                entity['Save'] = vi.fn(async () => {
                    if (entity['RoleID'] === 'r-ui') {
                        entity['LatestResult'] = { CompleteMessage: 'UI save rejected' };
                        return false;
                    }
                    perms.push({ ID: `p-${nextPermID++}`, AgentID: entity['AgentID'], RoleID: entity['RoleID'], UserID: null, CanView: false, CanRun: true, CanEdit: false, CanDelete: false });
                    return true;
                });
                return entity;
            });

            const component = new SkipAdminAccessResourceComponent();
            await component.LoadData();
            const row = (agentId: string) => component.AgentRows.find((r) => r.AgentID === agentId)!;

            // Unsaved edits on both agents; save only Skip.
            component.OnRoleToggle('a-sub', 'r-exec', true);
            component.OnRoleToggle(SKIP_AGENT_ID, 'r-exec', true);
            component.RequestSave(row(SKIP_AGENT_ID));
            await vi.waitFor(() => expect(component.SaveSuccessByAgent.get(SKIP_AGENT_ID)).toBeDefined());

            expect(component.HasPendingChanges(row(SKIP_AGENT_ID))).toBe(false);
            expect(component.IsRoleSelected(SKIP_AGENT_ID, 'r-exec')).toBe(true);
            // The sub-agent's unsaved selection survived the reload.
            expect(component.IsRoleSelected('a-sub', 'r-exec')).toBe(true);
            expect(component.HasPendingChanges(row('a-sub'))).toBe(true);

            // Partly failed save: Finance is created, UI is rejected.
            component.OnRoleToggle(SKIP_AGENT_ID, 'r-fin', true);
            component.OnRoleToggle(SKIP_AGENT_ID, 'r-ui', true);
            component.RequestSave(row(SKIP_AGENT_ID));
            await vi.waitFor(() => expect(component.SaveErrorByAgent.get(SKIP_AGENT_ID)).toBeDefined());

            expect(component.SaveErrorByAgent.get(SKIP_AGENT_ID)).toBe(
                'Saved Finance; failed on UI: UI save rejected. "Skip" is now restricted to: Developer, Executives, Finance.',
            );
            // The failed role stays selected so the admin can retry just that row.
            expect(component.IsRoleSelected(SKIP_AGENT_ID, 'r-ui')).toBe(true);
            expect(component.GetPendingDiff(row(SKIP_AGENT_ID)).ToCreate.map((c) => c.RoleID)).toEqual(['r-ui']);
            expect(component.HasPendingChanges(row('a-sub'))).toBe(true);

            // Header Refresh discards every unsaved selection.
            await component.LoadData();
            expect(component.HasPendingChanges(row('a-sub'))).toBe(false);
            expect(component.HasPendingChanges(row(SKIP_AGENT_ID))).toBe(false);
        });

        it('shows an open agent as runnable by everyone until a role is checked, without writing anything', async () => {
            mocks.runViews.mockResolvedValue([
                { Success: true, Results: [{ ID: SKIP_AGENT_ID, Name: 'Skip', DriverClass: 'SkipProxyAgent', ParentID: null }] },
                { Success: true, Results: [{ ID: 'r-dev', Name: 'Developer' }, { ID: 'r-ui', Name: 'UI' }] },
                { Success: true, Results: [] },
            ]);

            const component = new SkipAdminAccessResourceComponent();
            await component.LoadData();
            const skipRow = component.AgentRows[0];

            expect(component.ShowsOpenToEveryone(skipRow)).toBe(true);
            expect(component.HasPendingChanges(skipRow)).toBe(false);

            component.OnRoleToggle(skipRow.AgentID, 'r-dev', true);
            expect(component.ShowsOpenToEveryone(skipRow)).toBe(false);
            component.OnRoleToggle(skipRow.AgentID, 'r-dev', false);
            expect(component.ShowsOpenToEveryone(skipRow)).toBe(true);
            expect(mocks.getEntityObject).not.toHaveBeenCalled();
        });
    });

    describe('SkipAdminDataAccessResourceComponent — field requests and per-entity pending edits', () => {
        const entityRow = (id: string, name: string) => ({
            TargetKey: id, Name: name, SchemaName: 'dbo', EffectiveIncluded: true, InheritedIncluded: true,
            Source: 'default' as const, OverrideState: 'inherit' as const, OverrideRowID: null,
        });

        it('drops a stale fields response, keeps field edits per entity, and saves only the shown entity\'s fields', async () => {
            const fieldStates = new Map<string, 'inherit' | 'exclude'>();
            const fieldsFor = (entityId: string) =>
                ['f1', 'f2'].map((f) => {
                    const key = `${entityId}-${f}`;
                    const state = fieldStates.get(key) ?? 'inherit';
                    return {
                        TargetKey: key, Name: f.toUpperCase(), SchemaName: null, EffectiveIncluded: state === 'inherit',
                        InheritedIncluded: true, Source: (state === 'exclude' ? 'field-row' : 'default') as 'field-row' | 'default',
                        OverrideState: state, OverrideRowID: state === 'exclude' ? `fr-${key}` : null,
                    };
                });
            let deferred: Array<{ EntityID: string; Release: () => void }> | null = null;
            mocks.execEntityCatalogResolution.mockImplementation(async (input?: unknown) => {
                const entityId = (input as { EntityID?: string } | undefined)?.EntityID;
                if (deferred && entityId) {
                    const queue = deferred;
                    await new Promise<void>((resolve) => queue.push({ EntityID: entityId, Release: resolve }));
                }
                return {
                    Success: true,
                    Output: {
                        Schemas: [],
                        Entities: [entityRow('e-a', 'Accounts'), entityRow('e-b', 'Benefits')],
                        Fields: entityId ? fieldsFor(entityId) : [],
                    },
                };
            });
            const savedFieldIDs: string[] = [];
            mocks.getEntityObject.mockImplementation(async () => {
                const entity = createFakeWritableEntity();
                entity['Save'] = vi.fn(async () => {
                    savedFieldIDs.push(String(entity['EntityFieldID']));
                    fieldStates.set(String(entity['EntityFieldID']), 'exclude');
                    return true;
                });
                return entity;
            });

            const component = new SkipAdminDataAccessResourceComponent();
            await component.LoadData();
            const [entityA, entityB] = component.Entities;

            // Click A then B; B's response arrives first, then A's stale one.
            deferred = [];
            const loadA = component.InspectEntityFields(entityA);
            const loadB = component.InspectEntityFields(entityB);
            await vi.waitFor(() => expect(deferred).toHaveLength(2));
            deferred[1].Release();
            await loadB;
            deferred[0].Release();
            await loadA;
            deferred = null;

            expect(component.SelectedEntity?.TargetKey).toBe('e-b');
            expect(component.Fields.map((f) => f.TargetKey)).toEqual(['e-b-f1', 'e-b-f2']);
            expect(component.IsLoadingFields).toBe(false);

            // Edit B, switch to A: B's edit is kept aside, not lost.
            component.OnFieldOverrideChange('e-b-f1', 'exclude');
            await component.InspectEntityFields(entityA);
            expect(component.HasPendingFieldEditsFor('e-b')).toBe(true);
            expect(component.HasFieldChanges()).toBe(false);

            // Save Fields on A writes only A's field.
            component.OnFieldOverrideChange('e-a-f2', 'exclude');
            await component.SaveFieldOverrides();
            expect(component.FieldSaveSuccess).toContain('Accounts');
            expect(savedFieldIDs).toEqual(['e-a-f2']);

            // Back to B: the edit is restored.
            await component.InspectEntityFields(entityB);
            expect(component.GetFieldOverride('e-b-f1')).toBe('exclude');
            expect(component.HasFieldChanges()).toBe(true);

            // Header Refresh discards it.
            await component.LoadData();
            expect(component.GetFieldOverride('e-b-f1')).toBe('inherit');
            expect(component.HasPendingFieldEditsFor('e-b')).toBe(false);
        });

        it('after a partly failed save keeps the rows that were not written and says what was saved', async () => {
            const entityStates = new Map<string, 'inherit' | 'exclude'>();
            const entities = [entityRow('e-1', 'Members'), entityRow('e-2', 'Secrets'), entityRow('e-3', 'Payroll')];
            mocks.execEntityCatalogResolution.mockImplementation(async () => ({
                Success: true,
                Output: {
                    Schemas: [],
                    Entities: entities.map((e) => {
                        const state = entityStates.get(e.TargetKey) ?? 'inherit';
                        return { ...e, OverrideState: state, OverrideRowID: state === 'exclude' ? `er-${e.TargetKey}` : null };
                    }),
                    Fields: [],
                },
            }));
            mocks.getEntityObject.mockImplementation(async () => {
                const entity = createFakeWritableEntity();
                entity['Save'] = vi.fn(async () => {
                    if (entity['EntityID'] === 'e-2') {
                        entity['LatestResult'] = { CompleteMessage: 'Secrets rule rejected' };
                        return false;
                    }
                    entityStates.set(String(entity['EntityID']), 'exclude');
                    return true;
                });
                return entity;
            });

            const component = new SkipAdminDataAccessResourceComponent();
            await component.LoadData();
            for (const id of ['e-1', 'e-2', 'e-3']) component.OnEntityOverrideChange(id, 'exclude');

            await component.SaveEntityOverrides();

            expect(component.EntitySaveSuccess).toBeNull();
            expect(component.EntitySaveError).toBe(
                'Saved entity rule "Members"; failed on entity rule "Secrets": Secrets rule rejected. Not saved: entity rule "Payroll".',
            );
            expect(['e-1', 'e-2', 'e-3'].map((id) => component.GetEntityOverride(id))).toEqual(['exclude', 'exclude', 'exclude']);
            expect(component.GetEntityDiff().ToCreate.map((c) => c.TargetKey)).toEqual(['e-2', 'e-3']);
        });
    });

    describe('SkipAdminQueriesResourceComponent — promote targets, warnings, and unsaved overrides', () => {
        it('offers only non-Skip targets, shows server warnings, and keeps unsaved overrides across promote and delete', async () => {
            const category = (id: string, path: string) => ({
                CategoryID: id, CategoryPath: path, EffectiveExposed: false, InheritedExposed: false,
                Source: 'none' as const, OverrideState: 'inherit' as const, OverrideRowID: null,
            });
            mocks.execExposedCategoryResolution.mockResolvedValue({
                Success: true,
                Output: {
                    Categories: [
                        category('cat-golden', 'Golden-Queries'),
                        category('cat-reports', 'Reports'),
                        category('cat-skip', 'Skip/Sales'),
                        category('cat-skip-root', 'Skip'),
                    ],
                    UnmatchedConfiguredCategories: [],
                },
            });
            mocks.runView.mockResolvedValue({
                Success: true,
                Results: [{ ID: 'q-skip-1', Name: 'Monthly Sales', CategoryID: 'cat-skip', Category: 'Skip/Sales', SQL: 'SELECT 1', Status: 'Approved', Reusable: true }],
            });
            mocks.getEntityObject.mockImplementation(async () => createFakeWritableEntity());

            const component = new SkipAdminQueriesResourceComponent();
            await component.LoadData();
            component.OnOverrideChange('cat-reports', 'expose');

            const skipRow = component.CatalogView.SkipReviewQueries[0];
            component.StartPromote(skipRow);
            expect(component.PromoteTargetCategories.map((c) => c.CategoryID)).toEqual(['cat-golden', 'cat-reports']);
            expect(component.PromoteTargetCategoryID).toBe('cat-golden');

            // A Skip-generated target is refused before calling the server.
            component.PromoteTargetCategoryID = 'cat-skip-root';
            await component.ConfirmPromote();
            expect(component.PromoteError).toContain('outside Skip/*');
            expect(mocks.execPromoteSkipQuery).not.toHaveBeenCalled();

            component.PromoteTargetCategoryID = 'cat-reports';
            component.PromoteApproveImmediately = true;
            mocks.execPromoteSkipQuery.mockResolvedValueOnce({
                Success: true,
                Output: {
                    PromotedQueryID: 'q-new',
                    Name: 'Monthly Sales',
                    TargetCategoryID: 'cat-reports',
                    Status: 'Pending',
                    CopiedPermissionCount: 0,
                    CopiedQuerySQLCount: 0,
                    Warnings: ['The source query has no MJ: Query Permissions, so the copy can be run by every user.'],
                },
            });
            await component.ConfirmPromote();
            expect(component.PromoteSuccess).toContain('(Pending)');
            expect(component.PromoteWarnings).toEqual(['The source query has no MJ: Query Permissions, so the copy can be run by every user.']);
            expect(component.GetOverrideState('cat-reports')).toBe('expose');
            expect(component.HasCategoryChanges()).toBe(true);

            component.RequestDelete(component.CatalogView.SkipReviewQueries[0]);
            await component.ConfirmDelete();
            expect(component.DeleteSuccess).toContain('Monthly Sales');
            expect(component.GetOverrideState('cat-reports')).toBe('expose');

            // Header Refresh discards the unsaved override.
            await component.LoadData();
            expect(component.GetOverrideState('cat-reports')).toBe('inherit');
            expect(component.HasCategoryChanges()).toBe(false);
        });
    });

    describe('SkipAdminSettingsResourceComponent — partly failed save', () => {
        it('keeps the values that were not saved and says exactly what was', async () => {
            const settingRows: Array<{ ID: string; Key: string; Value: string }> = [];
            mocks.runView.mockImplementation(async () => ({ Success: true, Results: settingRows.map((r) => ({ ...r })) }));
            mocks.execGetLocalModelSummaries.mockResolvedValue({ Success: true, Output: { SubAgents: [] } });
            mocks.getEntityObject.mockImplementation(async () => {
                const entity = createFakeWritableEntity();
                entity['Save'] = vi.fn(async () => {
                    if (entity['Key'] === 'skipLocalMaxRows') {
                        entity['LatestResult'] = { CompleteMessage: 'maxRows rejected' };
                        return false;
                    }
                    settingRows.push({ ID: `s-${settingRows.length + 1}`, Key: String(entity['Key']), Value: String(entity['Value']) });
                    return true;
                });
                return entity;
            });

            const component = new SkipAdminSettingsResourceComponent();
            await component.LoadData();
            const defaultMaxRows = component.FormState.SkipLocalMaxRows;

            component.OnIncludeAgentNotesChange(false);
            component.OnMaxRowsChange(123);
            component.OnColumnMaxLengthChange(77);
            await component.SaveSettings();

            expect(component.SaveSuccess).toBeNull();
            expect(component.SaveError).toBe(
                'Saved "includeAgentNotes"; failed on "skipLocalMaxRows": maxRows rejected. Not saved: "skipLocalColumnMaxLength".',
            );
            expect(settingRows.map((r) => r.Key)).toEqual(['includeAgentNotes']);
            expect(component.FormState.IncludeAgentNotes).toBe(false);
            expect(component.FormState.SkipLocalMaxRows).toBe(123);
            expect(component.FormState.SkipLocalColumnMaxLength).toBe(77);
            expect(component.HasPendingChanges).toBe(true);

            // Header Refresh shows only what is stored.
            await component.LoadData();
            expect(component.FormState.IncludeAgentNotes).toBe(false);
            expect(component.FormState.SkipLocalMaxRows).toBe(defaultMaxRows);
        });
    });
});

