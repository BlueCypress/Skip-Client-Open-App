import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    GetEntityCatalogResolutionOperation,
    skipclientEntityCatalogRuleEntity,
    skipclientEntityFieldCatalogRuleEntity,
    skipclientSchemaCatalogRuleEntity,
    type GetEntityCatalogResolutionOutput,
    type SkipCatalogInclusionSource,
    type SkipCatalogItemResolution,
    type SkipCatalogOverrideState,
} from '@askskip/core-entities';
import { Metadata } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { SharedGenericModule } from '@memberjunction/ng-shared-generic';
import {
    MJButtonDirective,
    MJPageBodyComponent,
    MJPageHeaderComponent,
    MJPageLayoutComponent,
    MJRefreshButtonComponent,
    MJTabNavComponent,
    type TabConfig,
} from '@memberjunction/ng-ui-components';
import {
    ApplyEntityDiff,
    DescribeError,
    FormatEntityDiffFailure,
    type EntityDiffResult,
    type EntityDiffWriters,
    type LoadableEntity,
    ParseSectionKey,
    SectionTabsCache,
} from '../skip-admin.helpers.js';
import {
    ApplyPendingCatalogOverrides,
    BuildDataAccessSectionTabs,
    CheckDataAccessCapabilities,
    DATA_ACCESS_SECTIONS,
    ComputeCatalogOverrideDiff,
    ENTITY_CATALOG_RULE_ENTITY_NAME,
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
    ExtractPendingCatalogOverrides,
    ReconcileDesiredOverridesAfterReload,
    SCHEMA_CATALOG_RULE_ENTITY_NAME,
    type CatalogOverrideDiff,
    type DataAccessPageCapabilities,
    type DataAccessSection,
} from './skip-data-access.logic.js';

export type { DataAccessSection } from './skip-data-access.logic.js';

export const SCHEMA_INCLUDE_WARNING =
    'Saving a schema Include rule overrides ScopeDefault for the entire schema (for example, including "__mj" sends all MemberJunction core entities to Skip).';

export interface LoadDataAccessOptions {
    readonly PreserveEntityId?: string;
    /**
     * When true (after a save), unsaved edits in every section are kept: rows that saved now match the
     * server, and rows that failed or were not attempted keep the admin's choice. When false (header
     * Refresh), every section resets to the server state and pending field edits for other entities are dropped.
     */
    readonly PreservePendingEdits?: boolean;
}

type CatalogCreate = CatalogOverrideDiff['ToCreate'][number];
type CatalogUpdate = CatalogOverrideDiff['ToUpdate'][number];
type CatalogRuleEntity = LoadableEntity & { IsIncluded: boolean };

