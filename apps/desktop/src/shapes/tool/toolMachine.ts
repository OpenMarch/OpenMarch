import {
    assignSlots,
    keepsOrder,
    NEW_SHAPE_ORDER,
    onAnyKind,
    orderFields,
    withPins,
    type AssignMarcher,
    type OrderChoice,
} from "../assign";
import { carryPivot, pivotOf, withPivot } from "../frame/pivot";
import { samePivot, type Pivot } from "../frame/frame";
import {
    centerPivot,
    dragShape,
    selectionAfter,
    selectionIn,
    shapeTargetAt,
    startShapeGesture,
    type ShapeGesture,
    type ShapeTarget,
} from "../frame/gestures";
import { gapPickAt } from "../distribute/outlineGap";
import type { ShapeContext, Slot, XY } from "../types";
import type { AnyToolKind, ClickedPoint, ToolEnv } from "./toolKind";
import {
    pencilPoints,
    STROKE_CLOSE_STEPS,
    clearOfEnd,
    strokeBends,
    strokeGap,
    type PencilPoint,
} from "../pencil/pencilStroke";
import type { FlipAxis } from "../frame/frame";
import {
    mirroredOf,
    movedBy,
    pointAfterMove,
    snapMirrorPoint,
    toggledMirror,
    withMirrorPoint,
    type Mirror,
    type MirrorAxes,
} from "./mirror";

/**
 * The shape tool's state machine (docs/timeline/research/shapes/06-box-v1.md,
 * 08-shape-system-ux.md). While the tool is open it owns every plain left press on the field, and
 * each press starts exactly one gesture:
 *
 * - on the shape (a handle, the rotate knob, just outside a corner, the center dot, its body):
 *   that gesture, the same as on a selected placed shape (`frame/gestures.ts`);
 * - anywhere else: draw a new shape, which replaces the open one.
 *
 * Releasing ends the gesture as one undo step. Who goes where is held during every gesture. Only
 * a fresh draw, a change in how many spots there are across or deep, or Recalculate (#429) works
 * it out again, by least travel (or, on a Line, the order picked: #528): stretching, moving, turning and flipping keep each marcher on
 * their own spot, so a turned or flipped form is the same form (owner, 2026-10-16).
 *
 * Every function is pure; `shapeToolStore.ts` holds the state.
 */

/** What undo steps between */
export interface ToolSnapshot {
    /** The kind of shape: picking another kind is a step too */
    readonly kind: AnyToolKind;
    /** Null until a shape is drawn */
    readonly params: unknown;
    /** The slot index for each marcher, in `marchers` order; null with no shape */
    readonly assignment: readonly number[] | null;
    /**
     * Who goes where on a kind with an order along it (#528): Least travel, Keep order or Reverse.
     * Kept through other kinds, which go by least travel.
     */
    readonly order: OrderChoice;
    /**
     * Who goes where picked by hand (09-who-goes-where.md): marcher (by index into
     * `marchers`) and slot pairs, laid over the order picked whenever it's worked out again
     * (`withPins`), later ones winning. A fresh draw or another kind starts without them. Absent
     * when none.
     */
    readonly pins?: readonly (readonly [marcher: number, slot: number])[];
    /**
     * Whether the pivot has been moved by hand (dragged, pulled out, double-clicked back to the
     * center or picked in the pivot menu) since the shape was drawn. Until it has, it is where the
     * kind put it, carried through turns, flips and edits however far it has come from where
     * the kind would start it now: a plain press on a handle under it takes the handle, and
     * picking another kind starts that kind's own pivot. Absent is not moved.
     */
    readonly pivotMoved?: boolean;
    /**
     * A paste mirrored through a point (Paste mirrored): while it's here the shape is its
     * source's mirror image, tied to the point (`mirror.ts`). Absent for any other shape, and once
     * anything but moving it or its point unties it ({@link keepMirror}).
     */
    readonly mirror?: Mirror;
}

export type Gesture =
    | {
          readonly type: "draw";
          readonly from: XY;
          readonly before: ToolSnapshot;
          /**
           * For a kind drawn by clicking points (#524): where the first point lands, should this
           * press be a click rather than a drag
           */
          readonly first?: XY;
          /**
           * For a kind that can be drawn freehand (`ToolKind.sketch`): the pointer's samples so
           * far, the press first. The drag draws straight until they bend (`strokeBends`), then
           * freehand through them
           */
          readonly sketch?: readonly XY[];
          /** The stroke has bent: it's drawn freehand to its release */
          readonly bent?: boolean;
      }
    /**
     * Clicking point after point (#524): it lasts from click to click, the pointer up between,
     * until Enter, a double-click or a click on the last point finishes it, or Escape. A
     * right-click, Backspace or undo takes the last point back ({@link removeLastPoint}).
     */
    | {
          readonly type: "points";
          readonly points: readonly ClickedPoint[];
          /** Where a click now would put the next point, landed: the preview's last point */
          readonly next: XY | null;
          /** The shape through `points`; undefined while they aren't one yet */
          readonly drawn: unknown;
          /** The shape through `points` and `next`: what adding it draws */
          readonly adding: unknown;
          /** The pointer is down: its release adds `next` */
          readonly pressed: boolean;
          /** The press is on the last point: its release finishes the line */
          readonly onLast: boolean;
          /**
           * The pointer is on the first point of three or more, and the kind can close: a click
           * closes the line (#529), as the preview shows
           */
          readonly onFirst?: boolean;
          /**
           * For a kind that can be drawn freehand (`ToolKind.sketch`): the pressed pointer's
           * samples, the press first. A drag that bends (`strokeBends`) draws on from the points
           * freehand; one that keeps straight adds a point where it's let go, as a click does
           */
          readonly stroke?: readonly XY[];
          /** The stroke has bent: it's drawn freehand to its release */
          readonly bent?: boolean;
          /** The bent stroke's points, after the clicked ones, and whether it closes the line */
          readonly drawnOn?: {
              readonly points: readonly ClickedPoint[];
              readonly closes: boolean;
          };
          /**
           * Where each stroke drawn on starts and ends in `points`, so taking back the last
           * point takes back a whole stroke ({@link removeLastPoint})
           */
          readonly strokes?: readonly {
              readonly from: number;
              readonly to: number;
          }[];
          readonly before: ToolSnapshot;
      }
    /** A number in the floating editor being dragged: the shape follows it live */
    | { readonly type: "edit"; readonly before: ToolSnapshot }
    /** A mirrored paste's mirror point being dragged: the shape follows it as its mirror image */
    | { readonly type: "mirror"; readonly before: ToolSnapshot }
    | (ShapeGesture & {
          readonly before: ToolSnapshot;
          /**
           * What a click here does instead of nothing: on an outline's spot between corners, the
           * shape with its gap moved there (#390)
           */
          readonly click?: unknown;
      });

