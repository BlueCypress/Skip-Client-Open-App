/**
 * Server implementation of `SkipAdmin.PromoteSkipQuery` (#68 / #85): copies a Skip-generated
 * query into a target category atomically on the server.
 *
 * Security & atomicity invariants:
 * - Reads `MJ: Query Permissions`, `MJ: Query SQLs`, source `MJ: Query Parameters`, `MJ: Query Categories`,
 *   and target-category query names in a single `RunViews` batch and checks every `.Success` before creating
 *   anything.
 * - Only promotes a Skip-generated query (category `Skip/*`) into a different category that is not
 *   Skip-generated (`IsSkipGeneratedCategoryPath`, shared with the Skip Admin Queries page).
 * - Pre-checks Create permission on `MJ: Query Permissions` / `MJ: Query SQLs` whenever child
 *   rows exist to copy, plus Create on the rows MJ extracts from the SQL (`MJ: Query Parameters`,
 *   `MJ: Query Fields`, `MJ: Query Entities`, `MJ: Query Dependencies`) and Update on `MJ: Queries`,
 *   so permission errors fail before creating the query. (MJ 6.1 extracts as the acting user and
 *   swallows a failed extraction, leaving `UsesTemplate` false and no parameters.)
 * - ALWAYS creates the copied `MJ: Queries` row in `'Pending'` status first so it is never
 *   runnable or composable before its permissions are persisted.
 * - Checks every child `Save()` result.
 * - Does NOT copy `MJ: Query Parameters` — MJ's `MJQueryEntityServer` extracts parameters from
 *   the SQL automatically without colliding on the `(QueryID, Name)` unique constraint.
 * - Reloads the copy after its children are written (saving a dialect variant re-extracts the query
 *   on another instance, so this one is stale) and checks a templated source produced a templated copy
 *   with the same number of parameters. A copy that fails the check stays `'Pending'`, with a warning.
 * - Transitions the copy to `'Approved'` ONLY after all permissions and SQL variants succeed
 *   (and only when the caller holds approval authority and the copy passed the check).
 * - On any failure after creating the copy, deletes created child rows and the Pending copy
 *   (falling back to the Skip Service account if the caller lacks Delete permission on the
 *   freshly-created orphan) and throws the real error, naming the copy when it could not be deleted.
 *
 * ## Authorization
 *
 * Caller must hold the `Skip Administrator` role, Read on `Skip Client: Exposed Query Categories`,
 * and Read and Create on `MJ: Queries`. All reads and writes execute as the acting user.
 */
