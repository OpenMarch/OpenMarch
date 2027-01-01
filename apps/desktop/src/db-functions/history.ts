import { getCurrentHistoryGroup } from "../global/classes/History";
import { assert } from "../utilities/assert";
import { mainProcessLog } from "../utilities/mainProcessLog";
import { DbConnection, DbTransaction } from "./types";
import { asc, isNotNull, lt, max } from "drizzle-orm";
import { DB, schema } from "../global/database/db";
import { Constants } from "../global/Constants";
import { getTableName, gt, sql, eq, desc, count, inArray } from "drizzle-orm";
import { tableNamesToQueryKeys } from "../hooks/queries/utils";
import type { ChangeBatch } from "@openmarch/core";
import {
    checkAndDrainTimelineChangesInTransaction,
    emitTimelineChange,
    notifyTimelineBatch,
    timelineBatchesDelivered,
} from "./timelineChanges";
import {
    closeUndoGroupInTransaction,
    openUndoGroupInTransaction,
} from "./historyBookkeeping";
import {
    timelineHistoryFocus,
    type TimelineHistoryFocus,
} from "./timelineHistoryFocus";
import {
    keepHeldMarksTrueInTransaction,
    readHeldUpkeepBefore,
} from "./timelineHeldUpkeep";
import {
    bumpTimelineDisplayVersion,
    historyStatementTable,
    touchesTimelineDisplayTables,
    undoGroupTouchesDisplayTables,
} from "./timelineDisplay";
import {
    createAllUndoTriggers,
    createTriggers,
    type HistoryType,
} from "./historyTriggers";
import {
    forgetStep,
    locateStep,
    newStepId,
    PERSON,
    recordBounds,
    recordGroupsGone,
    recordNewStep,
    recordStepMoved,
    stepInGroup,
    type HistoryActor,
    type HistoryBounds,
    type HistoryStep,
} from "./historySteps";
import { savePendingTyping, typingSettled } from "./pendingTyping";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";

export {
    buildHistoryTriggerSql,
    createAllUndoTriggers,
    createUndoTriggers,
    dropAllUndoTriggers,
    dropUndoTriggers,
} from "./historyTriggers";

let transactionWithHistoryTail = Promise.resolve<void>(undefined);

/** Who made an edit's undo step and what it is called (ADR 0022 §5). */
export interface StepDescription<T> {
    /** The person when left out */
    readonly actor?: HistoryActor;
    readonly label?: string | null;
    /** The page the step changed, or a function of the edit's result that says */
    readonly pageId?: number | null | ((result: T) => number | null);
}

export interface TransactionWithHistoryOptions<T> {
    readonly onUndoToken?: (token: string | null) => void;
    readonly step?: StepDescription<T>;
    readonly onStep?: (step: HistoryStep) => void;
    readonly signal?: AbortSignal;
    readonly joinEntry?: JoinedEntry;
    /** Who was selected as the edit was asked for; who is as it's called when left out */
    readonly selection?: readonly number[];
}

/** The undo entry an edit joins, while it is still the latest (`amendLatestUndoEntry`) */
export interface JoinedEntry {
    /** Asked once it is the edit's turn, as the edit that makes the entry may still be running */
    readonly token: () => string | null;
    /** Every table the edit writes */
    readonly tables: readonly string[];
}

/**
 * Step descriptions, cancel signals and step callbacks for every `transactionWithHistory` on a
 * connection (`setStepDefaults`). The command runner gives its watched connection one, so a
 * command's single write is named and attributed without the command passing them itself.
 */
const stepDefaults = new WeakMap<
    object,
    TransactionWithHistoryOptions<unknown>
>();

/**
 * Every `transactionWithHistory` on `db` from now on takes `defaults` where its own options leave
 * them out: who made the step and what it is called, its cancel signal, and a callback with the
 * recorded step (called before the edit's own `onStep`). Meant for a connection made for one run
 * (`runCommand`'s watched connection), never the app's shared one.
 */
export function setStepDefaults(
    db: DbConnection,
    defaults: TransactionWithHistoryOptions<unknown>,
): void {
    stepDefaults.set(db, defaults);
}

/** Ends `setStepDefaults` on `db`: what's written through it later is the person's own edit. */
export function clearStepDefaults(db: DbConnection): void {
    stepDefaults.delete(db);
}

/**
 * Renames the step the next `transactionWithHistory` on `db` makes, keeping who makes it: for a
 * command whose name depends on what it reads (a context token's time selection, say). Does
 * nothing on a connection without step defaults.
 */
export function setStepLabel(db: DbConnection, label: string): void {
    const defaults = stepDefaults.get(db);
    if (!defaults?.step) return;
    stepDefaults.set(db, { ...defaults, step: { ...defaults.step, label } });
}

/** The marchers selected now, for a step to remember */
export const selectedNow = (): readonly number[] =>
    getSelectedMarchers().map((m) => m.id);

/**
 * `db` for one edit asked for now and written later, after a queue or reads: its step remembers
 * who is selected now, whoever is by the time it's written. Call it before anything is awaited.
 * Once that step is made it's as `db` again: a toast the edit left (Keep Page N as before) that
 * writes later through it makes a step of its own.
 */
export function forEditAskedNow(db: DbConnection): DbConnection {
    // Its own object, as step defaults are kept by connection
    const own = new Proxy(db, {
        get(target, prop) {
            const value = Reflect.get(target, prop, target) as unknown;
            return typeof value === "function"
                ? (value as (...args: unknown[]) => unknown).bind(target)
                : value;
        },
    });
    const defaults = stepDefaults.get(db);
    setStepDefaults(own, {
        ...defaults,
        selection: defaults?.selection ?? selectedNow(),
        onStep: (step) => {
            clearStepDefaults(own);
            defaults?.onStep?.(step);
        },
    });
    return own;
}

function withStepDefaults<T>(
    db: DbConnection,
    options: TransactionWithHistoryOptions<T>,
): TransactionWithHistoryOptions<T> {
    const defaults = stepDefaults.get(db) as
        | TransactionWithHistoryOptions<T>
        | undefined;
    if (!defaults) return options;
    return {
        ...defaults,
        ...options,
        step: options.step ?? defaults.step,
        signal: options.signal ?? defaults.signal,
        onStep: (step) => {
            defaults.onStep?.(step);
            options.onStep?.(step);
        },
    };
}

/** True when `stack` has any row in `group`. */
const groupExists = async (
    db: DbConnection | DbTransaction,
    stack: HistoryType,
    group: number,
): Promise<boolean> => {
    const { history_undo: undo, history_redo: redo } = schema;
    const row =
        stack === "undo"
            ? await db
                  .select({ sequence: undo.sequence })
                  .from(undo)
                  .where(eq(undo.history_group, group))
                  .limit(1)
                  .get()
            : await db
                  .select({ sequence: redo.sequence })
                  .from(redo)
                  .where(eq(redo.history_group, group))
                  .limit(1)
                  .get();
    return row != null;
};

