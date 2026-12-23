import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
    HasSkipAdministratorRole,
    GetExposedQueryCategoryResolutionOperation,
    PromoteSkipQueryOperation,
    skipclientExposedQueryCategoryEntity,
    type PromoteSkipQueryOutput,
    type GetExposedQueryCategoryResolutionOutput,
    type SkipQueryCategoryExposureResolution,
    type SkipQueryCategoryExposureSource,
    type SkipQueryCategoryOverrideState,
} from '@askskip/core-entities';
import { Metadata, RunView } from '@memberjunction/core';
import { MJQueryEntity, ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { SharedGenericModule } from '@memberjunction/ng-shared-generic';
import {
    MJButtonDirective,
    MJPageBodyComponent,
    MJPageHeaderComponent,
    MJPageLayoutComponent,
    MJRefreshButtonComponent,
    MJTabNavComponent,
    type TabConfig,
} from '@memberjunction/ng-ui-components';
import {
    ApplyEntityDiff,
    DescribeError,
    FormatEntityDiffFailure,
    type EntityDiffWriters,
    ParseSectionKey,
    SectionTabsCache,
} from '../skip-admin.helpers.js';
import {
    APPROVED_EDIT_REVERTS_TO_PENDING_NOTICE,
    BuildQueriesSectionTabs,
    BuildSkipAdminQueryCatalogView,
    CheckQueryPageCapabilities,
    ComputeExposedCategoryOverrideDiff,
    GetPromoteTargetCategories,
    GetSkipQueryMutationGuard,
    QUERIES_ENTITY_NAME,
    QUERIES_SECTIONS,
    ReconcileCategoryOverridesAfterReload,
    SKIP_QUERY_MOVE_BLOCKED_REASON,
    type ExposedCategoryOverrideDiff,
    type QueryPageCapabilities,
    type QueriesSection,
    type QuerySummaryRecord,
    type SkipAdminQueryCatalogView,
    type SkipAdminQueryRow,
} from './skip-queries.logic.js';

export const EXPOSED_QUERY_CATEGORIES_ENTITY_NAME = 'Skip Client: Exposed Query Categories';

type CategoryCreate = ExposedCategoryOverrideDiff['ToCreate'][number];
type CategoryUpdate = ExposedCategoryOverrideDiff['ToUpdate'][number];

/**
 * Skip Admin — Queries page (`SkipAdminQueriesResource`, #68 / #80).
 *
 * Thin Angular resource component over `skip-queries.logic.ts`.
 * - Fetches category exposure resolution and unmatched config entries from the
 *   `SkipAdmin.GetExposedQueryCategoryResolution` Remote Operation (never re-computed in the browser).
 * - Persists explicit per-category overrides (`expose` / `hide` / `inherit`) via
 *   `Skip Client: Exposed Query Categories` entity objects so MJAPI enforces permissions. Unsaved override
 *   edits survive saves, promotes and deletes (and rows a failed save did not write); only the header Refresh
 *   discards them.
 * - Displays the exposed query catalog and `Skip/*` review queue with atomic server-side
 *   promote-as-copy (`SkipAdmin.PromoteSkipQuery`) and guarded delete flows via `MJ: Queries`.
 */
@RegisterClass(BaseResourceComponent, 'SkipAdminQueriesResource')
@Component({
    standalone: true,
    selector: 'askskip-admin-queries-resource',
    imports: [
        CommonModule,
        FormsModule,
        SharedGenericModule,
        MJButtonDirective,
        MJPageBodyComponent,
        MJPageHeaderComponent,
        MJPageLayoutComponent,
        MJRefreshButtonComponent,
        MJTabNavComponent,
    ],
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

    public ActiveSection: QueriesSection = 'categories';

    public CategoryResolutions: SkipQueryCategoryExposureResolution[] = [];
    public UnmatchedConfiguredCategories: string[] = [];
    public CatalogView: SkipAdminQueryCatalogView = {
        ExposedQueries: [],
        SkipReviewQueries: [],
        UnmatchedConfiguredCategories: [],
    };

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
    /** Warnings the server returned with the last promoted copy; shown next to `PromoteSuccess`. */
    public PromoteWarnings: readonly string[] = [];

    // Delete confirmation state
    public DeletingRow: SkipAdminQueryRow | null = null;
    public DeleteWarningMessage: string | null = null;
    public IsDeleting = false;
    public DeleteError: string | null = null;
    public DeleteSuccess: string | null = null;

    /** Desired 3-state overrides keyed by lowercase CategoryID. */
    private desiredOverrides = new Map<string, SkipQueryCategoryOverrideState>();
    private allQueries: QuerySummaryRecord[] = [];
    private readonly sectionTabs = new SectionTabsCache(BuildQueriesSectionTabs);

    /** The section tabs, each with its row count. */
    public get SectionTabs(): TabConfig[] {
        return this.sectionTabs.Get({
            CategoryCount: this.CategoryResolutions.length,
            ExposedQueryCount: this.CatalogView.ExposedQueries.length,
            ReviewQueryCount: this.CatalogView.SkipReviewQueries.length,
        });
    }

    /** The section tabs show once the catalog has loaded for an administrator. */
    public get ShowSectionTabs(): boolean {
        return !this.IsLoading && this.IsSkipAdministrator && !this.LoadError;
    }

    public OnSectionTabChange(key: string): void {
        this.ActiveSection = ParseSectionKey(QUERIES_SECTIONS, key) ?? this.ActiveSection;
    }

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

    /** Header Refresh: reloads everything and discards unsaved category override edits. */
    public async LoadData(): Promise<void> {
        await this.loadPage(false);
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

        const result = await ApplyEntityDiff(diff, this.categoryOverrideWriters());
        this.IsSavingCategories = false;

        await this.loadPage(true);
        this.CategorySaveError = result.Success ? null : FormatEntityDiffFailure(result);
        this.CategorySaveSuccess = result.Success ? 'Saved exposed query category overrides.' : null;
        this.RefreshView();
    }

    // ── Promote (copy) Skip/* query ──────────────────────────────────────────

    /** Categories the promoting query can be copied into: never `Skip/*`, never the source's own category. */
    public get PromoteTargetCategories(): SkipQueryCategoryExposureResolution[] {
        return this.PromotingRow ? GetPromoteTargetCategories(this.CategoryResolutions, this.PromotingRow.Query.CategoryID) : [];
    }

    public StartPromote(row: SkipAdminQueryRow): void {
        if (!this.QueryCapabilities.CanPromote.Allowed) return;
        this.PromotingRow = row;
        this.PromoteQueryName = row.Query.Name;
        this.PromoteTargetCategoryID = this.PromoteTargetCategories[0]?.CategoryID ?? '';
        this.PromoteApproveImmediately = false;
        this.PromoteError = null;
        this.PromoteSuccess = null;
        this.PromoteWarnings = [];
        this.DeletingRow = null;
    }

    public CancelPromote(): void {
        this.PromotingRow = null;
        this.PromoteError = null;
    }

    public async ConfirmPromote(): Promise<void> {
        if (!this.PromotingRow || !this.QueryCapabilities.CanPromote.Allowed || this.IsPromoting) return;

        const inputError = this.validatePromoteInput();
        if (inputError) {
            this.PromoteError = inputError;
            this.RefreshView();
            return;
        }

        this.IsPromoting = true;
        this.PromoteError = null;
        this.PromoteSuccess = null;
        this.PromoteWarnings = [];
        this.RefreshView();

        const outcome = await this.executePromote(this.PromotingRow);
        this.IsPromoting = false;
        if (outcome.Error !== null || !outcome.Output) {
            this.PromoteError = outcome.Error;
            this.RefreshView();
            return;
        }

        await this.loadPage(true);
        this.PromoteSuccess = `Promoted copy "${outcome.Output.Name}" created (${outcome.Output.Status}).`;
        this.PromoteWarnings = outcome.Output.Warnings ?? [];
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
            if (!(await entity.Load(target.Query.ID))) {
                failedMessage = `Could not load query "${target.Query.Name}" for deletion.`;
            } else if (!(await entity.Delete())) {
                failedMessage = entity.LatestResult?.CompleteMessage || `Failed to delete "${target.Query.Name}".`;
            }
        } catch (err: unknown) {
            failedMessage = DescribeError(err);
        } finally {
            this.IsDeleting = false;
        }

        if (failedMessage) {
            this.DeleteError = failedMessage;
            this.RefreshView();
            return;
        }

        await this.loadPage(true);
        this.DeleteSuccess = `Deleted query "${target.Query.Name}".`;
        this.RefreshView();
    }

    // ── Private helpers ──────────────────────────────────────────────────────

    /**
     * Loads the page. `preserveEdits` keeps unsaved category override edits (after a save, promote or delete);
     * the header Refresh passes false and resets them to the server state.
     */
    private async loadPage(preserveEdits: boolean): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.PromotingRow = null;
        this.DeletingRow = null;
        this.NotifyLoadStarted();

        try {
            const md = new Metadata();
            if (!this.canLoadPage(md)) return;
            const resolution = await this.fetchCategoryResolution();
            if (!resolution) return;
            this.applyCategoryResolution(resolution, preserveEdits);

            const loadQueriesError = await this.loadQueriesIfAllowed(md);
            if (loadQueriesError) {
                this.LoadError = loadQueriesError;
                return;
            }
            this.CatalogView = BuildSkipAdminQueryCatalogView(this.allQueries, this.CategoryResolutions, this.UnmatchedConfiguredCategories);
        } catch (err: unknown) {
            this.LoadError = DescribeError(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
            this.RefreshView();
        }
    }

    /** Sets the role and permission flags; false when the user is not a Skip Administrator. */
    private canLoadPage(md: Metadata): boolean {
        this.IsSkipAdministrator = HasSkipAdministratorRole(md.CurrentUser);
        if (!this.IsSkipAdministrator) {
            this.CategoryResolutions = [];
            this.UnmatchedConfiguredCategories = [];
            return false;
        }
        this.evaluatePermissions(md);
        return true;
    }

    /** Fetches the server's category exposure resolution; `null` (with `LoadError` set) when it fails. */
    private async fetchCategoryResolution(): Promise<GetExposedQueryCategoryResolutionOutput | null> {
        const result = await new GetExposedQueryCategoryResolutionOperation().Execute({});
        if (result.Success && result.Output) return result.Output;
        this.LoadError =
            result.ErrorMessage ||
            'Failed to load query category exposure resolution from SkipAdmin.GetExposedQueryCategoryResolution.';
        return null;
    }

    private applyCategoryResolution(output: GetExposedQueryCategoryResolutionOutput, preserveEdits: boolean): void {
        const previousResolutions = this.CategoryResolutions;
        this.CategoryResolutions = output.Categories ?? [];
        this.UnmatchedConfiguredCategories = output.UnmatchedConfiguredCategories ?? [];
        if (preserveEdits) {
            this.desiredOverrides = ReconcileCategoryOverridesAfterReload(
                previousResolutions,
                this.desiredOverrides,
                this.CategoryResolutions,
            );
        } else {
            this.resetDesiredOverrides();
        }
    }

    /** Why the promote form can't be submitted, or `null` when it can. */
    private validatePromoteInput(): string | null {
        if (!this.PromoteQueryName.trim()) return 'A non-empty query name is required to promote a query.';
        const target = this.PromoteTargetCategoryID.trim().toLowerCase();
        if (!target) return 'TargetCategoryID is required to promote a query.';
        if (!this.PromoteTargetCategories.some((c) => c.CategoryID.toLowerCase() === target)) {
            return 'Choose a target category outside Skip/* that is not the query\'s current category.';
        }
        return null;
    }

    private async executePromote(
        sourceRow: SkipAdminQueryRow,
    ): Promise<{ readonly Output: PromoteSkipQueryOutput | null; readonly Error: string | null }> {
        try {
            const result = await new PromoteSkipQueryOperation().Execute({
                SourceQueryID: sourceRow.Query.ID,
                TargetCategoryID: this.PromoteTargetCategoryID.trim(),
                Name: this.PromoteQueryName.trim(),
                ApproveImmediately: this.PromoteApproveImmediately && this.QueryCapabilities.CanApprove.Allowed,
            });
            if (result.Success && result.Output) return { Output: result.Output, Error: null };
            return { Output: null, Error: result.ErrorMessage || 'Failed to promote query.' };
        } catch (err: unknown) {
            return { Output: null, Error: DescribeError(err) };
        }
    }

    private evaluatePermissions(md: Metadata): void {
        const currentUser = md.CurrentUser;
        const catPerm = md.EntityByName(EXPOSED_QUERY_CATEGORIES_ENTITY_NAME)?.GetUserPermisions(currentUser);
        const missingCatPerms: string[] = [];
        if (!catPerm?.CanCreate) missingCatPerms.push('Create');
        if (!catPerm?.CanUpdate) missingCatPerms.push('Update');
        if (!catPerm?.CanDelete) missingCatPerms.push('Delete');
        this.CanEditCategoryOverrides = Boolean(catPerm?.CanRead && missingCatPerms.length === 0);
        this.CategoryOverrideDisabledReason = this.CanEditCategoryOverrides
            ? null
            : `Editing exposed categories is disabled: missing ${!catPerm?.CanRead ? 'Read' : missingCatPerms.join(', ')} permission(s) on "${EXPOSED_QUERY_CATEGORIES_ENTITY_NAME}".`;

        const queryPerm = md.EntityByName(QUERIES_ENTITY_NAME)?.GetUserPermisions(currentUser);
        const canApprove = Boolean(queryPerm?.CanUpdate && currentUser?.Type === 'Owner');
        this.QueryCapabilities = CheckQueryPageCapabilities(queryPerm, canApprove);
    }

    private async loadQueriesIfAllowed(md: Metadata): Promise<string | null> {
        if (!this.QueryCapabilities.CanBrowse.Allowed) {
            this.allQueries = [];
            return null;
        }

        const currentUser = md.CurrentUser;
        const rv = new RunView();
        const queriesResult = await rv.RunView<Record<string, unknown>>({
            EntityName: QUERIES_ENTITY_NAME,
            Fields: ['ID', 'Name', 'CategoryID', 'Category', 'SQL', 'SQLDialectID', 'Status', 'Reusable'],
            OrderBy: 'Name ASC',
            ResultType: 'simple',
        });

        if (!queriesResult.Success) {
            return queriesResult.ErrorMessage || `Failed to load ${QUERIES_ENTITY_NAME}.`;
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
        return null;
    }

    /** Entity writes for `Skip Client: Exposed Query Categories`, naming each row by its category path in messages. */
    private categoryOverrideWriters(): EntityDiffWriters<skipclientExposedQueryCategoryEntity, CategoryCreate, CategoryUpdate> {
        const pathByCategoryID = new Map(this.CategoryResolutions.map((c) => [c.CategoryID.toLowerCase(), c.CategoryPath]));
        const pathByRowID = new Map(
            this.CategoryResolutions.flatMap((c): Array<[string, string]> => (c.OverrideRowID ? [[c.OverrideRowID.toLowerCase(), c.CategoryPath]] : [])),
        );
        const label = (path: string | undefined, fallbackID: string): string => `category "${path ?? fallbackID}"`;
        const md = new Metadata();
        return {
            CreateEntity: () => md.GetEntityObject<skipclientExposedQueryCategoryEntity>(EXPOSED_QUERY_CATEGORIES_ENTITY_NAME),
            SetCreateFields: (entity, item) => {
                entity.QueryCategoryID = item.QueryCategoryID;
                entity.IsExposed = item.IsExposed;
            },
            GetUpdateID: (item) => item.ID,
            SetUpdateFields: (entity, item) => {
                entity.IsExposed = item.IsExposed;
            },
            DescribeCreate: (item) => label(pathByCategoryID.get(item.QueryCategoryID.toLowerCase()), item.QueryCategoryID),
            DescribeUpdate: (item) => label(pathByCategoryID.get(item.QueryCategoryID.toLowerCase()), item.QueryCategoryID),
            DescribeDelete: (id) => label(pathByRowID.get(id.toLowerCase()), id),
        };
    }

    private resetDesiredOverrides(): void {
        this.desiredOverrides.clear();
        for (const res of this.CategoryResolutions) {
            this.desiredOverrides.set(res.CategoryID.toLowerCase(), res.OverrideState);
        }
    }
}
