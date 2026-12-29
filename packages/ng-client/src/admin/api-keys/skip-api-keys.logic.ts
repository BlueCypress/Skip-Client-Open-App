import type {
    SkipAdminAPIKeyItem,
    SkipAdminGrantableScopeItem,
} from '@askskip/core-entities';

export function FilterAllowedGrantableScopes(
    grantable: readonly SkipAdminGrantableScopeItem[],
    callerScopes: readonly string[],
): readonly SkipAdminGrantableScopeItem[] {
    const allowed = new Set(callerScopes);
    if (allowed.has('full_access')) return grantable;
    return grantable.filter(g => allowed.has(g.ScopePath));
}

export function CanRevokeAPIKeyItem(key: SkipAdminAPIKeyItem): boolean {
    return key.Status === 'Active' && !key.IsCurrentKey;
}
