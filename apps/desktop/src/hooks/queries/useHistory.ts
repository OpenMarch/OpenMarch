import {
    getRedoStackLength,
    getUndoStackLength,
    performHistoryAction,
    undoAgentStep,
    type AgentUndoResult,
} from "@/db-functions";
import { db } from "@/global/database/db";
import { useEffect } from "react";
import {
    type Query,
    QueryClient,
    queryOptions,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { safelyInvalidateQueries } from "./utils";
import { takeStoredCounts } from "@/db-functions/endlessCounts";
import {
    subscribeHistoryChanges,
    subscribeRollbacks,
} from "@/db-functions/history";
import { invalidatePageQueries } from "./usePages";
import { measureKeys } from "./useMeasures";
import { allMarcherRowsQueryOptions } from "./useMarchers";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { useTimingObjects } from "../useTimingObjects";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { useMarcherOrderStore } from "@/pathways/marcherOrderStore";
import { undoInOrderSweep } from "@/pathways/orderSweepRoom";
import { pickSubject } from "@/shapes/tool/pickByHand";
import type Marcher from "@/global/classes/Marcher";
import { getSelectedPage, selectedPageSync } from "@/stores/SelectedPageStore";
import { setSelectedMarchers as setStoreSelectedMarchers } from "@/stores/SelectedMarchersStore";
import {
    type HistoryIssue,
    historyWentToSince,
    issueHistoryAction,
    type PendingHistoryFocus,
    recordHistoryWentTo,
    setPendingHistoryFocus,
    useHistoryFocusStore,
    userActedSince,
    type SelectedPageBox,
} from "@/stores/HistoryFocusStore";
import {
    selectionIsRange,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import {
    pageAtPlayhead,
    pageFlags,
    type FlagPage,
} from "@/timeline/timelinePlayhead";

const KEY_BASE = "history";

export const historyKeys = {
    all: () => [KEY_BASE] as const,
    canUndo: () => [KEY_BASE, "canUndo"] as const,
    canRedo: () => [KEY_BASE, "canRedo"] as const,
};

export const canUndoQueryOptions = (enabled = true) =>
    queryOptions({
        queryKey: historyKeys.canUndo(),
        queryFn: async () => {
            const undoStackLength = await getUndoStackLength(db);
            return undoStackLength > 0;
        },
        enabled,
    });

export const canRedoQueryOptions = (enabled = true) =>
    queryOptions({
        queryKey: historyKeys.canRedo(),
        queryFn: async () => {
            const redoStackLength = await getRedoStackLength(db);
            return redoStackLength > 0;
        },
        enabled,
    });

/**
 * Refreshes the beats, pages and measures after an edit that stored counts past the last one
 * (endless counts, docs/timeline/endless-counts.md EC-13): a move or a page flag can store counts
 * now, whatever queries the edit itself refreshes. Returns the unsubscribe.
 */
export const refreshAfterStoredCounts = (qc: QueryClient): (() => void) =>
    subscribeHistoryChanges(() => {
        if (takeStoredCounts())
            void invalidatePageQueries(qc).then(() =>
                qc.invalidateQueries({ queryKey: measureKeys.all() }),
            );
    });

/**
 * Reads again each query that was read while an edit was open that then rolled back
 * (`subscribeRollbacks`). One not on screen is read when it next shows. Returns the unsubscribe.
 */
export const rereadAfterRollbacks = (qc: QueryClient): (() => void) =>
    subscribeRollbacks((since) => {
        const reread = (queries: readonly Query[]) => {
            // All are stale before any is read, as one built from others takes theirs from the cache
            for (const query of queries) query.invalidate();
            // Each by its own key: the 3D View reads everything again for a call without one
            for (const { queryKey } of queries)
                void qc.invalidateQueries({ queryKey, exact: true });
        };
        const queries = qc.getQueryCache().getAll();
        const read = queries.filter(
            ({ state }) =>
                state.fetchStatus === "idle" &&
                (state.dataUpdatedAt >= since || state.errorUpdatedAt >= since),
        );
        // One still reading is left to answer first: started over now, one built from others could
        // join a read of theirs that began in the edit
        const reading = queries.filter((q) => q.state.fetchStatus !== "idle");
        for (const query of reading) {
            const answered = () => reread([query]);
            query.promise?.then(answered, answered);
        }
        reread(read);
        // Once more after those, as one of these built from them has just joined such a read
        if (reading.length > 0)
            void Promise.allSettled(reading.map((q) => q.promise)).then(() =>
                reread(read),
            );
    });

/** Messages for an undo or redo that didn't apply, as Tolgee keys with English defaults */
export const HISTORY_FAILURE_MESSAGES = {
    error: {
        undo: {
            key: "actions.edit.undoFailed",
            defaultMessage: "The undo couldn't be applied, so nothing changed.",
        },
        redo: {
            key: "actions.edit.redoFailed",
            defaultMessage: "The redo couldn't be applied, so nothing changed.",
        },
    },
} as const;

type HistoryActionFailure = NonNullable<
    Awaited<ReturnType<typeof performHistoryAction>>["failure"]
>;

/**
 * Tells the user an undo or redo didn't apply. A failure leaves the stacks alone.
 */
export const toastHistoryActionFailure = (
    type: "undo" | "redo",
    failure: HistoryActionFailure,
) => {
    const { key, defaultMessage } =
        HISTORY_FAILURE_MESSAGES[failure.kind][type];
    const message = tolgee.t(key, defaultMessage);
    console.error(`${type} failed:`, failure.message);
    toast.error(message);
};

/** What an undo or redo found and where it asks to go. */
type PerformHistoryActionResponse = Awaited<
    ReturnType<typeof performHistoryAction>
>;

/** What an undo or redo reads and sets as it goes to the page it changed. */
export interface HistoryFocusPorts {
    /** The selected page's id, when the action starts */
    readonly currentPageId: () => number | undefined;
    readonly setSelectedMarchers: (marchers: Marcher[]) => void;
    /** Marcher rows to select from when the query cache has none */
    readonly marchers?: () => Marcher[] | undefined;
}

/** The selection stores: an undo or redo run outside React. */
const storeFocusPorts: HistoryFocusPorts = {
    currentPageId: () => getSelectedPage()?.id,
    setSelectedMarchers: setStoreSelectedMarchers,
};

const selectHistoryMarchers = (
    ids: Set<number>,
    qc: QueryClient,
    ports: HistoryFocusPorts,
) => {
    // Picking who goes where by hand on a placed shape (09-who-goes-where.md), the shape
    // stays the selection: selecting the marchers an undo moved would deselect it and end
    // picking after every pair taken back
    if (pickSubject()?.about === "placed") return;
    // The marchers as fetched again after the action, so restored marchers can be selected
    const current =
        qc.getQueryData(allMarcherRowsQueryOptions().queryKey) ??
        ports.marchers?.();
    if (current)
        ports.setSelectedMarchers(current.filter((m) => ids.has(m.id)));
};

/** The box of page `pageId` in `pages`, or `undefined` for home or a page not listed */
const pageBoxOf = (
    pages: readonly FlagPage[],
    pageId: number,
): SelectedPageBox | undefined => {
    const range = pageFlags(pages).find((f) => f.page.id === pageId)?.range;
    return range ? { pageId, start: range.start, end: range.end } : undefined;
};

/**
 * The selected page's box, when it is the timeline's window (the page's own, not a move's clip
 * over the same counts), read as an undo or redo starts (#1553).
 */
const selectedPageBoxNow = (
    ports: HistoryFocusPorts,
): SelectedPageBox | undefined => {
    const pageId = ports.currentPageId();
    if (pageId == null) return undefined;
    const box = pageBoxOf(selectedPageSync.pages, pageId);
    const store = useTimelineSelectionStore.getState();
    return box &&
        store.windowTimelineId === null &&
        selectionIsRange(store.selection, box.start, box.end)
        ? box
        : undefined;
};

/**
 * When the selected page's box was the window as an undo or redo started, the box of the page it
 * goes to is selected, at its size now. The timeline page bridge goes to a page only when another
 * one is selected and the playhead isn't already on it, so without this the old window stays:
 *
 * - The same page, grown or shrunk (a page deleted next to it, or brought back), keeps its box
 *   selected, as the edit itself selected it (#1553).
 * - A page brought back with the playhead already on its flag is selected whole, not left inside
 *   the window of the page before it that had grown over it.
 *
 * In a quick run of them, the window can instead be the box an earlier one selected after this one
 * was asked for. Any other window (a move's clip over the same counts too), playback and an
 * isolated move are left alone, as the bridge leaves them.
 */
const followSelectedPageBox = (
    pages: readonly FlagPage[],
    { pageId, pageBox, issued }: PendingHistoryFocus,
    /** Whether another page was selected, so the bridge may go to this one */
    pageChanged: boolean,
) => {
    const box = pageBoxOf(pages, pageId);
    if (!box) return;
    const store = useTimelineSelectionStore.getState();
    if (getIsPlaying() || store.isolation) return;
    const earlier = issued && historyWentToSince(issued);
    const isWindow = (b: SelectedPageBox | undefined) =>
        b !== undefined &&
        store.windowTimelineId === null &&
        selectionIsRange(store.selection, b.start, b.end);
    const follows = isWindow(pageBox) || isWindow(earlier);
    const bridgeGoes =
        pageChanged && pageAtPlayhead(pages, store.playheadBeat)?.id !== pageId;
    // Only a box an undo or redo selects: a window the user chose over the same counts isn't its
    if (follows || bridgeGoes) recordHistoryWentTo(box);
    if (follows && !isWindow(box)) store.selectRange(box.start, box.end);
};

/** Undoes or redoes one step in the database (an open Set order closes instead). */
const startHistoryAction = async (
    type: "undo" | "redo",
    ports: HistoryFocusPorts,
): Promise<PerformHistoryActionResponse> => {
    // Set order open: undo and redo only close it (and bring back a shape tool it put
    // away), whichever control asked, the title bar's or a toast's as much as the keys
    if (useMarcherOrderStore.getState().sweep) {
        undoInOrderSweep(type === "redo");
        return {
            pageIdToGoTo: undefined,
            marcherIdsToSelect: undefined,
            queriesToInvalidate: undefined,
            tableNames: new Set<string>(),
        };
    }
    return performHistoryAction(type, db, {
        currentPageId: ports.currentPageId(),
    });
};

/** After the step: refreshes the queries it changed, and goes to the page and marchers it names. */
const finishHistoryAction = async (
    response: PerformHistoryActionResponse,
    type: "undo" | "redo",
    qc: QueryClient,
    ports: HistoryFocusPorts,
    issued: HistoryIssue | undefined,
    /** The selected page's box as the action started, when it was the window */
    pageBox?: SelectedPageBox,
) => {
    // Invalidate history query
    void qc.invalidateQueries({
        queryKey: [KEY_BASE],
    });

    if (response.failure) {
        toastHistoryActionFailure(type, response.failure);
        return;
    }

    if (response.queriesToInvalidate) {
        await safelyInvalidateQueries(response.queriesToInvalidate, qc);
    }

    // Positions need nothing: the resolver store follows the action's change batch

    // Page 0 has id 0, so compare with undefined. The page and its marchers are applied by
    // `usePerformHistoryAction`'s effect, once the page is in the page list; neither if the user
    // chose a page or marchers in the meantime.
    if (response.pageIdToGoTo != null)
        setPendingHistoryFocus({
            pageId: response.pageIdToGoTo,
            marcherIds: response.marcherIdsToSelect,
            issued,
            pageBox,
        });
    else if (
        response.marcherIdsToSelect != null &&
        !(issued && userActedSince(issued))
    )
        selectHistoryMarchers(response.marcherIdsToSelect, qc, ports);
};

/**
 * Undo or redo outside React: the step, the queries it changed, and the page and marchers it names
 * (applied once the page is listed; see `HistoryFocusStore`). Unlike the editor's keys it doesn't go
 * through `historyQueue`, so it isn't ordered with key presses or placed-shape saves; only
 * `performHistoryAction`'s own lock orders it.
 */
export const runHistoryAction = async (
    type: "undo" | "redo",
    qc: QueryClient,
    ports: HistoryFocusPorts = storeFocusPorts,
): Promise<PerformHistoryActionResponse> => {
    const issued = issueHistoryAction();
    const pageBox = selectedPageBoxNow(ports);
    const response = await startHistoryAction(type, ports);
    await finishHistoryAction(response, type, qc, ports, issued, pageBox);
    return response;
};

/**
 * An agent's undo of its own step (ADR 0022 §5) outside React: `undoAgentStep`'s check and undo,
 * then the queries the undo changed. Unlike the person's undo it leaves the selected page and
 * marchers alone, and shows no toast: the caller reports a refusal or `response.failure` to the
 * agent.
 */
export const runAgentUndo = async (
    stepId: string,
    qc: QueryClient,
): Promise<AgentUndoResult> => {
    const result = await undoAgentStep(db, stepId, {
        currentPageId: getSelectedPage()?.id,
    });
    if (!result.ok) return result;
    void qc.invalidateQueries({ queryKey: [KEY_BASE] });
    if (!result.response.failure && result.response.queriesToInvalidate)
        await safelyInvalidateQueries(result.response.queriesToInvalidate, qc);
    return result;
};

/**
 * An undo or redo, with what the user had when it was asked for if it waited in the history queue
 * (`queueHistoryAction`); without it, that is read as it starts.
 */
export type HistoryRequest =
    | "undo"
    | "redo"
    | { readonly direction: "undo" | "redo"; readonly issued: HistoryIssue };

const requestDirection = (request: HistoryRequest): "undo" | "redo" =>
    typeof request === "string" ? request : request.direction;

export const usePerformHistoryAction = () => {
    const qc = useQueryClient();
    const { pages } = useTimingObjects();
    // Items too: an undo can select the props it restored
    const { data: marchers } = useQuery(allMarcherRowsQueryOptions());
    const selectedMarchersContext = useSelectedMarchers();
    const setSelectedMarchers =
        selectedMarchersContext?.setSelectedMarchers ?? (() => {});
    const selectedPageContext = useSelectedPage();
    const setSelectedPage = selectedPageContext?.setSelectedPage ?? (() => {});
    const pendingFocus = useHistoryFocusStore((s) => s.pendingFocus);
    const ports: HistoryFocusPorts = {
        currentPageId: () => selectedPageContext?.selectedPage?.id,
        setSelectedMarchers,
        marchers: () => marchers,
    };

    // An action can target a page it just restored (redo "add page", undo "delete page"), which
    // the page list only has after it is fetched again. Go there, and select the marchers, once
    // it is in the list; the marchers are selected only together with that page.
    useEffect(() => {
        // The store's, not this render's: another mounted copy of this hook may have applied it
        const focus = useHistoryFocusStore.getState().pendingFocus;
        if (!focus) return;
        // The user went to a page or chose marchers since: theirs wins
        if (focus.issued && userActedSince(focus.issued)) {
            setPendingHistoryFocus(null);
            return;
        }
        const page = pages?.find((p) => p.id === focus.pageId);
        if (!page) return;
        setPendingHistoryFocus(null);
        const pageChanged = selectedPageContext?.selectedPage?.id !== page.id;
        if (pageChanged) setSelectedPage(page);
        followSelectedPageBox(pages, focus, pageChanged);
        if (focus.marcherIds)
            selectHistoryMarchers(focus.marcherIds, qc, ports);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingFocus, pages]);

    return useMutation({
        // What the user had as the press that asked for it was handled, or as it was queued
        // (`queueHistoryAction`); and the page's box before the step, while it has its old size
        onMutate: (request: HistoryRequest) => ({
            issued:
                typeof request === "string"
                    ? issueHistoryAction()
                    : request.issued,
            pageBox: selectedPageBoxNow(ports),
        }),
        mutationFn: (request: HistoryRequest) =>
            startHistoryAction(requestDirection(request), ports),
        onSuccess: (response, request, started) =>
            finishHistoryAction(
                response,
                requestDirection(request),
                qc,
                ports,
                started?.issued,
                started?.pageBox,
            ),
    });
};
