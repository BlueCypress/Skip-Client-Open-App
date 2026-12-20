/**
 * Skip Admin — Data Access page domain logic (#24).
 *
 * The page shows what the `SkipAdmin.GetEntityCatalogResolution` Remote Operation returns
 * (`@askskip/core-entities`; the server resolves it with the functions the catalog uses, so the
 * page matches what Skip receives) and saves 3-state (`inherit` / `include` / `exclude`) choices
 * as rows in `skip_client.SchemaCatalogRule`, `skip_client.EntityCatalogRule` and
 * `skip_client.EntityFieldCatalogRule`. A row exists only where an admin chose include or exclude.
 */
import type { SkipCatalogItemResolution, SkipCatalogOverrideState } from '@askskip/core-entities';
import type { TabConfig } from '@memberjunction/ng-ui-components';
import type { EntityPermissionCheck } from '../access/skip-access.logic.js';
import {
    ApplyPendingEdits,
    ExtractPendingEdits,
    ReconcilePendingEdits,
    type PendingEditAccessors,
} from '../skip-admin.helpers.js';

/** The page's sections, in tab order. */
export const DATA_ACCESS_SECTIONS = ['schemas', 'entities', 'fields'] as const;
export type DataAccessSection = (typeof DATA_ACCESS_SECTIONS)[number];

/** What the Data Access section tabs show. */
export interface DataAccessSectionTabsInput {
    readonly SchemaCount: number;
    readonly EntityCount: number;
    /** Name of the entity whose fields are loaded; `null` before the admin picks one. */
    readonly SelectedEntityName: string | null;
    readonly ActiveSection: DataAccessSection;
}

export const SCHEMA_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Schema Catalog Rules';
export const ENTITY_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Catalog Rules';
export const ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Field Catalog Rules';

export interface CatalogOverrideDiff {
    readonly ToCreate: ReadonlyArray<{ readonly TargetKey: string; readonly IsIncluded: boolean }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly TargetKey: string; readonly IsIncluded: boolean }>;
    readonly ToDelete: readonly string[];
}

export interface DataAccessPageCapabilities {
    readonly CanLoad: boolean;
    readonly CanEdit: boolean;
    readonly DisabledReason: string | null;
}

/**
 * Checks whether the signed-in user can view and edit `skip_client` catalog rule entities.
 * Separates load-blocking Read checks from edit-blocking Create/Update/Delete checks.
 */
export function CheckDataAccessCapabilities(
    perms: EntityPermissionCheck | null | undefined,
): DataAccessPageCapabilities {
    if (!perms || !perms.CanRead) {
        return {
            CanLoad: false,
            CanEdit: false,
            DisabledReason: 'Cannot load Data Access: missing Read permission on Skip Client catalog rule entities.',
        };
    }

    const missing: string[] = [];
    if (!perms.CanCreate) missing.push('Create');
    if (!perms.CanUpdate) missing.push('Update');
    if (!perms.CanDelete) missing.push('Delete');

    if (missing.length > 0) {
        return {
            CanLoad: true,
            CanEdit: false,
            DisabledReason: `Editing Data Access rules is disabled: missing ${missing.join(', ')} permission(s).`,
        };
    }

    return { CanLoad: true, CanEdit: true, DisabledReason: null };
}

/**
 * Computes the create/update/delete operations that turn the current rule rows into the admin's
 * choices. `include` and `exclude` always store the item's own row, even when it matches what the
 * item inherits today: what it inherits can change in the same save (a schema excluded while one
 * of its entities is set to include) or later, and the explicit choice must survive that.
 * `inherit` deletes the row.
 */
export function ComputeCatalogOverrideDiff(
    resolutions: readonly SkipCatalogItemResolution[],
    desiredOverrides: ReadonlyMap<string, SkipCatalogOverrideState>,
): CatalogOverrideDiff {
    const toCreate: Array<{ TargetKey: string; IsIncluded: boolean }> = [];
    const toUpdate: Array<{ ID: string; TargetKey: string; IsIncluded: boolean }> = [];
    const toDelete: string[] = [];

    for (const res of resolutions) {
        const desired = desiredOverrides.get(res.TargetKey);
        if (!desired || desired === res.OverrideState) continue;

        if (desired === 'inherit') {
            if (res.OverrideRowID) toDelete.push(res.OverrideRowID);
        } else if (res.OverrideRowID) {
            toUpdate.push({ ID: res.OverrideRowID, TargetKey: res.TargetKey, IsIncluded: desired === 'include' });
        } else {
            toCreate.push({ TargetKey: res.TargetKey, IsIncluded: desired === 'include' });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate, ToDelete: toDelete };
}

/**
 * Rebuilds a section's desired-override map from freshly reloaded server resolutions while
 * preserving any unsaved pending edits the admin had made against the previous snapshot.
 *
 * A key counts as a pending edit when `previousDesired.get(key)` differs from its
 * `OverrideState` in `previousItems`. Pending edits for items still present in `nextItems`
 * are preserved; all untouched items take their fresh server `OverrideState`.
 */
export function ReconcileDesiredOverridesAfterReload(
    previousItems: readonly SkipCatalogItemResolution[],
    previousDesired: ReadonlyMap<string, SkipCatalogOverrideState>,
    nextItems: readonly SkipCatalogItemResolution[],
): Map<string, SkipCatalogOverrideState> {
    return ReconcilePendingEdits(previousItems, previousDesired, nextItems, CATALOG_OVERRIDE_ACCESSORS);
}

/** The admin's unsaved edits: desired overrides that differ from each item's server `OverrideState`. */
export function ExtractPendingCatalogOverrides(
    items: readonly SkipCatalogItemResolution[],
    desired: ReadonlyMap<string, SkipCatalogOverrideState>,
): Map<string, SkipCatalogOverrideState> {
    return ExtractPendingEdits(items, desired, CATALOG_OVERRIDE_ACCESSORS);
}

/** A desired-override map for `items`: each item's server `OverrideState`, unless `pending` holds an edit for it. */
export function ApplyPendingCatalogOverrides(
    items: readonly SkipCatalogItemResolution[],
    pending: ReadonlyMap<string, SkipCatalogOverrideState>,
): Map<string, SkipCatalogOverrideState> {
    return ApplyPendingEdits(items, pending, CATALOG_OVERRIDE_ACCESSORS);
}

const CATALOG_OVERRIDE_ACCESSORS: PendingEditAccessors<SkipCatalogItemResolution, SkipCatalogOverrideState> = {
    Key: (item) => item.TargetKey,
    ServerState: (item) => item.OverrideState,
};

/**
 * The Data Access section tabs. The Fields tab appears once an entity is picked (from the Entities table) and names
 * it; `<mj-tab-nav>` has no disabled tab, so before that the tab is left out rather than shown unusable. It also
 * stays while it is the active section, so the active tab never disappears.
 */
export function BuildDataAccessSectionTabs(input: DataAccessSectionTabsInput): TabConfig[] {
    const tabs: TabConfig[] = [
        { key: 'schemas', label: 'Schemas', badge: input.SchemaCount },
        { key: 'entities', label: 'Entities', badge: input.EntityCount },
    ];
    if (input.SelectedEntityName !== null || input.ActiveSection === 'fields') {
        const label = input.SelectedEntityName !== null ? `Fields: ${input.SelectedEntityName}` : 'Fields';
        tabs.push({ key: 'fields', label });
    }
    return tabs;
}
