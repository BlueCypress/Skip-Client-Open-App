/**
 * Instance-level entity & field catalog rules stored in `skip_client` (#24).
 *
 * Precedence (highest to lowest):
 *   Entity: EntityCatalogRule row -> SchemaCatalogRule row -> skip_client app schema (excluded) -> skip.config.cjs entitiesToSend -> ScopeDefault -> default (included)
 *   Field:  EntityFieldCatalogRule row -> Field ScopeDefault -> default (included)
 *
 * Read as the Skip Service account (`GetSkipServiceUser()`) with in-flight dedupe and
 * immediate invalidation on MJGlobal entity save/delete events (with a short 5s backstop TTL
 * for writes made through another MJAPI instance).
 *
 * Fail-closed semantics: when the tables are installed but cannot be read, the last rules read
 * in this process are kept; when none were ever read, the load throws. Skip is never sent a
 * catalog built without rules that exist, because that would include what an admin excluded.
 */
import { LogError, Metadata, RunView, type EntityFieldInfo, type EntityInfo } from '@memberjunction/core';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import { GetSkipServiceUser } from './skip-service-user.js';
import { RunAsInternalSkipConfigRead } from './internal-skip-read-context.js';

export const SCHEMA_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Schema Catalog Rules';
export const ENTITY_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Catalog Rules';
export const ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME = 'Skip Client: Entity Field Catalog Rules';

/**
 * Skip Client's own Open App schema, excluded from Skip's entity catalog by default even when an
 * existing `skip.config.cjs` only lists `excludeSchemas: ['__mj']`. Admins can still include it
 * explicitly with a `SchemaCatalogRule` or `EntityCatalogRule` row.
 */
export const SKIP_CLIENT_APP_SCHEMA = 'skip_client';

export function IsSkipClientAppSchema(schemaName: string | null | undefined): boolean {
    return (schemaName ?? '').trim().toLowerCase() === SKIP_CLIENT_APP_SCHEMA;
}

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
    | 'app-schema'
    | 'config'
    | 'scope-default'
    | 'default';

export interface SchemaInclusionDecision {
    readonly Included: boolean;
    readonly InheritedIncluded: boolean;
    readonly Source: CatalogInclusionSource;
}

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

interface InFlightRulesLoad {
    Generation: number;
    Result: Promise<EntityCatalogRuleSet>;
}

let cachedRules: CachedRules | null = null;
let lastKnownGoodRules: EntityCatalogRuleSet | null = null;
let inFlightRulesLoad: InFlightRulesLoad | null = null;
/** Bumped by every invalidation, so a load an invalidation overtook is neither shared nor cached. */
let rulesGeneration = 0;

/** Clears the in-memory catalog-rules TTL cache so the next request reloads from DB. */
export function InvalidateEntityCatalogRulesCache(): void {
    cachedRules = null;
    rulesGeneration++;
}

/** Resets all module-level cache state (for unit tests). */
export function ResetEntityCatalogRulesStateForTests(): void {
    cachedRules = null;
    lastKnownGoodRules = null;
    inFlightRulesLoad = null;
    rulesGeneration++;
}

/** True when `scopeDefault` permits AI visibility (empty, includes `'all'`, or includes `'ai'`). */
export function ScopeDefaultAllowsAI(scopeDefault: string | null | undefined): boolean {
    const trimmed = scopeDefault?.trim();
    if (!trimmed) return true;
    const scopes = trimmed.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return scopes.length === 0 || scopes.includes('all') || scopes.includes('ai');
}

/**
 * Evaluates whether a schema is included in Skip's instance catalog:
 * 1. `SchemaCatalogRule` row
 * 2. Built-in `skip_client` app schema exclusion (`'app-schema'`)
 * 3. `skip.config.cjs` `entitiesToSend.excludeSchemas` (`'config'`)
 * 4. Default (included)
 *
 * Shared by `GetEntityCatalogResolutionOperationServer` so the Data Access page and
 * `EvaluateEntityInclusion` can never disagree.
 */
export function EvaluateSchemaInclusion(
    schemaName: string,
    rules: EntityCatalogRuleSet,
    entitiesToSend?: SkipEntitiesToSendConfig,
): SchemaInclusionDecision {
    const schemaLower = schemaName.trim().toLowerCase();
    const schemaRow = rules.SchemaRules.find((r) => r.SchemaName.trim().toLowerCase() === schemaLower);

    let inheritedIncluded: boolean;
    let inheritedSource: CatalogInclusionSource;

    if (IsSkipClientAppSchema(schemaLower)) {
        inheritedIncluded = false;
        inheritedSource = 'app-schema';
    } else {
        const excludedSchemas = new Set((entitiesToSend?.excludeSchemas ?? []).map((s) => s.trim().toLowerCase()));
        if (excludedSchemas.has(schemaLower)) {
            inheritedIncluded = false;
            inheritedSource = 'config';
        } else {
            inheritedIncluded = true;
            inheritedSource = 'default';
        }
    }

    if (schemaRow !== undefined) {
        return {
            Included: schemaRow.IsIncluded,
            InheritedIncluded: inheritedIncluded,
            Source: 'schema-row',
        };
    }

    return {
        Included: inheritedIncluded,
        InheritedIncluded: inheritedIncluded,
        Source: inheritedSource,
    };
}

