import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import type {
    ShapeRecipeMember,
    ShapeRecipeRecord,
} from "@/db-functions/shapeRecipes";
import {
    planCanvasEdit,
    timelinePositionsSettled,
} from "@/timeline/timelineCoordinateWrites";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { queueHistoryStep } from "@/shortcuts/handlers/historyQueue";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { isArcParams } from "../arc/arcGeometry";
import { arcShape } from "../arc/arcShape";
import { arcTool } from "../arc/arcTool";
import { circleDistribution } from "../circle/circleGeometry";
import {
    gapAlong,
    isClosed,
    linePath,
    lineSpots,
    onLine,
    type LineParams,
} from "../line/lineGeometry";
import { splitCount, splitLine } from "../line/lineSplit";
import { isFilled } from "../line/lineFill";
import { lineShape } from "../line/lineShape";
import { lineTool } from "../line/lineTool";
import { frameControls } from "../frame/gestures";
import { writePlacement, type ShapePlacement } from "../tool/shapePlacement";
import type { ToolEnv, ToolMenuSection } from "../tool/toolKind";
import type { Slot, XY } from "../types";
import { boxDistribution, type BoxParams } from "../box/boxGeometry";
import {
    boxCutAt,
    boxCutEnds,
    boxCutSides,
    boxPieces,
    type BoxCut,
    type BoxPiece,
} from "./boxSplit";
import { isCircleBox } from "./circleSplit";
import {
    isRingBox,
    ringCutAt,
    ringCutEnds,
    ringCutKey,
    ringCutToward,
    ringCutSides,
    ringPieces,
    type RingCut,
} from "./ringSplit";
import { carriedOnto, storedBox } from "./commitBox";
import { isPlacedBox, UNGROUPED_KIND, type PlacedBox } from "./placedBox";
import { placedBoxesRead } from "./placedBoxStore";

/**
 * **Split here** on a placed Line, Curve or Arc (#1336, epic #1335): the shape becomes two of its
 * kind, cut in the gap between two marchers where it was right-clicked, as one undo step. Nobody
 * moves, except a hair on a cut curve (`splitLine`). A Box splits the same way between two files
 * or ranks (#1337, `boxSplit.ts`), and a Circle straight across into two Arcs (`circleSplit.ts`).
 */

/** The menu entry's value, the host's rather than the kind's */
export const SPLIT_VALUE = "host:split";

/** Whether `box` is a Line, Curve or Arc: all Line recipes, so it can be split along its path */
export const isLineKind = (box: PlacedBox): box is PlacedBox<LineParams> =>
    box.kind === lineTool || box.kind === arcTool;

/** Whether `box` can be split by a straight cut: a Box (#1337), in Grid only for now */
export const isBoxKind = (box: PlacedBox): box is PlacedBox<BoxParams> =>
    isPlacedBox(box);

/**
 * Where a shape splits: a line after its first `k` spots along it, a box along a cut between two
 * files or ranks, or a circle straight across from a gap
 */
export type SplitCut =
    | { readonly kind: "line"; readonly k: number }
    | BoxCut
    | RingCut;

/** A split that can be made: the shape, where it's cut, and how to show it */
export interface SplitAt {
    readonly ok: true;
    readonly box: PlacedBox;
    readonly cut: SplitCut;
    /** The spots either side of the cut, for showing where it falls */
    readonly gap: SplitGap;
    /** A box's cut drawn across it, its scissors' end last; a line's is drawn across the gap */
    readonly mark?: { readonly from: XY; readonly to: XY };
}

/**
 * The spots either side of a cut; on a line, also where the cut crosses it and the way square to
 * it there, which on a curve isn't the middle of the straight gap between the spots
 */
export interface SplitGap {
    readonly from: XY;
    readonly to: XY;
    /** The middle of the gap along the line, on it (straight between the spots when they aren't on it) */
    readonly mid?: XY;
    /** A unit step square to the line at `mid` */
    readonly across?: XY;
}

