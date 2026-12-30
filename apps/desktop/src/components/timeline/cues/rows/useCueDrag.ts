/**
 * Dragging a cue's block on a cue lane's row (docs/timeline/ui.md, UI-30, UI-36, UI-39), as a
 * move's clip drags: its body moves it to another count, its start or end edge changes where it
 * starts or how long it is, and a Position or Posture change's lead-in handle sets the counts
 * the change takes. Whole beats, pulled to page lines, the paused playhead and measures (Alt
 * drags free of them). One undo step, written on the drop.
 *
 * While it drags, the lane draws where the cue would land as an outline (`drag`), not the whole
 * lane again: nothing is compiled or consolidated until the drop.
 */
import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { cueLibraryValue } from "@openmarch/core";
import {
    clamp,
    isPageSnapDisabled,
} from "@/components/timeline/TimelineGeometry";
import { snapEdgeBeat } from "@/components/timeline/timelineEdgeSnap";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import type { TimelineBeatRange } from "@/components/timeline/TimelineViewModel";
import {
    cueEdgeDrag,
    cueNeighbours,
    turnCounts,
    turnStartDrag,
} from "@/cues/cueEdges";
import { countToSpecBeat } from "@/cues/kindRows";
import {
    isLibraryKind,
    leadCounts,
    leadRoom,
    storedTransition,
    transitionForLead,
} from "@/cues/libraryCues";
import { cueChangeEdit } from "@/cues/useCueCommands";
import type { EditorCues } from "@/cues/useShowCues";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { RowsLaneKind } from "@/stores/CueRowsStore";
import { DRAG_SLOP_PX } from "../cueLaneParts";

export type CueDragMode = "move" | "start" | "end" | "lead";

/** A cue being dragged, as the lane outlines it */
export interface CueDrag {
    readonly cueId: number;
    readonly mode: CueDragMode;
    /** Where its block would be, in timeline beats (the lead-in's start, for `lead`) */
    readonly start: number;
    readonly end: number;
    /** The counts its change would take (`lead`) */
    readonly lead: number;
    /** The dragged block's place in the lane, in px from the lane's top */
    readonly top: number;
    readonly height: number;
    /** Whether the drop would change anything */
    readonly changes: boolean;
}

/** What a drag needs of the timeline, read when the press starts */
export interface DragTimeline {
    readonly pixelsPerBeat: number;
    readonly pageBeats: readonly number[];
    readonly downbeats: readonly number[];
    readonly onSelectRange?: (range: TimelineBeatRange) => void;
}