export interface ToolState extends ToolSnapshot {
    /** In selection order, with where they stand when the tool opened */
    readonly marchers: readonly AssignMarcher[];
    /**
     * How many spots the shape has, which the host gives every kind function as `n`: a kind
     * never reads the selection. One per marcher for now; spots and who goes where stay separate
     * steps so a shape can later have spots nobody stands on (#358).
     */
    readonly spots: number;
    readonly gesture: Gesture | null;
    /**
     * The handle selected by a click, such as a Line's point showing its tangent bar (#557); null
     * or absent when none is. Not an undo step: undo, redo and a new shape clear it.
     */
    readonly selected?: string | null;
    /** Where the pointer is during a gesture, for the guides drawn by it */
    readonly pointer?: XY;
    readonly past: readonly ToolSnapshot[];
    readonly future: readonly ToolSnapshot[];
}

const HISTORY_LIMIT = 100;

export function openTool(
    kind: AnyToolKind,
    marchers: readonly AssignMarcher[],
): ToolState {
    return {
        kind,
        marchers,
        spots: marchers.length,
        params: null,
        assignment: null,
        // Keep order when the marchers all come from one placed Line (#528)
        order: keepsOrder(marchers) ? "keep" : NEW_SHAPE_ORDER,
        gesture: null,
        past: [],
        future: [],
    };
}

/**
 * A tool opened with a shape already drawn (#961): a copied picture pasted onto `marchers`, shown
 * as the open shape so it can be moved, turned and placed like one drawn here. Who goes where is
 * worked out on its spots; nothing is in its history, so undo has nothing to step back to.
 */
export function openDrawn(
    kind: AnyToolKind,
    marchers: readonly AssignMarcher[],
    params: unknown,
    ctx: ShapeContext,
    /** Whether its pivot was moved by hand, so it stays where it is */
    pivotMoved = false,
    /** Paste mirrored: the mirror `params` is the image of, which it stays tied to */
    mirror?: Mirror,
): ToolState {
    return reassign(
        {
            ...openTool(kind, marchers),
            params,
            pivotMoved,
            ...(mirror && { mirror }),
        },
        ctx,
    );
}

const snapshot = (s: ToolState): ToolSnapshot => ({
    kind: s.kind,
    params: s.params,
    assignment: s.assignment,
    order: s.order,
    // Always written, so going back to a snapshot without any drops them
    pins: s.pins,
    pivotMoved: s.pivotMoved,
    // Always written, so going back to a snapshot without one unties the shape
    mirror: s.mirror,
});

// Moved to assign.ts, where a placed shape reads it too
export { orderRefusal, type OrderRefusal } from "../assign";

/**
 * Whether Keep order is offered (#528): every selected marcher is a member of one placed Line.
 * Reverse is offered on any line.
 */
export const keepOrderOffered = (state: ToolState): boolean =>
    keepsOrder(state.marchers);

/**
 * Who goes where on the open shape, as its menu names it: its choice where the kind has it. On a
 * kind with no order along it (a box, a circle), a choice only a Line has (Keep order from the
 * marchers' order, or one picked on a Line before the kind was switched) gives way to a new
 * shape's own ({@link NEW_SHAPE_ORDER}).
 */
export const orderChoice = (
    state: Pick<ToolState, "kind" | "order">,
): OrderChoice =>
    state.kind.ordered || onAnyKind(state.order)
        ? state.order
        : NEW_SHAPE_ORDER;

/** Who goes where as the open shape works it out and saves it ({@link orderChoice}) */
export const orderOf = (state: Pick<ToolState, "kind" | "order">) =>
    orderFields(orderChoice(state));

/** The spots for the open shape, in the kind's order; empty before one is drawn */
export function slotsOf(state: ToolState, ctx: ShapeContext): Slot[] {
    if (state.params === null) return [];
    // Mid-gesture the spots only show where the shape is going: a spread drafts them (#439)
    return state.kind.shape.generate(
        state.params,
        state.spots,
        state.gesture ? { ...ctx, draft: true } : ctx,
    );
}

/**
 * Each assignment worked out by least travel, with the shape and marchers it was worked out for:
 * {@link canRecalculate} knows it can't change without solving again (#455)
 */
const solvedFor = new WeakMap<
    readonly number[],
    {
        params: unknown;
        marchers: ToolState["marchers"];
        ctx: ShapeContext;
        order: OrderChoice;
    }
>();

/**
 * Who goes where on the current shape: by least travel from where the marchers start, or in the
 * order picked on a kind with one ({@link orderOf})
 */