/** Reads, in `tx`, the oldest group left on each stack, so dropped groups lose their steps. */
async function readHistoryBounds(
    tx: DbConnection | DbTransaction,
): Promise<HistoryBounds> {
    const row = (await tx.get(
        sql.raw(
            `SELECT (SELECT MIN(history_group) FROM ${Constants.UndoHistoryTableName}) AS oldest_undo, (SELECT MIN(history_group) FROM ${Constants.RedoHistoryTableName}) AS oldest_redo`,
        ),
    )) as unknown;
    // The proxy returns a row as an array, in SELECT order
    const [oldestUndo, oldestRedo] = Array.isArray(row)
        ? row
        : [
              (row as Record<string, unknown> | undefined)?.oldest_undo,
              (row as Record<string, unknown> | undefined)?.oldest_redo,
          ];
    return {
        oldestUndoGroup: typeof oldestUndo === "number" ? oldestUndo : null,
        oldestRedoGroup: typeof oldestRedo === "number" ? oldestRedo : null,
    };
}

/**
 * Counts new history entries made in this window: every transaction with
 * history (not undo or redo, which move existing entries). Part of
 * getLatestUndoEntryToken, because an undo followed by a new edit can put
 * back exactly the same undo statements.
 */
let historyEpoch = 0;

const withTransactionWithHistoryLock = async <T>(
    operation: () => Promise<T>,
): Promise<T> => {
    const run = transactionWithHistoryTail.then(operation);
    transactionWithHistoryTail = run.then(
        () => undefined,
        () => undefined,
    );
    return run;
};

/**
 * Runs `operation` while no wrapped write (an edit, undo, redo or change-log reset) is running.
 * Wrapped writes deliver their timeline batches before releasing this lock, so a read made under
 * it sees exactly the state after every batch delivered so far, and no later one. The timeline
 * resolver host reads its cold build this way. Never call it from inside a wrapped write: it
 * would wait for itself.
 */
export const withTimelineWriteLock = <T>(
    operation: () => Promise<T>,
): Promise<T> => withTransactionWithHistoryLock(operation);

/** Settles once every edit asked for so far is over, for reads that mustn't start on an old show */
export const openEditsFinished = (): Promise<void> =>
    withTimelineWriteLock(async () => {});

/**
 * Repairs the open show's undo triggers, between edits: one made inside an edit that rolls back
 * would be lost with it, and the table would keep no history.
 * `createAllUndoTriggers` is for a file no edit can be open on (a conversion, a test).
 */
export const setUpUndoTriggers = (db: DbConnection | DB): Promise<void> =>
    withTimelineWriteLock(() => createAllUndoTriggers(db));

/**
 * What a history change listener hears. `tables` are the tables an undo or redo wrote; an edit
 * leaves it out, since which tables it wrote isn't known without reading them back.
 */
export type HistoryChange = { readonly tables?: ReadonlySet<string> };

type HistoryChangeListener = (change: HistoryChange) => void;

const historyChangeListeners = new Set<HistoryChangeListener>();

/**
 * Calls `listener` after every committed undoable edit, undo and redo, until the returned function
 * unsubscribes it. A toast whose action undoes one edit (UI-14's delete toast) closes on the next
 * change, so its Undo can't undo something else.
 */
export function subscribeHistoryChanges(
    listener: HistoryChangeListener,
): () => void {
    historyChangeListeners.add(listener);
    return () => historyChangeListeners.delete(listener);
}

function notifyHistoryChange(change: HistoryChange = {}): void {
    for (const listener of [...historyChangeListeners]) {
        try {
            listener(change);
        } catch (error) {
            console.error("A history change listener failed", error);
        }
    }
}

const rollbackListeners = new Set<(since: number) => void>();

/**
 * Calls `listener` after every `editTransaction` that fails (each edit, undo and redo is one),
 * until the returned function unsubscribes it. `since` is when it began (`Date.now()`): it shares its
 * connection with every read, so one made since may hold rows that were never saved (#907).
 */
export function subscribeRollbacks(
    listener: (since: number) => void,
): () => void {
    rollbackListeners.add(listener);
    return () => rollbackListeners.delete(listener);
}

/**
 * `db.transaction` for a write that holds the write lock, telling `subscribeRollbacks` if it fails.
 * With undo history, use `transactionWithHistory`.
 */
export const editTransaction = async <T>(
    db: DbConnection,
    func: (tx: DbTransaction) => Promise<T>,
): Promise<T> => {
    const since = Date.now();
    try {
        return await db.transaction(func);
    } catch (error) {
        for (const listener of [...rollbackListeners]) {
            try {
                listener(since);
            } catch (listenerError) {
                console.error("A rollback listener failed", listenerError);
            }
        }
        throw error;
    }
};

/** What the running `transactionWithHistory` does once it commits (`afterHistoryCommit`) */
let commitCallbacks: (() => void)[] | null = null;

/**
 * Runs `callback` once the `transactionWithHistory` running now commits, before the
 * `subscribeHistoryChanges` listeners hear of it. A rolled-back edit drops it, and so does a call
 * outside one, which no listener would hear of. For a write that must say what it did only once
 * that is saved.
 */
export function afterHistoryCommit(callback: () => void): void {
    commitCallbacks?.push(callback);
}

/**
 * Runs a function in a transaction with undo/redo history tracking.
 *
 * This function will group all of the database actions performed inside of it into a single undo/redo group.
 * Using a regular transaction will cause each database action to be its own undo/redo event.
 *
 * It is also the spec §6 write wrapper for the timeline tables: after `func`, it rejects the whole
 * edit if `timeline_commit_violations` returns any row, then drains `timeline_change_log` in the
 * same transaction. Once the transaction commits, and before the next queued write starts, the
 * drained batch goes to the `subscribeTimelineChanges` listeners. A failed edit delivers nothing.
 *
 * @param db - The database connection
 * @param funcName - The name of the function to run in the transaction. This is for  logging.
 * @param func - The function to run in the transaction
 * @param options.onUndoToken - Called after the commit with the undo token
 *   (see getLatestUndoEntryToken) of the entry this transaction made, read
 *   inside the transaction so no other write can be mistaken for it
 * @param options.step - Who made the step and what it is called (historySteps); the person's,
 *   unlabelled, when left out. An agent's step gets a step id.
 * @param options.onStep - Called right after the commit with the step it recorded, before
 *   anything else runs
 * @param options.signal - Cancels the edit: checked before `func` runs and as the last thing
 *   before the commit. An abort throws there and rolls the whole edit back (ADR 0022, Calls).
 *   A command made of several steps checks it between them too.
 * @param options.joinEntry - An undo entry to join, as `amendLatestUndoEntry` does and with its
 *   limits, instead of making one. When it is no longer the latest, the edit makes its own in the
 *   same turn of the lock, so edits still land in the order they were asked for. The callbacks,
 *   `step` and `signal` are only for an entry it makes.
 * @returns The result of the function
 */