export function useCueDrag({
    kind,
    show,
    beats,
    isPlaying,
    specOf,
    toView,
    timeline,
    laneTop,
    performers,
}: {
    kind: RowsLaneKind;
    show: EditorCues | null;
    beats: readonly { readonly id: number }[];
    isPlaying: boolean;
    /** Each beat's place among the timeline's beats */
    specOf: ReadonlyMap<number, number>;
    /** A timeline beat on the view axis */
    toView: (spec: number) => number;
    timeline: () => DragTimeline;
    /** The lane's top on screen, in px */
    laneTop: () => number;
    /** "12 performers": names who a cue is for when it is given a label of its own */
    performers: (count: number) => string;
}) {
    const queryClient = useQueryClient();
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const [drag, setDrag] = useState<CueDrag | null>(null);

    /**
     * A press on a block backed by one cue. Short of the slop it is a click, which selects the
     * cue's counts as a click on a move's clip does (not with Ctrl or Cmd, which a clip leaves to
     * the range and the menu); `to` is the count the block ends on.
     */
    const start = (
        e: ReactPointerEvent<HTMLElement>,
        cueId: number,
        to: number,
        mode: CueDragMode,
    ) => {
        const cue = show?.cues.find((c) => c.id === cueId);
        const at = cue ? specOf.get(cue.beatId) : undefined;
        if (!cue || !show || at === undefined || e.button !== 0) return;
        const { pixelsPerBeat, pageBeats, downbeats, onSelectRange } =
            timeline();
        const specAt = (count: number) =>
            countToSpecBeat(count, show.beatIds, specOf);
        const near = cueNeighbours({
            cues: show.cues,
            cue,
            countOf: (beatId) => show.countOfBeat.get(beatId),
        });
        const until = specAt(near.nextLasting ?? show.beatIds.length);
        const span = { start: at, length: cue.length };
        const selectCounts = () => {
            if (e.ctrlKey || e.metaKey) return;
            onSelectRange?.({
                startBeatIndex: toView(at),
                endBeatIndex: toView(
                    span.length === null ? until : at + span.length,
                ),
            });
        };
        // Like move clips, cues don't drag while the show plays: the press is only a click
        if (isPlaying) {
            const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== e.pointerId) return;
                window.removeEventListener("pointerup", onUp);
                selectCounts();
            };
            window.addEventListener("pointerup", onUp);
            return;
        }
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const box = e.currentTarget.getBoundingClientRect();
        const place = { top: box.top - laneTop(), height: box.height };
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const pieceEnd = specAt(to);
        let dragging = false;
        let result = { ...span, end: pieceEnd };
        const library = isLibraryKind(kind);
        const poseValue = library ? cueLibraryValue(cue.value) : undefined;
        const lead = leadCounts(poseValue, cue.transition);
        let leadTo = lead;
        // Where a lead-in can start: back to its performers' cue before it, and for a toss or
        // spin where that ends (`leadRoom`, the limit a typed lead-in has too)
        const count = show.countOfBeat.get(cue.beatId);
        const leadFloor =
            count === undefined
                ? at
                : specAt(
                      count -
                          leadRoom({
                              cues: show.cues,
                              type: cue.type,
                              marcherIds: cue.marcherIds,
                              count,
                              countOf: (beatId) => show.countOfBeat.get(beatId),
                              except: cue.id,
                          }),
                  );
        const playhead = toView(
            useTimelineSelectionStore.getState().playheadBeat,
        );
        /** Where an edge at view beat `view` lands for a pointer `offset` beats away */
        const landAt = (ev: PointerEvent, view: number, offset: number) =>
            snapEdgeBeat({
                beat: view + offset,
                pageBeats,
                downbeats,
                playheadBeat: playhead,
                pixelsPerBeat,
                snapDisabled: isPageSnapDisabled(ev),
                from: view,
            }) - view;
        const resultAt = (ev: PointerEvent) => {
            const offset = (ev.clientX - startX) / pixelsPerBeat;
            if (mode === "lead") {
                const turned = turnStartDrag({
                    count: at,
                    transition: transitionForLead(lead),
                    floor: leadFloor,
                    delta: landAt(ev, toView(at - lead), offset),
                });
                leadTo = turnCounts(turned.transition);
                return result;
            }
            if (mode === "move") {
                // The block moves whole: by its start's landing, or a momentary cue's end's when
                // that one is pulled to a line and the start isn't
                const byStart = landAt(ev, toView(at), offset);
                const byEnd =
                    span.length === null
                        ? byStart
                        : landAt(ev, toView(at + span.length), offset);
                const raw = Math.round(offset);
                const requested =
                    byStart === raw && byEnd !== raw ? byEnd : byStart;
                // Home and the fixed first beat are one moment: a cue goes no earlier than beat 1
                const delta = clamp(requested, 1 - at, beats.length - 1 - at);
                return { ...span, start: at + delta, end: pieceEnd + delta };
            }
            const edgeAt =
                mode === "start"
                    ? at
                    : span.length !== null
                      ? at + span.length
                      : until;
            const edged = cueEdgeDrag({
                edge: mode,
                cue: span,
                until,
                nextMomentary:
                    near.nextMomentary === null
                        ? null
                        : specAt(near.nextMomentary),
                previous: near.previous === null ? null : specAt(near.previous),
                delta: landAt(ev, toView(edgeAt), offset),
            });
            // A toss or spin is momentary only: dragged to its performers' next cue or the
            // show's end it stops there, and never becomes lasting
            const kept =
                library && span.length !== null && edged.length === null
                    ? { ...edged, length: edged.end - edged.start }
                    : edged;
            return { ...kept, start: Math.min(kept.start, beats.length - 1) };
        };
        /** The one write the drop makes, its performers winning where it lands; null for none */
        const planned = () => {
            const transition = storedTransition(
                poseValue,
                transitionForLead(leadTo),
            );
            const change = {
                ...(result.start !== at && {
                    beatId: beats[result.start]!.id,
                }),
                ...(result.length !== cue.length && { length: result.length }),
                ...(mode === "lead" &&
                    transition !==
                        storedTransition(poseValue, cue.transition) && {
                        transition,
                    }),
            };
            return Object.keys(change).length === 0
                ? null
                : cueChangeEdit(show, cueId, change, { performers });
        };
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            result = resultAt(ev);
            setDrag({
                cueId,
                mode,
                start: mode === "lead" ? at - leadTo : result.start,
                end: mode === "lead" ? at : result.end,
                lead: leadTo,
                ...place,
                changes: planned() !== null,
            });
        };
        const done = (commit: boolean) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            if (commit && !dragging) selectCounts();
            const plan = dragging && commit ? planned() : null;
            if (!plan) {
                setDrag(null);
                return;
            }
            // The outline stays as dropped until the cues reload
            edit(plan, { onSettled: () => setDrag(null) });
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(true);
        };
        const onCancel = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(false);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
    };

    return { drag, start };
}