/**
 * A line's gap from spot `from` to spot `to`, with where its cut crosses the line: midway between
 * them along it, square to it there. Straight across from `from` to `to` when the spots aren't on
 * the line where their `s` says.
 */
export function lineGap(p: LineParams, from: Slot, to: Slot): SplitGap {
    const chord = Math.hypot(to.x - from.x, to.y - from.y);
    const along = gapAlong(p, from, to);
    if (along && from.s !== undefined) {
        const path = linePath(p);
        const s = from.s + along.length / 2;
        const h = Math.max(along.length * 0.05, 1e-6);
        const a = path.at(s - h);
        const b = path.at(s + h);
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d > 0)
            return {
                from,
                to,
                mid: along.at,
                across: { x: -(b.y - a.y) / d, y: (b.x - a.x) / d },
            };
    }
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    if (chord === 0) return { from, to, mid };
    return {
        from,
        to,
        mid,
        across: { x: -(to.y - from.y) / chord, y: (to.x - from.x) / chord },
    };
}

/** Where a split at a point falls, or why it can't be split there */
export type SplitCheck =
    | SplitAt
    | { readonly ok: false; readonly reason: string };

const filledReason = () =>
    tolgee.t(
        "shapes.placed.splitFilled",
        "A filled closed line can't be split yet",
    );
const rowsReason = () =>
    tolgee.t("shapes.placed.splitRows", "A line with rows can't be split yet");
const spreadBoxReason = () =>
    tolgee.t("shapes.placed.splitSpread", "A box in Spread can't be split yet");
const spreadCircleReason = () =>
    tolgee.t(
        "shapes.placed.splitCircleSpread",
        "A circle in Spread can't be split yet",
    );

/**
 * Why placed shape `box` can't be split anywhere, whatever the place (#1358): a group, a line with
 * rows, a filled closed line, a box or circle in Spread. Null for a shape that may split somewhere.
 */
export function shapeSplitRefusal(box: PlacedBox): string | null {
    if (isBoxKind(box))
        return boxDistribution(box.params).mode === "spread"
            ? spreadBoxReason()
            : null;
    if (isCircleBox(box))
        return circleDistribution(box.params).mode === "spread"
            ? spreadCircleReason()
            : null;
    if (!isLineKind(box)) return notALineReason();
    if (isClosed(box.params))
        return isFilled(box.params) ? filledReason() : null;
    if (box.params.rows !== undefined && box.params.rows.list.length > 1)
        return rowsReason();
    return null;
}

/** Why there's no split where the menu was opened: it wasn't between two marchers */
const notBetween = () =>
    tolgee.t(
        "shapes.placed.splitEnd",
        "Open this menu between two marchers to split there",
    );

/**
 * Whether placed shape `box` can be split at field point `at`: an open Line, Curve or Arc without
 * rows, with marchers on both sides of the point. Null for a shape that isn't a line, which isn't
 * offered the entry at all.
 */
export function splitCheck(
    box: PlacedBox,
    at: XY,
    /** How near a marcher's spot a click is on it (`splitCount`) */
    reach = 0,
): SplitCheck | null {
    if (isBoxKind(box)) return boxSplitCheck(box, at, reach);
    if (isRingBox(box)) return ringSplitCheck(box, at, reach);
    if (!isLineKind(box)) return null;
    const refused = (reason: string): SplitCheck => ({ ok: false, reason });
    const p = box.params;
    if (p.rows !== undefined && p.rows.list.length > 1)
        return refused(rowsReason());
    const k = splitCount(p, box.spots, at, reach);
    if (k === null) return refused(notBetween());
    const spots = lineSpots(p, box.spots)
        .slice()
        .sort((a, b) => (a.s ?? 0) - (b.s ?? 0));
    return {
        ok: true,
        box,
        cut: { kind: "line", k },
        gap: lineGap(p, spots[k - 1]!, spots[k]!),
    };
}

