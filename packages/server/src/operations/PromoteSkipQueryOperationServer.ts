/**
 * Server implementation of `SkipAdmin.PromoteSkipQuery` (#68 / #85): copies a Skip-generated
 * query into a target category atomically on the server.
 *
 * Security & atomicity invariants:
 * - Reads `MJ: Query Permissions`, `MJ: Query SQLs`, and target-category query names in a single
 *   `RunViews` batch and checks every `.Success` before creating anything.
 * - Pre-checks Create permission on `MJ: Query Permissions` / `MJ: Query SQLs` whenever child
 *   rows exist to copy, so permission errors fail before creating the query.
 * - ALWAYS creates the copied `MJ: Queries` row in `'Pending'` status first so it is never
 *   runnable or composable before its permissions are persisted.
 * - Checks every child `Save()` result.
 * - Does NOT copy `MJ: Query Parameters` — MJ's `MJQueryEntityServer` extracts parameters from
 *   the SQL automatically without colliding on the `(QueryID, Name)` unique constraint.
 * - Transitions the copy to `'Approved'` ONLY after all permissions and SQL variants succeed
 *   (and only when the caller holds approval authority).
 * - On any failure after creating the copy, deletes created child rows and the Pending copy
 *   (falling back to the Skip Service account if the caller lacks Delete permission on the
 *   freshly-created orphan) and throws the real error.
 *
 * ## Authorization
 *
 * Caller must hold Read on `Skip Client: Exposed Query Categories` (Skip Admin gate) plus Read
 * and Create on `MJ: Queries`. All reads and writes execute as the acting user.
 */
import {
    BaseRemotableOperation,
    LogError,
    Metadata,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type RemoteOpServerContext,
    type UserInfo,
} from '@memberjunction/core';
import {
    MJQueryEntity,
    MJQueryPermissionEntity,
    MJQuerySQLEntity,
} from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import {
    PROMOTE_SKIP_QUERY_OPERATION_KEY,
    PromoteSkipQueryOperation,
    type PromoteSkipQueryInput,
    type PromoteSkipQueryOutput,
} from '@askskip/core-entities';
import { SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME } from '../query-catalog.js';
import { FindSkipServiceUser } from '../skip-service-user.js';
import { requireValidUUID } from '../uuid-guard.js';

const QUERIES_ENTITY_NAME = 'MJ: Queries';
const QUERY_PERMISSIONS_ENTITY_NAME = 'MJ: Query Permissions';
const QUERY_SQLS_ENTITY_NAME = 'MJ: Query SQLs';

interface SourcePermissionRow {
    readonly RoleID: string;
}

interface SourceQuerySQLRow {
    readonly SQLDialectID: string;
    readonly SQL: string;
}

interface SourcePromoteContext {
    readonly SourceEntity: MJQueryEntity;
    readonly Permissions: readonly SourcePermissionRow[];
    readonly QuerySQLs: readonly SourceQuerySQLRow[];
}

function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

function extractEntityError(entity: BaseEntity, fallback: string): string {
    const msg = entity.LatestResult?.CompleteMessage?.trim();
    return msg || fallback;
}

function copyQueryFieldsToPendingCopy(
    source: MJQueryEntity,
    target: MJQueryEntity,
    name: string,
    targetCategoryID: string,
): void {
    target.Name = name;
    target.CategoryID = targetCategoryID;
    target.UserQuestion = source.UserQuestion;
    target.Description = source.Description;
    target.SQL = source.SQL;
    target.TechnicalDescription = source.TechnicalDescription;
    target.OriginalSQL = source.OriginalSQL;
    target.Feedback = source.Feedback;
    // Always create in Pending state first; only approve after permissions & SQLs succeed.
    target.Status = 'Pending';
    target.QualityRank = source.QualityRank;
    target.ExecutionCostRank = source.ExecutionCostRank;
    target.UsesTemplate = source.UsesTemplate;
    target.AuditQueryRuns = source.AuditQueryRuns;
    target.CacheEnabled = source.CacheEnabled;
    target.CacheTTLMinutes = source.CacheTTLMinutes;
    target.CacheMaxSize = source.CacheMaxSize;
    target.CacheValidationSQL = source.CacheValidationSQL;
    target.SQLDialectID = source.SQLDialectID;
    target.Reusable = source.Reusable;
    target.ExternalDataSourceID = source.ExternalDataSourceID;
    target.IsMaterialized = source.IsMaterialized;
}

