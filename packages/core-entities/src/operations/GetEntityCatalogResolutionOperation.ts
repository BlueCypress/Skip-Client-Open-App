/**
 * `SkipAdmin.GetEntityCatalogResolution` — MJ Remote Operation returning, for every schema and entity (and for one
 * entity's fields), whether Skip's catalog carries it and why (#24).
 *
 * The answer depends on `entitiesToSend` in `skip.config.cjs`, which only the MJAPI server can read, so the Skip
 * Admin Data Access page asks the server instead of working it out from the rows it can load itself.
 *
 * This is the universal declaration (the call site is the same on client and server):
 *
 * ```typescript
 * const result = await new GetEntityCatalogResolutionOperation().Execute({ EntityID: selectedEntityID });
 * if (result.Success) { ... result.Output?.Schemas, result.Output?.Entities, result.Output?.Fields ... }
 * ```
 *
 * The server implementation is `GetEntityCatalogResolutionOperationServer` (`@askskip/server`), registered under the
 * same key; the MJ ClassFactory hands the server resolver that one (last registration wins). On the client,
 * `Execute()` goes over MJ's generic `ExecuteRemoteOperation` mutation and this class's `InternalExecute` never runs.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

/** Stable registry key and wire token of the operation. */
export const GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY = 'SkipAdmin.GetEntityCatalogResolution';

/** What an admin chose for one schema, entity or field: nothing (follow what it inherits), include, or exclude. */
export type SkipCatalogOverrideState = 'inherit' | 'include' | 'exclude';

/**
 * What decided whether Skip sees an item: its own rule row (`entity-row`, `field-row`, or `schema-row` for a schema),
 * the schema's rule row, Skip Client's own `skip_client` app schema (`app-schema`, excluded by default),
 * `entitiesToSend` in `skip.config.cjs`, MJ's `ScopeDefault`, or nothing (sent by default).
 */
export type SkipCatalogInclusionSource =
    | 'entity-row'
    | 'field-row'
    | 'schema-row'
    | 'app-schema'
    | 'config'
    | 'scope-default'
    | 'default';

/** One schema's, entity's or field's place in Skip's catalog. */
export interface SkipCatalogItemResolution {
    /** The key its rule row is stored under: the schema name, the entity ID, or the entity field ID. */
    TargetKey: string;
    /** Schema name, entity name or field name, for display. */
    Name: string;
    /** The schema an entity belongs to; `null` for schemas and fields. */
    SchemaName: string | null;
    /**
     * Whether the item's own rules let Skip see it. An entity's fields are sent only when the entity is, so a field
     * of an excluded entity can read `true` here and still never reach Skip.
     */
    EffectiveIncluded: boolean;
    /** What the item would be without its own rule row. */
    InheritedIncluded: boolean;
    Source: SkipCatalogInclusionSource;
    OverrideState: SkipCatalogOverrideState;
    /** ID of the item's own rule row, when it has one. */
    OverrideRowID: string | null;
}

export interface GetEntityCatalogResolutionInput {
    /** When set, `Fields` holds this entity's fields. Fields are returned for one entity at a time to keep the response small. */
    EntityID?: string;
}

export interface GetEntityCatalogResolutionOutput {
    /** Every schema that has at least one entity, sorted by name. */
    Schemas: SkipCatalogItemResolution[];
    /** Every entity, sorted by schema then name. */
    Entities: SkipCatalogItemResolution[];
    /** The fields of `EntityID` in their MJ sequence; empty when no `EntityID` was given or it matches no entity. */
    Fields: SkipCatalogItemResolution[];
}

@RegisterClass(BaseRemotableOperation, GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY)
export class GetEntityCatalogResolutionOperation extends BaseRemotableOperation<
    GetEntityCatalogResolutionInput,
    GetEntityCatalogResolutionOutput
> {
    public readonly OperationKey: string = GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY;

    protected override async InternalExecute(
        _input: GetEntityCatalogResolutionInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetEntityCatalogResolutionOutput> {
        throw new Error(
            `${GET_ENTITY_CATALOG_RESOLUTION_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
            `(GetEntityCatalogResolutionOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