function reassign(state: ToolState, ctx: ShapeContext): ToolState {
    if (state.params === null) return { ...state, assignment: null };
    const slots = slotsOf(state, ctx);
    const { orderMode, reverse } = orderOf(state);
    const solved = assignSlots({
        kind: state.kind.shape,
        params: state.params,
        slots,
        marchers: state.marchers,
        mode: orderMode,
        reverse,
        ctx,
    });
    const assignment = state.pins?.length
        ? withPins(solved, state.pins, startsOf(state), slots).assignment
        : solved;
    if (assignment && !state.gesture)
        solvedFor.set(assignment, {
            params: state.params,
            marchers: state.marchers,
            ctx,
            order: state.order,
        });
    return { ...state, assignment };
}

function pushHistory(state: ToolState, before: ToolSnapshot): ToolState {
    return {
        ...state,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), before],
        future: [],
    };
}

/** What a press at `at` would do, for the hover cursor */
export function pressTarget(
    state: ToolState,
    at: XY,
    env: ToolEnv,
): ShapeTarget | { type: "draw" } {
    if (state.params === null) return { type: "draw" };
    if (state.mirror) {
        const target = shapeTargetAt(
            state.kind,
            state.params,
            state.spots,
            at,
            env,
            state.selected,
            state.pivotMoved ?? false,
        );
        return target ? { type: "move" } : { type: "draw" };
    }
    return (
        shapeTargetAt(
            state.kind,
            state.params,
            state.spots,
            at,
            env,
            state.selected,
            state.pivotMoved ?? false,
        ) ?? {
            type: "draw",
        }
    );
}

export function press(state: ToolState, at: XY, env: ToolEnv): ToolState {
    if (state.gesture?.type === "points")
        return pressPoint(state, state.gesture, at, env);
    if (state.gesture) return state;
    const before = snapshot(state);
    // A mirrored paste's mirror point wins over the shape under it: it's what the paste is about
    if (onMirrorPoint(state, at, env))
        return {
            ...state,
            gesture: { type: "mirror", before },
            pointer: at,
            selected: null,
        };
    const onShape =
        state.params === null
            ? null
            : startShapeGesture(
                  state.kind,
                  state.params,
                  state.spots,
                  at,
                  env,
                  state.selected,
                  state.pivotMoved ?? false,
              );
    // A mirrored paste only mirrors (owner on Paste mirrored). Off the paste, a press puts the
    // mirror point there and drags it: a click places it, with no drag needed (WCAG 2.5.7), and
    // nothing new is drawn
    if (state.mirror && !onShape) {
        const mirror = withMirrorPoint(state.mirror, snapMirrorPoint(at, env));
        return {
            ...state,
            gesture: { type: "mirror", before },
            pointer: at,
            selected: null,
            mirror,
            params:
                mirror === state.mirror
                    ? state.params
                    : mirroredOf(state.kind, state.spots, mirror),
        };
    }
    // A handle, the knob or the pivot under the press grabs the whole paste to move it, which
    // moves the point half as far
    if (state.mirror && onShape && onShape.type !== "move")
        return {
            ...state,
            gesture: { type: "move", base: state.params, grab: at, before },
            pointer: at,
        };
    const click =
        onShape?.type === "handle"
            ? (state.kind.clickHandle?.(
                  state.params,
                  state.spots,
                  onShape.key,
              ) ?? gapPickAt(state.kind, state.params, state.spots, at, env))
            : onShape?.type === "move"
              ? gapPickAt(state.kind, state.params, state.spots, at, env)
              : null;
    const gesture: Gesture = onShape
        ? { ...onShape, before, ...(click !== null ? { click } : {}) }
        : {
              type: "draw",
              // fine and the Snap toggle off draw from where the press is (owner on #453)
              from: env.snap ? env.gridSnap(at) : at,
              before,
              ...(state.kind.clickPoints
                  ? { first: state.kind.clickPoints.land([], at, env) }
                  : {}),
              // A kind that can be drawn freehand (a Line, a Curve) keeps the stroke's samples
              ...(state.kind.sketch ? { sketch: [at] } : {}),
          };
    return {
        ...state,
        gesture,
        pointer: at,
        // A new shape drawn has nothing selected
        ...(onShape ? {} : { selected: null }),
    };
}

type PointsGesture = Extract<Gesture, { type: "points" }>;

/** A press while clicking points: its release adds a point, or finishes on the last one */
function pressPoint(
    state: ToolState,
    g: PointsGesture,
    at: XY,
    env: ToolEnv,
): ToolState {
    const last = g.points.at(-1)!;
    const onLast = Math.hypot(at.x - last.x, at.y - last.y) <= env.hitRadius;
    // A press that closes the line on its first point is a click, never a stroke
    const strokes =
        state.kind.sketch !== undefined &&
        (onLast || !closesAt(state, g, at, env));
    return previewPoints(
        { ...state, pointer: at },
        {
            ...g,
            pressed: true,
            onLast,
            stroke: strokes ? [at] : undefined,
            bent: false,
            drawnOn: undefined,
        },
        at,
        env,
    );
}

/**
 * The points a stroke drawn on from clicked points adds (owner, Fable's option 3): the press
 * landed as a click there would be, unless it's on the last point or within a step of it, then
 * the stroke simplified as a path's is (`pencilPoints`), its end landed and a Corner, so a click
 * after it draws a straight leg as the path pen's does (owner). Whether it ends back by the first
 * point, closing the line.
 */
