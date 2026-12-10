/**
 * Instance-level entity & field catalog rules stored in `skip_client` (#24).
 *
 * Precedence (highest to lowest):
 *   Entity: EntityCatalogRule row -> SchemaCatalogRule row -> skip.config.cjs entitiesToSend -> ScopeDefault -> default (included)
 *   Field:  EntityFieldCatalogRule row -> Field ScopeDefault -> default (included)
 *
 * Read as the Skip Service account (`GetSkipServiceUser()`) with in-flight dedupe,
 * error logging + last-known-good retention, and immediate invalidation on MJGlobal
 * entity save/delete events (with a short 5s backstop TTL).
 */
import { LogError, Metadata, RunView, type EntityFieldInfo, type EntityInfo } from '@memberjunction/core';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import { GetSkipServiceUser } from './skip-service-user.js';

export const SCHEMA_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Schema Catalog Rules';
export const ENTITY_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Catalog Rules';
export const ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Field Catalog Rules';

export const ENTITY_CATALOG_RULE_ENTITY_NAMES: ReadonlySet<string> = new Set([
    SCHEMA_CATALOG_RULE_ENTITY_NAME.toLowerCase(),
    ENTITY_CATALOG_RULE_ENTITY_NAME.toLowerCase(),
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME.toLowerCase(),
]);

export interface SchemaCatalogRuleRow {
    readonly ID?: string;
    readonly SchemaName: string;
    readonly IsIncluded: boolean;
}

export interface EntityCatalogRuleRow {
    readonly ID?: string;
    readonly EntityID: string;
    readonly IsIncluded: boolean;
}

export interface EntityFieldCatalogRuleRow {
    readonly ID?: string;
    readonly EntityFieldID: string;
    readonly IsIncluded: boolean;
}

export interface EntityCatalogRuleSet {
    readonly SchemaRules: readonly SchemaCatalogRuleRow[];
    readonly EntityRules: readonly EntityCatalogRuleRow[];
    readonly FieldRules: readonly EntityFieldCatalogRuleRow[];
}

export const EMPTY_ENTITY_CATALOG_RULES: EntityCatalogRuleSet = {
    SchemaRules: [],
    EntityRules: [],
    FieldRules: [],
};

export type CatalogInclusionSource =
    | 'entity-row'
    | 'field-row'
    | 'schema-row'
    | 'config'
    | 'scope-default'
    | 'default';

export interface EntityInclusionDecision {
    readonly Included: boolean;
    readonly InheritedIncluded: boolean;
    readonly Source: CatalogInclusionSource;
}

export interface FieldInclusionDecision {
    readonly Included: boolean;
    readonly InheritedIncluded: boolean;
    readonly Source: CatalogInclusionSource;
}

const CATALOG_RULES_CACHE_TTL_MS = 5_000;

interface CachedRules {
    Value: EntityCatalogRuleSet;
    ExpiresAt: number;
}

let cachedRules: CachedRules | null = null;
let lastKnownGoodRules: EntityCatalogRuleSet = EMPTY_ENTITY_CATALOG_RULES;
let inFlightRulesLoad: Promise<EntityCatalogRuleSet> | null = null;

/** Clears the in-memory catalog-rules TTL cache so the next request reloads from DB. */
export function InvalidateEntityCatalogRulesCache(): void {
    cachedRules = null;
}

/** Resets all module-level cache state (for unit tests). */
export function ResetEntityCatalogRulesStateForTests(): void {
    cachedRules = null;
    lastKnownGoodRules = EMPTY_ENTITY_CATALOG_RULES;
    inFlightRulesLoad = null;
}

/** True when `scopeDefault` permits AI visibility (empty, includes `'all'`, or includes `'ai'`). */
export function ScopeDefaultAllowsAI(scopeDefault: string | null | undefined): boolean {
    const trimmed = scopeDefault?.trim();
    if (!trimmed) return true;
    const scopes = trimmed.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return scopes.length === 0 || scopes.includes('all') || scopes.includes('ai');
}