// eslint-disable-next-line max-lines-per-function
export const transactionWithHistory = async <T>(
    db: DbConnection,
    funcName: string,
    func: (tx: DbTransaction) => Promise<T>,
    givenOptions: TransactionWithHistoryOptions<T> = {},
): Promise<T> => {
    const options = withStepDefaults(db, givenOptions);
    // Now, not in its turn: the selection may move on while it waits for the lock
    const selection = options.selection ?? selectedNow();
    // eslint-disable-next-line max-lines-per-function
    async function runLockedTransactionWithHistory(): Promise<T> {
        let drained: ChangeBatch | undefined;
        let touchedDisplayTables = false;
        const committed: (() => void)[] = [];
        commitCallbacks = committed;
        // This transaction's undo entry, read before the commit
        let undoEntry: string | null = null;
        // This edit's undo group and the history left once it is in, read before the commit
        let stepGroup = 0;
        let bounds: HistoryBounds | undefined;
        // eslint-disable-next-line max-lines-per-function
        const output = await editTransaction(db, async (tx) => {
            let result: T;
            // Renderer-only: a main-process log is an IPC round trip per edit (#1119)
            console.debug(`=========== start ${funcName} ============`);
            let error: Error | undefined;

            try {
                // Cancelled while it waited for the lock: nothing has run
                options.signal?.throwIfAborted();
                const { group, tables } = await openUndoGroupInTransaction(tx);
                let groupBefore = group;

                if (!groupBefore) {
                    const currentUndoElements = await tx
                        .select({ count: count() })
                        .from(schema.history_undo)
                        .get();
                    assert(
                        currentUndoElements != null,
                        "Current undo elements is undefined",
                    );
                    if (currentUndoElements.count > 0) {
                        const maxGroup = await tx
                            .select({
                                max: max(schema.history_undo.history_group),
                            })
                            .from(schema.history_undo)
                            .get();
                        assert(maxGroup != null, "Max group is undefined");
                        groupBefore = maxGroup.max ?? 0;
                    }
                }
                assert(groupBefore != null, "Group before is undefined");

                // Each Held mark's arrival, and the counts of its marcher's rows, so the step
                // after the edit can tell a deleted arrival from a re-timed one (ADR 0012
                // amendment 2026-10-30, Upkeep)
                const heldBefore = await readHeldUpkeepBefore(
                    tx,
                    tables.heldMarks,
                );
                // Execute the function
                result = await func(tx);
                // Held marks follow a re-timed arrival, go with a deleted one and are trimmed
                // where a re-timed row covers them, in the edit's undo step. Never in undo or
                // redo replay
                await keepHeldMarksTrueInTransaction(
                    tx,
                    heldBefore,
                    tables.heldMarks,
                );

                const { groupAfter, groupAfterIncremented, checkAndDrain } =
                    await closeUndoGroupInTransaction(tx, tables);

                // Ensure that the group was not changed by the function
                // This is important to ensure predictable undo/redo behavior
                assert(groupAfter != null, "Group after is undefined");
                assert(
                    groupBefore === groupAfter,
                    `Group before and after do not match. Expected ${groupBefore} but got ${groupAfter}.
                    ${
                        groupBefore > groupAfter
                            ? "The expected group is greater, meaning that the function didn't perform any database actions on tables that are tracked by undo/redo history triggers"
                            : "Group after is greater than the expected. This means that the function incremented the group number after performing database actions. This will cause these actions to be treated separately in the undo/redo history"
                    }`,
                );
                // Ensure that the group was incremented by the function
                // This is important to ensure predictable undo/redo behavior
                assert(
                    groupAfterIncremented === groupBefore + 1,
                    `Undo group after incrementing is not correct. This often happens when we expect an action to be performed in the database during the test that increments the history group, but it did not. Expected group to be '${groupBefore + 1}', but it was '${groupAfterIncremented}'`,
                );
                // NOTE - the group will not be incremented if no database action was performed in the 'func' callback
                /**
                 * If you're getting this error, here's a quick checklist to validate:
                 *    - Are there triggers for the table that the function is performing actions on?
                 *    - Do the functions actually perform actions on the database?
                 */

                // Spec §6: commit-time invariants, then drain the change log
                drained = await checkAndDrain();

                // P7.15: edits the change log doesn't carry still refresh the views that read rows
                touchedDisplayTables = await undoGroupTouchesDisplayTables(
                    tx,
                    groupBefore,
                );
                if (options.onUndoToken) undoEntry = await latestUndoEntry(tx);
                stepGroup = groupBefore;
                bounds = await readHistoryBounds(tx);
                // Last before the commit: a cancel up to here leaves nothing applied
                options.signal?.throwIfAborted();
            } catch (err: any) {
                // Remove the items from the history tables that were added by the transaction
                error = err as Error;
                console.debug("Rolling back history state");
            } finally {
                // `func` is done: nothing more joins this edit's commit callbacks
                commitCallbacks = null;
                console.debug(`=========== end ${funcName} ============`);
            }
            if (error) throw error;

            return result!;
        });
        historyEpoch++;
        // Only reached once the transaction has committed
        const step = describeStep(funcName, output, options.step, selection);
        recordNewStep(stepGroup, step, bounds!);
        // First, so its caller has the step whatever follows
        options.onStep?.(step);
        for (const callback of committed) {
            // The commit decides an agent's result (ADR 0022 §4): a failing callback is logged,
            // not thrown. The person's edits keep today's behavior
            if (step.actor.kind === "person") callback();
            else
                try {
                    callback();
                } catch (callbackError) {
                    console.error(
                        "A callback after an agent's step failed",
                        callbackError,
                    );
                }
        }
        notifyTimelineBatch(drained);
        if (touchedDisplayTables) bumpTimelineDisplayVersion();
        notifyHistoryChange();
        // Last, so a throwing caller can't stop the drained batch reaching its listeners. Same
        // epoch a getLatestUndoEntryToken call right now would see.
        options.onUndoToken?.(
            undoEntry === null ? null : `${historyEpoch}\n${undoEntry}`,
        );
        return output;
    }

    return withTransactionWithHistoryLock(async () => {
        const { joinEntry } = options;
        const token = joinEntry?.token() ?? null;
        if (joinEntry && token !== null) {
            const joined = await amendLatestUndoEntryUnlocked(
                db,
                token,
                joinEntry.tables,
                func,
            );
            if (joined.amended) return joined.result;
        }
        return runLockedTransactionWithHistory();
    });
};

function describeStep<T>(
    operation: string,
    result: T,
    description: StepDescription<T> | undefined,
    selection: readonly number[],
): HistoryStep {
    const actor = description?.actor ?? PERSON;
    let pageId: number | null = null;
    try {
        const given = description?.pageId;
        pageId = (typeof given === "function" ? given(result) : given) ?? null;
    } catch (error) {
        // After the commit: a page that can't be worked out leaves the step without one
        console.error("Couldn't work out an undo step's page", error);
    }
    return {
        actor,
        label: description?.label ?? null,
        pageId,
        stepId: actor.kind === "agent" ? newStepId() : null,
        operation,
        madeAt: Date.now(),
        ...(actor.kind === "person" && selection.length > 0
            ? { selection }
            : {}),
    };
}

