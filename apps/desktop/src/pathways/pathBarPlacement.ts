import {
    CLEAR_PX,
    stackedPlacement,
    type BarRect,
    type Placement,
    type PlacementInput,
} from "@/shapes/editor/editorPlacement";
import {
    boxAround,
    clearSpot,
    overlaps,
    type Rect,
} from "@/components/canvas/fieldLayers";
import type { XY } from "@/shapes/types";

/**
 * How far the bar keeps off a marcher's middle, in CSS px, on top of the layers' gap: the dot and
 * room to click it (#1375)
 */
export const MARCHER_REACH_PX = 12;

/** How far the drawing bar sits in from the field's edge: as far as the pen's banner at the top */
export const EDGE_GAP_PX = 12;

export interface PathBarInput extends PlacementInput {
    /**
     * Other layers on the field the bar keeps off, in the field element's px: the pen's banner,
     * the field's controls (the zoom box, the Inspector's tab) and the touch toolbar's panel
     */
    readonly layers?: readonly Rect[];
    /** Where every marcher is drawn, in the field element's px: the bar keeps off them (#1375) */
    readonly marchers?: readonly XY[];
    /**
     * Each prop's footprint (its Outline's points), in the field element's px: the bar keeps off
     * props as off marchers
     */
    readonly props?: readonly (readonly XY[])[];
}

/**
 * The marchers inside the field as boxes `reach` px out: those close together (less than `2 *
 * reach` apart, top to bottom and then side to side) share a box, so a block of hundreds stays a
 * handful of boxes, while the gaps between them that the bar fits in stay open
 */
export function marcherBoxes(
    marchers: readonly XY[],
    fieldWidth: number,
    fieldHeight: number,
    reach = MARCHER_REACH_PX,
): Rect[] {
    const inField = marchers.filter(
        (m) =>
            m.x >= -reach &&
            m.x <= fieldWidth + reach &&
            m.y >= -reach &&
            m.y <= fieldHeight + reach,
    );
    const boxes: Rect[] = [];
    const split = (
        points: XY[],
        along: (p: XY) => number,
        then: (run: XY[]) => void,
    ) => {
        const sorted = [...points].sort((a, b) => along(a) - along(b));
        let run: XY[] = [];
        for (const p of sorted) {
            if (run.length > 0 && along(p) - along(run.at(-1)!) >= 2 * reach) {
                then(run);
                run = [];
            }
            run.push(p);
        }
        if (run.length > 0) then(run);
    };
    split(
        inField,
        (p) => p.y,
        (row) =>
            split(
                row,
                (p) => p.x,
                (run) => {
                    const box = boxAround(run, reach);
                    if (box) boxes.push(box);
                },
            ),
    );
    return boxes;
}

/**
 * The props inside the field as boxes: each one's footprint `reach` px out, as a marcher's dot is
 * kept clear
 */
export function propBoxes(
    props: readonly (readonly XY[])[],
    fieldWidth: number,
    fieldHeight: number,
    reach = MARCHER_REACH_PX,
): Rect[] {
    const field = { left: 0, top: 0, width: fieldWidth, height: fieldHeight };
    const boxes: Rect[] = [];
    for (const footprint of props) {
        const box = boxAround(footprint, reach);
        if (box && overlaps(box, field)) boxes.push(box);
    }
    return boxes;
}

/** The line's extent (its outline and its handles inside the field) as one box, CLEAR_PX out */
function lineBox(input: PathBarInput): Rect | null {
    const { fieldWidth, fieldHeight } = input;
    const points = [
        ...input.outline,
        ...(input.handles ?? []).filter(
            (h) =>
                h.x >= 0 && h.x <= fieldWidth && h.y >= 0 && h.y <= fieldHeight,
        ),
    ];
    if (points.length === 0) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const left = Math.min(...xs) - CLEAR_PX;
    const top = Math.min(...ys) - CLEAR_PX;
    return {
        left,
        top,
        width: Math.max(...xs) + CLEAR_PX - left,
        height: Math.max(...ys) + CLEAR_PX - top,
    };
}

/**
 * Where the path pen's floating bar goes, in the field element's px.
 *
 * Once a path is drawn (open or closed) it sits beside the line, as the shape editor sits beside a
 * shape, stacked clear of a placed shape's bar (`stackedPlacement`). It moves the least way off
 * the marchers and props around it and the field's layers, so a click (or Shift-click) on a
 * marcher next to it reaches the marcher (#1375).
 *
 * While the pen draws, the next corner goes anywhere around the marchers, so a bar beside them sat
 * where a person clicks (#1374). It keeps to the field's edge instead, centered: the bottom edge,
 * or the top edge under the pen's banner when the line is in the field's lower half. There it
 * keeps off the line, the shape's bar, the field's layers and the marchers and props, slid along
 * the edge to clear them, and goes to the other edge when that one has no room. `PathEditorBar`
 * pins it there while the line grows, so Finish never moves under the pointer.
 */
export function pathBarPlacement(
    input: PathBarInput,
    shapeBar: BarRect | null,
    drawing: boolean,
): Placement {
    const { width, height, fieldWidth, fieldHeight } = input;
    const bounds = { left: 0, top: 0, width: fieldWidth, height: fieldHeight };
    const line = lineBox(input);
    const keepOff: Rect[] = [
        ...(line ? [line] : []),
        ...(shapeBar && shapeBar.width > 0 && shapeBar.height > 0
            ? [shapeBar]
            : []),
        ...(input.layers ?? []),
        ...marcherBoxes(input.marchers ?? [], fieldWidth, fieldHeight),
        ...propBoxes(input.props ?? [], fieldWidth, fieldHeight),
    ];
    const clearAt = (at: Placement): Placement | null => {
        const spot = clearSpot({ ...at, width, height }, keepOff, bounds);
        return spot.clear
            ? { left: spot.left, top: spot.top, above: at.above }
            : null;
    };
    if (!drawing) {
        // Off the marchers too, slid along its side of the line first (#1375); where it would be
        // when nothing clears them all
        const place = stackedPlacement(input, shapeBar);
        return clearAt(place) ?? place;
    }
    const left = Math.max(0, (fieldWidth - width) / 2);
    const bottom: Placement = {
        left,
        top: fieldHeight - height - EDGE_GAP_PX,
        above: false,
    };
    const top: Placement = { left, top: EDGE_GAP_PX, above: true };
    // The edge farther from the line first
    const low = line !== null && line.top + line.height / 2 > fieldHeight / 2;
    const [first, second] = low ? [top, bottom] : [bottom, top];
    return clearAt(first) ?? clearAt(second) ?? first;
}