function canUserApproveQueries(provider: IMetadataProvider, user: UserInfo): boolean {
    const queryPerm = provider.EntityByName(QUERIES_ENTITY_NAME)?.GetUserPermisions(user);
    return queryPerm?.CanUpdate === true && user.Type === 'Owner';
}

async function loadSourceAndValidateCollision(
    provider: IMetadataProvider,
    user: UserInfo,
    sourceQueryID: string,
    targetCategoryID: string,
    targetName: string,
): Promise<SourcePromoteContext> {
    const sourceEntity = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, user);
    const loaded = await sourceEntity.Load(sourceQueryID);
    if (!loaded) {
        throw new Error(`Could not load source query "${sourceQueryID}".`);
    }
    if (!sourceEntity.SQL?.trim()) {
        throw new Error(`Cannot promote query "${sourceEntity.Name}": source SQL is missing.`);
    }

    const rv = new RunView();
    const [permRes, sqlRes, targetQueriesRes] = await rv.RunViews(
        [
            {
                EntityName: QUERY_PERMISSIONS_ENTITY_NAME,
                ExtraFilter: `QueryID=${quoteSqlString(sourceQueryID)}`,
                Fields: ['RoleID'],
                ResultType: 'simple',
            },
            {
                EntityName: QUERY_SQLS_ENTITY_NAME,
                ExtraFilter: `QueryID=${quoteSqlString(sourceQueryID)}`,
                Fields: ['SQLDialectID', 'SQL'],
                ResultType: 'simple',
            },
            {
                EntityName: QUERIES_ENTITY_NAME,
                ExtraFilter: `CategoryID=${quoteSqlString(targetCategoryID)}`,
                Fields: ['ID', 'Name'],
                ResultType: 'simple',
            },
        ],
        user,
    );

    if (!permRes.Success) {
        throw new Error(
            `Failed to load ${QUERY_PERMISSIONS_ENTITY_NAME}: ${permRes.ErrorMessage || 'RunViews returned Success=false'}`,
        );
    }
    if (!sqlRes.Success) {
        throw new Error(
            `Failed to load ${QUERY_SQLS_ENTITY_NAME}: ${sqlRes.ErrorMessage || 'RunViews returned Success=false'}`,
        );
    }
    if (!targetQueriesRes.Success) {
        throw new Error(
            `Failed to check target category query names: ${targetQueriesRes.ErrorMessage || 'RunViews returned Success=false'}`,
        );
    }

    const targetLower = targetName.toLowerCase();
    const existingRows = (targetQueriesRes.Results ?? []) as Array<Record<string, unknown>>;
    if (existingRows.some((row) => String(row['Name'] ?? '').trim().toLowerCase() === targetLower)) {
        throw new Error(`A query named "${targetName}" already exists in the target category. Choose a different name.`);
    }

    const permissions: SourcePermissionRow[] = ((permRes.Results ?? []) as Array<Record<string, unknown>>)
        .map((row) => ({ RoleID: String(row['RoleID'] ?? '').trim() }))
        .filter((row) => row.RoleID.length > 0);

    const querySQLs: SourceQuerySQLRow[] = ((sqlRes.Results ?? []) as Array<Record<string, unknown>>)
        .map((row) => ({
            SQLDialectID: String(row['SQLDialectID'] ?? '').trim(),
            SQL: String(row['SQL'] ?? ''),
        }))
        .filter((row) => row.SQLDialectID.length > 0 && row.SQL.trim().length > 0);

    return { SourceEntity: sourceEntity, Permissions: permissions, QuerySQLs: querySQLs };
}

function assertChildWritePermissions(
    provider: IMetadataProvider,
    user: UserInfo,
    permissionsCount: number,
    querySQLsCount: number,
): void {
    if (permissionsCount > 0) {
        const permRights = provider.EntityByName(QUERY_PERMISSIONS_ENTITY_NAME)?.GetUserPermisions(user);
        if (permRights && !permRights.CanCreate) {
            throw new Error(
                `Cannot promote query: missing Create permission on "${QUERY_PERMISSIONS_ENTITY_NAME}" required to copy ${permissionsCount} role permission(s).`,
            );
        }
    }
    if (querySQLsCount > 0) {
        const sqlRights = provider.EntityByName(QUERY_SQLS_ENTITY_NAME)?.GetUserPermisions(user);
        if (sqlRights && !sqlRights.CanCreate) {
            throw new Error(
                `Cannot promote query: missing Create permission on "${QUERY_SQLS_ENTITY_NAME}" required to copy ${querySQLsCount} SQL dialect variant(s).`,
            );
        }
    }
}

