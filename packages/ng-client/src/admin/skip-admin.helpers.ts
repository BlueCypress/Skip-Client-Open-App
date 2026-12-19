import type { BaseEntity } from '@memberjunction/core';
import type { TabConfig } from '@memberjunction/ng-ui-components';
import { SKIP_ADMIN_NAV_TABS, type SkipAdminNavTab } from '../shared/skip-client-ui.constants.js';

/** Looks up a Skip Admin navigation tab by key or driver class name. */
export function FindSkipAdminTab(keyOrDriverClass: string): SkipAdminNavTab | undefined {
    const normalized = keyOrDriverClass.trim().toLowerCase();
    return SKIP_ADMIN_NAV_TABS.find(
        (t) => t.Key.toLowerCase() === normalized || t.DriverClass.toLowerCase() === normalized,
    );
}

/** The message of a caught error, or its string form when it is not an `Error`. */
export function DescribeError(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

// ── Applying a create/update/delete diff to MJ entity rows ─────────────────────

export type EntityDiffOperation = 'create' | 'update' | 'delete';

/** `not-attempted`: an earlier row failed, so this row was left as it was. */
export type EntityDiffRowStatus = 'applied' | 'failed' | 'not-attempted';

/** A generated MJ entity class, which loads a row by its single `ID` primary key. */
export type LoadableEntity = BaseEntity & {
    Load(ID: string, EntityRelationshipsToLoad?: string[]): Promise<boolean>;
};

/** The rows to write: new rows, changed rows, and the IDs of rows to delete. */
export interface EntityDiff<TCreate, TUpdate> {
    readonly ToCreate: readonly TCreate[];
    readonly ToUpdate: readonly TUpdate[];
    readonly ToDelete: readonly string[];
}

/** How one page turns its diff items into entity writes, and how it names each row in messages. */
export interface EntityDiffWriters<TEntity extends LoadableEntity, TCreate, TUpdate> {
    /** A fresh entity object, e.g. `() => md.GetEntityObject<T>(entityName)`, so MJAPI checks permissions. */
    readonly CreateEntity: () => Promise<TEntity>;
    readonly SetCreateFields: (entity: TEntity, item: TCreate) => void;
    readonly GetUpdateID: (item: TUpdate) => string;
    readonly SetUpdateFields: (entity: TEntity, item: TUpdate) => void;
    readonly DescribeCreate: (item: TCreate) => string;
    readonly DescribeUpdate: (item: TUpdate) => string;
    readonly DescribeDelete: (id: string) => string;
}

export interface EntityDiffRowOutcome {
    readonly Operation: EntityDiffOperation;
    readonly Label: string;
    readonly Status: EntityDiffRowStatus;
    readonly ErrorMessage: string | null;
}

export interface EntityDiffResult {
    readonly Success: boolean;
    /** One outcome per diff row, in the order the rows were written (creates, then updates, then deletes). */
    readonly Outcomes: readonly EntityDiffRowOutcome[];
    /** The first failure's message; `null` when every row was applied. */
    readonly ErrorMessage: string | null;
}

interface EntityDiffStep {
    readonly Operation: EntityDiffOperation;
    readonly Label: string;
    /** Writes the row; returns an error message, or `null` on success. */
    readonly Run: () => Promise<string | null>;
}

/**
 * Writes a diff row by row through MJ entity objects: creates first, then updates, then deletes
 * (so a failure part-way never removes access or rules before their replacements exist).
 * Stops at the first failure and marks the remaining rows `not-attempted`, so callers can say
 * exactly what was saved and keep the user's choices for the rows that were not.
 */
export async function ApplyEntityDiff<TEntity extends LoadableEntity, TCreate, TUpdate>(
    diff: EntityDiff<TCreate, TUpdate>,
    writers: EntityDiffWriters<TEntity, TCreate, TUpdate>,
): Promise<EntityDiffResult> {
    const outcomes: EntityDiffRowOutcome[] = [];
    let failure: string | null = null;
    for (const step of buildEntityDiffSteps(diff, writers)) {
        if (failure !== null) {
            outcomes.push({ Operation: step.Operation, Label: step.Label, Status: 'not-attempted', ErrorMessage: null });
            continue;
        }
        const error = await runEntityDiffStep(step);
        if (error !== null) failure = error;
        outcomes.push({
            Operation: step.Operation,
            Label: step.Label,
            Status: error === null ? 'applied' : 'failed',
            ErrorMessage: error,
        });
    }
    return { Success: failure === null, Outcomes: outcomes, ErrorMessage: failure };
}

/**
 * Says what a failed save did: `Saved A, B; failed on C: <error>. Not saved: D.`
 * (or `Failed on C: <error>. Nothing was saved.` when the first row failed).
 */
export function FormatEntityDiffFailure(result: EntityDiffResult): string {
    const failed = result.Outcomes.find((o) => o.Status === 'failed');
    const message = failed?.ErrorMessage ?? result.ErrorMessage ?? 'the save did not complete';
    const failedText = failed ? `failed on ${failed.Label}: ${message}` : `failed: ${message}`;
    const applied = result.Outcomes.filter((o) => o.Status === 'applied').map((o) => o.Label);
    const skipped = result.Outcomes.filter((o) => o.Status === 'not-attempted').map((o) => o.Label);

    const head = applied.length > 0 ? `Saved ${applied.join(', ')}; ${failedText}.` : `${capitalize(failedText)}.`;
    const tail = skipped.length > 0 ? ` Not saved: ${skipped.join(', ')}.` : '';
    const nothing = applied.length === 0 ? ' Nothing was saved.' : '';
    return `${head}${tail}${nothing}`;
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function buildEntityDiffSteps<TEntity extends LoadableEntity, TCreate, TUpdate>(
    diff: EntityDiff<TCreate, TUpdate>,
    writers: EntityDiffWriters<TEntity, TCreate, TUpdate>,
): EntityDiffStep[] {
    return [
        ...diff.ToCreate.map((item): EntityDiffStep => {
            const label = writers.DescribeCreate(item);
            return { Operation: 'create', Label: label, Run: () => createRow(writers, item, label) };
        }),
        ...diff.ToUpdate.map((item): EntityDiffStep => {
            const label = writers.DescribeUpdate(item);
            return { Operation: 'update', Label: label, Run: () => updateRow(writers, item, label) };
        }),
        ...diff.ToDelete.map((id): EntityDiffStep => {
            const label = writers.DescribeDelete(id);
            return { Operation: 'delete', Label: label, Run: () => deleteRow(writers, id, label) };
        }),
    ];
}

async function runEntityDiffStep(step: EntityDiffStep): Promise<string | null> {
    try {
        return await step.Run();
    } catch (err: unknown) {
        return DescribeError(err);
    }
}

async function createRow<TEntity extends LoadableEntity, TCreate, TUpdate>(
    writers: EntityDiffWriters<TEntity, TCreate, TUpdate>,
    item: TCreate,
    label: string,
): Promise<string | null> {
    const entity = await writers.CreateEntity();
    entity.NewRecord();
    writers.SetCreateFields(entity, item);
    return (await entity.Save()) ? null : latestMessage(entity, `Failed to create ${label}.`);
}

async function updateRow<TEntity extends LoadableEntity, TCreate, TUpdate>(
    writers: EntityDiffWriters<TEntity, TCreate, TUpdate>,
    item: TUpdate,
    label: string,
): Promise<string | null> {
    const entity = await writers.CreateEntity();
    const id = writers.GetUpdateID(item);
    if (!(await entity.Load(id))) return `Could not load ${label} (${id}) for update.`;
    writers.SetUpdateFields(entity, item);
    return (await entity.Save()) ? null : latestMessage(entity, `Failed to update ${label}.`);
}

async function deleteRow<TEntity extends LoadableEntity, TCreate, TUpdate>(
    writers: EntityDiffWriters<TEntity, TCreate, TUpdate>,
    id: string,
    label: string,
): Promise<string | null> {
    const entity = await writers.CreateEntity();
    if (!(await entity.Load(id))) return `Could not load ${label} (${id}) for deletion.`;
    return (await entity.Delete()) ? null : latestMessage(entity, `Failed to delete ${label}.`);
}

function latestMessage(entity: BaseEntity, fallback: string): string {
    return entity.LatestResult?.CompleteMessage || fallback;
}

// ── Keeping unsaved edits across a reload ──────────────────────────────────────

/** How to read an item's key and its current server state, for `ReconcilePendingEdits`. */
export interface PendingEditAccessors<TItem, TState> {
    readonly Key: (item: TItem) => string;
    readonly ServerState: (item: TItem) => TState;
}

/** The desired values that differ from each item's server state: the user's unsaved edits. */
export function ExtractPendingEdits<TItem, TState>(
    items: readonly TItem[],
    desired: ReadonlyMap<string, TState>,
    accessors: PendingEditAccessors<TItem, TState>,
): Map<string, TState> {
    const pending = new Map<string, TState>();
    for (const item of items) {
        const key = accessors.Key(item);
        const value = desired.get(key);
        if (value !== undefined && value !== accessors.ServerState(item)) pending.set(key, value);
    }
    return pending;
}

/** A desired-value map for `items`: each item's server state, unless `pending` holds an edit for it. */
export function ApplyPendingEdits<TItem, TState>(
    items: readonly TItem[],
    pending: ReadonlyMap<string, TState>,
    accessors: PendingEditAccessors<TItem, TState>,
): Map<string, TState> {
    const next = new Map<string, TState>();
    for (const item of items) {
        const key = accessors.Key(item);
        next.set(key, pending.get(key) ?? accessors.ServerState(item));
    }
    return next;
}

/**
 * Rebuilds a desired-value map after a reload, keeping the user's unsaved edits.
 * An edit is a desired value that differed from the item's state in `previousItems`. Edits for
 * items still present in `nextItems` are kept; every other item takes its fresh server state.
 * After a save, rows that saved now match the server (so they read as clean) and rows that
 * failed or were not attempted keep the user's value.
 */
export function ReconcilePendingEdits<TItem, TState>(
    previousItems: readonly TItem[],
    previousDesired: ReadonlyMap<string, TState>,
    nextItems: readonly TItem[],
    accessors: PendingEditAccessors<TItem, TState>,
): Map<string, TState> {
    return ApplyPendingEdits(nextItems, ExtractPendingEdits(previousItems, previousDesired, accessors), accessors);
}

/** The section `key` names, when it is one of `sections`; `null` for any other key. */
export function ParseSectionKey<TSection extends string>(sections: readonly TSection[], key: string): TSection | null {
    return sections.find((section) => section === key) ?? null;
}

/**
 * Holds the `<mj-tab-nav>` tabs for a page and rebuilds them only when their input changes, so the template
 * binding keeps the same array between change-detection passes.
 */
export class SectionTabsCache<TInput> {
    private cached: { Key: string; Tabs: TabConfig[] } | null = null;

    constructor(private readonly build: (input: TInput) => TabConfig[]) {}

    public Get(input: TInput): TabConfig[] {
        const key = JSON.stringify(input);
        if (this.cached?.Key !== key) {
            this.cached = { Key: key, Tabs: this.build(input) };
        }
        return this.cached.Tabs;
    }
}