/** What an agent's write needs to be one named, cancellable undo step (ADR 0022 §4, §5). */
export interface AgentStepOptions<T> {
    /** The client's name as the app shows it, already cleaned (ADR 0022 Implementation notes) */
    readonly agent: string;
    /** What the step is called ("Add 12 Trumpets") */
    readonly label: string;
    /** The call's abort signal: an abort before the commit leaves nothing applied */
    readonly signal?: AbortSignal;
    /** The page the step changed, from the command's result */
    readonly pageId?: (result: T) => number | null;
}

/**
 * Runs an agent's write as exactly one undo step: one `transactionWithHistory`, so it commits
 * whole or leaves nothing applied, and the person's edits land before or after it, never inside.
 * Returns the step's id, which only this caller gets; `undoAgentStep` takes it.
 *
 * `func` builds the whole step from `*InTransaction` bodies. It must not call another command or
 * open a transaction of its own: the history lock isn't re-entrant.
 */
export async function runAgentStep<T>(
    db: DbConnection,
    operation: string,
    func: (tx: DbTransaction) => Promise<T>,
    options: AgentStepOptions<T>,
): Promise<{ result: T; step: string }> {
    let stepId: string | null = null;
    const result = await transactionWithHistory(db, operation, func, {
        signal: options.signal,
        step: {
            actor: { kind: "agent", name: options.agent },
            label: options.label,
            pageId: options.pageId,
        },
        onStep: (step) => (stepId = step.stepId),
    });
    assert(stepId !== null, "An agent step was recorded without an id");
    return { result, step: stepId };
}

/**
 * Response from the history table after performing an undo or redo action.
 */
export type HistoryResponse = {
    /**
     * True if the action was successful.
     */
    success: boolean;
    /**
     * The name of the tables that were modified.
     */
    tableNames: Set<string>;
    /**
     * The SQL statements that were executed to perform the undo or redo action.
     */
    sqlStatements: string[];
    /**
     * The error that occurred when performing the action.
     */
    error?: { message: string; stack: string };
    /**
     * The timeline change batch the action committed (empty or absent when it changed no
     * timeline rows).
     */
    timelineBatch?: ChangeBatch;
    /**
     * The pages before the action, read only when it changed `pages`, to tell which pages it
     * brought back (#1551).
     */
    pageIdsBefore?: ReadonlySet<number>;
    /** The marchers selected as the edit it undid or redid was made, when that's known */
    selection?: readonly number[];
};

/**
 * A row in the history stats table.
 */
export type HistoryStatsRow = {
    /** useless id */
    readonly id: 1;
    /**
     * The current undo group the undo stack is on.
     * When adding a new records to the undo table, this number is used to group the records together.
     *
     * To separate different undo groups, increment this number.
     * It is automatically decremented when performing an undo action.
     */
    cur_undo_group: number;
    /**
     * The current redo group the undo stack is on.
     * When adding a new records to the redo table, this number is used to group the records together.
     *
     * This should never be adjusted manually.
     * It is automatically incremented/decremented automatically when performing an undo action.
     */
    cur_redo_group: number;
    /**
     * The maximum number of undo groups to keep in the history table.
     *
     * If this number is positive, the oldest undo group is deleted when the number of undo groups exceeds this limit.
     * If this number is negative, there is no limit to the number of undo groups.
     */
    group_limit: number;
};

/**
 * A row in the undo or redo history table.
 */
export type HistoryTableRow = {
    /**
     * The sequence number of the action in the history table.
     * Primary key of the table.
     */
    sequence: number;
    /**
     * The group number of the action in the history table.
     * This is used to group actions together and is taken from the history stats table.
     *
     * To separate different groups of actions, increment the number in the history stats table.
     */
    history_group: number;
    /**
     * The SQL statement to undo or redo the action.
     */
    sql: string;
};

/**
 * Increment the undo group in the database to create a new group for undo history.
 *
 * This will always return 1 + the max group number in the undo history table.
 *
 * @param db The database connection
 * @returns the new undo group number
 */
export async function incrementUndoGroup(db: DbConnection | DB) {
    return await withTimelineWriteLock(() => incrementGroup(db, "undo"));
}

/**
 * Performs an undo action on the database.
 *
 * Undo history is collected based on triggers that are created for each table in the database if desired.
 * Does nothing if there is nothing on the undo stack.
 *
 * @param db the database connection
 * @returns the response from the undo action
 */
export async function performUndo(db: DbConnection | DB) {
    return await executeHistoryAction(db, "undo");
}

/**
 * Performs redo action on the database.
 *
 * Redo history is collected based on performed undo actions.
 * The redo stack is cleared after a new action is entered into the undo stack.
 * Does nothing if there is nothing on the redo stack.
 *
 * @param db the database connection
 * @returns the response from the redo action
 */
export async function performRedo(db: DbConnection | DB) {
    return await executeHistoryAction(db, "redo");
}

/**
 * Increment the group number for either the undo or redo history table.
 *
 * This is done by getting the max group number from the respective history table and incrementing it by 1.
 *
 * @param db database connection
 * @param type "undo" or "redo"
 * @returns The new group number for the respective history table
 */
async function incrementGroup(
    db: DbConnection | DbTransaction,
    type: HistoryType,
) {
    const historyTable =
        type === "undo" ? schema.history_undo : schema.history_redo;

    // Get the max group number from the respective history table
    const maxGroupResult = await db
        .select({ current_group: max(historyTable.history_group) })
        .from(historyTable)
        .get();
    const maxGroup = maxGroupResult?.current_group || 0;

    const groupString = type === "undo" ? "cur_undo_group" : "cur_redo_group";
    const newGroup = maxGroup + 1;
    await db
        .update(schema.history_stats)
        .set({ [groupString]: newGroup })
        .run();

    const groupLimitResult = await db
        .select({ group_limit: schema.history_stats.group_limit })
        .from(schema.history_stats)
        .get();
    const groupLimit = groupLimitResult?.group_limit || -1;

    // If the group limit is positive and is reached, delete the oldest group
    if (groupLimit > 0) {
        const distinctGroupIds = await db
            .selectDistinct({ history_group: historyTable.history_group })
            .from(historyTable)
            .orderBy(asc(historyTable.history_group))
            .all();

        if (distinctGroupIds.length > groupLimit) {
            // Delete all of the groups that are older than the group limit
            const groupIdLt =
                distinctGroupIds[distinctGroupIds.length - groupLimit]
                    .history_group;
            await db
                .delete(historyTable)
                .where(lt(historyTable.history_group, groupIdLt))
                .run();
        }
    }

    return newGroup;
}

/**
 * Refresh the current both the undo and redo group number in the history stats table
 * to max(group) + 1 of the respective history table.
 *
 * @param db database connection
 * @param type "undo" or "redo"
 */