function strokeOn(
    state: ToolState,
    g: PointsGesture,
    stroke: readonly XY[],
    env: ToolEnv,
): { readonly points: readonly ClickedPoint[]; readonly closes: boolean } {
    const draw = state.kind.clickPoints!;
    const last = g.points.at(-1)!;
    const gap = strokeGap(env);
    const landed = draw.land(g.points, stroke[0]!, env);
    const start =
        g.onLast || Math.hypot(landed.x - last.x, landed.y - last.y) < gap
            ? null
            : landed;
    const before = start ? [...g.points, start] : g.points;
    const drawn = pencilPoints(before.at(-1)!, stroke, env);
    if (drawn.length === 0) return { points: before, closes: false };
    const xy = (p: readonly PencilPoint[]) => p.map(({ at }) => at);
    const end = draw.land(
        [...before, ...xy(drawn.slice(0, -1))],
        drawn.at(-1)!.at,
        env,
    );
    const first = before[0]!;
    // The points before the stroke's end keep clear of where it lands, or of the first point
    // when it closes the line (#1419)
    const around = xy(clearOfEnd(drawn.slice(0, -1), first, env));
    const closes =
        draw.close !== undefined &&
        before.length + around.length >= 2 &&
        Math.hypot(end.x - first.x, end.y - first.y) <=
            STROKE_CLOSE_STEPS * env.stepPx;
    return closes
        ? { points: [...before, ...around], closes }
        : {
              points: [
                  ...before,
                  ...xy(clearOfEnd(drawn.slice(0, -1), end, env)),
                  { ...end, tension: 0 },
              ],
              closes,
          };
}

/** The shape through the points clicked and a stroke drawn on from them */
function strokeShape(
    state: ToolState,
    { points, closes }: NonNullable<PointsGesture["drawnOn"]>,
    env: ToolEnv,
): unknown {
    const draw = state.kind.clickPoints!;
    return closes
        ? draw.close!(points, state.spots, env)
        : draw.draw(points, state.spots, env);
}

/** Whether a click at `at` would close the clicked points: on the first of three or more */
function closesAt(
    state: ToolState,
    g: PointsGesture,
    at: XY,
    env: ToolEnv,
): boolean {
    if (!state.kind.clickPoints?.close || g.points.length < 3) return false;
    const first = g.points[0]!;
    return Math.hypot(at.x - first.x, at.y - first.y) <= env.hitRadius;
}

/** The line through the points clicked and the one the pointer would add, shown as it'd be */
function previewPoints(
    state: ToolState,
    g: PointsGesture,
    at: XY,
    env: ToolEnv,
): ToolState {
    const draw = state.kind.clickPoints!;
    const next = draw.land(g.points, at, env);
    const drawn = draw.draw(g.points, state.spots, env);
    // On the first point, what a click there draws: the line closed
    const onFirst = closesAt(state, g, at, env);
    const adding = onFirst
        ? draw.close!(g.points, state.spots, env)
        : draw.draw([...g.points, next], state.spots, env);
    return {
        ...state,
        params: adding ?? drawn ?? g.before.params,
        gesture: { ...g, next, drawn, adding, onFirst },
    };
}

/**
 * Ends a run of clicked points (#524): Enter, a double-click or a click on the last point. The
 * line through them is one undo step, who goes where worked out; fewer than make a shape is the
 * same as Escape. Unchanged when no points are being clicked.
 */
export function finishPoints(state: ToolState, ctx: ShapeContext): ToolState {
    const g = state.gesture;
    if (g?.type !== "points") return state;
    if (g.drawn === undefined) return cancelGesture(state);
    return reassign(
        pushHistory(
            withoutPins({
                ...state,
                params: g.drawn,
                gesture: null,
                pivotMoved: false,
            }),
            g.before,
        ),
        ctx,
    );
}

/**
 * Takes back the last point clicked (owner, option A on #522): a right-click, Backspace or Delete,
 * or undo while clicking points. Points aren't undo steps until the line is finished, so each
 * press takes one off; the first point stays (Escape cancels the whole drawing). The preview
 * follows the pointer from the point before; a stroke taken back ends at the last point left
 * until the pointer moves, so the line shows it gone rather than still reaching where it ended
 * (owner, after a sim). Unchanged when no points are being clicked, the pointer is down, or only
 * the first is left.
 */
export function removeLastPoint(state: ToolState, env: ToolEnv): ToolState {
    const g = state.gesture;
    if (g?.type !== "points" || g.pressed || g.points.length < 2) return state;
    // A stroke drawn on is taken back whole, as it went on
    const stroke = g.strokes?.at(-1);
    const whole = stroke !== undefined && stroke.to === g.points.length;
    const points = g.points.slice(0, whole ? Math.max(1, stroke.from) : -1);
    return previewPoints(
        state,
        {
            ...g,
            points,
            onLast: false,
            ...(whole ? { strokes: g.strokes!.slice(0, -1) } : {}),
        },
        whole ? points.at(-1)! : (state.pointer ?? points.at(-1)!),
        env,
    );
}

/**
 * The pointer moved to `at`. `samples`: every position the move merged (#1430), oldest first and
 * `at` last, which a stroke drawn by hand takes; the rest reads `at` alone.
 */
export function pointerMove(
    state: ToolState,
    at: XY,
    env: ToolEnv,
    samples: readonly XY[] = [at],
): ToolState {
    const g = state.gesture;
    if (!g || g.type === "edit") return state;
    const n = state.spots;
    state = { ...state, pointer: at };
    if (g.type === "points") {
        if (!g.pressed || !g.stroke) return previewPoints(state, g, at, env);
        const stroke = [...g.stroke, ...samples];
        const bent = g.bent || strokeBends(stroke, env);
        // Bent: drawn on freehand from the points. Straight so far: a click where it's let go
        if (!bent) return previewPoints(state, { ...g, stroke }, at, env);
        const drawnOn = strokeOn(state, g, stroke, env);
        const params = strokeShape(state, drawnOn, env);
        return {
            ...state,
            params: params ?? g.drawn ?? g.before.params,
            gesture: { ...g, stroke, bent, drawnOn },
        };
    }
    if (g.type === "mirror") {
        if (!state.mirror) return state;
        const mirror = withMirrorPoint(state.mirror, snapMirrorPoint(at, env));
        return mirror === state.mirror
            ? state
            : { ...state, mirror, params: mirroredOf(state.kind, n, mirror) };
    }
    if (g.type === "draw" && g.sketch && state.kind.sketch) {
        const sketch = [...g.sketch, ...samples];
        const bent = g.bent || strokeBends(sketch, env);
        state = { ...state, gesture: { ...g, sketch, bent } };
        // Curved: drawn freehand. Too short to be a shape, the one being replaced shows until
        // the stroke is one
        if (bent) {
            const params = state.kind.sketch!(g.from, sketch, n, env);
            return { ...state, params: params ?? g.before.params };
        }
        // Straight so far: drawn as a straight drag, below
    }
    if (g.type === "draw") {
        // What this drag drew a moment ago, not the shape it replaces
        const previous =
            state.params !== g.before.params ? state.params : undefined;
        const params = state.kind.draw(g.from, at, n, env, previous);
        // Too short to be a shape: the one being replaced shows until the drag is one
        return params === undefined
            ? { ...state, params: g.before.params }
            : { ...state, params };
    }
    return { ...state, params: dragShape(state.kind, n, g, at, env) };
}

