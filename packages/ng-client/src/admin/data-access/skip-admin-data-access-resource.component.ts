import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    GetEntityCatalogResolutionOperation,
    skipclientEntityCatalogRuleEntity,
    skipclientEntityFieldCatalogRuleEntity,
    skipclientSchemaCatalogRuleEntity,
    type SkipCatalogInclusionSource,
    type SkipCatalogItemResolution,
    type SkipCatalogOverrideState,
} from '@askskip/core-entities';
import { Metadata } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ButtonsModule } from '@progress/kendo-angular-buttons';
import { HasSkipAdministratorRole } from '../skip-admin.helpers.js';
import {
    CheckDataAccessCapabilities,
    ComputeCatalogOverrideDiff,
    ENTITY_CATALOG_RULE_ENTITY_NAME,
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
    ReconcileDesiredOverridesAfterReload,
    SCHEMA_CATALOG_RULE_ENTITY_NAME,
    type CatalogOverrideDiff,
    type DataAccessPageCapabilities,
} from './skip-data-access.logic.js';

export const SCHEMA_INCLUDE_WARNING =
    'Saving a schema Include rule overrides ScopeDefault for the entire schema (for example, including "__mj" sends all MemberJunction core entities to Skip).';

export type DataAccessSection = 'schemas' | 'entities' | 'fields';

export interface LoadDataAccessOptions {
    readonly PreserveEntityId?: string;
    /**
     * When set, only this section resets to fresh server overrides; unsaved pending edits in
     * the other two sections are preserved across the reload.
     */
    readonly ResetSection?: DataAccessSection;
}