async function refreshCurrentGroups(db: DbConnection | DbTransaction) {
    const refreshCurrentGroup = async (type: HistoryType) => {
        const tableName =
            type === "undo" ? schema.history_undo : schema.history_redo;
        const groupColumn =
            type === "undo" ? "cur_undo_group" : "cur_redo_group";
        const currentGroupResponse = await db
            .select({ max_group: max(tableName.history_group) })
            .from(tableName)
            .get();

        const currentGroup = currentGroupResponse?.max_group ?? 0;

        // TODO, why was this here?
        // if (currentGroup === 0) {
        //     // Double check that there is nothing in the history table
        //     const countResponse = await db
        //         .select({ count: count(tableName.history_group) })
        //         .from(tableName)
        //         .get();
        //     const countAmount = countResponse?.count ?? 0;
        //     if (countAmount > 0) {
        //         throw new Error(
        //             `There are ${countAmount} rows in the ${type} history table`,
        //         );
        //     }
        // }

        await db.run(
            sql.raw(`
            UPDATE ${Constants.HistoryStatsTableName} SET "${groupColumn}"=${
                currentGroup + 1
            };
        `),
        );
    };

    await refreshCurrentGroup("undo");
    await refreshCurrentGroup("redo");
}

/**
 * Switch the triggers to either undo or redo mode.
 * This is so when performing an undo action, the redo history is updated and vice versa.
 *
 * It runs inside the undo or redo's own transaction (`db` is the transaction), so the switch,
 * the replay and the switch back commit together: one commit (one sync to disk) instead of one
 * per trigger statement, and a failure part way rolls the switch back with everything else.
 *
 * @param db The transaction
 * @param mode The mode to switch to, either "undo" or "redo"
 * @param deleteRedoRows true if the redo rows should be deleted when inserting new undo rows.
 */
const switchTriggerModeInTransaction = async (
    db: DbTransaction,
    mode: HistoryType,
    deleteRedoRows: boolean,
    tableNames?: Set<string>,
) => {
    console.debug(`------ Switching triggers to ${mode} mode ------`);
    // assert that the table names, if provided, are all valid tables in the database
    if (tableNames) {
        for (const tableName of tableNames) {
            const table = await db.get(
                sql.raw(
                    `SELECT * FROM sqlite_master WHERE name='${tableName}'`,
                ),
            );
            if (!table) {
                throw new Error(`Table ${tableName} does not exist`);
            }
        }
    }
    let sqlQuery = `SELECT "name", "tbl_name" FROM sqlite_master WHERE type='trigger' AND ("name" LIKE '%$_ut' ESCAPE '$' OR "name" LIKE  '%$_it' ESCAPE '$' OR "name" LIKE  '%$_dt' ESCAPE '$')`;
    if (tableNames) {
        sqlQuery += ` AND tbl_name IN (${Array.from(tableNames)
            .map((t) => `'${t}'`)
            .join(",")})`;
    }
    sqlQuery += ";";

    // TODO TEST THIS
    const existingTriggersResponse = await db.all(sql.raw(sqlQuery));
    type ExistingTriggers = {
        name: string;
        tbl_name: string;
    }[];
    let existingTriggers: ExistingTriggers = [];
    if (existingTriggersResponse.length > 0) {
        if (Array.isArray(existingTriggersResponse[0])) {
            existingTriggers = (
                existingTriggersResponse as unknown as string[][]
            ).map((t) => {
                return {
                    name: t[0],
                    tbl_name: t[1],
                };
            });
        } else {
            existingTriggers = existingTriggersResponse as ExistingTriggers;
        }
    }

    // as {
    //     name: string;
    //     tbl_name: string;
    // }[];
    console.debug("Existing triggers", existingTriggers);
    const tables = tableNames
        ? new Set(tableNames)
        : new Set(existingTriggers.map((t) => t.tbl_name));
    for (const trigger of existingTriggers) {
        await db.run(sql.raw(`DROP TRIGGER IF EXISTS ${trigger.name};`));
    }
    for (const table of tables) {
        await createTriggers(db, table, mode, deleteRedoRows);
    }
    console.debug(`------ Done switching triggers to ${mode} mode ------`);
};

/** An error's message followed by the messages of its causes (SQLite's reason is often a cause). */
const messageWithCauses = (err: unknown): string => {
    const messages: string[] = [];
    for (let e: unknown = err; e instanceof Error; e = e.cause)
        if (e.message) messages.push(e.message);
    if (messages.length === 0 && err != null) messages.push(String(err));
    return messages.join("\nCaused by: ");
};

/**
 * Performs an undo or redo action on the database.
 *
 * Undo/redo history is collected based on triggers that are created for each table in the database if desired.
 *
 * @param db the database connection
 * @param type either "undo" or "redo"
 */
function executeHistoryAction(
    db: DbConnection,
    type: HistoryType,
): Promise<HistoryResponse> {
    // Queue with wrapped edits, so batches reach listeners in commit order and no edit runs
    // while the history triggers are switched to the other mode
    return withTransactionWithHistoryLock(() =>
        executeHistoryActionUnlocked(db, type),
    );
}