/**
 * Ends the gesture: one undo step if it changed anything, and who goes where worked out again. A
 * double click on the pivot sends it back to the center (#350), and on a handle does what its kind
 * says (a Line's point switches between corner and smooth, #557); a click on an outline's spot
 * between corners moves its gap there (#390). A click on a handle that selects selects it
 * (`selectionAfter`).
 */
export function release(
    state: ToolState,
    ctx: ShapeContext,
    click?: { readonly double: boolean } | null,
): ToolState {
    const g = state.gesture;
    if (!g) return state;
    if (g.type === "points") return releasePoint(state, g, ctx, click);
    // The mirror point let go: one undo step where it moved. Each marcher keeps their spot, as
    // when the shape is moved or flipped
    if (g.type === "mirror") {
        const ended: ToolState = { ...state, gesture: null };
        return state.mirror === g.before.mirror
            ? { ...ended, params: g.before.params }
            : pushHistory(ended, g.before);
    }
    // Nothing drawn by a kind drawn by clicking: the press was its first point (#524)
    if (
        g.type === "draw" &&
        g.first !== undefined &&
        state.params === g.before.params
    )
        return {
            ...state,
            gesture: {
                type: "points",
                points: [g.first],
                next: null,
                drawn: undefined,
                adding: undefined,
                pressed: false,
                onLast: false,
                before: g.before,
            },
        };
    if (click?.double && g.type !== "draw" && g.type !== "edit") {
        const doubled =
            g.type === "handle"
                ? (state.kind.doubleClickHandle?.(g.base, state.spots, g.key) ??
                  null)
                : null;
        const changed = doubled ?? centerPivot(g);
        if (changed !== null) state = { ...state, params: changed };
    } else if (click && "click" in g && g.click !== undefined)
        // A click moves nothing else, even if the pointer slipped a little
        state = { ...state, params: g.click };
    // The pivot let go where it was (a jitter, or dragged off and back) moves nothing: it isn't
    // moved by hand, and there's nothing to undo
    if (
        g.type === "pivot" &&
        state.params !== g.before.params &&
        samePivot(pivotOf(state.params), pivotOf(g.before.params))
    )
        state = { ...state, params: g.before.params };
    const ended: ToolState = {
        ...state,
        gesture: null,
        // A new shape's pivot is where its kind puts it; one dragged or double-clicked is moved
        ...(g.type === "draw" &&
            state.params !== g.before.params && { pivotMoved: false }),
        ...(g.type === "pivot" &&
            state.params !== g.before.params && { pivotMoved: true }),
        ...(g.type === "draw" || g.type === "edit"
            ? {}
            : {
                  // Only a handle the shape still has
                  selected: selectionIn(
                      state.kind,
                      state.params,
                      state.spots,
                      selectionAfter(
                          state.kind,
                          state.spots,
                          g,
                          click,
                          state.selected,
                          state.params,
                      ),
                  ),
              }),
    };
    if (state.params === g.before.params) return ended;
    const next = pushHistory(ended, g.before);
    if (g.type === "draw") return reassign(withoutPins(next), ctx);
    return holdsSpots(state, g.before.params, ctx) ? next : reassign(next, ctx);
}

/** A click while clicking points: a point added, or the line finished */
function releasePoint(
    state: ToolState,
    g: PointsGesture,
    ctx: ShapeContext,
    click?: { readonly double: boolean } | null,
): ToolState {
    if (!g.pressed) return state;
    // A stroke drawn on from the points: they go on from its end, or it closed the line
    if (g.drawnOn) {
        const { points, closes } = g.drawnOn;
        if (closes)
            return reassign(
                pushHistory(
                    {
                        ...state,
                        params: state.params,
                        gesture: null,
                        pivotMoved: false,
                    },
                    g.before,
                ),
                ctx,
            );
        return {
            ...state,
            gesture: {
                ...g,
                points,
                drawn: state.params,
                adding: state.params,
                next: points.at(-1)!,
                pressed: false,
                onLast: false,
                stroke: undefined,
                bent: false,
                drawnOn: undefined,
                strokes: [
                    ...(g.strokes ?? []),
                    { from: g.points.length, to: points.length },
                ],
            },
        };
    }
    // A click on the first point closes the line and finishes it (#529)
    if (g.onFirst && !g.onLast && g.adding !== undefined)
        return reassign(
            pushHistory(
                {
                    ...state,
                    params: g.adding,
                    gesture: null,
                    pivotMoved: false,
                },
                g.before,
            ),
            ctx,
        );
    if (click?.double || g.onLast || g.next === null)
        return finishPoints(state, ctx);
    const last = g.points.at(-1)!;
    // Landed on the last point: the same as clicking it
    if (g.next.x === last.x && g.next.y === last.y)
        return finishPoints(state, ctx);
    return {
        ...state,
        gesture: {
            ...g,
            points: [...g.points, g.next],
            drawn: g.adding,
            pressed: false,
            onLast: false,
        },
    };
}