/**
 * Skip Admin — Data Access page (`SkipAdminDataAccessResource`, #24 / #80).
 *
 * Thin Angular resource component over `skip-data-access.logic.ts`.
 * - Fetches authoritative schema, entity, and field inclusion resolution and source attribution
 *   from `SkipAdmin.GetEntityCatalogResolution` (never re-computed in the browser).
 * - Persists 3-state (`inherit` / `include` / `exclude`) overrides via `Skip Client: Schema Catalog Rules`,
 *   `Skip Client: Entity Catalog Rules`, and `Skip Client: Entity Field Catalog Rules`.
 * - Preserves unsaved edits in untouched sections when saving one section.
 * - Warns before saving any schema Include row because it overrides `ScopeDefault` for the whole schema.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminDataAccessResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-data-access-resource',
    imports: [CommonModule, FormsModule, ButtonsModule],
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
            typeof optionsOrEntityId === 'string'
                ? { PreserveEntityId: optionsOrEntityId }
                : (optionsOrEntityId ?? {});

        this.IsLoading = true;
        this.LoadError = null;
        if (!options.ResetSection || options.ResetSection === 'schemas') {
            this.ConfirmSchemaInclude = false;
        }
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            const currentUser = md.CurrentUser;

            this.IsSkipAdministrator = HasSkipAdministratorRole(currentUser);
            if (!this.IsSkipAdministrator) {
                this.clearCatalogState();
                return;
            }

            this.Capabilities = this.resolveCapabilities(md);
            if (!this.Capabilities.CanLoad) {
                this.clearCatalogState();
                return;
            }

            const targetEntityId = options.PreserveEntityId ?? this.SelectedEntity?.TargetKey;
            const res = await new GetEntityCatalogResolutionOperation().Execute(
                targetEntityId ? { EntityID: targetEntityId } : {},
            );
            if (!res.Success || !res.Output) {
                this.LoadError =
                    res.ErrorMessage ||
                    'Failed to load entity catalog resolution from SkipAdmin.GetEntityCatalogResolution.';
                return;
            }

            const previousSchemas = this.Schemas;
            const previousEntities = this.Entities;
            const previousFields = this.Fields;

            this.Schemas = res.Output.Schemas ?? [];
            this.Entities = res.Output.Entities ?? [];
            this.Fields = res.Output.Fields ?? [];

            if (targetEntityId) {
                this.SelectedEntity =
                    this.Entities.find((e) => e.TargetKey.toLowerCase() === targetEntityId.toLowerCase()) ?? null;
            }

            this.reconcileOverrideMaps(previousSchemas, previousEntities, previousFields, options.ResetSection);
        } catch (err: unknown) {
            this.LoadError = err instanceof Error ? err.message : String(err);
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

        const failedMessage = await this.executeRuleWrite(() => this.applySchemaRuleDiff(diff));
        this.IsSavingSchemas = false;

        await this.LoadData({ ResetSection: 'schemas' });
        if (failedMessage) {
            this.SchemaSaveError = failedMessage;
        } else {
            this.SchemaSaveSuccess = 'Saved schema catalog rules.';
        }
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

        const failedMessage = await this.executeRuleWrite(() => this.applyEntityRuleDiff(diff));
        this.IsSavingEntities = false;

        await this.LoadData({ ResetSection: 'entities' });
        if (failedMessage) {
            this.EntitySaveError = failedMessage;
        } else {
            this.EntitySaveSuccess = 'Saved entity catalog rules.';
        }
        this.RefreshView();
    }

    // ── Field overrides ──────────────────────────────────────────────────────

    public async InspectEntityFields(entityRow: SkipCatalogItemResolution): Promise<void> {
        this.SelectedEntity = entityRow;
        this.ActiveSection = 'fields';
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
        this.IsLoadingFields = true;
        this.RefreshView();

        try {
            const res = await new GetEntityCatalogResolutionOperation().Execute({ EntityID: entityRow.TargetKey });
            if (!res.Success || !res.Output) {
                this.FieldSaveError = res.ErrorMessage || `Failed to load fields for "${entityRow.Name}".`;
                this.Fields = [];
            } else {
                this.Fields = res.Output.Fields ?? [];
                this.resetMap(this.desiredFieldOverrides, this.Fields);
            }
        } catch (err: unknown) {
            this.FieldSaveError = err instanceof Error ? err.message : String(err);
            this.Fields = [];
        } finally {
            this.IsLoadingFields = false;
            this.RefreshView();
        }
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
        if (!this.Capabilities.CanEdit || this.IsSavingFields || !this.SelectedEntity) return;
        const diff = this.GetFieldDiff();
        if (!this.hasDiffChanges(diff)) return;

        this.IsSavingFields = true;
        this.FieldSaveError = null;
        this.FieldSaveSuccess = null;
        this.RefreshView();

        const failedMessage = await this.executeRuleWrite(() => this.applyFieldRuleDiff(diff));
        this.IsSavingFields = false;

        const entityId = this.SelectedEntity.TargetKey;
        await this.LoadData({ PreserveEntityId: entityId, ResetSection: 'fields' });
        if (failedMessage) {
            this.FieldSaveError = failedMessage;
        } else {
            this.FieldSaveSuccess = `Saved field catalog rules for ${this.SelectedEntity?.Name ?? 'entity'}.`;
        }
        this.RefreshView();
    }

    // ── Private helpers ──────────────────────────────────────────────────────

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

    private clearCatalogState(): void {
        this.Schemas = [];
        this.Entities = [];
        this.Fields = [];
    }

    private reconcileOverrideMaps(
        previousSchemas: readonly SkipCatalogItemResolution[],
        previousEntities: readonly SkipCatalogItemResolution[],
        previousFields: readonly SkipCatalogItemResolution[],
        resetSection: DataAccessSection | undefined,
    ): void {
        if (!resetSection || resetSection === 'schemas') {
            this.resetMap(this.desiredSchemaOverrides, this.Schemas);
        } else {
            this.desiredSchemaOverrides = ReconcileDesiredOverridesAfterReload(
                previousSchemas,
                this.desiredSchemaOverrides,
                this.Schemas,
            );
        }

        if (!resetSection || resetSection === 'entities') {
            this.resetMap(this.desiredEntityOverrides, this.Entities);
        } else {
            this.desiredEntityOverrides = ReconcileDesiredOverridesAfterReload(
                previousEntities,
                this.desiredEntityOverrides,
                this.Entities,
            );
        }

        if (!resetSection || resetSection === 'fields') {
            this.resetMap(this.desiredFieldOverrides, this.Fields);
        } else {
            this.desiredFieldOverrides = ReconcileDesiredOverridesAfterReload(
                previousFields,
                this.desiredFieldOverrides,
                this.Fields,
            );
        }
    }

    private hasDiffChanges(diff: CatalogOverrideDiff): boolean {
        return diff.ToCreate.length > 0 || diff.ToUpdate.length > 0 || diff.ToDelete.length > 0;
    }

    private async executeRuleWrite(writeFn: () => Promise<string | null>): Promise<string | null> {
        try {
            return await writeFn();
        } catch (err: unknown) {
            return err instanceof Error ? err.message : String(err);
        }
    }

    private async applySchemaRuleDiff(diff: CatalogOverrideDiff): Promise<string | null> {
        const md = new Metadata();
        for (const item of diff.ToCreate) {
            const entity = await md.GetEntityObject<skipclientSchemaCatalogRuleEntity>(SCHEMA_CATALOG_RULE_ENTITY_NAME);
            entity.NewRecord();
            entity.SchemaName = item.TargetKey;
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || `Failed to create schema rule for "${item.TargetKey}".`;
            }
        }
        for (const item of diff.ToUpdate) {
            const entity = await md.GetEntityObject<skipclientSchemaCatalogRuleEntity>(SCHEMA_CATALOG_RULE_ENTITY_NAME);
            if (!(await entity.Load(item.ID))) {
                return `Failed to load schema rule ${item.ID}.`;
            }
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || `Failed to update schema rule for "${item.TargetKey}".`;
            }
        }
        for (const id of diff.ToDelete) {
            const entity = await md.GetEntityObject<skipclientSchemaCatalogRuleEntity>(SCHEMA_CATALOG_RULE_ENTITY_NAME);
            if (!(await entity.Load(id))) {
                return `Failed to load schema rule ${id} for deletion.`;
            }
            if (!(await entity.Delete())) {
                return entity.LatestResult?.CompleteMessage || `Failed to delete schema rule ${id}.`;
            }
        }
        return null;
    }

    private async applyEntityRuleDiff(diff: CatalogOverrideDiff): Promise<string | null> {
        const md = new Metadata();
        for (const item of diff.ToCreate) {
            const entity = await md.GetEntityObject<skipclientEntityCatalogRuleEntity>(ENTITY_CATALOG_RULE_ENTITY_NAME);
            entity.NewRecord();
            entity.EntityID = item.TargetKey;
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to create entity catalog rule.';
            }
        }
        for (const item of diff.ToUpdate) {
            const entity = await md.GetEntityObject<skipclientEntityCatalogRuleEntity>(ENTITY_CATALOG_RULE_ENTITY_NAME);
            if (!(await entity.Load(item.ID))) {
                return `Failed to load entity rule ${item.ID}.`;
            }
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to update entity catalog rule.';
            }
        }
        for (const id of diff.ToDelete) {
            const entity = await md.GetEntityObject<skipclientEntityCatalogRuleEntity>(ENTITY_CATALOG_RULE_ENTITY_NAME);
            if (!(await entity.Load(id))) {
                return `Failed to load entity rule ${id} for deletion.`;
            }
            if (!(await entity.Delete())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to delete entity catalog rule.';
            }
        }
        return null;
    }

    private async applyFieldRuleDiff(diff: CatalogOverrideDiff): Promise<string | null> {
        const md = new Metadata();
        for (const item of diff.ToCreate) {
            const entity = await md.GetEntityObject<skipclientEntityFieldCatalogRuleEntity>(
                ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
            );
            entity.NewRecord();
            entity.EntityFieldID = item.TargetKey;
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to create field catalog rule.';
            }
        }
        for (const item of diff.ToUpdate) {
            const entity = await md.GetEntityObject<skipclientEntityFieldCatalogRuleEntity>(
                ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
            );
            if (!(await entity.Load(item.ID))) {
                return `Failed to load field rule ${item.ID}.`;
            }
            entity.IsIncluded = item.IsIncluded;
            if (!(await entity.Save())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to update field catalog rule.';
            }
        }
        for (const id of diff.ToDelete) {
            const entity = await md.GetEntityObject<skipclientEntityFieldCatalogRuleEntity>(
                ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
            );
            if (!(await entity.Load(id))) {
                return `Failed to load field rule ${id} for deletion.`;
            }
            if (!(await entity.Delete())) {
                return entity.LatestResult?.CompleteMessage || 'Failed to delete field catalog rule.';
            }
        }
        return null;
    }

    private resetMap(map: Map<string, SkipCatalogOverrideState>, items: readonly SkipCatalogItemResolution[]): void {
        map.clear();
        for (const item of items) {
            map.set(item.TargetKey, item.OverrideState);
        }
    }
}
