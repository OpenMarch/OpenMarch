import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
    mutationOptions,
    notifyManager,
    QueryClient,
    type UseMutateFunction,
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
    type PageFlagGrid,
    type PageFlagInsertion,
} from "@/db-functions/pageFlags";
import {
    deletePageYankWithMoves,
    deletePagesWithMoves,
    type PageDeleteWithMovesResult,
} from "@/db-functions/pageDelete";
import { pageDeleteWithMovesMessage } from "./pageDeleteMessage";
import { FIRST_PAGE_ID } from "@/db-functions/page";
import { defaultWorkspaceSettings } from "@/settings/workspaceSettings";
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

/**
 * Deleting page flags: each page's row only, so motion is unchanged. In timeline mode this is
 * **Delete page**. A deleted page's tag appearances move to the next page.
 */
export const deletePageFlagsMutationOptions = (qc: QueryClient) =>
    mutationOptions({
        mutationFn: (pageIds: ReadonlySet<number>) =>
            deletePageFlags({ db, pageIds }),
        onSuccess: () => {
            void invalidatePageQueries(qc);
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
        mutationFn: (pageIds: ReadonlySet<number>) =>
            deletePagesWithMoves({ db, pageIds }),
        onSuccess: (result) => {
            void invalidatePageQueries(qc);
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
 * `mutate`, ignoring a second press for a flag still being saved: before the pages show it, it would
 * be refused, as the flag is there by then.
 * The save settles before React draws the pages it left, so the press is let go in an effect of a
 * render after theirs. An error, or an undo that leaves the pages as they were, settles too, so it's
 * never kept. A settled press lets go of itself only: the next flag's may be saving by then.
 */
function useAddOncePerFlag(
    mutate: UseMutateFunction<
        AddedPageFlag,
        Error,
        { beat: number; subset?: boolean }
    >,
) {
    const saving = useRef<{ readonly beat: number } | null>(null);
    const [settled, setSettled] = useState<{ readonly beat: number } | null>(
        null,
    );
    useEffect(() => {
        if (saving.current === settled) saving.current = null;
    }, [settled]);
    return useCallback(
        (beat: number, subset?: boolean) => {
            if (saving.current?.beat === beat) return;
            const press = { beat };
            saving.current = press;
            mutate(
                { beat, subset },
                {
                    // Behind the pages' own notification (`invalidatePageQueries`)
                    onSettled: () =>
                        notifyManager.schedule(() => setSettled(press)),
                },
            );
        },
        [mutate],
    );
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
    const addAt = useAddOncePerFlag(mutate);
    const add = useCallback(() => {
        if (insertion) addAt(insertion.beat);
    }, [insertion, addAt]);
    const addSubset = useCallback(() => {
        if (insertion) addAt(insertion.beat, true);
    }, [insertion, addAt]);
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

/**
 * The counts of the page the **+** after the last page adds: the last page's, or `defaultCounts`
 * (the file's "Default new page counts") while the show has only home.
 */
export function countsAfterLastPage(
    grid: PageFlagGrid,
    defaultCounts: number,
): number {
    const last = grid.pages[grid.pages.length - 1];
    return !last || last.id === FIRST_PAGE_ID
        ? defaultCounts
        : last.end - last.start;
}

/**
 * The **+** after the last page (UI-9): `useAddPageFlag` at the last flag plus
 * `countsAfterLastPage`, wherever the playhead is. `add` does nothing while `blocked`.
 */
export function useAddPageAfterLast({
    pages,
    beatCount,
    blocked,
    onAdded,
}: Pick<
    Parameters<typeof useAddPageFlag>[0],
    "pages" | "beatCount" | "onAdded"
> & { blocked: boolean }): {
    counts: number;
    canAdd: boolean;
    add: () => void;
} {
    const defaultCounts =
        useQuery(workspaceSettingsQueryOptions()).data?.defaultNewPageCounts ??
        defaultWorkspaceSettings.defaultNewPageCounts;
    const grid = useMemo(
        () => pageFlagGrid(pages, beatCount),
        [pages, beatCount],
    );
    const counts = countsAfterLastPage(grid, defaultCounts);
    const { insertion, add } = useAddPageFlag({
        pages,
        beatCount,
        playheadBeat: (grid.pages[grid.pages.length - 1]?.end ?? 0) + counts,
        isPlaying: blocked,
        onAdded,
    });
    return { counts, canAdd: insertion !== null, add };
}
