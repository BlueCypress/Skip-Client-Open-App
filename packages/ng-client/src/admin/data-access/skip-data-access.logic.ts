/**
 * Skip Admin — Data Access page domain logic (#24).
 *
 * Computes minimal 3-state (`inherit` / `include` / `exclude`) create/update/delete
 * diffs for `skip_client.SchemaCatalogRule`, `skip_client.EntityCatalogRule`, and
 * `skip_client.EntityFieldCatalogRule` so rows exist ONLY where an admin set an override.
 */

export const SCHEMA_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Schema Catalog Rules';
export const ENTITY_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Catalog Rules';
export const ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Field Catalog Rules';

export type CatalogOverrideState = 'inherit' | 'include' | 'exclude';
export type CatalogResolutionSource =
    | 'entity-row'
    | 'field-row'
    | 'schema-row'
    | 'config'
    | 'scope-default'
    | 'default';

export interface CatalogItemResolution {
    /** Stable key: SchemaName (for schemas), EntityID (for entities), or EntityFieldID (for fields). */
    readonly TargetKey: string;
    readonly EffectiveIncluded: boolean;
    readonly InheritedIncluded: boolean;
    readonly Source: CatalogResolutionSource;
    readonly OverrideState: CatalogOverrideState;
    readonly OverrideRowID: string | null;
}

export interface CatalogOverrideDiff {
    readonly ToCreate: ReadonlyArray<{ readonly TargetKey: string; readonly IsIncluded: boolean }>;
    readonly ToUpdate: ReadonlyArray<{ readonly ID: string; readonly TargetKey: string; readonly IsIncluded: boolean }>;
    readonly ToDelete: readonly string[];
}

export interface DataAccessEntityPermissions {
    readonly CanCreate: boolean;
    readonly CanRead: boolean;
    readonly CanUpdate: boolean;
    readonly CanDelete: boolean;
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
    perms: DataAccessEntityPermissions | null | undefined,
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
 * Computes minimal create/update/delete operations for 3-state (`inherit` / `include` / `exclude`)
 * schema, entity, or field overrides. Writes ONLY rows that differ from `InheritedIncluded`;
 * resetting to `inherit` or matching `InheritedIncluded` deletes any existing row.
 */
export function ComputeCatalogOverrideDiff(
    resolutions: readonly CatalogItemResolution[],
    desiredOverrides: ReadonlyMap<string, CatalogOverrideState>,
): CatalogOverrideDiff {
    const toCreate: Array<{ TargetKey: string; IsIncluded: boolean }> = [];
    const toUpdate: Array<{ ID: string; TargetKey: string; IsIncluded: boolean }> = [];
    const toDelete: string[] = [];

    for (const res of resolutions) {
        const desired = desiredOverrides.get(res.TargetKey) ?? desiredOverrides.get(res.TargetKey.toLowerCase());
        if (!desired || desired === res.OverrideState) continue;

        const targetIncluded = desired === 'inherit' ? res.InheritedIncluded : desired === 'include';
        if (desired === 'inherit' || targetIncluded === res.InheritedIncluded) {
            if (res.OverrideRowID) toDelete.push(res.OverrideRowID);
        } else if (res.OverrideRowID) {
            toUpdate.push({ ID: res.OverrideRowID, TargetKey: res.TargetKey, IsIncluded: targetIncluded });
        } else {
            toCreate.push({ TargetKey: res.TargetKey, IsIncluded: targetIncluded });
        }
    }

    return { ToCreate: toCreate, ToUpdate: toUpdate, ToDelete: toDelete };
}