// eslint-disable-next-line max-lines-per-function
async function executeHistoryActionUnlocked(
    db: DbConnection,
    type: HistoryType,
): Promise<HistoryResponse> {
    // Progress goes to the renderer's console only: rapid undo and redo queued eight
    // main-process log round trips a step on the IPC channel the show's SQL takes (#1119).
    // A failure still reaches the main process.
    console.debug(`============ PERFORMING ${type.toUpperCase()} ============`);
    let response: HistoryResponse = {
        success: false,
        tableNames: new Set(),
        sqlStatements: [],
        error: { message: "No error to show", stack: "No stack to show" },
    };
    try {
        const tableName =
            type === "undo"
                ? Constants.UndoHistoryTableName
                : Constants.RedoHistoryTableName;
        const table =
            type === "undo" ? schema.history_undo : schema.history_redo;
        const currentGroupResult = await db
            .select({ max_group: max(table.history_group) })
            .from(table)
            .get();
        const currentGroup = currentGroupResult?.max_group ?? 0;

        // Get all of the SQL statements in the current undo group
        // const getSqlStatements = async (group: number) =>
        //     (
        //         (await db.all(
        //             sql.raw(`
        //             SELECT sql FROM
        //             ${
        //                 type === "undo"
        //                     ? Constants.UndoHistoryTableName
        //                     : Constants.RedoHistoryTableName
        //             }
        //             WHERE "history_group"=${group} ORDER BY sequence DESC;
        //         `),
        //         )) as HistoryTableRow[]
        //     ).map((row) => row.sql);
        const sqlStatements = (
            await db
                .select({ sql: table.sql })
                .from(table)
                .where(eq(table.history_group, currentGroup))
                .orderBy(desc(table.sequence))
                .all()
        ).map((row) => row.sql);

        // sqlStatements = await getSqlStatements(currentGroup);
        if (sqlStatements.length === 0) {
            console.debug("No actions to " + type);
            await refreshCurrentGroups(db);
            return {
                success: true,
                tableNames: new Set(),
                sqlStatements: [],
            };
        }

        const tableNames = new Set<string>();
        for (const sql of sqlStatements) {
            const tableName = historyStatementTable(sql);
            if (tableName) {
                tableNames.add(tableName);
            }
        }

        const pageIdsBefore = tableNames.has(getTableName(schema.pages))
            ? await readPageIds(db)
            : undefined;

        let error: Error | undefined;
        let committedBatch: ChangeBatch | undefined;
        // Where the group went (its number on the other stack) and the groups left, for historySteps
        let movedTo = 0;
        // A redo whose rows join a group already on the undo stack (a write made outside the
        // wrapper since the undo) merges with it: the merged step is no one's alone
        let mergedOnRedo = false;
        let bounds: HistoryBounds | undefined;
        try {
            // Temporarily disable foreign key checks (a no-op inside a transaction, so first)
            await db.run(sql.raw("PRAGMA foreign_keys = OFF;"));

            // Every write of the action is in one transaction, so a rejected undo or redo rolls
            // back and leaves the data, both stacks and the triggers unchanged (spec §6.1): the
            // switch of the triggers to the other stack, the new redo group and its pruning, the
            // replay, the removal of the replayed group, the group refresh and the switch back
            const drained = await editTransaction(db, async (tx) => {
                // Switch the triggers so that the replay's inverses go to the other stack. In
                // undo mode, don't clear the redo table while redoing.
                if (type === "undo")
                    await switchTriggerModeInTransaction(
                        tx,
                        "redo",
                        false,
                        tableNames,
                    );
                else
                    await switchTriggerModeInTransaction(
                        tx,
                        "undo",
                        false,
                        tableNames,
                    );

                // The redo triggers log the undo's inverses under this new group. A redo's
                // inverses go to the undo stack's current group, which the triggers read
                movedTo =
                    type === "undo"
                        ? await incrementGroup(tx, "redo")
                        : await getCurrentHistoryGroup(tx, "undo");
                if (type === "redo")
                    mergedOnRedo = await groupExists(tx, "undo", movedTo);

                // Execute all of the SQL statements in the current history group
                for (const sqlStatement of sqlStatements)
                    await tx.run(sqlStatement);

                // Delete all of the SQL statements in the current history group
                await tx.run(
                    sql.raw(
                        `DELETE FROM ${tableName} WHERE "history_group"=${currentGroup};`,
                    ),
                );
                // Refresh the current group number in the history stats table
                await refreshCurrentGroups(tx);

                // Undo and redo are edits (spec §6.1, C-6): the same commit-time check and
                // change-log drain as `transactionWithHistory`
                const batch =
                    await checkAndDrainTimelineChangesInTransaction(tx);
                bounds = await readHistoryBounds(tx);

                // Switch the triggers back to undo mode, deleting the redo rows when new undo
                // rows come in
                await switchTriggerModeInTransaction(
                    tx,
                    "undo",
                    true,
                    tableNames,
                );
                return batch;
            });
            committedBatch = drained;
        } catch (err: any) {
            error = err;
        } finally {
            // Re-enable foreign key checks
            await db.run(sql.raw("PRAGMA foreign_keys = ON;"));
        }

        if (error) {
            throw error;
        }

        const step = stepInGroup(type, currentGroup);
        // The action has committed: its step moves with its group, then deliver its batch
        recordStepMoved(type, currentGroup, movedTo, bounds!);
        if (mergedOnRedo) recordGroupsGone("undo", { group: movedTo });
        notifyTimelineBatch(committedBatch);
        if (touchesTimelineDisplayTables(tableNames))
            bumpTimelineDisplayVersion();
        notifyHistoryChange({ tables: tableNames });

        response = {
            success: true,
            tableNames,
            sqlStatements,
            timelineBatch: committedBatch,
            pageIdsBefore,
            selection: step?.selection,
        };
    } catch (err: any) {
        console.error(err);
        mainProcessLog("error", err);
        response = {
            success: false,
            tableNames: new Set(),
            sqlStatements: [],
            error: {
                message: messageWithCauses(err) || "failed to get error",
                stack: err?.stack || "Failed to get stack",
            },
        };
    } finally {
        console.debug(
            `============ FINISHED ${type.toUpperCase()} =============`,
        );
    }

    return response;
}

/**
 * Clears `timeline_change_log` and tells the listeners to cold-build (ADR 0012 §5). Call it when a
 * file is opened, and after any write that bypasses the wrapper (migrations, repair, conversion),
 * so rows those writes logged are never delivered as part of a later edit's batch.
 *
 * An empty log means no such write happened, so there is nothing to clear, and what the listeners
 * have already built, or are building, is current.
 *
 * @param db database connection
 */
export async function resetTimelineChangeLog(db: DbConnection | DB) {
    await withTransactionWithHistoryLock(async () => {
        const logged = await db
            .select()
            .from(schema.timeline_change_log)
            .limit(1);
        if (logged.length === 0 && timelineBatchesDelivered()) return;
        // With a WHERE clause: SQLite clears a table for a bare DELETE by rewriting its pages
        // even when it is empty, which counts as a write. Every open calls this, and a write
        // would make an unchanged show look edited, so a working copy would publish it again
        // (ADR 0018).
        await db
            .delete(schema.timeline_change_log)
            .where(isNotNull(schema.timeline_change_log.seq))
            .run();
        emitTimelineChange({ kind: "reset" });
    });
}

/**
 * Identifies the newest entry on the undo stack (the one Undo would revert),
 * or null when there is nothing to undo. Two equal tokens mean nothing has
 * changed the history since: that entry is still the one Undo reverts. Use it
 * to offer "undo that one thing" (e.g. a toast's Undo) only while it is
 * still the latest.
 *
 * The token is this window's count of new entries (bumped by every
 * transaction with history, not by undo or redo) plus the entry's group and
 * statements:
 * - undo then redo of that entry brings back the same group and statements
 *   with no new entry, so the token matches again: it is the latest again;
 * - undo then a new edit can reuse the group, sequences and even the
 *   statements (same row ids), but it is a new entry, so the count differs;
 * - writes recorded outside transactionWithHistory change the statements.
 * It is conservative: undoing a later edit, which puts this entry back on
 * top, still counts as a change (that later edit was a new entry).
 */
export async function getLatestUndoEntryToken(
    db: DbConnection,
): Promise<string | null> {
    const entry = await latestUndoEntry(db);
    return entry === null ? null : `${historyEpoch}\n${entry}`;
}

/**
 * Runs `func` in a transaction that joins the latest undo entry instead of making a new one,
 * while that entry is still the one `token` names (getLatestUndoEntryToken). Returns
 * `{ amended: false }`, having run nothing, when it isn't.
 *
 * It runs under the same lock as transactionWithHistory and undo/redo, so no wrapped edit, undo
 * or redo can start or land inside it: every history row added after it starts is `func`'s. Those
 * rows, which must all write the tables named in `tables`, are deleted in the same transaction:
 * the latest entry's own statements already put those rows back to how they were before it, so
 * Undo still returns to there. If `func` wrote any other table with history, it throws and the
 * whole transaction rolls back, since that write would have no undo. Keep `func` short (no hashing
 * or building large values in it): it holds the lock.
 *
 * Not for the timeline tables: their writes go through transactionWithHistory's change log and
 * upkeep (timelineChanges, timelineHeldUpkeep), which an amend skips.
 */