/**
 * Evaluates whether a single entity is included in Skip's instance catalog under `#24` precedence:
 * 1. `EntityCatalogRule` row
 * 2. `SchemaCatalogRule` row
 * 3. `skip.config.cjs` `entitiesToSend` (`excludeSchemas` / `includeEntitiesFromExcludedSchemas`)
 * 4. `Entity.ScopeDefault` (AI visibility)
 * 5. Default (included)
 */
export function EvaluateEntityInclusion(
    entity: Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'ScopeDefault'>,
    rules: EntityCatalogRuleSet,
    entitiesToSend?: SkipEntitiesToSendConfig,
): EntityInclusionDecision {
    const entityIdLower = (entity.ID ?? '').toLowerCase();
    const schemaLower = (entity.SchemaName ?? '').trim().toLowerCase();
    const nameLower = (entity.Name ?? '').trim().toLowerCase();

    const entityRow = entityIdLower
        ? rules.EntityRules.find((r) => r.EntityID.toLowerCase() === entityIdLower)
        : undefined;
    const schemaRow = rules.SchemaRules.find((r) => r.SchemaName.trim().toLowerCase() === schemaLower);

    // Compute inherited (everything below the entity row itself)
    let inheritedIncluded: boolean;
    let inheritedSource: CatalogInclusionSource;

    if (schemaRow !== undefined) {
        inheritedIncluded = schemaRow.IsIncluded;
        inheritedSource = 'schema-row';
    } else {
        const excludedSchemas = new Set((entitiesToSend?.excludeSchemas ?? []).map((s) => s.trim().toLowerCase()));
        const explicitConfigIncludes = new Set(
            (entitiesToSend?.includeEntitiesFromExcludedSchemas ?? []).map((n) => n.trim().toLowerCase()),
        );
        if (explicitConfigIncludes.has(nameLower)) {
            inheritedIncluded = true;
            inheritedSource = 'config';
        } else if (excludedSchemas.has(schemaLower)) {
            inheritedIncluded = false;
            inheritedSource = 'config';
        } else if (entity.ScopeDefault?.trim()) {
            inheritedIncluded = ScopeDefaultAllowsAI(entity.ScopeDefault);
            inheritedSource = 'scope-default';
        } else {
            inheritedIncluded = true;
            inheritedSource = 'default';
        }
    }

    if (entityRow !== undefined) {
        return {
            Included: entityRow.IsIncluded,
            InheritedIncluded: inheritedIncluded,
            Source: 'entity-row',
        };
    }

    return {
        Included: inheritedIncluded,
        InheritedIncluded: inheritedIncluded,
        Source: inheritedSource,
    };
}

/**
 * Evaluates whether a single field of an included entity is visible to Skip under `#24` precedence:
 * 1. `EntityFieldCatalogRule` row
 * 2. `Field.ScopeDefault` (AI visibility)
 * 3. Default (included)
 */
export function EvaluateFieldInclusion(
    field: Pick<EntityFieldInfo, 'ID' | 'ScopeDefault'>,
    rules: EntityCatalogRuleSet,
): FieldInclusionDecision {
    const fieldIdLower = (field.ID ?? '').toLowerCase();
    const fieldRow = fieldIdLower
        ? rules.FieldRules.find((r) => r.EntityFieldID.toLowerCase() === fieldIdLower)
        : undefined;

    const hasScope = Boolean(field.ScopeDefault?.trim());
    const inheritedIncluded = ScopeDefaultAllowsAI(field.ScopeDefault);
    const inheritedSource: CatalogInclusionSource = hasScope ? 'scope-default' : 'default';

    if (fieldRow !== undefined) {
        return {
            Included: fieldRow.IsIncluded,
            InheritedIncluded: inheritedIncluded,
            Source: 'field-row',
        };
    }

    return {
        Included: inheritedIncluded,
        InheritedIncluded: inheritedIncluded,
        Source: inheritedSource,
    };
}

function areCatalogRuleEntitiesInstalled(): boolean {
    try {
        const md = new Metadata();
        return Boolean(
            md.EntityByName(SCHEMA_CATALOG_RULE_ENTITY_NAME) &&
            md.EntityByName(ENTITY_CATALOG_RULE_ENTITY_NAME) &&
            md.EntityByName(ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME),
        );
    } catch {
        return false;
    }
}