/**
 * Whether each marcher can keep their spot going from `before` to the open shape: there is an
 * assignment, and the spots are the same ones, moved (the same count, laid out the same way)
 */
function holdsSpots(
    state: ToolState,
    before: unknown,
    ctx: ShapeContext,
): boolean {
    if (!state.assignment || before === null || state.params === null)
        return false;
    const n = state.spots;
    const was = state.kind.shape.generate(before, n, ctx);
    const now = slotsOf(state, ctx);
    if (was.length !== now.length) return false;
    // The same lattice: each spot keeps its row and file
    return was.every((s, i) => s.row === now[i]!.row && s.col === now[i]!.col);
}

/** Whether a press at `at` takes a mirrored paste's mirror point */
export function onMirrorPoint(state: ToolState, at: XY, env: ToolEnv): boolean {
    const point = state.mirror?.point;
    return (
        point !== undefined &&
        state.params !== null &&
        Math.hypot(at.x - point.x, at.y - point.y) <= env.hitRadius
    );
}

/**
 * A mirrored paste switched side to side (`across`) or front to back (`deep`): it shows its
 * source mirrored the new way through the same point. One undo step; each marcher keeps their
 * spot, as a flip keeps them. Unchanged for a shape that isn't a mirrored paste.
 */
export function toggleMirror(state: ToolState, axis: FlipAxis): ToolState {
    if (!state.mirror || state.gesture || state.params === null) return state;
    let mirror = toggledMirror(state.mirror, axis);
    // It always mirrors some way: switching off the last way on switches to the other one
    if (!mirror.across && !mirror.deep)
        mirror = toggledMirror(mirror, axis === "across" ? "deep" : "across");
    return pushHistory(
        {
            ...state,
            mirror,
            params: mirroredOf(state.kind, state.spots, mirror),
        },
        snapshot(state),
    );
}

/**
 * A mirrored paste set to mirror the ways `axes` say (the floating editor's Mirror choice): side
 * to side, front to back or both, through the same point. One undo step; each marcher keeps their
 * spot. Unchanged for neither, the ways it mirrors already, or a shape that isn't a mirrored paste.
 */
export function setMirrorAxes(state: ToolState, axes: MirrorAxes): ToolState {
    const was = state.mirror;
    if (!was || state.gesture || state.params === null) return state;
    if (!axes.across && !axes.deep) return state;
    if (was.across === axes.across && was.deep === axes.deep) return state;
    const mirror: Mirror = { ...was, across: axes.across, deep: axes.deep };
    return pushHistory(
        {
            ...state,
            mirror,
            params: mirroredOf(state.kind, state.spots, mirror),
        },
        snapshot(state),
    );
}

/**
 * `after`, a change of the open shape `before`, kept tied to its mirror (Paste mirrored). The
 * mirror itself changed (its point dragged, a direction switched, an undo): as it is. The shape
 * only moved (dragged, its center dot, a nudge key): the mirror point follows half as far along
 * the ways it mirrors, and the shape is its mirror image again, so it stays level with the copy
 * along a way it doesn't mirror. Anything else (a turn, a resize, a number, another kind) unties
 * it, and it's an ordinary open shape from there.
 */
export function keepMirror(before: ToolState, after: ToolState): ToolState {
    const mirror = after.mirror;
    if (!mirror || mirror !== before.mirror) return after;
    if (
        after.params === before.params &&
        after.kind === before.kind &&
        after.spots === before.spots
    )
        return after;
    const untied: ToolState = { ...after, mirror: undefined };
    if (
        after.kind !== before.kind ||
        after.spots !== before.spots ||
        after.params === null ||
        before.params === null ||
        (!mirror.across && !mirror.deep)
    )
        return untied;
    const by = movedBy(after.kind, before.params, after.params, after.spots);
    if (!by) return untied;
    const moved = withMirrorPoint(mirror, pointAfterMove(mirror, by));
    // Moved only along a way it doesn't mirror: nothing changes, and a key leaves no undo step
    if (moved === mirror)
        return after.gesture
            ? { ...after, params: before.params, mirror }
            : before;
    return {
        ...after,
        mirror: moved,
        params: mirroredOf(after.kind, after.spots, moved),
    };
}

/**
 * A mirrored paste's mirror point moved `by` (an arrow key, as a marcher is nudged): the paste
 * shows its source mirrored through where it lands, on the half-step grid with `env.snap`. One
 * undo step; each marcher keeps their spot. Unchanged for a shape that isn't a mirrored paste.
 */
export function nudgeMirrorPoint(
    state: ToolState,
    by: XY,
    env: ToolEnv,
): ToolState {
    if (!state.mirror || state.gesture || state.params === null) return state;
    const at = {
        x: state.mirror.point.x + by.x,
        y: state.mirror.point.y + by.y,
    };
    const mirror = withMirrorPoint(
        state.mirror,
        env.snap ? env.gridSnap(at) : at,
    );
    if (mirror === state.mirror) return state;
    return pushHistory(
        {
            ...state,
            mirror,
            params: mirroredOf(state.kind, state.spots, mirror),
        },
        snapshot(state),
    );
}

/** Escape with a handle selected (#557): nothing selected. Unchanged when nothing is. */
export function clearSelection(state: ToolState): ToolState {
    return state.selected ? { ...state, selected: null } : state;
}

/**
 * A press lost before its release (a second finger landed to pan, the window lost focus): while
 * clicking points only that press is dropped, and the points already down stay (tablet 1.4); any
 * other gesture goes back as {@link cancelGesture} does
 */
