import type { ChangeBatch } from "@openmarch/core";
import {
    subscribeTimelineChanges,
    timelineBatchesDelivered,
    type TimelineChangeEvent,
} from "@/db-functions/timelineChanges";

type LoggedTable = ChangeBatch["changes"][number]["table"];

/**
 * Whether rows read before `event` from `tables` may no longer be the tables' rows. The change
 * log's triggers name every row a commit changed, so a batch that names none of `tables` leaves
 * what was read from them as it is. After a reset, or a batch that never came
 * (`timelineBatchesDelivered`), nothing can be told, so the answer is yes.
 */
export const mayChangeRowsOf = (
    event: TimelineChangeEvent,
    tables: ReadonlySet<LoggedTable>,
): boolean =>
    event.kind === "reset" ||
    !timelineBatchesDelivered() ||
    event.batch.changes.some((change) => tables.has(change.table));

/**
 * A count that moves whenever rows of `tables` may have changed (`mayChangeRowsOf`): while it
 * hasn't moved since a read under the write lock, that read's rows are the tables' rows.
 *
 * Only for tables the change log covers, and only for what the log covers of them. Batches are
 * delivered synchronously inside the write lock, before any view can act on the version they
 * move, so a read under the lock and the count always agree.
 */
export function timelineRowsEpoch(tables: readonly LoggedTable[]): {
    readonly now: () => number;
    readonly subscribe: (listener: () => void) => () => void;
} {
    const watched: ReadonlySet<LoggedTable> = new Set(tables);
    const listeners = new Set<() => void>();
    let epoch = 0;
    subscribeTimelineChanges((event) => {
        if (!mayChangeRowsOf(event, watched)) return;
        epoch++;
        for (const listener of Array.from(listeners)) listener();
    });
    return {
        now: () => epoch,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}
