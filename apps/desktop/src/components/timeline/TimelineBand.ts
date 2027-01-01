import type { ReactNode, RefObject } from "react";
import type { TimelineBeatRange } from "./TimelineViewModel";

/**
 * Where a timeline's lanes draw (`TimelineBand`), in the surface's own
 * coordinates: x 0 is beat 0, and `top` is just below the waveform.
 */
export interface TimelineBandGeometry {
    top: number;
    width: number;
    pixelsPerBeat: number;
    beatCount: number;
    /** The beats a drag pulls to: page lines and downbeats (`snapSeekBeat`). */
    snapBeats: readonly number[];
    /**
     * The page lines alone, and the measures' downbeats alone, for a dragged edge's rule
     * (`snapEdgeBeat`: page lines from 12 px, downbeats from 6 px). Absent: `snapBeats` for both
     */
    pageBeats?: readonly number[];
    downbeats?: readonly number[];
    /** The room left of beat 0 (the home page's column): x -leadingInset is the scroll's left edge */
    leadingInset: number;
    /**
     * Selects `[start, end)` as the window (S at its start, the playhead at its end), as a click on
     * a move's clip does. Absent where the timeline can't select.
     */
    onSelectRange?: (range: TimelineBeatRange) => void;
    /**
     * Moves the playhead to a beat on the view axis, as a click on the ruler does (while the show
     * plays, playback jumps there). Absent where the timeline can't seek.
     */
    onSeek?: (beat: number) => void;
    /**
     * The scroller the surface is in, for a lane that draws only what is in view (the cue lanes,
     * UI-33): x 0 is `leadingInset` px into its content. Absent: the lane draws all of itself.
     */
    viewportRef?: RefObject<HTMLElement | null>;
    /**
     * An element over the timeline's pinned layers (the playhead, the flags, the selection's
     * tint), in the surface's coordinates and cut off under the ruler, for something a lane
     * shows that is not on the time axis: the cue lanes' exact-moves list (UI-39), which those
     * lines would otherwise cross. Absent: the lane draws it in place.
     */
    overlay?: HTMLElement;
    /**
     * Zooms the timeline to `pixelsPerBeat` (kept within its limits), keeping view beat `beat`
     * under the pointer at `clientX`. The playhead and the selection stay. Absent where the
     * timeline doesn't own its zoom.
     */
    onZoom?: (
        pixelsPerBeat: number,
        anchor: { beat: number; clientX: number },
    ) => void;
}

/**
 * Lanes a timeline draws in place of its clip rows (tempo mode's lanes): they make the timeline `height`
 * tall below the waveform and draw `render` there. Not in Basic.
 */
export interface TimelineBand {
    height: number;
    /**
     * The band is what's being edited (tempo mode): the timeline quiets its page row and offers no
     * page editing (moving page flags, adding pages at the playhead) while it shows
     */
    focus?: boolean;
    /** A row the timeline draws over its transport while the band shows: the band's own header */
    header?: ReactNode;
    /**
     * Lanes under the clip rows: something in them takes presses (a cue lane shows), so the
     * playhead and start flag are grabbed only above them. Without it (only the Lanes button shows),
     * they're grabbed the whole way down, as with no lanes.
     */
    takesPresses?: boolean;
    render(geometry: TimelineBandGeometry): ReactNode;
    /**
     * Room the lanes need left of the first count, in px, for a column of row names that never
     * covers what the rows draw (the cue lanes' consolidated rows, UI-39). The timeline widens
     * the home page's column by it, so the ruler, the clips and the lanes stay lined up, and
     * hands it back as part of `leadingInset`.
     */
    gutter?: number;
    /**
     * The timeline keeps no empty clip row above these lanes. It keeps one by default so the
     * first off-page clip doesn't move the ruler; above Animate's cue lanes, where no clip is
     * made, that row was a blank band between the ruler and the lane (UI-41). Rows that hold
     * clips still show.
     */
    noSpareRow?: boolean;
    /**
     * A control the timeline draws in its bottom-left corner, over the viewport, where it stays in
     * view however the timeline scrolls (the Lanes button). It takes no room in the band; lane
     * labels stick clear of it (`LANE_LABEL_STICKY_CLASS`).
     */
    corner?: ReactNode;
}

/**
 * How far in from the viewport's left edge a lane's label (its heading, a row's name) sticks while
 * the timeline scrolls, so the corner control (`TimelineBand.corner`) doesn't cover it. The shell
 * sets it as `--lane-label-inset`, beside the corner: 40 px, the home page's column
 * (`TIMELINE_INITIAL_PAGE_WIDTH`), where labels sit before any scroll, so they never move
 * sideways as the timeline scrolls. It clears the control as drawn (24 px, 28 px on touch), and
 * the control widened by a one-digit hidden-lane count. On touch its invisible 44 px target
 * reaches 8 px further, at most into a label's padding.
 *
 * For inline styles (a bar's name pinned past its row's name); 0 outside a timeline shell.
 */
export const LANE_LABEL_INSET = "var(--lane-label-inset, 0px)";

/** A lane label that sticks at the visible left edge, `LANE_LABEL_INSET` in */
export const LANE_LABEL_STICKY_CLASS =
    "sticky left-[var(--lane-label-inset,0px)]";