export async function amendLatestUndoEntry<T>(
    db: DbConnection,
    token: string,
    tables: readonly string[],
    func: (tx: DbTransaction) => Promise<T>,
    /** Runs in the same transaction once those rows are gone, for clean-up that reads history */
    after?: (tx: DbTransaction, result: T) => Promise<void>,
): Promise<{ amended: true; result: T } | { amended: false }> {
    return await withTransactionWithHistoryLock(() =>
        amendLatestUndoEntryUnlocked(db, token, tables, func, after),
    );
}

async function amendLatestUndoEntryUnlocked<T>(
    db: DbConnection,
    token: string,
    tables: readonly string[],
    func: (tx: DbTransaction) => Promise<T>,
    after?: (tx: DbTransaction, result: T) => Promise<void>,
): Promise<{ amended: true; result: T } | { amended: false }> {
    const outcome = await editTransaction(db, async (tx) => {
        if ((await getLatestUndoEntryTokenInTransaction(tx)) !== token)
            return null;
        const { history_undo } = schema;
        const before =
            (
                await tx
                    .select({ last: max(history_undo.sequence) })
                    .from(history_undo)
                    .get()
            )?.last ?? 0;
        const result = await func(tx);
        const added = await tx
            .select({
                sequence: history_undo.sequence,
                sql: history_undo.sql,
            })
            .from(history_undo)
            .where(gt(history_undo.sequence, before))
            .all();
        const amended = new Set(tables);
        const ours = added.filter((row) =>
            amended.has(historyStatementTable(row.sql) ?? ""),
        );
        if (ours.length > 0)
            await tx
                .delete(history_undo)
                .where(
                    inArray(
                        history_undo.sequence,
                        ours.map((row) => row.sequence),
                    ),
                )
                .run();
        const left = await tx
            .select({ n: count() })
            .from(history_undo)
            .where(gt(history_undo.sequence, before))
            .get();
        if ((left?.n ?? 0) > 0)
            throw new Error(
                `amendLatestUndoEntry: the amend wrote ${left!.n} history row(s) outside ${[...tables].join(", ")}`,
            );
        await after?.(tx, result);
        // Its writes may have cleared the redo stack
        return { result, bounds: await readHistoryBounds(tx) };
    });
    if (outcome === null) return { amended: false as const };
    recordBounds(outcome.bounds);
    notifyHistoryChange();
    return { amended: true as const, result: outcome.result };
}

/**
 * getLatestUndoEntryToken read inside `tx`, so a write can check that the entry it means to
 * extend is still the latest in the same transaction that extends it.
 */
export async function getLatestUndoEntryTokenInTransaction(
    tx: DbTransaction,
): Promise<string | null> {
    const entry = await latestUndoEntry(tx);
    return entry === null ? null : `${historyEpoch}\n${entry}`;
}

/** The newest undo entry's group and statements, or null if there is none. */
async function latestUndoEntry(
    db: DbConnection | DbTransaction,
): Promise<string | null> {
    const top = await db
        .select({ group: max(schema.history_undo.history_group) })
        .from(schema.history_undo)
        .get();
    const group = top?.group;
    if (group == null) return null;
    const rows = await db
        .select({
            sequence: schema.history_undo.sequence,
            sql: schema.history_undo.sql,
        })
        .from(schema.history_undo)
        .where(eq(schema.history_undo.history_group, group))
        .orderBy(asc(schema.history_undo.sequence));
    return `${group}\n${rows.map((r) => `${r.sequence}:${r.sql}`).join("\n")}`;
}

/**
 * @param db database connection
 * @returns The current undo group number in the history stats table
 */
export async function getCurrentUndoGroup(db: DbConnection | DB) {
    const result = await db.query.history_stats.findFirst({
        columns: {
            cur_undo_group: true,
        },
    });
    return result?.cur_undo_group ?? 0;
}

/**
 * @param db database connection
 * @returns The current redo group number in the history stats table
 */
export async function getCurrentRedoGroup(db: DbConnection | DB) {
    const result = await db.query.history_stats.findFirst({
        columns: {
            cur_redo_group: true,
        },
    });
    return result?.cur_redo_group ?? 0;
}

export async function getUndoStackLength(db: DbConnection): Promise<number> {
    const result = await db
        .select({ count: count() })
        .from(schema.history_undo)
        .get();
    return result?.count ?? 0;
}

export async function getRedoStackLength(db: DbConnection): Promise<number> {
    const result = await db
        .select({ count: count() })
        .from(schema.history_redo)
        .get();
    return result?.count ?? 0;
}

/**
 * Flatten all of the undo groups above the given group number.
 *
 * This is used when subsequent undo groups are created, but they should be part of the same group.
 *
 * @param db database connection
 * @param group the group number to flatten above
 */
export async function flattenUndoGroupsAbove(
    db: DbConnection | DB,
    group: number,
) {
    mainProcessLog(
        "info",
        `-------- Flattening undo groups above ${group} --------`,
    );
    await withTimelineWriteLock(async () => {
        const merges =
            (await db.get(
                sql`SELECT 1 FROM ${schema.history_undo} WHERE ${schema.history_undo.history_group} > ${group} LIMIT 1`,
            )) != null;
        await db
            .update(schema.history_undo)
            .set({ history_group: group })
            .where(gt(schema.history_undo.history_group, group));
        // Folded into `group`: the merged step is no one's alone
        if (merges) {
            recordGroupsGone("undo", { above: group });
            recordGroupsGone("undo", { group });
        }
    });
    mainProcessLog(
        "info",
        `-------- Done flattening undo groups above ${group} --------`,
    );
}

/**
 * Calculate the size of the undo and redo history tables in bytes.
 *
 * @param db database connection
 * @returns the size of the undo and redo history tables in bytes
 */
/**
 * Calculate the approximate size of the undo and redo history tables in bytes.
 * This method estimates size based on row count and average row size.
 *
 * @param db database connection
 * @returns the estimated size of the undo and redo history tables in bytes
 */
export async function calculateHistorySize(db: DbConnection | DB) {
    // Get average SQL statement length
    const getSqlLength = async (tableName: string): Promise<number> => {
        const rows = (await db.all(
            sql.raw(`SELECT sql FROM ${tableName}`),
        )) as string[][];

        if (rows.length === 0) return 0;

        const totalLength = rows.reduce(
            (sum, row) => sum + (row[0]?.length ?? 0),
            0,
        );
        return totalLength;
    };

    const undoAvgLength = await getSqlLength(Constants.UndoHistoryTableName);
    const redoAvgLength = await getSqlLength(Constants.RedoHistoryTableName);

    // Estimate size: row count * (avg SQL length + overhead for other columns)
    // Assuming 2 bytes per character for SQL
    const undoSize = undoAvgLength * 2;
    const redoSize = redoAvgLength * 2;

    return undoSize + redoSize;
}