/**
 * Evaluates whether a single entity is included in Skip's instance catalog under `#24` precedence:
 * 1. `EntityCatalogRule` row
 * 2. `SchemaCatalogRule` row
 * 3. Built-in `skip_client` app schema exclusion (`'app-schema'`)
 * 4. `skip.config.cjs` `entitiesToSend` (`excludeSchemas` / `includeEntitiesFromExcludedSchemas`)
 * 5. `Entity.ScopeDefault` (AI visibility)
 * 6. Default (included)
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
    } else if (IsSkipClientAppSchema(schemaLower)) {
        inheritedIncluded = false;
        inheritedSource = 'app-schema';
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
 * Returns `EMPTY_ENTITY_CATALOG_RULES` when the tables are not yet installed and deduplicates
 * concurrent reads. On a read error it logs and returns the last rules read in this process;
 * with none to fall back on it throws (see the fail-closed note at the top of this file).
 *
 * Reloads that find the same rows return the SAME object, so callers can compare by identity
 * to tell whether the rules changed (the Skip entity payload cache does).
 */
export async function LoadEntityCatalogRules(options: { CacheTtlMs?: number } = {}): Promise<EntityCatalogRuleSet> {
    const ttlMs = options.CacheTtlMs ?? CATALOG_RULES_CACHE_TTL_MS;
    if (ttlMs > 0 && cachedRules && cachedRules.ExpiresAt > Date.now()) {
        return cachedRules.Value;
    }

    if (!areCatalogRuleEntitiesInstalled()) {
        return EMPTY_ENTITY_CATALOG_RULES;
    }

    if (inFlightRulesLoad?.Generation === rulesGeneration) {
        return inFlightRulesLoad.Result;
    }

    const load: InFlightRulesLoad = { Generation: rulesGeneration, Result: loadRulesInner(ttlMs, rulesGeneration) };
    inFlightRulesLoad = load;
    try {
        return await load.Result;
    } finally {
        if (inFlightRulesLoad === load) {
            inFlightRulesLoad = null;
        }
    }
}

async function loadRulesInner(ttlMs: number, generation: number): Promise<EntityCatalogRuleSet> {
    try {
        const rules = keepIdentityWhenUnchanged(await readRules());
        if (generation === rulesGeneration) {
            lastKnownGoodRules = rules;
            if (ttlMs > 0) {
                cachedRules = { Value: rules, ExpiresAt: Date.now() + ttlMs };
            }
        }
        return rules;
    } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        if (!lastKnownGoodRules) {
            LogError(`[SkipEntityCatalog] Failed to load entity catalog rules: ${msg}; no earlier rules to fall back on.`);
            throw new Error(`Skip entity catalog rules could not be read, so the catalog cannot be built safely: ${msg}`);
        }
        LogError(`[SkipEntityCatalog] Failed to load entity catalog rules: ${msg}; retaining last known good rules.`);
        return lastKnownGoodRules;
    }
}

async function readRules(): Promise<EntityCatalogRuleSet> {
    const serviceUser = GetSkipServiceUser();
    const rv = new RunView();
    const [schemaRes, entityRes, fieldRes] = await RunAsInternalSkipConfigRead(() =>
        rv.RunViews([
            { EntityName: SCHEMA_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'SchemaName', 'IsIncluded'], ResultType: 'simple' },
            { EntityName: ENTITY_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'EntityID', 'IsIncluded'], ResultType: 'simple' },
            { EntityName: ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME, Fields: ['ID', 'EntityFieldID', 'IsIncluded'], ResultType: 'simple' },
        ], serviceUser),
    );

    if (!schemaRes.Success || !entityRes.Success || !fieldRes.Success) {
        throw new Error(
            [schemaRes.ErrorMessage, entityRes.ErrorMessage, fieldRes.ErrorMessage].filter(Boolean).join('; ') ||
            'RunViews returned Success=false',
        );
    }

    return {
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
}

/** Returns the previous rule set object when `rules` holds the same rows, so identity means "unchanged". */
function keepIdentityWhenUnchanged(rules: EntityCatalogRuleSet): EntityCatalogRuleSet {
    return lastKnownGoodRules && rulesSignature(lastKnownGoodRules) === rulesSignature(rules) ? lastKnownGoodRules : rules;
}

function rulesSignature(rules: EntityCatalogRuleSet): string {
    const part = (rows: readonly string[]): string => [...rows].sort().join(',');
    return [
        part(rules.SchemaRules.map((r) => `${r.SchemaName.toLowerCase()}=${r.IsIncluded}`)),
        part(rules.EntityRules.map((r) => `${r.EntityID.toLowerCase()}=${r.IsIncluded}`)),
        part(rules.FieldRules.map((r) => `${r.EntityFieldID.toLowerCase()}=${r.IsIncluded}`)),
    ].join('|');
}

/**
 * Convenience helper for resolvers (e.g. `ProfileEntityFieldsResolver`) to enforce instance-level
 * entity exclusions beyond the catalog payload (#24).
 */
export async function IsEntityAllowedInSkipCatalog(entity: Pick<EntityInfo, 'ID' | 'Name' | 'SchemaName' | 'ScopeDefault'>): Promise<boolean> {
    const rules = await LoadEntityCatalogRules();
    return EvaluateEntityInclusion(entity, rules, getSkipConfig().entitiesToSend).Included;
}

/**
 * Names of the entity's fields Skip may not see (a field rule or the field's `ScopeDefault`), lowercased.
 * Resolvers that describe an entity's columns outside the catalog payload leave these out.
 */
export async function GetFieldsExcludedFromSkipCatalog(entity: Pick<EntityInfo, 'Fields'>): Promise<ReadonlySet<string>> {
    const rules = await LoadEntityCatalogRules();
    return new Set(
        entity.Fields.filter((f) => !EvaluateFieldInclusion(f, rules).Included).map((f) => f.Name.toLowerCase()),
    );
}