export function losePress(state: ToolState): ToolState {
    const g = state.gesture;
    if (g?.type !== "points") return cancelGesture(state);
    if (!g.pressed) return state;
    return { ...state, gesture: { ...g, pressed: false, onLast: false } };
}

/** Escape during a gesture: everything as it was at the press */
export function cancelGesture(state: ToolState): ToolState {
    const g = state.gesture;
    if (!g) return state;
    return { ...state, ...g.before, gesture: null };
}

/**
 * A change from outside the pointer (the floating editor, the ⋯ row, the nudge keys): one undo
 * step. Who goes where is kept when the spots are the same ones moved (a spacing, a turn, a
 * flip) and worked out again when they aren't (a new count across)
 */
export function edit(
    state: ToolState,
    params: unknown,
    ctx: ShapeContext,
): ToolState {
    if (state.gesture || params === state.params) return state;
    params = carryPivot(state.params, params);
    const selected = selectionIn(
        state.kind,
        params,
        state.spots,
        state.selected,
    );
    const next = pushHistory({ ...state, params, selected }, snapshot(state));
    return holdsSpots(next, state.params, ctx) ? next : reassign(next, ctx);
}

/**
 * Entry `value` of handle `key`'s right-click menu picked (#569): an {@link edit} (one undo step
 * when the shape changed), then the handle the kind selects after it, when it says
 */
export function pickMenu(
    state: ToolState,
    key: string,
    value: string,
    ctx: ShapeContext,
    env: ToolEnv,
): ToolState {
    if (state.gesture || state.params === null) return state;
    const out = state.kind.menu?.pick(
        state.params,
        state.spots,
        key,
        value,
        env,
    );
    if (!out) return state;
    const next = edit(state, out.params, ctx);
    if (out.selected === undefined) return next;
    const selected = selectionIn(
        state.kind,
        next.params,
        state.spots,
        out.selected,
    );
    return selected === (next.selected ?? null) ? next : { ...next, selected };
}

/** A number's drag starts: the shape follows {@link previewEdit} until {@link release} */
export function beginEdit(state: ToolState): ToolState {
    if (state.gesture || state.params === null) return state;
    return { ...state, gesture: { type: "edit", before: snapshot(state) } };
}

/** The shape as the dragged number has it, who goes where held */
export function previewEdit(state: ToolState, params: unknown): ToolState {
    if (state.gesture?.type !== "edit" || params === state.params) return state;
    return { ...state, params: carryPivot(state.params, params) };
}

/**
 * Picking `kind` with the tool open (#344): before anything is drawn it is simply the kind drawn
 * next. A drawn shape turns into `kind` keeping its frame (center, size, turn, flip and pivot),
 * so forms can be compared in place, and who goes where is worked out again on the new spots. One
 * undo step.
 */
export function switchKind(
    state: ToolState,
    kind: AnyToolKind,
    ctx: ShapeContext,
    env: ToolEnv,
): ToolState {
    if (state.gesture || kind === state.kind) return state;
    if (state.params === null) return { ...state, kind };
    const n = state.spots;
    // The pivot too, where it was moved by hand: it sits on the frame. One the kind put there
    // goes to where the new kind starts its own (a Line's leftmost end, owner on #596)
    const made = kind.fromFrame(state.kind.frameOf(state.params, n), n, env);
    const params = state.pivotMoved
        ? withPivot(made, pivotOf(state.params))
        : made;
    return reassign(
        pushHistory(
            withoutPins({ ...state, kind, params, selected: null }),
            snapshot(state),
        ),
        ctx,
    );
}

/**
 * The pivot picked in the pivot menu: moved by hand, so it stays where it's put (a plain press on
 * a handle under it takes the pivot). One undo step, as any edit.
 */
export function pickPivot(
    state: ToolState,
    pivot: Pivot,
    ctx: ShapeContext,
): ToolState {
    if (state.params === null || state.gesture) return state;
    const picked = edit(state, withPivot(state.params, pivot), ctx);
    return picked === state ? state : { ...picked, pivotMoved: true };
}

/**
 * Picks who goes where on a kind with an order (#528): Least travel, Keep order or Reverse, worked
 * out at once as one undo step. Nothing happens for the choice there already.
 */
export function setOrder(
    state: ToolState,
    order: OrderChoice,
    ctx: ShapeContext,
): ToolState {
    if (state.gesture || order === state.order) return state;
    // An option picked leaves By hand: who goes where is that option's again
    return reassign(
        pushHistory({ ...withoutPins(state), order }, snapshot(state)),
        ctx,
    );
}

/**
 * Recalculate who goes where (#429): the shape's marchers on its spots by least travel from where
 * they come from (or in the order picked, #528), as one undo step. Moving, turning and flipping keep the assignment (the
 * default); this is the one button that works it out again. Unchanged when it's already that.
 */
export function recalculate(state: ToolState, ctx: ShapeContext): ToolState {
    if (state.gesture || !canRecalculate(state, ctx)) return state;
    return reassign(pushHistory(state, snapshot(state)), ctx);
}

/**
 * The marchers' order set by hand (Set order; 09-who-goes-where.md), read after the shape opened:
 * each marcher's place in `order` (ids, first to last) becomes its place along a line, so Keep
 * order, Reverse and Inside out follow it. Unless the writer has picked an order, it goes on Keep
 * order, as a shape opened on a placed Line does. Not an undo step: it's what the marchers were. Unchanged
 * when any marcher already has a place along a line, or `order` isn't exactly these marchers.
 */