async function copyPermissions(
    provider: IMetadataProvider,
    user: UserInfo,
    newQueryID: string,
    permissions: readonly SourcePermissionRow[],
    createdChildren: BaseEntity[],
): Promise<void> {
    for (const perm of permissions) {
        const pe = await provider.GetEntityObject<MJQueryPermissionEntity>(QUERY_PERMISSIONS_ENTITY_NAME, user);
        pe.NewRecord();
        pe.QueryID = newQueryID;
        pe.RoleID = perm.RoleID;
        if (!(await pe.Save())) {
            throw new Error(
                extractEntityError(pe, `Failed to copy query permission for role "${perm.RoleID}".`),
            );
        }
        createdChildren.push(pe);
    }
}

async function copyQuerySQLVariants(
    provider: IMetadataProvider,
    user: UserInfo,
    newQueryID: string,
    querySQLs: readonly SourceQuerySQLRow[],
    createdChildren: BaseEntity[],
): Promise<void> {
    if (querySQLs.length === 0) return;

    // MJQueryEntityServer.Save() may auto-convert and insert dialect variants when autoConvertOnSave
    // is active; load any already-present variants for newQueryID once so we update rather than collide.
    const rv = new RunView();
    const existingRes = await rv.RunView<Record<string, unknown>>(
        {
            EntityName: QUERY_SQLS_ENTITY_NAME,
            ExtraFilter: `QueryID=${quoteSqlString(newQueryID)}`,
            Fields: ['ID', 'SQLDialectID'],
            ResultType: 'simple',
        },
        user,
    );
    if (!existingRes.Success) {
        throw new Error(
            `Failed to inspect generated ${QUERY_SQLS_ENTITY_NAME}: ${existingRes.ErrorMessage || 'RunView returned Success=false'}`,
        );
    }

    const existingIdByDialect = new Map<string, string>();
    for (const row of existingRes.Results ?? []) {
        const id = String(row['ID'] ?? '').trim();
        const dialectId = String(row['SQLDialectID'] ?? '').trim().toLowerCase();
        if (id && dialectId) existingIdByDialect.set(dialectId, id);
    }

    for (const sqlRow of querySQLs) {
        const se = await provider.GetEntityObject<MJQuerySQLEntity>(QUERY_SQLS_ENTITY_NAME, user);
        const existingId = existingIdByDialect.get(sqlRow.SQLDialectID.toLowerCase());
        if (existingId) {
            if (!(await se.Load(existingId))) {
                throw new Error(`Failed to load auto-generated ${QUERY_SQLS_ENTITY_NAME} row "${existingId}".`);
            }
            se.SQL = sqlRow.SQL;
            if (!(await se.Save())) {
                throw new Error(
                    extractEntityError(se, `Failed to update SQL variant for dialect "${sqlRow.SQLDialectID}".`),
                );
            }
        } else {
            se.NewRecord();
            se.QueryID = newQueryID;
            se.SQLDialectID = sqlRow.SQLDialectID;
            se.SQL = sqlRow.SQL;
            if (!(await se.Save())) {
                throw new Error(
                    extractEntityError(se, `Failed to copy SQL variant for dialect "${sqlRow.SQLDialectID}".`),
                );
            }
            createdChildren.push(se);
        }
    }
}

