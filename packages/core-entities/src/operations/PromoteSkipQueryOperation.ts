/**
 * `SkipAdmin.PromoteSkipQuery` — MJ Remote Operation that promotes a Skip-generated query by
 * copying it into a curated category on the server (#68 / #85).
 *
 * Runs server-side so:
 * - Only a Skip-generated query (category `Skip/*`) can be promoted, and only into a different category that is not
 *   Skip-generated (`IsSkipGeneratedCategoryPath`).
 * - Source `MJ: Query Permissions` and `MJ: Query SQLs` are verified before creating the copy
 *   (any failed read aborts before writing anything).
 * - The new `MJ: Queries` row is ALWAYS created in `Pending` status first, and only transitions
 *   to `Approved` after all permission and dialect SQL rows succeed (never leaving an open copy).
 * - `MJ: Query Parameters` are NOT copied — MJ's server extraction pipeline populates them
 *   automatically from the SQL without colliding on the `(QueryID, Name)` unique constraint.
 * - Before approving, the copy is reloaded and checked: a templated source needs a templated copy with the same
 *   number of parameters. A copy that fails the check stays `Pending` and the reason is in `Warnings`.
 * - Any failure while copying child rows or approving rolls back the newly created copy and
 *   surfaces the real error message (naming the copy when the rollback could not delete it).
 *
 * The server implementation is `PromoteSkipQueryOperationServer` (`@askskip/server`), registered
 * under the same key.
 */
import { BaseRemotableOperation, type IMetadataProvider, type RemoteOpServerContext, type UserInfo } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';

/** Stable registry key and wire token of the operation. */
export const PROMOTE_SKIP_QUERY_OPERATION_KEY = 'SkipAdmin.PromoteSkipQuery';

export interface PromoteSkipQueryInput {
    /** ID of the source query in `MJ: Queries` to copy. */
    readonly SourceQueryID: string;
    /** ID of the target category in `MJ: Query Categories`. */
    readonly TargetCategoryID: string;
    /** Name for the promoted copy (must be non-empty and unique in the target category). */
    readonly Name: string;
    /**
     * When true and the acting user has approval authority, mark the copy `Approved` after all
     * `MJ: Query Permissions` and `MJ: Query SQLs` rows have been saved. Otherwise stays `Pending`.
     */
    readonly ApproveImmediately?: boolean;
}

export interface PromoteSkipQueryOutput {
    readonly PromotedQueryID: string;
    readonly Name: string;
    readonly TargetCategoryID: string;
    readonly Status: 'Approved' | 'Pending';
    readonly CopiedPermissionCount: number;
    readonly CopiedQuerySQLCount: number;
    /**
     * Things the admin should know about a copy that was created: it is open to every user because the source had
     * no `MJ: Query Permissions`, or it was left `Pending` (or should be reviewed) because its template or
     * parameters did not extract like the source's. Empty when there is nothing to report.
     */
    readonly Warnings: readonly string[];
}

@RegisterClass(BaseRemotableOperation, PROMOTE_SKIP_QUERY_OPERATION_KEY)
export class PromoteSkipQueryOperation extends BaseRemotableOperation<
    PromoteSkipQueryInput,
    PromoteSkipQueryOutput
> {
    public readonly OperationKey: string = PROMOTE_SKIP_QUERY_OPERATION_KEY;

    protected override async InternalExecute(
        _input: PromoteSkipQueryInput,
        _provider: IMetadataProvider,
        _user: UserInfo,
        _context: RemoteOpServerContext,
    ): Promise<PromoteSkipQueryOutput> {
        throw new Error(
            `${PROMOTE_SKIP_QUERY_OPERATION_KEY} runs on the MJAPI server, and its implementation ` +
            `(PromoteSkipQueryOperationServer from @askskip/server) is not registered in this process.`,
        );
    }
}
