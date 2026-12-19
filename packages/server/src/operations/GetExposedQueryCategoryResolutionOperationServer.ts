/**
 * Server implementation of `SkipAdmin.GetExposedQueryCategoryResolution` (#68): what the Skip Admin Queries page
 * shows for each query category. It resolves exposure with the same function the catalog uses, so the page and the
 * catalog cannot disagree.
 *
 * ## Authorization
 *
 * The caller needs read permission on `Skip Client: Exposed Query Categories`, which only Skip Administrator and the
 * Skip service account hold. The rows themselves are read as the Skip service account, as the catalog reads them.
 */
import { BaseRemotableOperation, Metadata, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { QueryEngine } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { getSkipConfig } from '@askskip/core';
import {
    GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY,
    GetExposedQueryCategoryResolutionOperation,
    HasSkipAdministratorRole,
    type GetExposedQueryCategoryResolutionInput,
    type GetExposedQueryCategoryResolutionOutput,
} from '@askskip/core-entities';
import { SKIP_EXPOSED_QUERY_CATEGORIES } from '@askskip/types';
import {
    FindUnmatchedExposedCategoryRoots,
    LoadExposedQueryCategoryOverrides,
    ResolveExposedQueryCategories,
    SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME,
    type ExposedQueryCategoryBaseSource,
} from '../query-catalog.js';

/**
 * Whether the base set is the built-in defaults or a list from `skip.config.cjs`. The loaded config always carries a
 * list (the defaults when the file sets none), so a config that lists exactly the defaults reads as `default`.
 */
function baseSourceOf(baseRoots: readonly string[]): ExposedQueryCategoryBaseSource {
    const defaults = new Set(SKIP_EXPOSED_QUERY_CATEGORIES.map((root) => root.toLowerCase()));
    const sameAsDefaults = baseRoots.length === defaults.size && baseRoots.every((root) => defaults.has(root.trim().toLowerCase()));
    return sameAsDefaults ? 'default' : 'config';
}

@RegisterClass(BaseRemotableOperation, GET_EXPOSED_QUERY_CATEGORY_RESOLUTION_OPERATION_KEY)
export class GetExposedQueryCategoryResolutionOperationServer extends GetExposedQueryCategoryResolutionOperation {
    protected override async Authorize(_input: GetExposedQueryCategoryResolutionInput, user: UserInfo): Promise<boolean> {
        if (!HasSkipAdministratorRole(user)) return false;
        const entity = new Metadata().EntityByName(SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME);
        return entity?.GetUserPermisions(user)?.CanRead === true;
    }

    protected override async InternalExecute(
        _input: GetExposedQueryCategoryResolutionInput,
        _provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<GetExposedQueryCategoryResolutionOutput> {
        await QueryEngine.Instance.Config(false, user);
        const baseRoots = getSkipConfig().exposedQueryCategories ?? SKIP_EXPOSED_QUERY_CATEGORIES;
        const overrides = await LoadExposedQueryCategoryOverrides();
        const baseSource = baseSourceOf(baseRoots);
        return {
            Categories: ResolveExposedQueryCategories(QueryEngine.Instance, overrides, baseRoots, baseSource),
            UnmatchedConfiguredCategories: baseSource === 'config' ? FindUnmatchedExposedCategoryRoots(QueryEngine.Instance, baseRoots) : [],
        };
    }
}