export type PerformHistoryActionResponse = {
    pageIdToGoTo: number | undefined;
    marcherIdsToSelect: Set<number> | undefined;
    queriesToInvalidate: string[][] | undefined;
    /** The tables the action changed; empty when it didn't apply or there was nothing to do */
    tableNames: ReadonlySet<string>;
    /**
     * True when the stack was empty, so nothing changed. Read in the action's own lock turn, so
     * an edit or action queued before it counts.
     */
    nothingToDo?: boolean;
    /** Set when the action didn't apply; both stacks are left as they were. */
    failure?: { kind: "error"; message: string };
};

/**
 * Performs an undo or redo and works out what to show afterwards: the page to jump to and the
 * marchers to select.
 *
 * They come from the action's timeline change batch (`timelineHistoryFocus`, P7.13).
 *
 * Text still being typed is saved first (`savePendingTyping`), so it is what an undo takes back.
 *
 * @param type The type of history action to perform, either "undo" or "redo"
 * @param db The database connection to use, or undefined to create a new connection
 * @param options.currentPageId the selected page; the focus stays on it when the action changed it
 * @returns Response from the history action
 */
export async function performHistoryAction(
    type: "undo" | "redo",
    db: DB | DbConnection,
    options: { currentPageId?: number } = {},
): Promise<PerformHistoryActionResponse> {
    // Typing is an edit too, and the newest: saved after the step it would clear the redo stack.
    // Its save has asked for the lock by now, so this turn comes right behind it, before any edit
    // made meanwhile
    const typing = savePendingTyping();
    // The focus is read in the action's own lock turn, after it commits and delivers its batch, so
    // a queued undo, redo or edit can't run in between (two quick undo actions would otherwise both read
    // the state after the second)
    return withTransactionWithHistoryLock(async () => {
        await typingSettled(typing);
        return performHistoryActionUnlocked(type, db, options);
    });
}

const readPageIds = async (db: DB | DbConnection): Promise<Set<number>> => {
    const rows = await (db as DbTransaction)
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .all();
    return new Set(rows.map((p) => p.id));
};

/**
 * Who an undo or redo selects: the marchers selected when the edit was made, so those it left where
 * they stood (a curve's ends, Distribute's outer two) stay selected with the rest. Only when they
 * include everyone the action changed, on any page; otherwise the marchers it changed on the page it
 * goes to. Nobody when it changed no marcher there.
 */
function selectionToRestore(
    focus: TimelineHistoryFocus | undefined,
    atEdit: readonly number[] | undefined,
): Set<number> | undefined {
    const changed = focus?.marcherIdsToSelect;
    if (!focus || !changed || !atEdit) return changed;
    const selected = new Set(atEdit);
    for (const marcherIds of focus.marcherIdsByPageId.values())
        for (const id of marcherIds) if (!selected.has(id)) return changed;
    return selected;
}

async function performHistoryActionUnlocked(
    type: "undo" | "redo",
    db: DB | DbConnection,
    options: { currentPageId?: number },
): Promise<PerformHistoryActionResponse> {
    const response = await executeHistoryActionUnlocked(db, type);
    const { pageIdsBefore } = response;
    const timelineFocus = response.success
        ? await timelineHistoryFocus(
              db,
              response.timelineBatch ?? { changes: [] },
              {
                  currentPageId: options.currentPageId,
                  beatsChanged: response.tableNames.has(
                      getTableName(schema.beats),
                  ),
                  restoredPageIds: pageIdsBefore
                      ? new Set(
                            [...(await readPageIds(db))].filter(
                                (id) => !pageIdsBefore.has(id),
                            ),
                        )
                      : undefined,
              },
          )
        : undefined;

    if (!response.success)
        return {
            pageIdToGoTo: undefined,
            marcherIdsToSelect: undefined,
            queriesToInvalidate: undefined,
            tableNames: new Set(),
            failure: {
                kind: "error",
                message: response.error?.message ?? "unknown error",
            },
        };

    const queriesToInvalidate: string[][] = tableNamesToQueryKeys(
        response.tableNames,
    );

    return {
        pageIdToGoTo: timelineFocus?.pageIdToGoTo,
        marcherIdsToSelect: selectionToRestore(
            timelineFocus,
            response.selection,
        ),
        queriesToInvalidate,
        tableNames: response.tableNames,
        nothingToDo: response.sqlStatements.length === 0,
    };
}

/** Why an agent's undo was refused (ADR 0022 §5), checked in this order. */
export type AgentUndoRefusalCode =
    | "unknown_step"
    | "already_undone"
    | "not_newest_step";

export type AgentUndoResult =
    | { readonly ok: true; readonly response: PerformHistoryActionResponse }
    | { readonly ok: false; readonly code: AgentUndoRefusalCode };

/**
 * Undoes an agent's own step, named by the id `runAgentStep` returned, only while it is the
 * newest step still applied (the top of the undo stack). Otherwise it is refused, first match
 * wins: `unknown_step` when the id was never issued or no longer exists (retired by a new edit
 * after an undo, pruned at the group limit, or from a show since closed); `already_undone` when
 * the person has undone it; `not_newest_step` when a later step sits above it. If the person
 * redoes the step, it is the newest again and may be undone.
 *
 * The check and the undo run in one turn of the history lock, so no edit lands between them. A
 * failed undo comes back as `ok: true` with the response's `failure`, as the person's would.
 *
 * @param options.currentPageId the selected page, for the response's focus (as performHistoryAction)
 */
export async function undoAgentStep(
    db: DbConnection,
    stepId: string,
    options: { currentPageId?: number } = {},
): Promise<AgentUndoResult> {
    // An unknown step never becomes known, so there is nothing to save the typing for
    if (locateStep(stepId).where === "unknown")
        return { ok: false, code: "unknown_step" };
    // What the person is typing came after the agent's step (as in performHistoryAction)
    const typing = savePendingTyping();
    return withTransactionWithHistoryLock(async () => {
        await typingSettled(typing);
        const location = locateStep(stepId);
        if (location.where === "unknown")
            return { ok: false, code: "unknown_step" } as const;
        // Its group can have gone without the record hearing of it (a write outside the wrapper)
        if (!(await groupExists(db, location.where, location.group))) {
            forgetStep(stepId);
            return { ok: false, code: "unknown_step" } as const;
        }
        if (location.where === "redo")
            return { ok: false, code: "already_undone" } as const;
        const top = (
            await db
                .select({ group: max(schema.history_undo.history_group) })
                .from(schema.history_undo)
                .get()
        )?.group;
        if (top !== location.group)
            return { ok: false, code: "not_newest_step" } as const;
        return {
            ok: true,
            response: await performHistoryActionUnlocked("undo", db, options),
        } as const;
    });
}
