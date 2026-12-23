/**
 * `SkipAdmin.GetExposedQueryCategoryResolution` — MJ Remote Operation returning, for every query category, whether
 * Skip's catalog carries it and why (#68).
 *
 * The answer depends on `exposedQueryCategories` in `skip.config.cjs`, which only the MJAPI server can read, so the
 * Skip Admin Queries page asks the server instead of working it out from the rows it can load itself.
 *
 * This is the universal declaration (the call site is the same on client and server):
 *
 * ```typescript
 * const result = await new GetExposedQueryCategoryResolutionOperation().Execute({});
 * if (result.Success) { ... result.Output?.Categories ... }
 * ```
 *
 * The server implementation is `GetExposedQueryCategoryResolutionOperationServer` (`@askskip/server`), registered
 * under the same key; the MJ ClassFactory hands the server resolver that one (last registration wins). On the client,
 * `Execute()` goes over MJ's generic `ExecuteRemoteOperation` mutation and this class's `InternalExecute` never runs.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

/** Stable registry key and wire token of the operation. */
export const GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY = 'SkipAdmin.GetExposedQueryCategoryResolution';

/** What an admin chose for one category: nothing (follow the parent, config or defaults), expose, or hide. */
export type SkipQueryCategoryOverrideState = 'inherit' | 'expose' | 'hide';

/**
 * What decided a category's exposure: its own row, the nearest ancestor's row, the `skip.config.cjs` list, the
 * built-in defaults, or nothing (not exposed, and no row says otherwise).
 */
export type SkipQueryCategoryExposureSource = 'default' | 'config' | 'row' | 'inherited-row' | 'none';

/** One query category's place in Skip's catalog. */
export interface SkipQueryCategoryExposureResolution {
    CategoryID: string;
    CategoryPath: string;
    /** Whether Skip's catalog carries this category's Approved queries. */
    EffectiveExposed: boolean;
    /** What the category would be without its own row: the nearest ancestor's row, else config or the defaults. */
    InheritedExposed: boolean;
    Source: SkipQueryCategoryExposureSource;
    OverrideState: SkipQueryCategoryOverrideState;
    /** ID of the category's own `Skip Client: Exposed Query Categories` row, when it has one. */
    OverrideRowID: string | null;
}

/** The operation takes no input. */
export type GetExposedQueryCategoryResolutionInput = Record<string, never>;

export interface GetExposedQueryCategoryResolutionOutput {
    /** Every query category, sorted by path. */
    Categories: SkipQueryCategoryExposureResolution[];
    /**
     * Entries of `exposedQueryCategories` in `skip.config.cjs` that name no existing category (a typo, or a category
     * since renamed or deleted), so they expose nothing. Empty when the built-in defaults are in use.
     */
    UnmatchedConfiguredCategories: string[];
}

@RegisterClass(BaseRemotableOperation, GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY)
export class GetExposedQueryCategoryResolutionOperation extends BaseRemotableOperation<
    GetExposedQueryCategoryResolutionInput,
    GetExposedQueryCategoryResolutionOutput
> {
    public readonly OperationKey: string = GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY;

    protected override async InternalExecute(
        _input: GetExposedQueryCategoryResolutionInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetExposedQueryCategoryResolutionOutput> {
        throw new Error(
            `${GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
            `(GetExposedQueryCategoryResolutionOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