/**
 * Whether placed box `box` can be split at field point `at` (#1337): a grid box, between two
 * files or ranks there, each piece a box on the spots its marchers stand on. Within `reach` of a
 * marcher is on it.
 */
function boxSplitCheck(
    box: PlacedBox<BoxParams>,
    at: XY,
    reach: number,
): SplitCheck {
    const refused = (reason: string): SplitCheck => ({ ok: false, reason });
    const mode = boxDistribution(box.params).mode;
    if (mode === "spread") return refused(spreadBoxReason());
    // Every cut splits: a piece no shape fits goes loose (`boxPieces`)
    const found = boxCutAt(box, at, reach, false);
    if (!found || !boxPieces(box, found.cut)) return refused(notBetween());
    return { ok: true, box, ...found };
}

/**
 * Whether placed circle or closed line `box` can be split at field point `at` (#1337): in outline,
 * straight across from the gap there to the one opposite
 */
function ringSplitCheck(box: PlacedBox, at: XY, reach: number): SplitCheck {
    const refused = shapeSplitRefusal(box);
    if (refused) return { ok: false, reason: refused };
    const found = ringCutAt(box, at, reach);
    if (!found) return { ok: false, reason: notBetween() };
    return { ok: true, box, cut: found.cut, gap: found.gap, mark: found.mark };
}

/** A split the pointer is over on the selected line: where, and the scissors a click splits on */
export interface Scissors {
    readonly check: SplitAt;
    /** Just off the line, square to it in the middle of the gap, so it covers no dot or handle */
    readonly at: XY;
    /** How many spots each piece gets, and a point on its side of the cut, the first piece first */
    readonly sides?: readonly [ScissorsSide, ScissorsSide];
}

/** One piece a split makes, as the scissors label it: its spots, beside it on its side */
export interface ScissorsSide {
    readonly count: number;
    /** The piece goes loose: no shape fits it (a box's, #1337) */
    readonly loose?: boolean;
    /** A point on this piece's side of the cut, for which side of the scissors its count goes */
    readonly toward: XY;
}

/**
 * A place a selected shape can be split, marked just off its edge (#1337, edge marks): a box's cut
 * at each end, a line's gap on each side. The scissors show there as the pointer comes near.
 */
export interface SplitEdgeMark extends Scissors {
    /** A unit step away from the shape there */
    readonly out: XY;
    /** Where the cut leaves the shape there: the pointer must be past it, outside the shape */
    readonly base: XY;
}

/**
 * How near a mark the pointer comes before it shows, small (#1337, edge marks), and how near before
 * it's the scissors button a click splits on, in handle reaches (a mouse's is 10 px)
 */
export const MARK_SHOW_REACHES = 3.5;
export const MARK_BUTTON_REACHES = 1.5;
/** How far past a line the pointer must be for a mark beside it: on the line, it's the line's */
const LINE_CLEAR_REACHES = 0.5;

/**
 * Every place `box` can be split without moving anyone, marked two reaches off its edge, a box's
 * end mark past the rotate knob when it would cover it. Empty on a shape that can't be split.
 */
