/**
 * Evaluates per-caller entity readability (`CanRead`, Row-Level Security filters, and Field-Level Security
 * restrictions) against the exposed client entity catalog (`H3`), keeping `SkipCatalog` shared per org while
 * giving Skip Brain immediate per-user permission awareness with zero extra callbacks.
 */
import type { EntityInfo, UserInfo } from '@memberjunction/core';
import type { SkipCallerEntityAccess } from '@askskip/types';

interface EntityLikeWithPermissions {
    readonly ID: string;
    readonly Name?: string;
    readonly Fields?: ReadonlyArray<{
        readonly Name?: string;
        GetUserPermisions?: (user: UserInfo) => { CanRead?: boolean } | null | undefined;
    }>;
    GetUserPermisions?: (user: UserInfo) => { CanRead?: boolean } | null | undefined;
    GetEffectiveRowFilterWhereClause?: (user: UserInfo) => string | null | undefined;
    UserExemptFromRowLevelSecurity?: (user: UserInfo, type: unknown) => boolean;
}

export function EvaluateCallerEntityAccess(
    entities: readonly EntityInfo[],
    contextUser: UserInfo | undefined,
): SkipCallerEntityAccess {
    if (!contextUser || entities.length === 0) {
        return { unreadableEntityIDs: [], rlsFilteredEntityIDs: [], flsRestrictedEntityIDs: [] };
    }

    const unreadableEntityIDs: string[] = [];
    const rlsFilteredEntityIDs: string[] = [];
    const flsRestrictedEntityIDs: string[] = [];

    for (const raw of entities) {
        const entity = raw as unknown as EntityLikeWithPermissions;
        if (!entity?.ID) continue;

        if (typeof entity.GetUserPermisions === 'function') {
            const perms = entity.GetUserPermisions(contextUser);
            if (!perms || perms.CanRead !== true) {
                unreadableEntityIDs.push(entity.ID);
                continue;
            }
        }

        if (typeof entity.GetEffectiveRowFilterWhereClause === 'function') {
            const whereClause = entity.GetEffectiveRowFilterWhereClause(contextUser);
            if (typeof whereClause === 'string' && whereClause.trim().length > 0) {
                rlsFilteredEntityIDs.push(entity.ID);
            }
        }

        if (Array.isArray(entity.Fields) && entity.Fields.some(f => isFieldReadDenied(f, contextUser))) {
            flsRestrictedEntityIDs.push(entity.ID);
        }
    }

    return { unreadableEntityIDs, rlsFilteredEntityIDs, flsRestrictedEntityIDs };
}

function isFieldReadDenied(
    field: NonNullable<EntityLikeWithPermissions['Fields']>[number],
    user: UserInfo,
): boolean {
    if (typeof field.GetUserPermisions !== 'function') return false;
    const perms = field.GetUserPermisions(user);
    return perms != null && perms.CanRead === false;
}