async function rollbackPromotedCopy(
    provider: IMetadataProvider,
    newQuery: MJQueryEntity,
    createdChildren: readonly BaseEntity[],
): Promise<void> {
    for (let i = createdChildren.length - 1; i >= 0; i--) {
        try {
            await createdChildren[i].Delete();
        } catch (cleanupErr: unknown) {
            const msg = cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr);
            LogError(`[PromoteSkipQuery] Rollback failed deleting child record: ${msg}`);
        }
    }

    try {
        if (await newQuery.Delete()) {
            return;
        }
    } catch (deleteErr: unknown) {
        const msg = deleteErr instanceof Error ? deleteErr.message : String(deleteErr);
        LogError(`[PromoteSkipQuery] Rollback delete as acting user failed for query ${newQuery.ID}: ${msg}`);
    }

    // Fallback: if the acting user lacks Delete permission on MJ: Queries, clean up the freshly
    // created orphan using the Skip Service account so no partial copy is left behind.
    const serviceUser = FindSkipServiceUser();
    if (!serviceUser) {
        LogError(`[PromoteSkipQuery] Could not roll back orphan Pending query ${newQuery.ID}: Skip Service account unavailable.`);
        return;
    }

    try {
        const orphan = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, serviceUser);
        if (await orphan.Load(newQuery.ID)) {
            if (!(await orphan.Delete())) {
                LogError(
                    `[PromoteSkipQuery] Service-account rollback delete failed for query ${newQuery.ID}: ` +
                    `${extractEntityError(orphan, 'Delete returned false')}`,
                );
            }
        }
    } catch (svcErr: unknown) {
        const msg = svcErr instanceof Error ? svcErr.message : String(svcErr);
        LogError(`[PromoteSkipQuery] Service-account rollback threw for query ${newQuery.ID}: ${msg}`);
    }
}

@RegisterClass(BaseRemotableOperation, PROMOTE_SKIP_QUERY_OPERATION_KEY)
export class PromoteSkipQueryOperationServer extends PromoteSkipQueryOperation {
    protected override async Authorize(_input: PromoteSkipQueryInput, user: UserInfo): Promise<boolean> {
        const md = new Metadata();
        const catPerm = md.EntityByName(SKIP_CLIENT_EXPOSED_QUERY_CATEGORY_ENTITY_NAME)?.GetUserPermisions(user);
        const queryPerm = md.EntityByName(QUERIES_ENTITY_NAME)?.GetUserPermisions(user);
        return catPerm?.CanRead === true && queryPerm?.CanRead === true && queryPerm?.CanCreate === true;
    }

    protected override async InternalExecute(
        input: PromoteSkipQueryInput,
        provider: IMetadataProvider,
        user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<PromoteSkipQueryOutput> {
        const sourceQueryID = requireValidUUID(input.SourceQueryID?.trim(), 'PromoteSkipQuery.SourceQueryID');
        const targetCategoryID = requireValidUUID(input.TargetCategoryID?.trim(), 'PromoteSkipQuery.TargetCategoryID');
        const name = (input.Name ?? '').trim();
        if (!name) {
            throw new Error('A non-empty query name is required to promote a query.');
        }

        const approveImmediately = input.ApproveImmediately === true;
        if (approveImmediately && !canUserApproveQueries(provider, user)) {
            throw new Error('You do not have permission to approve queries immediately.');
        }

        const source = await loadSourceAndValidateCollision(provider, user, sourceQueryID, targetCategoryID, name);
        assertChildWritePermissions(provider, user, source.Permissions.length, source.QuerySQLs.length);

        const newQuery = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, user);
        newQuery.NewRecord();
        copyQueryFieldsToPendingCopy(source.SourceEntity, newQuery, name, targetCategoryID);
        if (!(await newQuery.Save())) {
            throw new Error(extractEntityError(newQuery, 'Failed to save promoted query.'));
        }

        const createdChildren: BaseEntity[] = [];
        try {
            await copyPermissions(provider, user, newQuery.ID, source.Permissions, createdChildren);
            await copyQuerySQLVariants(provider, user, newQuery.ID, source.QuerySQLs, createdChildren);

            let finalStatus: 'Approved' | 'Pending' = 'Pending';
            if (approveImmediately) {
                newQuery.Status = 'Approved';
                if (!(await newQuery.Save())) {
                    throw new Error(extractEntityError(newQuery, 'Failed to approve promoted query.'));
                }
                finalStatus = 'Approved';
            }

            return {
                PromotedQueryID: newQuery.ID,
                Name: name,
                TargetCategoryID: targetCategoryID,
                Status: finalStatus,
                CopiedPermissionCount: source.Permissions.length,
                CopiedQuerySQLCount: source.QuerySQLs.length,
            };
        } catch (err: unknown) {
            await rollbackPromotedCopy(provider, newQuery, createdChildren);
            throw err;
        }
    }
}