export function splitMarks(
    box: PlacedBox,
    env: Pick<ToolEnv, "stepPx" | "hitRadius" | "stemUnit">,
): readonly SplitEdgeMark[] {
    const reach = env.hitRadius;
    const { knob } = frameControls(box.kind, box.params, box.spots, env);
    const off = (p: XY, out: XY) => {
        const at = { x: p.x + out.x * 2 * reach, y: p.y + out.y * 2 * reach };
        if (Math.hypot(knob.x - at.x, knob.y - at.y) > 2 * reach) return at;
        return { x: knob.x + out.x * 2 * reach, y: knob.y + out.y * 2 * reach };
    };
    if (isBoxKind(box)) return boxMarks(box, reach, off);
    if (isRingBox(box)) return ringMarks(box, off);
    if (!isLineKind(box)) return [];
    const p = box.params;
    if (isClosed(p) || (p.rows !== undefined && p.rows.list.length > 1))
        return [];
    const n = box.spots;
    const spots = lineSpots(p, n)
        .slice()
        .sort((a, b) => (a.s ?? 0) - (b.s ?? 0));
    const marks: SplitEdgeMark[] = [];
    for (let k = 1; k < spots.length; k++) {
        const from = spots[k - 1]!;
        const to = spots[k]!;
        const gap = lineGap(p, from, to);
        const { mid, across } = gap;
        if (!mid || !across) continue;
        const check: SplitAt = {
            ok: true,
            box,
            cut: { kind: "line", k },
            gap,
        };
        for (const sign of [-1, 1]) {
            const out = { x: across.x * sign, y: across.y * sign };
            marks.push({
                check,
                at: off(mid, out),
                out,
                base: mid,
                sides: [
                    { count: k, toward: from },
                    { count: n - k, toward: to },
                ],
            });
        }
    }
    return marks;
}

/** Where a mark goes: two reaches out from `p`, past the rotate knob when it would cover it */
type MarkPlace = (p: XY, out: XY) => XY;

/** A box's marks: each end of every cut between two files or ranks (#1337) */
function boxMarks(
    box: PlacedBox<BoxParams>,
    reach: number,
    off: MarkPlace,
): SplitEdgeMark[] {
    // What each cut makes is worked out only for the mark the pointer comes to, once for both
    // its ends: trying every layout for every cut of a big box takes a while (review)
    const sidesByCut = new Map<string, readonly [ScissorsSide, ScissorsSide]>();
    const sidesOf = (cut: BoxCut) => {
        const key = `${cut.way}:${cut.at}`;
        let sides = sidesByCut.get(key);
        if (!sides) {
            const pieces = boxPieces(box, cut)!;
            const [a, b] = boxCutSides(box, cut);
            sides = [sideOf(pieces[0], a), sideOf(pieces[1], b)];
            sidesByCut.set(key, sides);
        }
        return sides;
    };
    return boxCutEnds(box, reach).map((end) => ({
        check: {
            ok: true,
            box,
            cut: end.cut,
            gap: end.gap,
            mark: end.mark,
        },
        at: off(end.mark.to, end.out),
        out: end.out,
        base: end.mark.to,
        get sides() {
            return sidesOf(end.cut);
        },
    }));
}

/** A loop's marks (a circle, a closed line): every gap round it, each the end of its cut across (#1337) */
function ringMarks(box: PlacedBox, off: MarkPlace): SplitEdgeMark[] {
    // Worked out for the mark the pointer comes to, once for both ends of an even circle's cut
    const sidesByGap = new Map<string, readonly [ScissorsSide, ScissorsSide]>();
    const sidesOf = (cut: RingCut) => {
        const key = ringCutKey(cut);
        let sides = sidesByGap.get(key);
        if (!sides) {
            const pieces = ringPieces(box, cut)!;
            const [a, b] = ringCutSides(box, cut);
            sides = [sideOf(pieces[0], a), sideOf(pieces[1], b)];
            sidesByGap.set(key, sides);
        }
        return sides;
    };
    return ringCutEnds(box).map((end) => ({
        check: {
            ok: true,
            box,
            cut: end.cut,
            gap: end.gap,
            mark: end.mark,
        },
        at: off(end.mark.to, end.out),
        out: end.out,
        base: end.mark.to,
        get sides() {
            return sidesOf(end.cut);
        },
    }));
}

/**
 * The mark the pointer at `at` is near (#1337, edge marks): the nearest within
 * {@link MARK_SHOW_REACHES} that the pointer is outside the shape for, past where its cut leaves
 * the shape (half a reach clear of a line); and how near it is, 0 at the edge of that and 1 on
 * the button ({@link MARK_BUTTON_REACHES}). Null when none is.
 */