export function takeHandOrder(
    state: ToolState,
    order: readonly number[],
    ctx: ShapeContext,
): ToolState {
    if (state.marchers.some((m) => m.along !== undefined)) return state;
    const place = new Map(order.map((id, i) => [id, i]));
    if (
        place.size !== state.marchers.length ||
        !state.marchers.every((m) => place.has(m.id))
    )
        return state;
    // Keep order unless the writer has picked an order: they only ever had a new shape's own
    const unpicked =
        state.order === NEW_SHAPE_ORDER &&
        !state.pins?.length &&
        state.past.every((p) => p.order === NEW_SHAPE_ORDER) &&
        !state.gesture;
    const next: ToolState = {
        ...state,
        marchers: state.marchers.map((m) => ({
            ...m,
            along: place.get(m.id)!,
        })),
        order: unpicked ? "keep" : state.order,
    };
    return next.order !== state.order && next.params !== null && !next.gesture
        ? reassign(next, ctx)
        : next;
}

/**
 * The state without hand picks: a fresh draw or another kind starts over, and By hand goes back
 * to a new shape's own choice ({@link NEW_SHAPE_ORDER})
 */
const withoutPins = (state: ToolState): ToolState =>
    state.pins || state.order === "hand"
        ? {
              ...state,
              pins: undefined,
              order: state.order === "hand" ? NEW_SHAPE_ORDER : state.order,
          }
        : state;

/**
 * Who goes where picked by hand (09-who-goes-where.md): each marcher (by index into `marchers`)
 * on its slot, everyone else kept where they are unless a pick took their spot (those bumped share
 * the spots left by least travel). The shape goes By hand (owner, 2026-11-30: its own setting, so
 * Recalculate can't undo it): everyone is held where they now stand, until an option is picked.
 * One undo step. Unchanged with nothing drawn, a gesture under way, or no pairs.
 */
export function pinPairs(
    state: ToolState,
    pairs: readonly (readonly [marcher: number, slot: number])[],
    ctx: ShapeContext,
): ToolState {
    if (state.gesture || state.params === null || !state.assignment)
        return state;
    // A pick that matches the spot the answer gives is kept too: another answer mustn't move it
    const fresh = pairs.filter(
        ([m, slot]) =>
            m >= 0 &&
            m < state.marchers.length &&
            slot >= 0 &&
            slot < state.spots,
    );
    if (fresh.length === 0) return state;
    // Pairs already standing that way, already By hand: nothing changes, so no empty undo step
    if (
        state.order === "hand" &&
        fresh.every(([m, slot]) => state.assignment![m] === slot)
    )
        return state;
    const { assignment } = withPins(
        state.assignment,
        fresh,
        startsOf(state),
        slotsOf(state, ctx),
    );
    return pushHistory(
        {
            ...state,
            assignment,
            pins: assignment.map((slot, m) => [m, slot] as const),
            order: "hand",
        },
        snapshot(state),
    );
}

/**
 * An option chosen while picking by hand (09-who-goes-where.md, 2026-12-05): everyone laid out by
 * `order` again and held there, the shape staying By hand. One undo step. Unchanged with nothing
 * drawn, a gesture under way, or when everyone already stands that way By hand.
 */
export function layOutByHand(
    state: ToolState,
    order: OrderChoice,
    ctx: ShapeContext,
): ToolState {
    if (state.gesture || state.params === null || order === "hand")
        return state;
    const solved = reassign({ ...withoutPins(state), order }, ctx).assignment;
    if (!solved) return state;
    if (
        state.order === "hand" &&
        solved.every((slot, m) => state.assignment?.[m] === slot)
    )
        return state;
    return pushHistory(
        {
            ...state,
            assignment: solved,
            pins: solved.map((slot, m) => [m, slot] as const),
            order: "hand",
        },
        snapshot(state),
    );
}

/**
 * Every hand pick dropped: who goes where worked out again by the order picked, as one
 * undo step. Unchanged when there are none.
 */
export function clearPins(state: ToolState, ctx: ShapeContext): ToolState {
    if (state.gesture || !state.pins?.length) return state;
    return reassign(pushHistory(withoutPins(state), snapshot(state)), ctx);
}

/** Whether {@link recalculate} would change who goes where */
export function canRecalculate(state: ToolState, ctx: ShapeContext): boolean {
    if (state.params === null || !state.assignment) return false;
    const solved = solvedFor.get(state.assignment);
    if (
        solved !== undefined &&
        solved.params === state.params &&
        solved.marchers === state.marchers &&
        solved.ctx === ctx &&
        solved.order === state.order
    )
        return false;
    const fresh = reassign(state, ctx).assignment;
    return !!fresh && fresh.some((slot, i) => slot !== state.assignment![i]);
}

export function undo(state: ToolState): ToolState {
    const previous = state.past.at(-1);
    if (state.gesture || !previous) return state;
    return {
        ...state,
        ...previous,
        selected: null,
        past: state.past.slice(0, -1),
        future: [...state.future, snapshot(state)],
    };
}

export function redo(state: ToolState): ToolState {
    const next = state.future.at(-1);
    if (state.gesture || !next) return state;
    return {
        ...state,
        ...next,
        selected: null,
        past: [...state.past, snapshot(state)],
        future: state.future.slice(0, -1),
    };
}

/**
 * Where each marcher starts the move, in `marchers` order: their position at the start flag, or
 * where they stand when that's the same (at home, beat 0, the home spots). The open shape is
 * measured from here (spec #344): the hollow rings, the walks and least travel all start here.
 */
export function startsOf(state: ToolState): XY[] {
    return state.marchers.map(startOf);
}

const startOf = (m: AssignMarcher): XY => m.from ?? m.at;

/**
 * Where each marcher goes, from their start (`startsOf`), in `marchers` order; empty until a
 * shape is drawn and released
 */
export function targetsOf(
    state: ToolState,
    ctx: ShapeContext,
): { id: number; from: XY; to: XY; slot: number }[] {
    if (state.params === null || !state.assignment) return [];
    const slots = slotsOf(state, ctx);
    return state.marchers.map((m, i) => {
        const slot = state.assignment![i]!;
        return { id: m.id, from: startOf(m), to: slots[slot]!, slot };
    });
}
