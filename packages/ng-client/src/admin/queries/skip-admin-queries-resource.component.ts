import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    GetExposedQueryCategoryResolutionOperation,
    skipclientExposedQueryCategoryEntity,
    type SkipQueryCategoryExposureResolution,
    type SkipQueryCategoryExposureSource,
    type SkipQueryCategoryOverrideState,
} from '@askskip/core-entities';
import { BaseEntity, Metadata, RunView } from '@memberjunction/core';
import { MJQueryEntity, ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { ButtonsModule } from '@progress/kendo-angular-buttons';
import { HasSkipAdministratorRole } from '../skip-admin.helpers.js';
import {
    APPROVED_EDIT_REVERTS_TO_PENDING_NOTICE,
    BuildPromotedQueryPayload,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetSkipQueryMutationGuard,
    QUERIES_ENTITY_NAME,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    type ExposedCategoryOverrideDiff,
    type QueryPageCapabilities,
    type QueryParameterSampleCopy,
    type QueryPermissionCopy,
    type QuerySQLCopy,
    type QuerySummaryRecord,
    type SkipAdminQueryCatalogView,
    type SkipAdminQueryRow,
} from './skip-queries.logic.js';
import {
    BuildSkipAdminQueryHealthView,
    ENTITY_INDICES_ENTITY_NAME,
    type RawProposedIndexInput,
    type SkipAdminQueryHealthView,
} from './skip-query-health.logic.js';

export const EXPOSED_QUERY_CATEGORIES_ENTITY_NAME = 'Skip Client: Exposed Query Categories';
const QUERY_PERMISSIONS_ENTITY_NAME = 'MJ: Query Permissions';
const QUERY_SQLS_ENTITY_NAME = 'MJ: Query SQLs';
const QUERY_PARAMETERS_ENTITY_NAME = 'MJ: Query Parameters';

/**
 * Skip Admin — Queries page (`SkipAdminQueriesResource`, #68 / #80).
 *
 * Thin Angular resource component over `skip-queries.logic.ts`.
 * - Fetches category exposure resolution and unmatched config entries from the
 *   `SkipAdmin.GetExposedQueryCategoryResolution` Remote Operation (never re-computed in the browser).
 * - Persists explicit per-category overrides (`expose` / `hide` / `inherit`) via
 *   `Skip Client: Exposed Query Categories` entity objects so MJAPI enforces permissions.
 * - Displays the exposed query catalog and `Skip/*` review queue with promote-as-copy and
 *   guarded delete flows via `MJ: Queries` entity objects.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminQueriesResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-queries-resource',
    imports: [CommonModule, FormsModule, ButtonsModule],
    templateUrl: './skip-admin-queries-resource.component.html',
    styleUrls: ['./skip-admin-queries-resource.component.css'],
})
export class SkipAdminQueriesResourceComponent extends BaseResourceComponent implements OnInit {
    public readonly MoveBlockedReason = SKIP_QUERY_MOVE_BLOCKED_REASON;
    public readonly ApprovedEditNotice = APPROVED_EDIT_REVERTS_TO_PENDING_NOTICE;

    public IsLoading = true;
    public IsSkipAdministrator = false;
    public LoadError: string | null = null;

    public CanEditCategoryOverrides = false;
    public CategoryOverrideDisabledReason: string | null = null;
    public QueryCapabilities: QueryPageCapabilities = CheckQueryPageCapabilities(null, false);

    public ActiveSection: 'categories' | 'exposed' | 'review' | 'health' = 'categories';

    public CategoryResolutions: SkipQueryCategoryExposureResolution[] = [];
    public UnmatchedConfiguredCategories: string[] = [];
    public CatalogView: SkipAdminQueryCatalogView = {
        ExposedQueries: [],
        SkipReviewQueries: [],
        UnmatchedConfiguredCategories: [],
    };
    public HealthView: SkipAdminQueryHealthView = BuildSkipAdminQueryHealthView({
        Dialect: 'sqlserver',
        ProposedIndices: [],
    });

    public IsSavingCategories = false;
    public CategorySaveError: string | null = null;
    public CategorySaveSuccess: string | null = null;

    // Promote-as-copy state
    public PromotingRow: SkipAdminQueryRow | null = null;
    public PromoteTargetCategoryID = '';
    public PromoteQueryName = '';
    public PromoteApproveImmediately = false;
    public IsPromoting = false;
    public PromoteError: string | null = null;
    public PromoteSuccess: string | null = null;

    // Delete confirmation state
    public DeletingRow: SkipAdminQueryRow | null = null;
    public DeleteWarningMessage: string | null = null;
    public IsDeleting = false;
    public DeleteError: string | null = null;
    public DeleteSuccess: string | null = null;

    /** Desired 3-state overrides keyed by lowercase CategoryID. */
    private desiredOverrides = new Map<string, SkipQueryCategoryOverrideState>();
    private allQueries: QuerySummaryRecord[] = [];

    override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Queries';
    }

    override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-code';
    }

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.PromotingRow = null;
        this.DeletingRow = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            const currentUser = md.CurrentUser;

            this.IsSkipAdministrator = HasSkipAdministratorRole(currentUser);
            if (!this.IsSkipAdministrator) {
                this.CategoryResolutions = [];
                this.UnmatchedConfiguredCategories = [];
                return;
            }

            // Check permissions on Skip Client: Exposed Query Categories
            const catPerm = md.EntityByName(EXPOSED_QUERY_CATEGORIES_ENTITY_NAME)?.GetUserPermisions(currentUser);
            const missingCatPerms: string[] = [];
            if (!catPerm?.CanCreate) missingCatPerms.push('Create');
            if (!catPerm?.CanUpdate) missingCatPerms.push('Update');
            if (!catPerm?.CanDelete) missingCatPerms.push('Delete');
            this.CanEditCategoryOverrides = Boolean(catPerm?.CanRead && missingCatPerms.length === 0);
            this.CategoryOverrideDisabledReason = this.CanEditCategoryOverrides
                ? null
                : `Editing exposed categories is disabled: missing ${!catPerm?.CanRead ? 'Read' : missingCatPerms.join(', ')} permission(s) on "${EXPOSED_QUERY_CATEGORIES_ENTITY_NAME}".`;

            // Check permissions on MJ: Queries
            const queryPerm = md.EntityByName(QUERIES_ENTITY_NAME)?.GetUserPermisions(currentUser);
            const canApprove = Boolean(queryPerm?.CanUpdate && currentUser?.Type === 'Owner');
            this.QueryCapabilities = CheckQueryPageCapabilities(queryPerm, canApprove);

            // 1. Fetch authoritative category exposure resolution from MJAPI Remote Operation
            const resolutionResult = await new GetExposedQueryCategoryResolutionOperation().Execute({});
            if (!resolutionResult.Success || !resolutionResult.Output) {
                this.LoadError =
                    resolutionResult.ErrorMessage ||
                    'Failed to load query category exposure resolution from SkipAdmin.GetExposedQueryCategoryResolution.';
                return;
            }

            this.CategoryResolutions = resolutionResult.Output.Categories ?? [];
            this.UnmatchedConfiguredCategories = resolutionResult.Output.UnmatchedConfiguredCategories ?? [];
            this.resetDesiredOverrides();

            // 2. Load MJ: Queries when the user has Read permission
            if (this.QueryCapabilities.CanBrowse.Allowed) {
                const rv = new RunView();
                const queriesResult = await rv.RunView<Record<string, unknown>>({
                    EntityName: QUERIES_ENTITY_NAME,
                    Fields: ['ID', 'Name', 'CategoryID', 'Category', 'SQL', 'SQLDialectID', 'Status', 'Reusable'],
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                });

                if (!queriesResult.Success) {
                    this.LoadError = queriesResult.ErrorMessage || `Failed to load ${QUERIES_ENTITY_NAME}.`;
                    return;
                }

                const queryInfoById = new Map(md.Queries.map((q) => [q.ID.toLowerCase(), q]));
                this.allQueries = (queriesResult.Results ?? []).map((row): QuerySummaryRecord => {
                    const id = String(row['ID'] ?? '');
                    const qInfo = queryInfoById.get(id.toLowerCase());
                    return {
                        ID: id,
                        Name: String(row['Name'] ?? ''),
                        CategoryID: row['CategoryID'] != null ? String(row['CategoryID']) : null,
                        CategoryPath: row['Category'] != null ? String(row['Category']) : null,
                        SQL: row['SQL'] != null ? String(row['SQL']) : null,
                        SQLDialectID: row['SQLDialectID'] != null ? String(row['SQLDialectID']) : null,
                        Status: row['Status'] != null ? String(row['Status']) : null,
                        Reusable: Boolean(row['Reusable']),
                        UserCanRun: qInfo ? qInfo.UserCanRun(currentUser) : false,
                    };
                });
            } else {
                this.allQueries = [];
            }

            this.CatalogView = BuildSkipAdminQueryCatalogView(
                this.allQueries,
                this.CategoryResolutions,
                this.UnmatchedConfiguredCategories,
            );

            // 3. Load proposed MJ: Entity Indices advisories when present on MJ 6.3+ (graceful fallback on 6.2)
            let proposedRaw: RawProposedIndexInput[] = [];
            const idxEntityMeta = md.EntityByName(ENTITY_INDICES_ENTITY_NAME);
            if (idxEntityMeta?.GetUserPermisions(currentUser)?.CanRead) {
                const idxRv = new RunView();
                const idxRes = await idxRv.RunView<Record<string, unknown>>({
                    EntityName: ENTITY_INDICES_ENTITY_NAME,
                    ExtraFilter: `Status = 'Proposed'`,
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                });
                if (idxRes.Success && Array.isArray(idxRes.Results)) {
                    proposedRaw = idxRes.Results.map((row) => ({
                        ID: row['ID'] != null ? String(row['ID']) : undefined,
                        Entity: row['Entity'] != null ? String(row['Entity']) : null,
                        SchemaName: row['SchemaName'] != null ? String(row['SchemaName']) : 'dbo',
                        TableName: row['TableName'] != null ? String(row['TableName']) : (row['Entity'] != null ? String(row['Entity']) : null),
                        Name: row['Name'] != null ? String(row['Name']) : null,
                        Source: row['Source'] != null ? String(row['Source']) : 'SkipAdvisor',
                        Status: row['Status'] != null ? String(row['Status']) : 'Proposed',
                    }));
                }
            }
            this.HealthView = BuildSkipAdminQueryHealthView({
                Dialect: 'sqlserver',
                ProposedIndices: proposedRaw,
            });
        } catch (err: unknown) {
            this.LoadError = err instanceof Error ? err.message : 'Unexpected error loading Skip Queries settings.';
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    public GetOverrideState(categoryId: string): SkipQueryCategoryOverrideState {
        return this.desiredOverrides.get(categoryId.toLowerCase()) ?? 'inherit';
    }

    public OnOverrideChange(categoryId: string, state: SkipQueryCategoryOverrideState): void {
        if (!this.CanEditCategoryOverrides || this.IsSavingCategories) return;
        this.desiredOverrides.set(categoryId.toLowerCase(), state);
        this.CategorySaveError = null;
        this.CategorySaveSuccess = null;
    }

    public GetCategoryDiff(): ExposedCategoryOverrideDiff {
        return ComputeExposedCategoryOverrideDiff(this.CategoryResolutions, this.desiredOverrides);
    }

    public HasCategoryChanges(): boolean {
        const diff = this.GetCategoryDiff();
        return diff.ToCreate.length > 0 || diff.ToUpdate.length > 0 || diff.ToDelete.length > 0;
    }

    public ResetCategoryOverrides(): void {
        this.resetDesiredOverrides();
        this.CategorySaveError = null;
        this.CategorySaveSuccess = null;
    }

    public FormatSourceLabel(source: SkipQueryCategoryExposureSource): string {
        switch (source) {
            case 'row':
                return 'Explicit override';
            case 'inherited-row':
                return 'Inherited from parent override';
            case 'config':
                return 'skip.config.cjs';
            case 'default':
                return 'Built-in default';
            default:
                return 'Not exposed';
        }
    }

    public async SaveCategoryOverrides(): Promise<void> {
        if (!this.CanEditCategoryOverrides || this.IsSavingCategories) return;
        const diff = this.GetCategoryDiff();
        if (diff.ToCreate.length === 0 && diff.ToUpdate.length === 0 && diff.ToDelete.length === 0) return;

        this.IsSavingCategories = true;
        this.CategorySaveError = null;
        this.CategorySaveSuccess = null;
        this.RefreshView();

        const md = new Metadata();
        let failedMessage: string | null = null;

        try {
            for (const item of diff.ToCreate) {
                const entity = await md.GetEntityObject<skipclientExposedQueryCategoryEntity>(
                    EXPOSED_QUERY_CATEGORIES_ENTITY_NAME,
                );
                entity.NewRecord();
                entity.QueryCategoryID = item.QueryCategoryID;
                entity.IsExposed = item.IsExposed;
                const ok = await entity.Save();
                if (!ok) {
                    failedMessage = entity.LatestResult?.CompleteMessage || 'Failed to create exposed category override.';
                    break;
                }
            }

            if (!failedMessage) {
                for (const item of diff.ToUpdate) {
                    const entity = await md.GetEntityObject<skipclientExposedQueryCategoryEntity>(
                        EXPOSED_QUERY_CATEGORIES_ENTITY_NAME,
                    );
                    const loaded = await entity.Load(item.ID);
                    if (!loaded) {
                        failedMessage = `Failed to load exposed category override ${item.ID} for update.`;
                        break;
                    }
                    entity.IsExposed = item.IsExposed;
                    const ok = await entity.Save();
                    if (!ok) {
                        failedMessage = entity.LatestResult?.CompleteMessage || 'Failed to update exposed category override.';
                        break;
                    }
                }
            }

            if (!failedMessage) {
                for (const id of diff.ToDelete) {
                    const entity = await md.GetEntityObject<skipclientExposedQueryCategoryEntity>(
                        EXPOSED_QUERY_CATEGORIES_ENTITY_NAME,
                    );
                    const loaded = await entity.Load(id);
                    if (!loaded) {
                        failedMessage = `Failed to load exposed category override ${id} for deletion.`;
                        break;
                    }
                    const ok = await entity.Delete();
                    if (!ok) {
                        failedMessage = entity.LatestResult?.CompleteMessage || 'Failed to delete exposed category override.';
                        break;
                    }
                }
            }
        } catch (err: unknown) {
            failedMessage = err instanceof Error ? err.message : 'Unexpected error saving category overrides.';
        } finally {
            this.IsSavingCategories = false;
        }

        await this.LoadData();

        if (failedMessage) {
            this.CategorySaveError = failedMessage;
        } else {
            this.CategorySaveSuccess = 'Saved exposed query category overrides.';
        }
        this.RefreshView();
    }

    // ── Promote (copy) Skip/* query ──────────────────────────────────────────

    public StartPromote(row: SkipAdminQueryRow): void {
        if (!this.QueryCapabilities.CanPromote.Allowed) return;
        this.PromotingRow = row;
        this.PromoteQueryName = row.Query.Name;
        const firstNonSkip = this.CategoryResolutions.find((c) => !c.CategoryPath.toLowerCase().startsWith('skip'));
        this.PromoteTargetCategoryID = firstNonSkip?.CategoryID ?? this.CategoryResolutions[0]?.CategoryID ?? '';
        this.PromoteApproveImmediately = false;
        this.PromoteError = null;
        this.PromoteSuccess = null;
        this.DeletingRow = null;
    }

    public CancelPromote(): void {
        this.PromotingRow = null;
        this.PromoteError = null;
    }

    public async ConfirmPromote(): Promise<void> {
        if (!this.PromotingRow || !this.QueryCapabilities.CanPromote.Allowed || this.IsPromoting) return;

        this.IsPromoting = true;
        this.PromoteError = null;
        this.PromoteSuccess = null;
        this.RefreshView();

        const sourceRow = this.PromotingRow;
        const md = new Metadata();
        let failedMessage: string | null = null;

        try {
            // Load full source query entity + child tables for faithful copy
            const sourceEntity = await md.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME);
            const loaded = await sourceEntity.Load(sourceRow.Query.ID);
            if (!loaded) {
                failedMessage = `Could not load source query "${sourceRow.Query.Name}".`;
            } else {
                const rv = new RunView();
                const [permRes, sqlRes, paramRes] = await rv.RunViews([
                    {
                        EntityName: QUERY_PERMISSIONS_ENTITY_NAME,
                        ExtraFilter: `QueryID='${sourceRow.Query.ID}'`,
                        Fields: ['RoleID'],
                        ResultType: 'simple',
                    },
                    {
                        EntityName: QUERY_SQLS_ENTITY_NAME,
                        ExtraFilter: `QueryID='${sourceRow.Query.ID}'`,
                        Fields: ['SQLDialectID', 'SQL'],
                        ResultType: 'simple',
                    },
                    {
                        EntityName: QUERY_PARAMETERS_ENTITY_NAME,
                        ExtraFilter: `QueryID='${sourceRow.Query.ID}'`,
                        Fields: ['Name', 'DefaultValue', 'SampleValue', 'Description', 'Type', 'IsRequired'],
                        ResultType: 'simple',
                    },
                ]);

                const existingNamesInTarget = this.allQueries
                    .filter((q) => (q.CategoryID ?? '').toLowerCase() === this.PromoteTargetCategoryID.toLowerCase())
                    .map((q) => q.Name);

                const payload = BuildPromotedQueryPayload(
                    {
                        ...sourceRow.Query,
                        SQL: sourceEntity.SQL,
                        SQLDialectID: sourceEntity.SQLDialectID,
                        Reusable: sourceEntity.Reusable,
                        Fields: sourceEntity.GetAll(),
                        Permissions: (permRes.Results ?? []) as QueryPermissionCopy[],
                        QuerySQLs: (sqlRes.Results ?? []) as QuerySQLCopy[],
                        Parameters: (paramRes.Results ?? []) as QueryParameterSampleCopy[],
                    },
                    this.PromoteTargetCategoryID,
                    {
                        Name: this.PromoteQueryName,
                        Status: this.PromoteApproveImmediately ? 'Approved' : 'Pending',
                        CanApprove: this.QueryCapabilities.CanApprove.Allowed,
                        ExistingNamesInTargetCategory: existingNamesInTarget,
                    },
                );

                const newQuery = await md.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME);
                newQuery.NewRecord();
                for (const [k, v] of Object.entries(payload.Fields)) {
                    newQuery.Set(k, v);
                }
                const saved = await newQuery.Save();
                if (!saved) {
                    failedMessage = newQuery.LatestResult?.CompleteMessage || 'Failed to save promoted query.';
                } else {
                    const newQueryId = newQuery.ID;
                    for (const perm of payload.Permissions) {
                        const pe = await md.GetEntityObject<BaseEntity>(QUERY_PERMISSIONS_ENTITY_NAME);
                        pe.NewRecord();
                        pe.Set('QueryID', newQueryId);
                        pe.Set('RoleID', perm.RoleID);
                        await pe.Save();
                    }
                    for (const sqlRow of payload.QuerySQLs) {
                        const se = await md.GetEntityObject<BaseEntity>(QUERY_SQLS_ENTITY_NAME);
                        se.NewRecord();
                        se.Set('QueryID', newQueryId);
                        se.Set('SQLDialectID', sqlRow.SQLDialectID);
                        se.Set('SQL', sqlRow.SQL);
                        await se.Save();
                    }
                    for (const param of payload.Parameters) {
                        const pr = await md.GetEntityObject<BaseEntity>(QUERY_PARAMETERS_ENTITY_NAME);
                        pr.NewRecord();
                        pr.Set('QueryID', newQueryId);
                        pr.Set('Name', param.Name);
                        if (param.DefaultValue !== undefined) pr.Set('DefaultValue', param.DefaultValue);
                        if (param.SampleValue !== undefined) pr.Set('SampleValue', param.SampleValue);
                        if (param.Description !== undefined) pr.Set('Description', param.Description);
                        if (param.Type !== undefined) pr.Set('Type', param.Type);
                        if (param.IsRequired !== undefined) pr.Set('IsRequired', param.IsRequired);
                        await pr.Save();
                    }
                }
            }
        } catch (err: unknown) {
            failedMessage = err instanceof Error ? err.message : 'Unexpected error promoting query.';
        } finally {
            this.IsPromoting = false;
        }

        if (failedMessage) {
            this.PromoteError = failedMessage;
            this.RefreshView();
            return;
        }

        const promotedName = this.PromoteQueryName.trim() || sourceRow.Query.Name;
        await this.LoadData();
        this.PromoteSuccess = `Promoted copy "${promotedName}" created.`;
        this.RefreshView();
    }

    // ── Delete Skip/* query with breakage warning ────────────────────────────

    public RequestDelete(row: SkipAdminQueryRow): void {
        if (!this.QueryCapabilities.CanDelete.Allowed) return;
        const guard = GetSkipQueryMutationGuard(row.CategoryPath, 'delete');
        this.DeletingRow = row;
        this.DeleteWarningMessage = guard?.Message ?? `Confirm deleting query "${row.Query.Name}".`;
        this.DeleteError = null;
        this.DeleteSuccess = null;
        this.PromotingRow = null;
    }

    public CancelDelete(): void {
        this.DeletingRow = null;
        this.DeleteWarningMessage = null;
        this.DeleteError = null;
    }

    public async ConfirmDelete(): Promise<void> {
        if (!this.DeletingRow || !this.QueryCapabilities.CanDelete.Allowed || this.IsDeleting) return;
        const target = this.DeletingRow;

        this.IsDeleting = true;
        this.DeleteError = null;
        this.RefreshView();

        let failedMessage: string | null = null;
        try {
            const md = new Metadata();
            const entity = await md.GetEntityObject<MJQueryEntity>(QUERIES_ENTITY_NAME);
            const loaded = await entity.Load(target.Query.ID);
            if (!loaded) {
                failedMessage = `Could not load query "${target.Query.Name}" for deletion.`;
            } else {
                const ok = await entity.Delete();
                if (!ok) {
                    failedMessage = entity.LatestResult?.CompleteMessage || `Failed to delete "${target.Query.Name}".`;
                }
            }
        } catch (err: unknown) {
            failedMessage = err instanceof Error ? err.message : 'Unexpected error deleting query.';
        } finally {
            this.IsDeleting = false;
        }

        if (failedMessage) {
            this.DeleteError = failedMessage;
            this.RefreshView();
            return;
        }

        await this.LoadData();
        this.DeleteSuccess = `Deleted query "${target.Query.Name}".`;
        this.RefreshView();
    }

    private resetDesiredOverrides(): void {
        this.desiredOverrides.clear();
        for (const res of this.CategoryResolutions) {
            this.desiredOverrides.set(res.CategoryID.toLowerCase(), res.OverrideState);
        }
    }
}