export function markNear(
    marks: readonly SplitEdgeMark[],
    at: XY,
    reach: number,
): { readonly mark: SplitEdgeMark; readonly near: number } | null {
    let best: { mark: SplitEdgeMark; d: number } | null = null;
    const show = MARK_SHOW_REACHES * reach;
    for (const mark of marks) {
        const d = Math.hypot(at.x - mark.at.x, at.y - mark.at.y);
        if (d > show || (best && d >= best.d)) continue;
        const past =
            (at.x - mark.base.x) * mark.out.x +
            (at.y - mark.base.y) * mark.out.y;
        // A line's or a circle's ring is a line: the pointer must be clear of it
        const clear = mark.check.cut.kind === "box" ? 0 : LINE_CLEAR_REACHES;
        if (past <= clear * reach) continue;
        best = { mark, d };
    }
    if (!best) return null;
    const button = MARK_BUTTON_REACHES * reach;
    const near =
        best.d <= button ? 1 : Math.max(0, (show - best.d) / (show - button));
    return { mark: best.mark, near };
}

/**
 * The scissors for field point `at` on placed line `box` (#1336, owner's mockup): over the line in
 * a gap between two marchers, not on a dot. On a short gap, only the middle third of it counts as
 * the gap, so a press on a marcher stays the marcher's. They sit two reaches off the line, square
 * to the line in the middle of the gap, on the side toward the back of the field (up the screen), so they
 * cover no dot or handle however short the gap. Null anywhere else, and on a shape that isn't a
 * line or can't be split.
 */
export function scissorsAt(
    box: PlacedBox,
    at: XY,
    env: Pick<ToolEnv, "stepPx" | "hitRadius" | "stemUnit">,
): Scissors | null {
    if (isBoxKind(box)) return boxScissorsAt(box, at, env);
    if (isRingBox(box)) return ringScissorsAt(box, at, env);
    if (!isLineKind(box)) return null;
    if (!onLine(box.params, box.spots, at, env)) return null;
    const check = splitCheck(box, at);
    if (!check?.ok) return null;
    const { from, to } = check.gap;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length === 0) return null;
    const reach = env.hitRadius;
    const onDot = Math.min(reach, length / 3);
    if (
        box.recipe.members.some(
            (m) => Math.hypot(m.x - at.x, m.y - at.y) <= onDot,
        )
    )
        return null;
    const { mid, across } = check.gap;
    if (!mid || !across) return null;
    let n = across;
    if (n.y > 0 || (n.y === 0 && n.x > 0)) n = { x: -n.x, y: -n.y };
    const k = check.cut.kind === "line" ? check.cut.k : 0;
    return {
        check,
        at: { x: mid.x + n.x * 2 * reach, y: mid.y + n.y * 2 * reach },
        sides: [
            { count: k, toward: from },
            { count: box.spots - k, toward: to },
        ],
    };
}

/**
 * The scissors for field point `at` on placed box `box` (#1337): over the gap between two marchers
 * side by side, the cut running between their files or ranks across the whole box, the scissors
 * two reaches past its end up the screen; past the rotate knob when the cut runs up its stem (the
 * middle of an even number of files). Null anywhere else, and where the pieces wouldn't be boxes
 * on the spots their marchers stand on.
 */
function boxScissorsAt(
    box: PlacedBox<BoxParams>,
    at: XY,
    env: Pick<ToolEnv, "hitRadius" | "stemUnit">,
): Scissors | null {
    const reach = env.hitRadius;
    const found = boxCutAt(box, at, reach, true);
    const pieces = found && boxPieces(box, found.cut);
    if (!found || !pieces) return null;
    const { from, to } = found.mark;
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const out = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const past = (p: XY) => ({
        x: p.x + out.x * 2 * reach,
        y: p.y + out.y * 2 * reach,
    });
    let scissors = past(to);
    const { knob } = frameControls(box.kind, box.params, box.spots, env);
    // On the knob's stem or near the knob, they'd cover it: past it instead
    if (Math.hypot(knob.x - scissors.x, knob.y - scissors.y) <= 2 * reach)
        scissors = past(knob);
    const [a, b] = boxCutSides(box, found.cut);
    return {
        check: { ok: true, box, ...found },
        at: scissors,
        sides: [sideOf(pieces[0], a), sideOf(pieces[1], b)],
    };
}

