import { useCallback, useMemo, useRef } from "react";
import { toast } from "sonner";
import {
    mutationOptions,
    QueryClient,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import tolgee from "@/global/singletons/Tolgee";
import {
    addPageFlag,
    deletePageFlags,
    movePageFlag,
    stepPageFlag,
    type MovedPageFlag,
    pageFlagGrid,
    newPageNames,
    planPageFlagInsertion,
    type AddedPageFlag,
    type PageFlagInsertion,
} from "@/db-functions/pageFlags";
import {
    deletePageYankWithMoves,
    deletePagesWithMoves,
    type PageDeleteWithMovesResult,
} from "@/db-functions/pageDelete";
import { pageDeleteWithMovesMessage } from "./pageDeleteMessage";
import { subscribeHistoryChanges } from "@/db-functions/history";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { invalidatePageQueries } from "./usePages";
import { workspaceSettingsQueryOptions } from "./useWorkspaceSettings";
import { invalidateTagQueries } from "./tags/queries";
import { isBasicMode } from "@/stores/EditorModeStore";
import { showDroppedAtFlagToast } from "@/shapes/placed/leftOutToast";

/**
 * Page flag writes in timeline mode (ui.md UI-9 **+** and Deleting a flag, P8.13). They change only
 * page rows and `last_page_counts`, so they invalidate the page queries and nothing on the
 * timeline side. A refusal (E-ARGS) shows its message as a toast.
 */

/**
 * **+** at a beat. Resolves to the new page and its range `[startBeat, endBeat)`, the page timeline
 * the UI selects next (`onAdded`). In Basic it also splits each marcher's move at the new flag
 * (`splitMoves`); those rows reach the resolver through the database's change events.
 */
export const addPageFlagMutationOptions = (
    qc: QueryClient,
    onAdded?: (added: AddedPageFlag) => void,
) =>
    mutationOptions({
        mutationFn: ({ beat, subset }: { beat: number; subset?: boolean }) =>
            addPageFlag({ db, beat, subset, splitMoves: isBasicMode() }),
        // Selects the new page in the frame that shows it
        onSuccess: (added) => {
            // Members of a shape the split's re-cut left in other moves (`droppedFromShapes`)
            if (added.splitMoves?.droppedFromShapes)
                showDroppedAtFlagToast(added.splitMoves.droppedFromShapes);
            return invalidatePageQueries(qc, onAdded && (() => onAdded(added)));
        },
        onError: (e) => toastTimelineError(e),
    });

/** Marks both page deletes, so `isPageDeleteRunning` finds them */
const PAGE_DELETE_KEY = ["deletePage"] as const;

/** Page reads still running after a delete, per client */
const pageDeleteReads = new WeakMap<QueryClient, number>();

const refreshAfterDelete = (qc: QueryClient) => {
    const count = (by: number) =>
        pageDeleteReads.set(qc, (pageDeleteReads.get(qc) ?? 0) + by);
    count(1);
    void invalidatePageQueries(qc).finally(() => count(-1));
};

/**
 * True from the moment a page delete is asked for until the pages have been read again: until
 * then the selected page can still be the deleted one. Read when asked, so two key presses with no
 * render between them see it.
 */
export const isPageDeleteRunning = (qc: QueryClient): boolean =>
    qc.isMutating({ mutationKey: PAGE_DELETE_KEY }) > 0 ||
    (pageDeleteReads.get(qc) ?? 0) > 0;

/**
 * Deleting page flags: each page's row only, so motion is unchanged. In timeline mode this is
 * **Delete page**. A deleted page's tag appearances move to the next page.
 */
export const deletePageFlagsMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationKey: PAGE_DELETE_KEY,
        mutationFn: (pageIds: ReadonlySet<number>) =>
            deletePageFlags({ db, pageIds }),
        onSuccess: () => {
            refreshAfterDelete(qc);
            invalidateTagQueries(qc);
        },
        onError: (e) => toastTimelineError(e),
    });

/** Runs the app's normal undo (Ctrl+Z): `usePerformHistoryAction`'s `"undo"`. */
export type UndoAction = () => void;

/**
 * The delete-with-moves toast. Its Undo runs the app's undo, so the toast closes on the next
 * history change (an edit, an undo, a redo), as Delete move's does: then Undo could only undo
 * something else.
 */
const toastDeleteWithMoves = (
    result: PageDeleteWithMovesResult,
    undo?: UndoAction,
) => {
    if (result.deleted.length === 0) return;
    let unsubscribe = () => {};
    const id = toast.success(pageDeleteWithMovesMessage(result), {
        duration: 10000,
        action: undo
            ? {
                  label: tolgee.t("actions.edit.undo", "Undo"),
                  onClick: undo,
              }
            : undefined,
        onDismiss: () => unsubscribe(),
        onAutoClose: () => unsubscribe(),
    });
    unsubscribe = subscribeHistoryChanges(() => {
        unsubscribe();
        toast.dismiss(id);
    });
};

/**
 * **Delete page and its moves** (timeline mode): the page goes with its page moves, through the
 * timeline ripple. The toast says what happened in set and count terms, with **Undo** (`undo`)
 * when given.
 */
export const deletePagesWithMovesMutationOptions = (
    qc: QueryClient,
    undo?: UndoAction,
) =>
    mutationOptions({
        mutationKey: PAGE_DELETE_KEY,
        mutationFn: (pageIds: ReadonlySet<number>) =>
            deletePagesWithMoves({ db, pageIds }),
        onSuccess: (result) => {
            refreshAfterDelete(qc);
            invalidateTagQueries(qc);
            toastDeleteWithMoves(result, undo);
        },
        onError: (e) => toastTimelineError(e),
    });

