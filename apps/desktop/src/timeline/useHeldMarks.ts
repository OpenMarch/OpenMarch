import { useEffect, useMemo } from "react";
import { replaceEqualDeep } from "@tanstack/react-query";
import { create } from "zustand";
import type { Resolver } from "@openmarch/core";
import type { DbConnection } from "@/db-functions/types";
import { withTimelineWriteLock } from "@/db-functions/history";
import { useTimelineDisplayStore } from "@/db-functions/timelineDisplay";
import { readHeldMarks, type HeldMark } from "@/db-functions/timelineHeldMarks";
import { useIsBasicMode } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    NO_HOLDS,
    selectionHolds,
    type SelectionHolds,
} from "./timelineHoldBars";
import { useDraggedHoldMarks } from "./holdEdgeDragStore";
import { readMarcherStates, type MarcherStateRead } from "./marcherState";
import { useHoldLightStore } from "./holdLight";
import { useFieldEditing } from "./useFieldEditing";
import { resolverSpans, useTimelineResolverStore } from "./timelineStore";

/**
 * The stored Held marks (`timeline_held_marks`) as the renderer sees them, for the timeline's Held
 * bars. Read by `useHeldMarksHost` after every committed edit, undo or redo that may have changed
 * them: the marks aren't in the change log, so it follows the resolver's version (an edit that
 * also wrote rows) and the display version (an edit that wrote only marks).
 */
export const useHeldMarksStore = create<{
    marks: readonly HeldMark[];
    /**
     * The resolver version (`useTimelineResolverStore`) the marks were read for, or `null` before
     * the first read. Behind the resolver's version, the marks may be older than the rows: the
     * field's look waits for them rather than drawing a Held marcher Not defined for a frame.
     */
    version: number | null;
}>(() => ({
    marks: [],
    version: null,
}));

let reads = 0;

/** The marks as just read, or the last ones when they say the same, so what was worked out stays. */
const sharedMarks = (
    last: readonly HeldMark[],
    read: readonly HeldMark[],
): readonly HeldMark[] => replaceEqualDeep(last, read);

/**
 * Reads the Held marks again into `useHeldMarksStore`; a late older read is dropped. Under the
 * write lock, so it never sees rows an edit rolls back: don't await it inside one.
 *
 * @param version the resolver version the read is for; a failed read still records it, so
 *   nothing waits on marks that won't come
 */
export async function refreshHeldMarks(
    database: DbConnection,
    version: number | null = useTimelineResolverStore.getState().version,
): Promise<void> {
    const read = ++reads;
    try {
        const marks = await withTimelineWriteLock(() =>
            readHeldMarks(database),
        );
        if (read === reads)
            useHeldMarksStore.setState((last) => ({
                marks: sharedMarks(last.marks, marks),
                version,
            }));
    } catch (error) {
        console.error("Couldn't read the Held marks", error);
        if (read === reads) useHeldMarksStore.setState({ version });
    }
}

/**
 * Keeps `useHeldMarksStore` current while `enabled` (timeline mode): one read per resolver or
 * display version. Mounted once, by `TimelineResolverHost`.
 */
export function useHeldMarksHost(
    database: DbConnection,
    enabled: boolean,
): void {
    const version = useTimelineResolverStore((s) => s.version);
    const display = useTimelineDisplayStore((s) => s.version);
    useEffect(() => {
        if (!enabled) {
            reads++;
            useHeldMarksStore.setState({ marks: [], version: null });
            return;
        }
        void refreshHeldMarks(database, version);
    }, [database, enabled, version, display]);
}

interface SharedReads {
    readonly marcherIds: readonly number[];
    /** The resolver store's `spansVersion`: a new one means new spans */
    readonly spansVersion: number;
    readonly marks: readonly HeldMark[];
    readonly reads: ReadonlyMap<number, MarcherStateRead>;
}

/** The last reads worked out from each resolver; they go with it */
const lastReads = new WeakMap<Resolver, SharedReads>();

const sameIds = (a: readonly number[], b: readonly number[]) =>
    a === b || (a.length === b.length && a.every((id, i) => id === b[i]));