/**
 * The scissors for field point `at` on placed circle `box` (#1337): over the ring in a gap between
 * two marchers, not on a dot (the middle third of a short gap), two reaches out from the ring
 * there, the cut drawn across to the gap opposite. Null anywhere else.
 */
function ringScissorsAt(
    box: PlacedBox,
    at: XY,
    env: Pick<ToolEnv, "hitRadius">,
): Scissors | null {
    const reach = env.hitRadius;
    const found = ringCutAt(box, at, reach);
    if (!found) return null;
    const { from, to } = found.gap;
    const onDot = Math.min(reach, Math.hypot(to.x - from.x, to.y - from.y) / 3);
    if (
        box.recipe.members.some(
            (m) => Math.hypot(m.x - at.x, m.y - at.y) <= onDot,
        )
    )
        return null;
    // On the loop: within a reach of the gap between the two marchers, as it bows
    const base = found.mark.to;
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const bow = Math.hypot(base.x - middle.x, base.y - middle.y);
    if (toSegment(at, from, to) > reach + bow) return null;
    const pieces = ringPieces(box, found.cut);
    if (!pieces) return null;
    const [a, b] = ringCutSides(box, found.cut);
    return {
        check: {
            ok: true,
            box,
            cut: found.cut,
            gap: found.gap,
            mark: found.mark,
        },
        at: {
            x: base.x + found.out.x * 2 * reach,
            y: base.y + found.out.y * 2 * reach,
        },
        sides: [sideOf(pieces[0], a), sideOf(pieces[1], b)],
    };
}

/**
 * The scissors pressed on a circle's mark, with the pointer at field point `at` (#1337, owner
 * 2026-12-01: "drag from scissors"): the cut from their gap to the gap nearest the pointer round
 * the circle, with what each piece gets. On the scissors still, the cut in halves they were pressed
 * with. `"none"` where the pointer picks no gap (`ringCutToward`): let go there, nothing is cut.
 * Null for scissors that aren't a circle's.
 */
export function draggedScissors(
    pressed: Scissors,
    at: XY,
    onThem: boolean,
    reach: number,
): Scissors | "none" | null {
    const { box, cut } = pressed.check;
    if (cut.kind !== "ring" || !isRingBox(box)) return null;
    if (onThem) return pressed;
    const found = ringCutToward(box, cut, at, reach);
    const pieces = found && ringPieces(box, found.cut);
    if (!found || !pieces) return "none";
    const [a, b] = ringCutSides(box, found.cut);
    return {
        check: {
            ok: true,
            box,
            cut: found.cut,
            gap: found.gap,
            mark: found.mark,
        },
        at: pressed.at,
        sides: [sideOf(pieces[0], a), sideOf(pieces[1], b)],
    };
}

/** How far `p` is from the segment from `a` to `b` */
function toSegment(p: XY, a: XY, b: XY): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t =
        length2 > 0
            ? Math.max(
                  0,
                  Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2),
              )
            : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** A box piece as the scissors label it: its spots, and whether they go loose */
export const sideOf = (piece: BoxPiece, toward: XY): ScissorsSide =>
    // Loose, it's the marchers who leave the shape that count, not its empty spots (review)
    piece.loose
        ? { count: piece.members.length, toward, loose: true }
        : { count: piece.spots, toward };

/** Why a placed shape that isn't a line, box or circle (a group) can't be split */
export const notALineReason = (): string =>
    tolgee.t("shapes.placed.splitGroup", "A group can't be split");