/** **Yank** in timeline mode, with the same toast as `deletePagesWithMovesMutationOptions`. */
export const deletePageYankWithMovesMutationOptions = (
    qc: QueryClient,
    undo?: UndoAction,
) =>
    mutationOptions({
        mutationFn: (pageId: number) => deletePageYankWithMoves({ db, pageId }),
        onSuccess: (result) => {
            void invalidatePageQueries(qc);
            invalidateTagQueries(qc);
            toastDeleteWithMoves(result, undo);
        },
        onError: (e) => toastTimelineError(e),
    });

/**
 * Moving page `pageId`'s flag to `beat` (docs/timeline/research/move-page-flag). Unlike **+** and
 * deleting a flag it ripples the timeline rows on the flag, which the resolver picks up from the
 * database's change events, so only the page queries are invalidated here. `onMoved` gets the
 * move, for the selection to follow it. An arrow key gives `by` instead of a beat (`stepPageFlag`).
 */
export const movePageFlagMutationOptions = (
    qc: QueryClient,
    onMoved?: (moved: MovedPageFlag) => void,
) =>
    mutationOptions({
        mutationFn: async (
            move:
                | { pageId: number; beat: number }
                | {
                      pageId: number;
                      by: -1 | 1;
                      /** Told where the step put the flag, before the pages show it */
                      landed?: (beat: number) => void;
                      /** The step before it, until the views show it (`stepPageFlag`) */
                      after?: Promise<unknown>;
                  },
        ): Promise<MovedPageFlag | null> =>
            "by" in move
                ? await stepPageFlag({
                      db,
                      pageId: move.pageId,
                      by: move.by,
                      after: move.after,
                  })
                : await movePageFlag({ db, ...move }),
        // Settles as the views are given the pages it left, so a dragged flag isn't drawn back
        // meanwhile, nor drawn there still once the pages show a later move
        onSuccess: async (moved, move) => {
            if (moved && moved.from !== moved.to) onMoved?.(moved);
            if ("by" in move) {
                // At its limit: the views show it there already
                if (!moved || moved.from === moved.to) return;
                move.landed?.(moved.to);
            }
            await new Promise<void>((shown, failed) => {
                invalidatePageQueries(qc, shown).catch(failed);
            });
        },
        onError: (e) => toastTimelineError(e),
    });

/**
 * Moves page flags for the timeline: a drop at once, arrow key steps one at a time, each once the
 * views show the one before it. A refusal is shown as a toast, so neither rejects.
 */
export function useMovePageFlag(onMoved?: (moved: MovedPageFlag) => void) {
    const { mutateAsync: movePageFlag } = useMutation(
        movePageFlagMutationOptions(useQueryClient(), onMoved),
    );
    const lastStep = useRef<Promise<void>>(Promise.resolve());
    const dropPageFlag = useCallback(
        async (pageId: number, beat: number) => {
            await movePageFlag({ pageId, beat }).catch(() => {});
        },
        [movePageFlag],
    );
    const stepPageFlag = useCallback(
        (pageId: number, by: -1 | 1, landed?: (beat: number) => void) => {
            const after = lastStep.current;
            lastStep.current = movePageFlag({
                pageId,
                by,
                landed,
                after,
            }).then(
                () => {},
                () => {},
            );
            return lastStep.current;
        },
        [movePageFlag],
    );
    return { dropPageFlag, stepPageFlag };
}

/**
 * **+** for the paused playhead (UI-9): what it would add at `playheadBeat`, or null where it isn't
 * shown (playing, on a flag, at home), and `add` to run it as one edit.
 * `pages` are the renderer's pages (`useTimingObjects`) and `beatCount` the show's beat count,
 * beat 0 included. `onAdded` gets the new page and its range, for selecting its page timeline.
 */
export function useAddPageFlag({
    pages,
    beatCount,
    playheadBeat,
    isPlaying,
    onAdded,
}: {
    pages: readonly (Parameters<typeof pageFlagGrid>[0][number] & {
        readonly isSubset: boolean;
    })[];
    beatCount: number;
    playheadBeat: number;
    isPlaying: boolean;
    onAdded?: (added: AddedPageFlag) => void;
}): {
    insertion: PageFlagInsertion | null;
    add: () => void;
    /** **Create subset at playhead**: the same page, as a subset */
    addSubset: () => void;
    /** What the new page would be named as a plain page and as a subset; null with no insertion */
    names: { page: string; subset: string } | null;
} {
    const queryClient = useQueryClient();
    const { mutate } = useMutation(
        addPageFlagMutationOptions(queryClient, onAdded),
    );
    const insertion = useMemo(
        () =>
            isPlaying
                ? null
                : planPageFlagInsertion(
                      pageFlagGrid(pages, beatCount),
                      playheadBeat,
                  ),
        [pages, beatCount, playheadBeat, isPlaying],
    );
    const add = useCallback(() => {
        if (insertion) mutate({ beat: insertion.beat });
    }, [insertion, mutate]);
    const addSubset = useCallback(() => {
        if (insertion) mutate({ beat: insertion.beat, subset: true });
    }, [insertion, mutate]);
    // The pages' names start at the file's first page number, so the new page's must too
    const { data: workspaceSettings } = useQuery(
        workspaceSettingsQueryOptions(),
    );
    const pageNumberOffset = workspaceSettings?.pageNumberOffset ?? 0;
    const names = useMemo(
        () =>
            insertion
                ? newPageNames(
                      [...pages].sort(
                          (a, b) =>
                              (a.beats[0]?.index ?? 0) -
                              (b.beats[0]?.index ?? 0),
                      ),
                      insertion,
                      pageNumberOffset,
                  )
                : null,
        [insertion, pages, pageNumberOffset],
    );
    return { insertion, add, addSubset, names };
}
