import { create } from "zustand";
import type { OrthographicCamera } from "three";
import type { FieldSize, FieldView } from "@/field/editor/view";
import type { FieldPoint, FieldPointer } from "@/field/editor/fieldEditor";
import { pointerKindOf } from "@/field/editor/pointerThresholds";

export type { FieldView } from "@/field/editor/view";

/**
 * The new field's view store: the one shared view (ADR 0005 D-2.4). The WebGL
 * camera, the field test API and the SVG overlay all read it, so they can't
 * drift apart. Navigation (`fieldNavigation.ts`) writes it, following the
 * rules in `src/field/editor/view.ts`.
 */
export type FieldViewState = FieldView & {
    /**
     * The zoom shown as 100% in the zoom controls: the zoom the field was last
     * centered at. Kept, so resizing the panes doesn't change the percentage.
     */
    baseZoom: number;
    /** A right- or middle-drag pan is in progress. */
    panning: boolean;
    /** The size of the field shown, in field units, for the pan limit. */
    field: FieldSize;
    /**
     * How the field is turned on screen, in quarter turns clockwise (`fieldViewTurns.ts`): 0 as
     * the audience sees it, 2 as the performers do (the front sideline at the top), 1 and 3 from
     * an end. It turns about the middle of the area shown (`field`). While it turns
     * (`setViewTurn`), {@link FieldViewState.angle} runs between the old turn and this one.
     */
    turn: QuarterTurns;
    /**
     * The angle the field is drawn at, in radians clockwise: `turn` quarter turns at rest, and in
     * between while it turns. It may run past a whole turn on the way; at rest it's exact.
     */
    angle: number;
};

/** Quarter turns clockwise on screen. */
export type QuarterTurns = 0 | 1 | 2 | 3;

/**
 * A view that may be turned: the store's. Pan and zoom place the field as drawn, turned, so the
 * pan limits, fitting and zooming at a point work on the area as drawn ({@link shownArea}); only
 * the field point a spot on screen shows changes ({@link shownPoint}, {@link fieldPointAt}).
 */
export type MaybeTurnedView = FieldView & {
    turn?: number;
    /** The angle drawn at, in radians clockwise; `turn` quarter turns when missing */
    angle?: number;
    field?: FieldSize;
};

const QUARTER = Math.PI / 2;

const quarterOf = (n: number) => (((n % 4) + 4) % 4) as QuarterTurns;

/**
 * The angle the view draws the field at, in radians clockwise on screen: its `angle` while it
 * turns, else its whole turns; 0 without a field to turn about.
 */
export function viewAngle(view: MaybeTurnedView): number {
    if (!view.field) return 0;
    return view.angle ?? turnOf(view) * QUARTER;
}

/** `angle` as whole quarter turns, when it is one (at rest); null part of the way round. */
function exactQuarter(angle: number): QuarterTurns | null {
    const k = angle / QUARTER;
    const whole = Math.round(k);
    return Math.abs(k - whole) < 1e-9 ? quarterOf(whole) : null;
}

/** The view's quarter turns, 0 to 3; 0 without a field to turn about. */
export const turnOf = (view: MaybeTurnedView): QuarterTurns =>
    view.field
        ? ((((Math.round(view.turn ?? 0) % 4) + 4) % 4) as QuarterTurns)
        : 0;

/** The middle of an area, in its units. */
const middleOf = (area: FieldSize) => ({
    x: area.width / 2,
    y: (area.top ?? 0) + area.height / 2,
});

/**
 * The area `field` takes on screen turned `turn` quarter turns, in drawn units: as it is, or
 * across and down swapped from 0 for a quarter turn. Pan limits and fitting work on it.
 */
export function shownArea(field: FieldSize, turn: number): FieldSize {
    return turn % 2 === 0
        ? field
        : { width: field.height, height: field.width, top: 0 };
}

/** `(x, y)` turned `turn` quarter turns clockwise on screen (y down): exact, no rounding. */
function rotate(turn: QuarterTurns, x: number, y: number) {
    switch (turn) {
        case 1:
            return { x: -y, y: x };
        case 2:
            return { x: -x, y: -y };
        case 3:
            return { x: y, y: -x };
        default:
            return { x, y };
    }
}