/** The entry the menus on a placed line show: Split here, greyed with its reason when it can't */
export function splitSection(check: SplitCheck): ToolMenuSection {
    return {
        items: [
            {
                value: SPLIT_VALUE,
                // The field menu's entry's name: one action, one name (`shapeSplitHere`)
                label: tolgee.t("actions.shape.splitHere", "Shape: Split here"),
                ...(check.ok ? {} : { disabled: check.reason }),
            },
        ],
    };
}

/** What a split writes: the first piece (replacing the shape) and the pieces beside it */
export interface SplitPlacement {
    readonly first: Pick<ShapePlacement, "recipe" | "members">;
    readonly alongside: readonly Pick<ShapePlacement, "recipe" | "members">[];
}

/** What marks marchers as in no shape: a piece of one marcher */
const LOOSE: ShapeRecipeRecord = {
    kind: UNGROUPED_KIND,
    kindVersion: 1,
    params: {},
    orderMode: "nearest",
    reverse: false,
};

/**
 * What splitting `box` along `cut` saves: each piece of two or more spots a recipe of the shape's
 * kind, with the shape's who-goes-where, its members on the same spots of it (renumbered). A piece
 * of one spot is no shape: its marcher, if it has one, is marked as in no shape
 * (`UNGROUPED_KIND`), so no earlier shape takes it back. Null where the cut doesn't fit the shape.
 */
export function splitPlacement(
    box: PlacedBox,
    cut: SplitCut,
): SplitPlacement | null {
    if (cut.kind === "line")
        return isLineKind(box) ? linePlacement(box, cut.k) : null;
    if (cut.kind === "ring") {
        const pieces = isRingBox(box) ? ringPieces(box, cut) : null;
        return pieces && piecesPlacement(box, pieces);
    }
    if (!isBoxKind(box)) return null;
    const pieces = boxPieces(box, cut);
    // An Outline box's pieces are Lines
    return pieces && piecesPlacement(box, pieces);
}

/** The kind a piece's line saves as: an Arc where it is one (a circle's pieces), else a Line */
const lineKindOf = (line: LineParams) =>
    isArcParams(line) ? arcShape : lineShape;

/** What `box`'s two pieces save: a shape of its kind, a Line or Arc, or loose marchers */
function piecesPlacement(
    box: PlacedBox,
    pieces: readonly [BoxPiece, BoxPiece],
): SplitPlacement {
    const recipeOf = (piece: BoxPiece): SplitPiece =>
        piece.line
            ? {
                  recipe: {
                      kind: lineKindOf(piece.line).id,
                      kindVersion: lineKindOf(piece.line).version,
                      params: { ...piece.line, spots: piece.spots },
                      orderMode: box.recipe.orderMode,
                      reverse: box.recipe.reverse,
                  },
                  members: [...piece.members],
              }
            : piece.params
              ? {
                    recipe: {
                        kind: box.recipe.kind,
                        kindVersion: box.recipe.kindVersion,
                        params: { ...piece.params, spots: piece.spots },
                        orderMode: box.recipe.orderMode,
                        reverse: box.recipe.reverse,
                    },
                    members: [...piece.members],
                }
              : { recipe: LOOSE, members: [...piece.members] };
    const first = recipeOf(pieces[0]);
    const second = recipeOf(pieces[1]);
    return { first, alongside: [second] };
}

type SplitPiece = Pick<ShapePlacement, "recipe" | "members">;