/**
 * Skip Admin — Data Access page (`SkipAdminDataAccessResource`, #24 / #80).
 *
 * Thin Angular resource component over `skip-data-access.logic.ts`.
 * - Fetches authoritative schema, entity, and field inclusion resolution and source attribution
 *   from `SkipAdmin.GetEntityCatalogResolution` (never re-computed in the browser).
 * - Persists 3-state (`inherit` / `include` / `exclude`) overrides via `Skip Client: Schema Catalog Rules`,
 *   `Skip Client: Entity Catalog Rules`, and `Skip Client: Entity Field Catalog Rules`.
 * - Preserves unsaved edits across saves (including rows a failed save did not write), and keeps unsaved
 *   field edits per entity so switching entities and back restores them. Only the header Refresh discards edits.
 * - Warns before saving any schema Include row because it overrides `ScopeDefault` for the whole schema.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminDataAccessResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-data-access-resource',
    imports: [
        CommonModule,
        FormsModule,
        SharedGenericModule,
        MJButtonDirective,
        MJPageBodyComponent,
        MJPageHeaderComponent,
        MJPageLayoutComponent,
        MJRefreshButtonComponent,
        MJTabNavComponent,
    ],
    templateUrl: './skip-admin-data-access-resource.component.html',
    styleUrls: ['./skip-admin-data-access-resource.component.css'],
})
export class SkipAdminDataAccessResourceComponent extends BaseResourceComponent implements OnInit {
    public readonly SchemaIncludeWarning = SCHEMA_INCLUDE_WARNING;

    public IsLoading = true;
    public IsLoadingFields = false;
    public IsSkipAdministrator = false;
    public Capabilities: DataAccessPageCapabilities = { CanLoad: false, CanEdit: false, DisabledReason: null };
    public LoadError: string | null = null;

    public ActiveSection: DataAccessSection = 'schemas';
    public EntitySearch = '';
    public SchemaFilter = '';

    public Schemas: SkipCatalogItemResolution[] = [];
    public Entities: SkipCatalogItemResolution[] = [];
    public Fields: SkipCatalogItemResolution[] = [];
    public SelectedEntity: SkipCatalogItemResolution | null = null;

    public IsSavingSchemas = false;
    public ConfirmSchemaInclude = false;
    public SchemaSaveError: string | null = null;
    public SchemaSaveSuccess: string | null = null;

    public IsSavingEntities = false;
    public EntitySaveError: string | null = null;
    public EntitySaveSuccess: string | null = null;

    public IsSavingFields = false;
    public FieldSaveError: string | null = null;
    public FieldSaveSuccess: string | null = null;

    private desiredSchemaOverrides = new Map<string, SkipCatalogOverrideState>();
    private desiredEntityOverrides = new Map<string, SkipCatalogOverrideState>();
    private desiredFieldOverrides = new Map<string, SkipCatalogOverrideState>();
    /** Unsaved field edits for entities other than the one shown, keyed by lowercase entity ID. */
    private pendingFieldEditsByEntity = new Map<string, Map<string, SkipCatalogOverrideState>>();
    /** Bumped by every fields request; a response whose token is no longer current is dropped. */
    private fieldsRequestToken = 0;
    private readonly sectionTabs = new SectionTabsCache(BuildDataAccessSectionTabs);

    /** The section tabs: counts for Schemas and Entities, and the picked entity's name on Fields. */
    public get SectionTabs(): TabConfig[] {
        return this.sectionTabs.Get({
            SchemaCount: this.Schemas.length,
            EntityCount: this.Entities.length,
            SelectedEntityName: this.SelectedEntity?.Name ?? null,
            ActiveSection: this.ActiveSection,
        });
    }

    /** The section tabs show once the catalog has loaded for an administrator who may read it. */
    public get ShowSectionTabs(): boolean {
        return !this.IsLoading && this.IsSkipAdministrator && this.Capabilities.CanLoad && !this.LoadError;
    }

    public OnSectionTabChange(key: string): void {
        this.ActiveSection = ParseSectionKey(DATA_ACCESS_SECTIONS, key) ?? this.ActiveSection;
    }

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Data Access';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-database';
    }

    public async LoadData(optionsOrEntityId?: string | LoadDataAccessOptions): Promise<void> {
        const options: LoadDataAccessOptions =
            typeof optionsOrEntityId === 'string' ? { PreserveEntityId: optionsOrEntityId } : (optionsOrEntityId ?? {});
        const requestToken = ++this.fieldsRequestToken;

        this.IsLoading = true;
        this.LoadError = null;
        this.ConfirmSchemaInclude = false;
        this.NotifyLoadStarted();

        try {
            if (!this.canLoadPage(new Metadata())) {
                this.clearCatalogState();
                return;
            }
            const targetEntityId = options.PreserveEntityId ?? this.SelectedEntity?.TargetKey;
            const output = await this.fetchResolution(targetEntityId);
            if (output) {
                const fieldsCurrent = requestToken === this.fieldsRequestToken;
                this.applyResolution(output, targetEntityId, options.PreservePendingEdits === true, fieldsCurrent);
            }
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public get FilteredEntities(): SkipCatalogItemResolution[] {
        const search = this.EntitySearch.trim().toLowerCase();
        const schema = this.SchemaFilter.trim().toLowerCase();
        return this.Entities.filter((e) => {
            if (schema && (e.SchemaName ?? '').toLowerCase() !== schema) return false;
            if (search && !e.Name.toLowerCase().includes(search) && !(e.SchemaName ?? '').toLowerCase().includes(search)) {
                return false;
            }
            return true;
        });
    }

    public FormatSourceLabel(source: SkipCatalogInclusionSource): string {
        switch (source) {
            case 'entity-row':
                return 'Entity rule';
            case 'field-row':
                return 'Field rule';
            case 'schema-row':
                return 'Schema rule';
            case 'app-schema':
                return 'Skip Client app schema';
            case 'config':
                return 'skip.config.cjs';
            case 'scope-default':
                return 'MJ ScopeDefault';
            default:
                return 'Default (included)';
        }
    }

    // ── Schema overrides ─────────────────────────────────────────────────────

    public GetSchemaOverride(targetKey: string): SkipCatalogOverrideState {
        return this.desiredSchemaOverrides.get(targetKey) ?? 'inherit';
    }

    public OnSchemaOverrideChange(targetKey: string, state: SkipCatalogOverrideState): void {
        if (!this.Capabilities.CanEdit || this.IsSavingSchemas) return;
        this.desiredSchemaOverrides.set(targetKey, state);
        this.ConfirmSchemaInclude = false;
        this.SchemaSaveError = null;
        this.SchemaSaveSuccess = null;
    }

    public GetSchemaDiff(): CatalogOverrideDiff {
        return ComputeCatalogOverrideDiff(this.Schemas, this.desiredSchemaOverrides);
    }

    public HasSchemaChanges(): boolean {
        return this.hasDiffChanges(this.GetSchemaDiff());
    }

    public get PendingSchemaIncludes(): readonly string[] {
        const d = this.GetSchemaDiff();
        return [
            ...d.ToCreate.filter((c) => c.IsIncluded).map((c) => c.TargetKey),
            ...d.ToUpdate.filter((u) => u.IsIncluded).map((u) => u.TargetKey),
        ];
    }

    public ResetSchemaOverrides(): void {
        this.resetMap(this.desiredSchemaOverrides, this.Schemas);
        this.ConfirmSchemaInclude = false;
        this.SchemaSaveError = null;
        this.SchemaSaveSuccess = null;
    }

    public RequestSaveSchemas(): void {
        if (!this.Capabilities.CanEdit || !this.HasSchemaChanges() || this.IsSavingSchemas) return;
        if (this.PendingSchemaIncludes.length > 0 && !this.ConfirmSchemaInclude) {
            this.ConfirmSchemaInclude = true;
            return;
        }
        void this.SaveSchemaOverrides();
    }

    public CancelSchemaIncludeConfirm(): void {
        this.ConfirmSchemaInclude = false;
    }

    public async SaveSchemaOverrides(): Promise<void> {
        if (!this.Capabilities.CanEdit || this.IsSavingSchemas) return;
        const diff = this.GetSchemaDiff();
        if (!this.hasDiffChanges(diff)) return;

        this.IsSavingSchemas = true;
        this.ConfirmSchemaInclude = false;
        this.SchemaSaveError = null;
        this.SchemaSaveSuccess = null;
        this.RefreshView();

        const writers = this.ruleWriters<skipclientSchemaCatalogRuleEntity>(SCHEMA_CATALOG_RULE_ENTITY_NAME, 'schema rule', this.Schemas, (e, key) => {
            e.SchemaName = key;
        });
        const result = await ApplyEntityDiff(diff, writers);
        this.IsSavingSchemas = false;

        await this.LoadData({ PreservePendingEdits: true });
        this.SchemaSaveError = this.failureMessage(result);
        this.SchemaSaveSuccess = result.Success ? 'Saved schema catalog rules.' : null;
        this.RefreshView();
    }

    // ── Entity overrides ─────────────────────────────────────────────────────

    public GetEntityOverride(targetKey: string): SkipCatalogOverrideState {
        return this.desiredEntityOverrides.get(targetKey) ?? 'inherit';
    }

    public OnEntityOverrideChange(targetKey: string, state: SkipCatalogOverrideState): void {
        if (!this.Capabilities.CanEdit || this.IsSavingEntities) return;
        this.desiredEntityOverrides.set(targetKey, state);
        this.EntitySaveError = null;
        this.EntitySaveSuccess = null;
    }

    public GetEntityDiff(): CatalogOverrideDiff {
        return ComputeCatalogOverrideDiff(this.Entities, this.desiredEntityOverrides);
    }

    public HasEntityChanges(): boolean {
        return this.hasDiffChanges(this.GetEntityDiff());
    }

    public ResetEntityOverrides(): void {
        this.resetMap(this.desiredEntityOverrides, this.Entities);
        this.EntitySaveError = null;
        this.EntitySaveSuccess = null;
    }

    public async SaveEntityOverrides(): Promise<void> {
        if (!this.Capabilities.CanEdit || this.IsSavingEntities) return;
        const diff = this.GetEntityDiff();
        if (!this.hasDiffChanges(diff)) return;

        this.IsSavingEntities = true;
        this.EntitySaveError = null;
        this.EntitySaveSuccess = null;
        this.RefreshView();

        const writers = this.ruleWriters<skipclientEntityCatalogRuleEntity>(ENTITY_CATALOG_RULE_ENTITY_NAME, 'entity rule', this.Entities, (e, key) => {
            e.EntityID = key;
        });
        const result = await ApplyEntityDiff(diff, writers);
        this.IsSavingEntities = false;

        await this.LoadData({ PreservePendingEdits: true });
        this.EntitySaveError = this.failureMessage(result);
        this.EntitySaveSuccess = result.Success ? 'Saved entity catalog rules.' : null;
        this.RefreshView();
    }

    /** True when the entity has unsaved field edits, whether it is the one shown or one the admin switched away from. */
    public HasPendingFieldEditsFor(entityId: string): boolean {
        if (this.pendingFieldEditsByEntity.has(entityId.toLowerCase())) return true;
        return this.SelectedEntity?.TargetKey.toLowerCase() === entityId.toLowerCase() && this.HasFieldChanges();
    }

    // ── Field overrides ──────────────────────────────────────────────────────

    /**
     * Shows an entity's fields. Unsaved edits on the entity being left are kept (restored when the admin comes
     * back to it), and only the latest request's response is shown: clicking A then B quickly never puts A's
     * fields under B's heading, so Save Fields can only write the selected entity's field IDs.
     */
    public async InspectEntityFields(entityRow: SkipCatalogItemResolution): Promise<void> {
        this.stashFieldEdits();
        this.SelectedEntity = entityRow;
        this.ActiveSection = 'fields';
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
        this.IsLoadingFields = true;
        this.RefreshView();

        const requestToken = ++this.fieldsRequestToken;
        const loaded = await this.fetchEntityFields(entityRow);
        if (requestToken !== this.fieldsRequestToken) return;

        this.FieldSaveError = loaded.Error;
        this.showFields(loaded.Fields, new Map());
        this.RefreshView();
    }

    public GetFieldOverride(targetKey: string): SkipCatalogOverrideState {
        return this.desiredFieldOverrides.get(targetKey) ?? 'inherit';
    }

    public OnFieldOverrideChange(targetKey: string, state: SkipCatalogOverrideState): void {
        if (!this.Capabilities.CanEdit || this.IsSavingFields) return;
        this.desiredFieldOverrides.set(targetKey, state);
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
    }

    public GetFieldDiff(): CatalogOverrideDiff {
        return ComputeCatalogOverrideDiff(this.Fields, this.desiredFieldOverrides);
    }

    public HasFieldChanges(): boolean {
        return this.hasDiffChanges(this.GetFieldDiff());
    }

    public ResetFieldOverrides(): void {
        this.resetMap(this.desiredFieldOverrides, this.Fields);
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
    }

    public async SaveFieldOverrides(): Promise<void> {
        if (!this.Capabilities.CanEdit || this.IsSavingFields || this.IsLoadingFields || !this.SelectedEntity) return;
        const diff = this.GetFieldDiff();
        if (!this.hasDiffChanges(diff)) return;

        this.IsSavingFields = true;
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
        this.RefreshView();

        const entityId = this.SelectedEntity.TargetKey;
        const writers = this.ruleWriters<skipclientEntityFieldCatalogRuleEntity>(ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME, 'field rule', this.Fields, (e, key) => {
            e.EntityFieldID = key;
        });
        const result = await ApplyEntityDiff(diff, writers);
        this.IsSavingFields = false;

        await this.LoadData({ PreserveEntityId: entityId, PreservePendingEdits: true });
        this.FieldSaveError = this.failureMessage(result);
        this.FieldSaveSuccess = result.Success ? `Saved field catalog rules for ${this.SelectedEntity?.Name ?? 'entity'}.` : null;
        this.RefreshView();
    }

    // ── Private helpers ──────────────────────────────────────────────────────

    /** Sets the role and permission flags; false when the user cannot see the catalog at all. */
    private canLoadPage(md: Metadata): boolean {
        this.IsSkipAdministrator = HasSkipAdministratorRole(md.CurrentUser);
        if (!this.IsSkipAdministrator) return false;
        this.Capabilities = this.resolveCapabilities(md);
        return this.Capabilities.CanLoad;
    }

    private resolveCapabilities(md: Metadata): DataAccessPageCapabilities {
        const currentUser = md.CurrentUser;
        const schemaPerms = md.EntityByName(SCHEMA_CATALOG_RULE_ENTITY_NAME)?.GetUserPermisions(currentUser);
        const entityPerms = md.EntityByName(ENTITY_CATALOG_RULE_ENTITY_NAME)?.GetUserPermisions(currentUser);
        const fieldPerms = md.EntityByName(ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME)?.GetUserPermisions(currentUser);

        const combinedPerms =
            schemaPerms && entityPerms && fieldPerms
                ? {
                      CanRead: schemaPerms.CanRead && entityPerms.CanRead && fieldPerms.CanRead,
                      CanCreate: schemaPerms.CanCreate && entityPerms.CanCreate && fieldPerms.CanCreate,
                      CanUpdate: schemaPerms.CanUpdate && entityPerms.CanUpdate && fieldPerms.CanUpdate,
                      CanDelete: schemaPerms.CanDelete && entityPerms.CanDelete && fieldPerms.CanDelete,
                  }
                : null;

        return CheckDataAccessCapabilities(combinedPerms);
    }

    /** Fetches the server resolution; `null` (with `LoadError` set) when the operation fails. */
    private async fetchResolution(entityId: string | undefined): Promise<GetEntityCatalogResolutionOutput | null> {
        const res = await new GetEntityCatalogResolutionOperation().Execute(entityId ? { EntityID: entityId } : {});
        if (res.Success && res.Output) return res.Output;
        this.LoadError =
            res.ErrorMessage || 'Failed to load entity catalog resolution from SkipAdmin.GetEntityCatalogResolution.';
        return null;
    }

    private async fetchEntityFields(
        entityRow: SkipCatalogItemResolution,
    ): Promise<{ readonly Fields: SkipCatalogItemResolution[]; readonly Error: string | null }> {
        try {
            const res = await new GetEntityCatalogResolutionOperation().Execute({ EntityID: entityRow.TargetKey });
            if (res.Success && res.Output) return { Fields: res.Output.Fields ?? [], Error: null };
            return { Fields: [], Error: res.ErrorMessage || `Failed to load fields for "${entityRow.Name}".` };
        } catch (err: unknown) {
            return { Fields: [], Error: DescribeError(err) };
        }
    }

    /**
     * Applies a reload. `fieldsCurrent` is false when a later fields request started meanwhile: that request
     * owns the Fields section, so this reload leaves it alone.
     */
    private applyResolution(
        output: GetEntityCatalogResolutionOutput,
        targetEntityId: string | undefined,
        preserveEdits: boolean,
        fieldsCurrent: boolean,
    ): void {
        const carriedFieldEdits = preserveEdits
            ? ExtractPendingCatalogOverrides(this.Fields, this.desiredFieldOverrides)
            : new Map<string, SkipCatalogOverrideState>();
        if (!preserveEdits) this.pendingFieldEditsByEntity.clear();

        const previousSchemas = this.Schemas;
        const previousEntities = this.Entities;
        this.Schemas = output.Schemas ?? [];
        this.Entities = output.Entities ?? [];
        this.desiredSchemaOverrides = this.nextDesired(previousSchemas, this.desiredSchemaOverrides, this.Schemas, preserveEdits);
        this.desiredEntityOverrides = this.nextDesired(previousEntities, this.desiredEntityOverrides, this.Entities, preserveEdits);
        if (!fieldsCurrent) return;

        if (targetEntityId) {
            this.SelectedEntity =
                this.Entities.find((e) => e.TargetKey.toLowerCase() === targetEntityId.toLowerCase()) ?? null;
        }
        this.showFields(output.Fields ?? [], carriedFieldEdits);
    }

    private nextDesired(
        previousItems: readonly SkipCatalogItemResolution[],
        previousDesired: ReadonlyMap<string, SkipCatalogOverrideState>,
        nextItems: readonly SkipCatalogItemResolution[],
        preserveEdits: boolean,
    ): Map<string, SkipCatalogOverrideState> {
        return preserveEdits
            ? ReconcileDesiredOverridesAfterReload(previousItems, previousDesired, nextItems)
            : ApplyPendingCatalogOverrides(nextItems, new Map());
    }

    /** Shows the selected entity's fields with its stashed edits (from an earlier visit) and `carriedEdits` applied. */
    private showFields(fields: SkipCatalogItemResolution[], carriedEdits: ReadonlyMap<string, SkipCatalogOverrideState>): void {
        const entityKey = this.SelectedEntity?.TargetKey.toLowerCase();
        const stashed = entityKey ? this.pendingFieldEditsByEntity.get(entityKey) : undefined;
        if (entityKey) this.pendingFieldEditsByEntity.delete(entityKey);

        this.Fields = fields;
        this.desiredFieldOverrides = ApplyPendingCatalogOverrides(fields, new Map([...(stashed ?? []), ...carriedEdits]));
        this.IsLoadingFields = false;
    }

    /** Moves the shown entity's unsaved field edits into the per-entity stash and clears the Fields section. */
    private stashFieldEdits(): void {
        const entityKey = this.SelectedEntity?.TargetKey.toLowerCase();
        const pending = ExtractPendingCatalogOverrides(this.Fields, this.desiredFieldOverrides);
        if (entityKey && pending.size > 0) this.pendingFieldEditsByEntity.set(entityKey, pending);
        this.Fields = [];
        this.desiredFieldOverrides = new Map();
    }

    private clearCatalogState(): void {
        this.Schemas = [];
        this.Entities = [];
        this.Fields = [];
    }

    private hasDiffChanges(diff: CatalogOverrideDiff): boolean {
        return diff.ToCreate.length > 0 || diff.ToUpdate.length > 0 || diff.ToDelete.length > 0;
    }

    private failureMessage(result: EntityDiffResult): string | null {
        return result.Success ? null : FormatEntityDiffFailure(result);
    }

    /** Entity writes for one catalog rule table, naming each row by its schema, entity or field name in messages. */
    private ruleWriters<TEntity extends CatalogRuleEntity>(
        entityName: string,
        kind: string,
        items: readonly SkipCatalogItemResolution[],
        setTarget: (entity: TEntity, targetKey: string) => void,
    ): EntityDiffWriters<TEntity, CatalogCreate, CatalogUpdate> {
        const nameByKey = new Map(items.map((i) => [i.TargetKey, i.Name]));
        const nameByRowID = new Map(items.flatMap((i): Array<[string, string]> => (i.OverrideRowID ? [[i.OverrideRowID, i.Name]] : [])));
        const md = new Metadata();
        return {
            CreateEntity: () => md.GetEntityObject<TEntity>(entityName),
            SetCreateFields: (entity, item) => {
                setTarget(entity, item.TargetKey);
                entity.IsIncluded = item.IsIncluded;
            },
            GetUpdateID: (item) => item.ID,
            SetUpdateFields: (entity, item) => {
                entity.IsIncluded = item.IsIncluded;
            },
            DescribeCreate: (item) => `${kind} "${nameByKey.get(item.TargetKey) ?? item.TargetKey}"`,
            DescribeUpdate: (item) => `${kind} "${nameByKey.get(item.TargetKey) ?? item.TargetKey}"`,
            DescribeDelete: (id) => `${kind} "${nameByRowID.get(id) ?? id}"`,
        };
    }

    private resetMap(map: Map<string, SkipCatalogOverrideState>, items: readonly SkipCatalogItemResolution[]): void {
        map.clear();
        for (const item of items) {
            map.set(item.TargetKey, item.OverrideState);
        }
    }
}
