/**
 * Undo and Redo in Preview (fork #1519). Preview changes only the Cameras lane, so there Undo and
 * Redo take back camera cuts only: each works while the next step on its stack touches nothing but
 * the lane's tables, and is greyed out otherwise (a drill edit from before Preview stays put).
 */
import { db } from "@/global/database/db";
import {
    subscribeHistoryChanges,
    withTimelineWriteLock,
} from "@/db-functions/history";
import type { DbConnection } from "@/db-functions/types";
import { topStepIsCameraLaneOnly } from "@/db-functions/cameraCuts";

let next = { undo: false, redo: false };

/** Whether Preview's Undo (or Redo) has a camera cut step to take back, as last read. */
export const previewCanStep = (type: "undo" | "redo"): boolean => next[type];

/**
 * Keeps {@link previewCanStep} up to date while Preview is on: reads both stacks now and after
 * every edit, undo and redo, then calls `changed`. Returns the unsubscribe.
 */
export function watchPreviewUndo(changed: () => void): () => void {
    let live = true;
    const read = async () => {
        const conn = db as unknown as DbConnection;
        // Under the write lock, so it never sees a step an edit rolls back
        const [undo, redo] = await withTimelineWriteLock(() =>
            Promise.all([
                topStepIsCameraLaneOnly(conn, "undo"),
                topStepIsCameraLaneOnly(conn, "redo"),
            ]),
        ).catch(() => [false, false]);
        if (!live) return;
        next = { undo, redo };
        changed();
    };
    void read();
    const unsubscribe = subscribeHistoryChanges(() => void read());
    return () => {
        live = false;
        next = { undo: false, redo: false };
        unsubscribe();
    };
}