/**
 * `readMarcherStates` for the selection, worked out once for everything that shows or acts on it:
 * the inspector, the timeline and the hold actions all ask in the same render, each with an array
 * of its own.
 */
export function sharedStateReads(
    resolver: Resolver,
    spansVersion: number,
    marcherIds: readonly number[],
    marks: readonly HeldMark[],
): ReadonlyMap<number, MarcherStateRead> {
    const last = lastReads.get(resolver);
    if (
        last &&
        last.spansVersion === spansVersion &&
        last.marks === marks &&
        sameIds(last.marcherIds, marcherIds)
    )
        return last.reads;
    const reads = readMarcherStates(
        marcherIds,
        (id) => resolverSpans(resolver, id),
        marks,
    );
    lastReads.set(resolver, { marcherIds, spansVersion, marks, reads });
    return reads;
}

/**
 * Each selected marcher's state read (`marcherState.ts`), worked out once per selection, set of
 * spans and set of marks, so a playhead move only looks up. `null` with no resolver: outside
 * timeline mode, or still loading.
 *
 * @param marcherIds the selected marchers; keep the array stable while the selection is
 */
export function useSelectionStateReads(
    marcherIds: readonly number[],
): ReadonlyMap<number, MarcherStateRead> | null {
    const marks = useHeldMarksStore((s) => s.marks);
    const resolver = useTimelineResolverStore((s) => s.resolver);
    const spansVersion = useTimelineResolverStore((s) => s.spansVersion);
    return useMemo(
        () =>
            resolver
                ? sharedStateReads(resolver, spansVersion, marcherIds, marks)
                : null,
        [marcherIds, marks, resolver, spansVersion],
    );
}

/**
 * The selection's hold bars and departure ticks (`selectionHolds`; fork #472, #477), worked out
 * once per selection, resolver version and set of marks, and when a field drag starts or
 * ends or a follow-back entry is hovered: never per scrubbed beat.
 *
 * During a field drag that moves, scales or rotates the selection, the bars the edit changes
 * light up: it edits the window's end (the playhead), or the starting spots on the home page. An
 * Expert drag has a window, and one that starts inside a hold ends that hold (`dragLitRanges`).
 *
 * @param marcherIds the selected marchers; keep the array stable while the selection is
 */
export function useSelectionHolds(
    marcherIds: readonly number[],
): SelectionHolds {
    const marks = useHeldMarksStore((s) => s.marks);
    const resolver = useTimelineResolverStore((s) => s.resolver);
    const spansVersion = useTimelineResolverStore((s) => s.spansVersion);
    const showEnd = useTimelineSelectionStore((s) =>
        s.pageBoxes.reduce((end, box) => Math.max(end, box.end), 0),
    );
    const editing = useFieldEditing();
    const dragBeat = useTimelineSelectionStore((s) =>
        !editing
            ? null
            : s.selection.kind === "home"
              ? 0
              : s.selection.kind === "range"
                ? s.selection.end
                : null,
    );
    const basic = useIsBasicMode();
    // The write's rule (`planCanvasEdit`): Basic edits a point, Expert the window
    const dragWindowStart = useTimelineSelectionStore((s) =>
        editing && !basic && !s.isolation && s.selection.kind === "range"
            ? s.selection.start
            : null,
    );
    const hoverLight = useHoldLightStore((s) => s.light);
    // #475: a hold edge being dragged draws its holds where it would land, lit
    const { shownMarks, light } = useDraggedHoldMarks(marks, hoverLight);
    return useMemo(() => {
        void spansVersion; // a new version means new spans
        if (!resolver || marcherIds.length === 0) return NO_HOLDS;
        return selectionHolds({
            marcherIds,
            spansOf: (id) => resolverSpans(resolver, id),
            marks: shownMarks,
            showEnd,
            dragBeat,
            dragWindowStart,
            light,
        });
    }, [
        resolver,
        spansVersion,
        marcherIds,
        shownMarks,
        showEnd,
        dragBeat,
        dragWindowStart,
        light,
    ]);
}