/** A line split after its first `k` spots along it */
function linePlacement(box: PlacedBox<LineParams>, k: number): SplitPlacement {
    const n = box.spots;
    // Each spot's place along the line: members name spots by index, the pieces by order along it
    const along = lineSpots(box.params, n)
        .map((spot, index) => ({ index, s: spot.s ?? 0 }))
        .sort((a, b) => a.s - b.s || a.index - b.index)
        .map((entry) => entry.index);
    const rank = new Map(along.map((index, r) => [index, r]));
    const pieces = splitLine(box.params, n, k);
    const placed = pieces.map((piece, i) => {
        const from = i === 0 ? 0 : k;
        const members: ShapeRecipeMember[] = box.recipe.members.flatMap((m) => {
            const r = rank.get(m.slot);
            if (r === undefined || r < from || r >= from + piece.spots)
                return [];
            return [{ ...m, slot: r - from }];
        });
        if (!piece.params)
            return members.length > 0 ? { recipe: LOOSE, members } : null;
        // Its own spots in order along it, so a member's renumbered place is its spot there
        const spots = lineSpots(piece.params, piece.spots);
        const order = spots
            .map((spot, index) => ({ index, s: spot.s ?? 0 }))
            .sort((a, b) => a.s - b.s || a.index - b.index)
            .map((entry) => entry.index);
        return {
            recipe: {
                kind: box.recipe.kind,
                kindVersion: box.recipe.kindVersion,
                params: { ...piece.params, spots: piece.spots },
                orderMode: box.recipe.orderMode,
                reverse: box.recipe.reverse,
            },
            // On its own spot: where it stands, except on a cut curve, which its piece can only
            // nearly follow (`splitLine`), so its marchers settle onto it
            members: members.map((m) => {
                const slot = order[m.slot]!;
                const spot = spots[slot]!;
                return { ...m, slot, x: spot.x, y: spot.y };
            }),
        };
    });
    const [first, ...rest] = placed;
    const empty = { recipe: LOOSE, members: [] };
    return {
        first: first ?? empty,
        alongside: rest.flatMap((piece) => (piece ? [piece] : [])),
    };
}

const failure = () =>
    tolgee.t("shapes.placed.splitError", "Couldn't split the shape");

/**
 * Splits placed shape `box` after its first `k` spots along it ({@link splitPlacement}) through
 * `writePlacement`, as one undo step: the first piece replaces the shape's recipe, the second is a
 * new one in the same move. It follows the rules editing a shape does (`commitBox`): on a later
 * page the shape is only carried onto, that page gets the pieces and earlier pages keep the whole.
 * Isolating a move, a shape from another move is refused, as Ungroup refuses it.
 *
 * It runs in the queue undo, redo and shape saves do, after what's queued before it.
 */
export function splitShape(
    box: PlacedBox,
    cut: SplitCut,
    queryClient: QueryClient,
): Promise<void> {
    const plan = planCanvasEdit();
    const beat = displayedBeat(useTimelineSelectionStore.getState());
    const isolated = useTimelineSelectionStore.getState().isolation?.timelineId;
    return queueHistoryStep(async () => {
        try {
            if (!plan.ok) {
                toastTimelineError(plan.error, failure());
                return;
            }
            await timelinePositionsSettled();
            await placedBoxesRead();
            // An edit saved just before may have given this page its own copy
            const stored = storedBox(box, beat);
            if (stored.kind !== box.kind || stored.spots !== box.spots) return;
            const carried = carriedOnto(plan, stored);
            if (
                !carried &&
                isolated !== undefined &&
                stored.recipe.timelineId !== isolated
            ) {
                toast.error(
                    tolgee.t(
                        "shapes.placed.splitIsolated",
                        "Split this shape outside isolation: it comes from an earlier page",
                    ),
                );
                return;
            }
            const split = splitPlacement(stored, cut);
            if (!split) return;
            const { first, alongside } = split;
            await writePlacement(
                {
                    ...first,
                    alongside,
                    replaces: stored.recipe,
                    // On a later page, that page gets the pieces even though nobody moves
                    setAll: carried,
                },
                queryClient,
                failure(),
                plan,
            );
            await timelinePositionsSettled();
            await placedBoxesRead();
        } catch (e) {
            console.error("Couldn't split the shape", e);
        }
    }, undefined);
}