/**
 * Loads all instance-level schema/entity/field catalog rules as the Skip Service account.
 * Returns `EMPTY_ENTITY_CATALOG_RULES` when the tables are not yet installed, deduplicates
 * concurrent reads, and retains last-known-good rules on transient errors.
 */
export async function LoadEntityCatalogRules(options: { CacheTtlMs?: number } = {}): Promise<EntityCatalogRuleSet> {
    const ttlMs = options.CacheTtlMs ?? CATALOG_RULES_CACHE_TTL_MS;
    const now = Date.now();
    if (ttlMs > 0 && cachedRules && cachedRules.ExpiresAt > now) {
        return cachedRules.Value;
    }

    if (!areCatalogRuleEntitiesInstalled()) {
        return EMPTY_ENTITY_CATALOG_RULES;
    }

    if (inFlightRulesLoad) {
        return inFlightRulesLoad;
    }

    inFlightRulesLoad = loadRulesInner(ttlMs);
    try {
        return await inFlightRulesLoad;
    } finally {
        inFlightRulesLoad = null;
    }
}

async function loadRulesInner(ttlMs: number): Promise<EntityCatalogRuleSet> {
    try {
        const serviceUser = GetSkipServiceUser();
        const rv = new RunView();
        const [schemaRes, entityRes, fieldRes] = await rv.RunViews([
            { EntityName: SCHEMA_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'SchemaName', 'IsIncluded'], ResultType: 'simple' },
            { EntityName: ENTITY_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'EntityID', 'IsIncluded'], ResultType: 'simple' },
            { EntityName: ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'EntityFieldID', 'IsIncluded'], ResultType: 'simple' },
        ], serviceUser);

        if (!schemaRes.Success || !entityRes.Success || !fieldRes.Success) {
            throw new Error(
                [schemaRes.ErrorMessage, entityRes.ErrorMessage, fieldRes.ErrorMessage].filter(Boolean).join('; ') ||
                'RunViews returned Success=false',
            );
        }

        const parsed: EntityCatalogRuleSet = {
            SchemaRules: ((schemaRes.Results ?? []) as Array<{ ID?: string; SchemaName?: string; IsIncluded?: boolean | number }>)
                .filter((r) => Boolean(r.SchemaName?.trim()))
                .map((r) => ({ ID: r.ID, SchemaName: r.SchemaName!.trim(), IsIncluded: Boolean(r.IsIncluded) })),
            EntityRules: ((entityRes.Results ?? []) as Array<{ ID?: string; EntityID?: string; IsIncluded?: boolean | number }>)
                .filter((r) => Boolean(r.EntityID?.trim()))
                .map((r) => ({ ID: r.ID, EntityID: r.EntityID!.trim(), IsIncluded: Boolean(r.IsIncluded) })),
            FieldRules: ((fieldRes.Results ?? []) as Array<{ ID?: string; EntityFieldID?: string; IsIncluded?: boolean | number }>)
                .filter((r) => Boolean(r.EntityFieldID?.trim()))
                .map((r) => ({ ID: r.ID, EntityFieldID: r.EntityFieldID!.trim(), IsIncluded: Boolean(r.IsIncluded) })),
        };

        lastKnownGoodRules = parsed;
        if (ttlMs > 0) {
            cachedRules = { Value: parsed, ExpiresAt: Date.now() + ttlMs };
        }
        return parsed;
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        LogError(`[SkipEntityCatalog] Failed to load entity catalog rules: ${msg}; retaining last known good rules.`);
        return lastKnownGoodRules;
    }
}

/**
 * Convenience helper for resolvers (e.g. `ProfileEntityFieldsResolver`) to enforce instance-level
 * entity exclusions beyond the catalog payload (#24).
 */
export async function IsEntityAllowedInSkipCatalog(entity: Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'ScopeDefault'>): Promise<boolean> {
    const rules = await LoadEntityCatalogRules();
    return EvaluateEntityInclusion(entity, rules, getSkipConfig().entitiesToSend).Included;
}