/** `(x, y)` turned `angle` radians clockwise on screen: exact at whole quarter turns. */
function rotateBy(angle: number, x: number, y: number) {
    const quarter = exactQuarter(angle);
    if (quarter !== null) return rotate(quarter, x, y);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Where the middle of the area is drawn at `angle`, in drawn units: the middle of
 * {@link shownArea} at a whole turn, and on the way from one to the next while turning.
 */
function shownMiddle(field: FieldSize, angle: number) {
    const k = angle / QUARTER;
    const below = Math.floor(k + 1e-9);
    const along = k - below;
    const a = middleOf(shownArea(field, quarterOf(below)));
    if (along < 1e-9) return a;
    const b = middleOf(shownArea(field, quarterOf(below + 1)));
    return { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along };
}

/**
 * Where a field point is drawn, in drawn units (field units turned with the view): turned about
 * the middle of the area onto the middle of {@link shownArea}. Unturned, the point itself.
 */
export function shownPoint(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    const angle = viewAngle(view);
    if (angle === 0) return { x, y };
    const from = middleOf(view.field!);
    const to = shownMiddle(view.field!, angle);
    const r = rotateBy(angle, x - from.x, y - from.y);
    return { x: to.x + r.x, y: to.y + r.y };
}

/** The field point drawn at `(x, y)` in drawn units: the inverse of {@link shownPoint}. */
export function fieldPointAt(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    const angle = viewAngle(view);
    if (angle === 0) return { x, y };
    const from = middleOf(view.field!);
    const to = shownMiddle(view.field!, angle);
    const r = rotateBy(-angle, x - to.x, y - to.y);
    return { x: from.x + r.x, y: from.y + r.y };
}

/** A direction on the field as drawn, turned with the view. */
export function shownDirection(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    return rotateBy(viewAngle(view), x, y);
}

/** The direction on the field that shows as `(x, y)` on screen, such as an arrow key's. */
export function fieldDirection(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    return rotateBy(-viewAngle(view), x, y);
}

/**
 * The angle, in radians clockwise on screen, that turns what's drawn in screen terms (text, an
 * icon, a marker's shape) so it reads upright under the turned camera: the view's turn undone.
 */
export const uprightAngle = (view: MaybeTurnedView): number => -viewAngle(view);

/** A field point's position in the element, in CSS pixels. */
export function fieldToElement(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    const p = shownPoint(view, x, y);
    return { x: view.panX + p.x * view.zoom, y: view.panY + p.y * view.zoom };
}

/** The field point at a position in the element, in CSS pixels: the inverse of {@link fieldToElement}. */
export function elementToField(
    view: MaybeTurnedView,
    x: number,
    y: number,
): { x: number; y: number } {
    return fieldPointAt(
        view,
        (x - view.panX) / view.zoom,
        (y - view.panY) / view.zoom,
    );
}

/**
 * The SVG transform that draws field units in the element: for overlays that draw in field
 * units under one transform, turned with the view.
 */
export function fieldSvgTransform(view: MaybeTurnedView): string {
    const base = `translate(${view.panX} ${view.panY}) scale(${view.zoom})`;
    const angle = viewAngle(view);
    if (angle === 0) return base;
    const from = middleOf(view.field!);
    const to = shownMiddle(view.field!, angle);
    const quarter = exactQuarter(angle);
    const degrees = quarter !== null ? quarter * 90 : (angle * 180) / Math.PI;
    return `${base} translate(${to.x} ${to.y}) rotate(${degrees}) translate(${-from.x} ${-from.y})`;
}

/** The parts of a pointer event the editor hears about. */
export type FieldPointerEvent = Pick<
    PointerEvent,
    | "clientX"
    | "clientY"
    | "button"
    | "pointerType"
    | "shiftKey"
    | "altKey"
    | "ctrlKey"
    | "metaKey"
> &
    Partial<Pick<PointerEvent, "type" | "buttons" | "getCoalescedEvents">>;

/**
 * A pointer event as the field editor hears it (ADR 0005 D-2): where it is on
 * `element` (the element the field draws into) and on the field, in the
 * current view, with its button, kind and modifiers.
 */
export function fieldPointerAt(
    element: Element,
    event: FieldPointerEvent,
): FieldPointer {
    const rect = element.getBoundingClientRect();
    const view = useFieldViewStore.getState();
    const screen = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
    };
    const samples = heldSamples(event, (e) =>
        elementToField(view, e.clientX - rect.left, e.clientY - rect.top),
    );
    return {
        field: elementToField(view, screen.x, screen.y),
        ...(samples ? { samples } : {}),
        screen,
        button: event.button,
        kind: pointerKindOf(event.pointerType),
        shift: event.shiftKey,
        alt: event.altKey,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
    };
}

/**
 * A held pointer's move, as every position the browser merged into it (#1430): it sends one
 * `pointermove` a frame, and a fast stroke between two frames is otherwise lost. Oldest first, the
 * move's own position last. Undefined when there's only the one (no button held, not a move, or
 * a browser without `getCoalescedEvents`, which isn't Baseline).
 */
function heldSamples(
    event: FieldPointerEvent,
    at: (e: Pick<PointerEvent, "clientX" | "clientY">) => FieldPoint,
): FieldPoint[] | undefined {
    if (event.type !== "pointermove" || !event.buttons) return undefined;
    const merged = event.getCoalescedEvents?.call(event);
    return merged && merged.length > 1 ? merged.map(at) : undefined;
}

/**
 * The orthographic camera bounds, in field units, that draw `view`. `top` is
 * less than `bottom` because field y grows downward on screen.
 */
export function cameraBounds(view: FieldView) {
    const { width, height, zoom, panX, panY } = view;
    return {
        left: -panX / zoom,
        right: (width - panX) / zoom,
        top: -panY / zoom,
        bottom: (height - panY) / zoom,
    };
}

/**
 * Points an orthographic camera at `view`. Turned, it sits over the middle of the area and is
 * turned about its view axis, with its bounds taken from the middle of the area as drawn.
 */
export function aimFieldCamera(
    camera: Pick<
        OrthographicCamera,
        "left" | "right" | "top" | "bottom" | "position" | "rotation"
    > & { updateProjectionMatrix(): void; updateMatrixWorld(): void },
    view: MaybeTurnedView,
): void {
    const bounds = cameraBounds(view);
    const angle = viewAngle(view);
    if (angle !== 0) {
        const from = middleOf(view.field!);
        const to = shownMiddle(view.field!, angle);
        camera.left = bounds.left - to.x;
        camera.right = bounds.right - to.x;
        camera.top = bounds.top - to.y;
        camera.bottom = bounds.bottom - to.y;
        camera.position.x = from.x;
        camera.position.y = from.y;
        // The projection runs y down (top < bottom), so turning the camera one way turns the
        // picture the other
        camera.rotation.z = -angle;
    } else {
        Object.assign(camera, bounds);
        camera.position.x = 0;
        camera.position.y = 0;
        camera.rotation.z = 0;
    }
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
}

export const useFieldViewStore = create<FieldViewState>(() => ({
    width: 0,
    height: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    baseZoom: 1,
    panning: false,
    field: { width: 0, height: 0 },
    turn: 0,
    angle: 0,
}));
