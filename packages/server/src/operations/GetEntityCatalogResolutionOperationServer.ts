/**
 * Server implementation of `SkipAdmin.GetEntityCatalogResolution` (#24): what the Skip Admin Data Access page shows
 * for each schema, entity and field. It resolves inclusion with the same functions the catalog uses, so the page and
 * the catalog cannot disagree.
 *
 * ## Authorization
 *
 * The caller needs read permission on the three catalog rule entities, which only Skip Administrator and the Skip
 * service account hold. The rows themselves are read as the Skip service account, as the catalog reads them.
 */
import {
    BaseRemotableOperation,
    Metadata,
    type EntityInfo,
    type IMetadataProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { getSkipConfig, type SkipEntitiesToSendConfig } from '@askskip/core';
import {
    GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY,
    GetEntityCatalogResolutionOperation,
    HasSkipAdministratorRole,
    type GetEntityCatalogResolutionInput,
    type GetEntityCatalogResolutionOutput,
    type SkipCatalogItemResolution,
    type SkipCatalogOverrideState,
} from '@askskip/core-entities';
import {
    ENTITY_CATALOG_RULE_ENTITY_NAME,
    ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME,
    EvaluateEntityInclusion,
    EvaluateFieldInclusion,
    EvaluateSchemaInclusion,
    LoadEntityCatalogRules,
    SCHEMA_CATALOG_RULE_ENTITY_NAME,
    type EntityCatalogRuleSet,
} from '../entity-catalog-rules.js';

const RULE_ENTITY_NAMES = [SCHEMA_CATALOG_RULE_ENTITY_NAME, ENTITY_CATALOG_RULE_ENTITY_NAME, ENTITY_FIELD_CATALOG_RULE_ENTITY_NAME];

function overrideOf(row: { ID?: string; IsIncluded: boolean } | undefined): Pick<SkipCatalogItemResolution, 'OverrideState' | 'OverrideRowID'> {
    const state: SkipCatalogOverrideState = row ? (row.IsIncluded ? 'include' : 'exclude') : 'inherit';
    return { OverrideState: state, OverrideRowID: row?.ID ?? null };
}

function resolveSchemas(entities: readonly EntityInfo[], rules: EntityCatalogRuleSet, config: SkipEntitiesToSendConfig | undefined): SkipCatalogItemResolution[] {
    const names = new Map<string, string>();
    for (const entity of entities) {
        const name = entity.SchemaName?.trim();
        if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    return [...names.entries()]
        .map(([lower, name]): SkipCatalogItemResolution => {
            const decision = EvaluateSchemaInclusion(name, rules, config);
            const row = rules.SchemaRules.find((rule) => rule.SchemaName.trim().toLowerCase() === lower);
            return {
                TargetKey: name,
                Name: name,
                SchemaName: null,
                EffectiveIncluded: decision.Included,
                InheritedIncluded: decision.InheritedIncluded,
                Source: decision.Source,
                ...overrideOf(row),
            };
        })
        .sort((a, b) => a.Name.localeCompare(b.Name));
}

function resolveEntities(entities: readonly EntityInfo[], rules: EntityCatalogRuleSet, config: SkipEntitiesToSendConfig | undefined): SkipCatalogItemResolution[] {
    return entities
        .map((entity): SkipCatalogItemResolution => {
            const decision = EvaluateEntityInclusion(entity, rules, config);
            const row = rules.EntityRules.find((rule) => rule.EntityID.toLowerCase() === entity.ID.toLowerCase());
            return {
                TargetKey: entity.ID,
                Name: entity.Name,
                SchemaName: entity.SchemaName,
                EffectiveIncluded: decision.Included,
                InheritedIncluded: decision.InheritedIncluded,
                Source: decision.Source,
                ...overrideOf(row),
            };
        })
        .sort((a, b) => (a.SchemaName ?? '').localeCompare(b.SchemaName ?? '') || a.Name.localeCompare(b.Name));
}

function resolveFields(entity: EntityInfo | undefined, rules: EntityCatalogRuleSet): SkipCatalogItemResolution[] {
    if (!entity) return [];
    return entity.Fields.map((field): SkipCatalogItemResolution => {
        const decision = EvaluateFieldInclusion(field, rules);
        const row = rules.FieldRules.find((rule) => rule.EntityFieldID.toLowerCase() === field.ID.toLowerCase());
        return {
            TargetKey: field.ID,
            Name: field.Name,
            SchemaName: null,
            EffectiveIncluded: decision.Included,
            InheritedIncluded: decision.InheritedIncluded,
            Source: decision.Source,
            ...overrideOf(row),
        };
    });
}

@RegisterClass(BaseRemotableOperation, GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY)
export class GetEntityCatalogResolutionOperationServer extends GetEntityCatalogResolutionOperation {
    protected override async Authorize(_input: GetEntityCatalogResolutionInput, user: UserInfo): Promise<boolean> {
        if (!HasSkipAdministratorRole(user)) return false;
        const md = new Metadata();
        return RULE_ENTITY_NAMES.every((name) => md.EntityByName(name)?.GetUserPermisions(user)?.CanRead === true);
    }

    protected override async InternalExecute(
        input: GetEntityCatalogResolutionInput,
        provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetEntityCatalogResolutionOutput> {
        const rules = await LoadEntityCatalogRules();
        const config = getSkipConfig().entitiesToSend;
        const entities = provider.Entities;
        const entityID = input.EntityID?.trim().toLowerCase();
        const selected = entityID ? entities.find((entity) => entity.ID.toLowerCase() === entityID) : undefined;
        return {
            Schemas: resolveSchemas(entities, rules, config),
            Entities: resolveEntities(entities, rules, config),
            Fields: resolveFields(selected, rules),
        };
    }
}