import {
    BaseRemotableOperation,
    LogError,
    Metadata,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type RemoteOpServerContext,
    type RunViewResult,
    type UserInfo,
} from '@memberjunction/core';
import {
    MJQueryEntity,
    MJQueryPermissionEntity,
    MJQuerySQLEntity,
} from '@memberjunction/core-entities';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import {
    HasSkipAdministratorRole,
    IsSkipGeneratedCategoryPath,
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
const QUERY_PARAMETERS_ENTITY_NAME = 'MJ: Query Parameters';
const QUERY_CATEGORIES_ENTITY_NAME = 'MJ: Query Categories';

/** The child rows MJ's query save extracts from the SQL and writes itself. */
const EXTRACTED_CHILD_ENTITY_NAMES = [
    QUERY_PARAMETERS_ENTITY_NAME,
    'MJ: Query Fields',
    'MJ: Query Entities',
    'MJ: Query Dependencies',
] as const;

const OPEN_COPY_WARNING =
    `The source query has no ${QUERY_PERMISSIONS_ENTITY_NAME}, so the copy (like the source) can be run by every user. ` +
    `Add role permissions to the copy in ${QUERIES_ENTITY_NAME} to restrict it.`;

type SimpleRow = Record<string, unknown>;

interface PromoteRequest {
    readonly SourceQueryID: string;
    readonly TargetCategoryID: string;
    readonly Name: string;
    readonly ApproveImmediately: boolean;
}

interface SourcePermissionRow {
    readonly RoleID: string;
}

interface SourceQuerySQLRow {
    readonly SQLDialectID: string;
    readonly SQL: string;
}

interface QueryCategoryRow {
    readonly ID: string;
    readonly Name: string;
    readonly ParentID: string | null;
}

interface PromoteReadRows {
    readonly Permissions: readonly SimpleRow[];
    readonly QuerySQLs: readonly SimpleRow[];
    readonly TargetQueries: readonly SimpleRow[];
    readonly Categories: readonly SimpleRow[];
    readonly SourceParameters: readonly SimpleRow[];
}

interface SourcePromoteContext {
    readonly SourceEntity: MJQueryEntity;
    readonly Permissions: readonly SourcePermissionRow[];
    readonly QuerySQLs: readonly SourceQuerySQLRow[];
    readonly SourceParameterCount: number;
}

interface FinalizedCopy {
    readonly Status: 'Approved' | 'Pending';
    readonly Warnings: readonly string[];
}

function quoteSqlString(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

function extractEntityError(entity: BaseEntity, fallback: string): string {
    const msg = entity.LatestResult?.CompleteMessage?.trim();
    return msg || fallback;
}

function errorMessageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function textOf(row: SimpleRow, field: string): string {
    return String(row[field] ?? '').trim();
}

/** The rows of a batched read, or a clear error when the read failed. */
function rowsOf(result: RunViewResult<SimpleRow> | undefined, label: string): SimpleRow[] {
    if (!result?.Success) {
        throw new Error(`Failed to load ${label}: ${result?.ErrorMessage || 'RunViews returned Success=false'}`);
    }
    return result.Results ?? [];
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

function parsePromoteInput(input: PromoteSkipQueryInput): PromoteRequest {
    const sourceQueryID = requireValidUUID(input.SourceQueryID?.trim(), 'PromoteSkipQuery.SourceQueryID');
    const targetCategoryID = requireValidUUID(input.TargetCategoryID?.trim(), 'PromoteSkipQuery.TargetCategoryID');
    const name = (input.Name ?? '').trim();
    if (!name) {
        throw new Error('A non-empty query name is required to promote a query.');
    }
    return { SourceQueryID: sourceQueryID, TargetCategoryID: targetCategoryID, Name: name, ApproveImmediately: input.ApproveImmediately === true };
}

async function loadSourceQuery(provider: IMetadataProvider, user: UserInfo, sourceQueryID: string): Promise<MJQueryEntity> {
    const sourceEntity = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, user);
    if (!(await sourceEntity.Load(sourceQueryID))) {
        throw new Error(`Could not load source query "${sourceQueryID}".`);
    }
    if (!sourceEntity.SQL?.trim()) {
        throw new Error(`Cannot promote query "${sourceEntity.Name}": source SQL is missing.`);
    }
    return sourceEntity;
}

/** Everything the promotion reads before writing, in one batch; any failed read aborts. */
async function loadPromoteRows(user: UserInfo, sourceQueryID: string, targetCategoryID: string): Promise<PromoteReadRows> {
    const sourceFilter = `QueryID=${quoteSqlString(sourceQueryID)}`;
    const [permRes, sqlRes, targetQueriesRes, categoriesRes, paramsRes] = await new RunView().RunViews<SimpleRow>(
        [
            { EntityName: QUERY_PERMISSIONS_ENTITY_NAME, ExtraFilter: sourceFilter, Fields: ['RoleID'], ResultType: 'simple' },
            { EntityName: QUERY_SQLS_ENTITY_NAME, ExtraFilter: sourceFilter, Fields: ['SQLDialectID', 'SQL'], ResultType: 'simple' },
            {
                EntityName: QUERIES_ENTITY_NAME,
                ExtraFilter: `CategoryID=${quoteSqlString(targetCategoryID)}`,
                Fields: ['ID', 'Name'],
                ResultType: 'simple',
            },
            { EntityName: QUERY_CATEGORIES_ENTITY_NAME, Fields: ['ID', 'Name', 'ParentID'], ResultType: 'simple' },
            { EntityName: QUERY_PARAMETERS_ENTITY_NAME, ExtraFilter: sourceFilter, Fields: ['ID'], ResultType: 'simple' },
        ],
        user,
    );
    return {
        Permissions: rowsOf(permRes, QUERY_PERMISSIONS_ENTITY_NAME),
        QuerySQLs: rowsOf(sqlRes, QUERY_SQLS_ENTITY_NAME),
        TargetQueries: rowsOf(targetQueriesRes, 'target category query names'),
        Categories: rowsOf(categoriesRes, QUERY_CATEGORIES_ENTITY_NAME),
        SourceParameters: rowsOf(paramsRes, `source ${QUERY_PARAMETERS_ENTITY_NAME}`),
    };
}

function toCategoryMap(rows: readonly SimpleRow[]): Map<string, QueryCategoryRow> {
    const map = new Map<string, QueryCategoryRow>();
    for (const row of rows) {
        const id = textOf(row, 'ID');
        if (!id) continue;
        const parentID = textOf(row, 'ParentID');
        map.set(id.toLowerCase(), { ID: id, Name: String(row['Name'] ?? ''), ParentID: parentID || null });
    }
    return map;
}

/** The category path from the root down (`Skip/Sales`), or null when the category is unknown. */
function categoryPathOf(categories: ReadonlyMap<string, QueryCategoryRow>, categoryID: string | null | undefined): string | null {
    let current = categoryID ? categories.get(categoryID.toLowerCase()) : undefined;
    if (!current) return null;
    const segments: string[] = [];
    const visited = new Set<string>();
    while (current && !visited.has(current.ID.toLowerCase())) {
        visited.add(current.ID.toLowerCase());
        segments.unshift(current.Name);
        current = current.ParentID ? categories.get(current.ParentID.toLowerCase()) : undefined;
    }
    return segments.join('/');
}

/** A promotion copies a `Skip/*` query out of Skip's categories into another, curated one. */
function assertPromotableCategories(
    categories: ReadonlyMap<string, QueryCategoryRow>,
    source: MJQueryEntity,
    targetCategoryID: string,
): void {
    const sourcePath = categoryPathOf(categories, source.CategoryID);
    if (!IsSkipGeneratedCategoryPath(sourcePath)) {
        throw new Error(
            `Cannot promote query "${source.Name}": only Skip-generated queries (category Skip/*) can be promoted, ` +
            `and this query is in "${sourcePath || '(no category)'}".`,
        );
    }
    if (source.CategoryID && UUIDsEqual(source.CategoryID, targetCategoryID)) {
        throw new Error(`Cannot promote query "${source.Name}" into its own category. Choose a curated category outside Skip/*.`);
    }
    const targetPath = categoryPathOf(categories, targetCategoryID);
    if (targetPath === null) {
        throw new Error(`Target category "${targetCategoryID}" was not found in ${QUERY_CATEGORIES_ENTITY_NAME}.`);
    }
    if (IsSkipGeneratedCategoryPath(targetPath)) {
        throw new Error(
            `Cannot promote query "${source.Name}" into "${targetPath}": the target must be a category outside Skip/*, ` +
            `which holds the queries Skip generates.`,
        );
    }
}

function assertNoNameCollision(targetQueries: readonly SimpleRow[], targetName: string): void {
    const targetLower = targetName.toLowerCase();
    if (targetQueries.some((row) => textOf(row, 'Name').toLowerCase() === targetLower)) {
        throw new Error(`A query named "${targetName}" already exists in the target category. Choose a different name.`);
    }
}

function toPermissionRows(rows: readonly SimpleRow[]): SourcePermissionRow[] {
    return rows.map((row) => ({ RoleID: textOf(row, 'RoleID') })).filter((row) => row.RoleID.length > 0);
}

function toQuerySQLRows(rows: readonly SimpleRow[]): SourceQuerySQLRow[] {
    return rows
        .map((row) => ({ SQLDialectID: textOf(row, 'SQLDialectID'), SQL: String(row['SQL'] ?? '') }))
        .filter((row) => row.SQLDialectID.length > 0 && row.SQL.trim().length > 0);
}

async function loadPromoteSource(provider: IMetadataProvider, user: UserInfo, request: PromoteRequest): Promise<SourcePromoteContext> {
    const sourceEntity = await loadSourceQuery(provider, user, request.SourceQueryID);
    const rows = await loadPromoteRows(user, request.SourceQueryID, request.TargetCategoryID);
    assertPromotableCategories(toCategoryMap(rows.Categories), sourceEntity, request.TargetCategoryID);
    assertNoNameCollision(rows.TargetQueries, request.Name);
    return {
        SourceEntity: sourceEntity,
        Permissions: toPermissionRows(rows.Permissions),
        QuerySQLs: toQuerySQLRows(rows.QuerySQLs),
        SourceParameterCount: rows.SourceParameters.length,
    };
}

function assertCanCreate(provider: IMetadataProvider, user: UserInfo, entityName: string, purpose: string): void {
    const rights = provider.EntityByName(entityName)?.GetUserPermisions(user);
    if (rights && !rights.CanCreate) {
        throw new Error(`Cannot promote query: missing Create permission on "${entityName}" required to ${purpose}.`);
    }
}

function assertChildWritePermissions(
    provider: IMetadataProvider,
    user: UserInfo,
    permissionsCount: number,
    querySQLsCount: number,
): void {
    if (permissionsCount > 0) {
        assertCanCreate(provider, user, QUERY_PERMISSIONS_ENTITY_NAME, `copy ${permissionsCount} role permission(s)`);
    }
    if (querySQLsCount > 0) {
        assertCanCreate(provider, user, QUERY_SQLS_ENTITY_NAME, `copy ${querySQLsCount} SQL dialect variant(s)`);
    }
    for (const entityName of EXTRACTED_CHILD_ENTITY_NAMES) {
        assertCanCreate(provider, user, entityName, 'write what MJ extracts from the copied SQL');
    }
    const queryRights = provider.EntityByName(QUERIES_ENTITY_NAME)?.GetUserPermisions(user);
    if (queryRights && !queryRights.CanUpdate) {
        throw new Error(
            `Cannot promote query: missing Update permission on "${QUERIES_ENTITY_NAME}" required to record what MJ extracts from the copied SQL.`,
        );
    }
}

async function createPendingCopy(
    provider: IMetadataProvider,
    user: UserInfo,
    source: MJQueryEntity,
    request: PromoteRequest,
): Promise<MJQueryEntity> {
    const newQuery = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, user);
    newQuery.NewRecord();
    copyQueryFieldsToPendingCopy(source, newQuery, request.Name, request.TargetCategoryID);
    if (!(await newQuery.Save())) {
        throw new Error(extractEntityError(newQuery, 'Failed to save promoted query.'));
    }
    return newQuery;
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

/**
 * MJQueryEntityServer.Save() may auto-convert and insert dialect variants when autoConvertOnSave is active; the
 * variants already present for the copy, by lowercased dialect ID, so they are updated rather than collided with.
 */
async function loadExistingSQLVariantIDs(user: UserInfo, newQueryID: string): Promise<Map<string, string>> {
    const existingRes = await new RunView().RunView<SimpleRow>(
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
        const id = textOf(row, 'ID');
        const dialectId = textOf(row, 'SQLDialectID').toLowerCase();
        if (id && dialectId) existingIdByDialect.set(dialectId, id);
    }
    return existingIdByDialect;
}

async function updateGeneratedSQLVariant(se: MJQuerySQLEntity, existingId: string, sqlRow: SourceQuerySQLRow): Promise<void> {
    if (!(await se.Load(existingId))) {
        throw new Error(`Failed to load auto-generated ${QUERY_SQLS_ENTITY_NAME} row "${existingId}".`);
    }
    se.SQL = sqlRow.SQL;
    if (!(await se.Save())) {
        throw new Error(extractEntityError(se, `Failed to update SQL variant for dialect "${sqlRow.SQLDialectID}".`));
    }
}

async function createSQLVariant(se: MJQuerySQLEntity, newQueryID: string, sqlRow: SourceQuerySQLRow): Promise<void> {
    se.NewRecord();
    se.QueryID = newQueryID;
    se.SQLDialectID = sqlRow.SQLDialectID;
    se.SQL = sqlRow.SQL;
    if (!(await se.Save())) {
        throw new Error(extractEntityError(se, `Failed to copy SQL variant for dialect "${sqlRow.SQLDialectID}".`));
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
    const existingIdByDialect = await loadExistingSQLVariantIDs(user, newQueryID);
    for (const sqlRow of querySQLs) {
        const se = await provider.GetEntityObject<MJQuerySQLEntity>(QUERY_SQLS_ENTITY_NAME, user);
        const existingId = existingIdByDialect.get(sqlRow.SQLDialectID.toLowerCase());
        if (existingId) {
            await updateGeneratedSQLVariant(se, existingId, sqlRow);
        } else {
            await createSQLVariant(se, newQueryID, sqlRow);
            createdChildren.push(se);
        }
    }
}

/** The number of parameters MJ extracted for the copy, or the reason they could not be read. */
async function countCopyParameters(user: UserInfo, queryID: string): Promise<number | string> {
    const res = await new RunView().RunView<SimpleRow>(
        { EntityName: QUERY_PARAMETERS_ENTITY_NAME, ExtraFilter: `QueryID=${quoteSqlString(queryID)}`, Fields: ['ID'], ResultType: 'simple' },
        user,
    );
    if (!res.Success) {
        return `Could not read the copy's ${QUERY_PARAMETERS_ENTITY_NAME}: ${res.ErrorMessage || 'RunView returned Success=false'}.`;
    }
    return (res.Results ?? []).length;
}

/**
 * Reloads the copy (saving a dialect variant re-extracts the query on another instance, so this one holds a stale
 * `UsesTemplate`) and checks a templated source produced a templated copy with as many parameters. Returns the
 * problem, or null when the copy extracted like the source.
 */
async function verifyCopyExtraction(user: UserInfo, newQuery: MJQueryEntity, source: SourcePromoteContext): Promise<string | null> {
    if (!(await newQuery.Load(newQuery.ID))) {
        throw new Error(extractEntityError(newQuery, `Failed to reload promoted query "${newQuery.Name}" before finishing it.`));
    }
    if (source.SourceEntity.UsesTemplate !== true) return null;
    if (newQuery.UsesTemplate !== true) {
        return 'The source query is a template, but MJ did not extract the copy as one (UsesTemplate is false), so its parameters are missing.';
    }
    const copyCount = await countCopyParameters(user, newQuery.ID);
    if (typeof copyCount === 'string') return copyCount;
    if (copyCount !== source.SourceParameterCount) {
        return `The copy has ${copyCount} parameter(s) but the source query has ${source.SourceParameterCount}.`;
    }
    return null;
}

async function finalizePromotedCopy(
    user: UserInfo,
    newQuery: MJQueryEntity,
    source: SourcePromoteContext,
    approveImmediately: boolean,
): Promise<FinalizedCopy> {
    const warnings: string[] = source.Permissions.length === 0 ? [OPEN_COPY_WARNING] : [];
    const problem = await verifyCopyExtraction(user, newQuery, source);
    if (problem) {
        const outcome = approveImmediately ? 'The copy was left Pending instead of approved.' : 'The copy is Pending.';
        warnings.push(`${problem} ${outcome} Review its SQL and parameters in ${QUERIES_ENTITY_NAME} before approving it.`);
    }
    if (!approveImmediately || problem) {
        return { Status: 'Pending', Warnings: warnings };
    }
    newQuery.Status = 'Approved';
    if (!(await newQuery.Save())) {
        throw new Error(extractEntityError(newQuery, 'Failed to approve promoted query.'));
    }
    return { Status: 'Approved', Warnings: warnings };
}

async function deleteCreatedChildren(createdChildren: readonly BaseEntity[]): Promise<void> {
    for (let i = createdChildren.length - 1; i >= 0; i--) {
        const child = createdChildren[i];
        try {
            if (!(await child.Delete())) {
                LogError(`[PromoteSkipQuery] Rollback could not delete a copied child record: ${extractEntityError(child, 'Delete returned false')}`);
            }
        } catch (cleanupErr: unknown) {
            LogError(`[PromoteSkipQuery] Rollback failed deleting child record: ${errorMessageOf(cleanupErr)}`);
        }
    }
}

async function deleteCopyAsActingUser(newQuery: MJQueryEntity): Promise<boolean> {
    try {
        if (await newQuery.Delete()) return true;
        LogError(`[PromoteSkipQuery] Rollback delete as acting user failed for query ${newQuery.ID}: ${extractEntityError(newQuery, 'Delete returned false')}`);
    } catch (deleteErr: unknown) {
        LogError(`[PromoteSkipQuery] Rollback delete as acting user failed for query ${newQuery.ID}: ${errorMessageOf(deleteErr)}`);
    }
    return false;
}

/**
 * Fallback: if the acting user lacks Delete permission on MJ: Queries, clean up the freshly created orphan using
 * the Skip Service account so no partial copy is left behind.
 */
async function deleteCopyAsServiceUser(provider: IMetadataProvider, queryID: string): Promise<boolean> {
    const serviceUser = FindSkipServiceUser();
    if (!serviceUser) {
        LogError(`[PromoteSkipQuery] Could not roll back orphan Pending query ${queryID}: Skip Service account unavailable.`);
        return false;
    }
    try {
        const orphan = await provider.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME, serviceUser);
        if (!(await orphan.Load(queryID))) {
            LogError(`[PromoteSkipQuery] Service-account rollback could not load query ${queryID}.`);
            return false;
        }
        if (await orphan.Delete()) return true;
        LogError(`[PromoteSkipQuery] Service-account rollback delete failed for query ${queryID}: ${extractEntityError(orphan, 'Delete returned false')}`);
    } catch (svcErr: unknown) {
        LogError(`[PromoteSkipQuery] Service-account rollback threw for query ${queryID}: ${errorMessageOf(svcErr)}`);
    }
    return false;
}

/** Deletes what the promotion created. Returns false when the Pending copy itself could not be deleted. */
async function rollbackPromotedCopy(
    provider: IMetadataProvider,
    newQuery: MJQueryEntity,
    createdChildren: readonly BaseEntity[],
): Promise<boolean> {
    await deleteCreatedChildren(createdChildren);
    if (await deleteCopyAsActingUser(newQuery)) return true;
    return deleteCopyAsServiceUser(provider, newQuery.ID);
}

function orphanedCopyError(original: unknown, newQuery: MJQueryEntity): Error {
    return new Error(
        `${errorMessageOf(original)} The promotion was rolled back, but its Pending copy "${newQuery.Name}" ` +
        `(ID ${newQuery.ID}) could not be deleted. Delete it in ${QUERIES_ENTITY_NAME}.`,
    );
}

/** Copies the children onto the Pending copy and finishes it, rolling the whole copy back on any failure. */
async function completePromotedCopy(
    provider: IMetadataProvider,
    user: UserInfo,
    newQuery: MJQueryEntity,
    source: SourcePromoteContext,
    request: PromoteRequest,
): Promise<PromoteSkipQueryOutput> {
    const createdChildren: BaseEntity[] = [];
    try {
        await copyPermissions(provider, user, newQuery.ID, source.Permissions, createdChildren);
        await copyQuerySQLVariants(provider, user, newQuery.ID, source.QuerySQLs, createdChildren);
        const finalized = await finalizePromotedCopy(user, newQuery, source, request.ApproveImmediately);
        return {
            PromotedQueryID: newQuery.ID,
            Name: request.Name,
            TargetCategoryID: request.TargetCategoryID,
            Status: finalized.Status,
            CopiedPermissionCount: source.Permissions.length,
            CopiedQuerySQLCount: source.QuerySQLs.length,
            Warnings: finalized.Warnings,
        };
    } catch (err: unknown) {
        if (await rollbackPromotedCopy(provider, newQuery, createdChildren)) throw err;
        throw orphanedCopyError(err, newQuery);
    }
}

@RegisterClass(BaseRemotableOperation, PROMOTE_SKIP_QUERY_OPERATION_KEY)
export class PromoteSkipQueryOperationServer extends PromoteSkipQueryOperation {
    protected override async Authorize(_input: PromoteSkipQueryInput, user: UserInfo): Promise<boolean> {
        if (!HasSkipAdministratorRole(user)) return false;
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
        const request = parsePromoteInput(input);
        if (request.ApproveImmediately && !canUserApproveQueries(provider, user)) {
            throw new Error('You do not have permission to approve queries immediately.');
        }
        const source = await loadPromoteSource(provider, user, request);
        assertChildWritePermissions(provider, user, source.Permissions.length, source.QuerySQLs.length);
        const newQuery = await createPendingCopy(provider, user, source.SourceEntity, request);
        return completePromotedCopy(provider, user, newQuery, source, request);
    }
}
