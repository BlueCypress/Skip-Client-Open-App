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
import type { EntityPermissionCheck } from '../access/skip-access.logic.js';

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
    const pendingEdits = new Map<string, SkipCatalogOverrideState>();
    for (const prev of previousItems) {
        const desired = previousDesired.get(prev.TargetKey);
        if (desired !== undefined && desired !== prev.OverrideState) {
            pendingEdits.set(prev.TargetKey, desired);
        }
    }

    const nextMap = new Map<string, SkipCatalogOverrideState>();
    for (const item of nextItems) {
        const pending = pendingEdits.get(item.TargetKey);
        nextMap.set(item.TargetKey, pending ?? item.OverrideState);
    }
    return nextMap;
}
