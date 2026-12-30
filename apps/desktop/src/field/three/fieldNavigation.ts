import { isPreviewMode } from "@/stores/PreviewModeStore";
import { useInputModeStore } from "@/stores/InputModeStore";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { rulerPx } from "@/field/editMode/lines";
import { OUTSIDE_LABEL_ROOM } from "@/field/fieldPlan";
import {
    baseZoom as fitZoom,
    centerAtBase,
    TURNED_FIT_MARGIN,
    clampPan,
    clampZoom,
    fieldEditFit,
    previewFit,
    isPanButton,
    panBy,
    viewBetween,
    wheel,
    zoomAt,
    type ElementPoint,
    type FieldSize,
    type FieldView,
    type NavigationSettings,
} from "@/field/editor/view";
import { SpringValue } from "@react-spring/web";
import type { ZoomControlsCanvas } from "@/components/canvas/CanvasZoomControls";
import { isMacPlatform } from "@/shortcuts/platform";
import {
    elementToField,
    shownArea,
    shownPoint,
    useFieldViewStore,
    type FieldViewState,
    type QuarterTurns,
} from "./fieldView";
import { currentQualitySettings } from "./useFieldQuality";

/**
 * The new field's navigation input: turns wheel and pointer events on the
 * field into view changes, by the rules in `src/field/editor/view.ts`,
 * and writes them to the view store. The thin DOM side of #194.
 */

const view = () => useFieldViewStore.getState();

/** The area the pan limits and fits work on: the field and its strips as drawn, turned */
const shown = () => {
    const { field, turn } = view();
    return shownArea(field, turn);
};

/** The user has moved the view since it was last centered. */
let navigated = false;

/**
 * The Edit field mode (#824) holds the field still, fitted inside its rulers: wheel, pan drags,
 * pinches and app actions that move the view do nothing while it's on.
 */
const viewLocked = () => fieldEditMode.isActive();

/** Moves the view to `next` for the user. */
function navigate(next: FieldView) {
    if (viewLocked()) return;
    // A turn under way lands; this input was worked out for the angle on the way, so it's dropped
    if (turning) {
        finishTurn();
        return;
    }
    // The user's own navigation stops a glide where it is
    stopGlide();
    navigated = true;
    useFieldViewStore.setState(next);
}

/**
 * Moves the view to `next` for the user, within the zoom and pan limits. App
 * actions that move the view (zoom to collisions) go through here too.
 */
export function setView(next: FieldView) {
    const { width, height, zoom, panX, panY } = clampPan(
        { ...next, zoom: clampZoom(next.zoom) },
        shown(),
    );
    navigate({ width, height, zoom, panX, panY });
}

const QUARTER = Math.PI / 2;

/** The spring a turn of the field runs on: 0 where it began, 1 turned (`setViewTurn`). */
const turnSpring = new SpringValue(0);

/** A turn a little slower than the glide, so the eye can follow the field round */
const TURN_CONFIG = { tension: 200, friction: 28, clamp: true };

/** The turn under way: how to land it at once. */
let turning: { id: number; land: () => void } | null = null;
let turns = 0;

/** Lands a turn under way at its end at once: any navigation, or another turn, does. */
function finishTurn() {
    const under = turning;
    if (!under) return;
    turning = null;
    turnSpring.stop();
    under.land();
}

/** Room round the fitted field: more while turned, for the audience mark past the front labels */
const fitMargin = (turn: number) =>
    turn === 0 ? undefined : TURNED_FIT_MARGIN;

/** Where a turn to `turn` lands from `now`: fitted again if it was at its fit, else round its middle */
function turnLanding(now: FieldViewState, turn: QuarterTurns) {
    const area = shownArea(now.field, turn);
    const middle = elementToField(now, now.width / 2, now.height / 2);
    const fit = navigated ? null : fittedView(area, turn);
    const zoom = fit?.zoom ?? now.zoom;
    const landed = { ...now, turn, angle: turn * QUARTER, zoom };
    const endMiddle = fit
        ? elementToField({ ...landed, ...fit }, now.width / 2, now.height / 2)
        : middle;
    const at = shownPoint(landed, endMiddle.x, endMiddle.y);
    const end = clampPan(
        {
            ...landed,
            panX: now.width / 2 - at.x * zoom,
            panY: now.height / 2 - at.y * zoom,
        },
        area,
    );
    const baseZoom =
        fit?.zoom ?? fitZoom(now.width, now.height, area, fitMargin(turn));
    return { middle, endMiddle, zoom, end, baseZoom };
}

/**
 * Turns the field on screen to `turn` quarter turns clockwise (`fieldViewTurns.ts`), the short
 * way round (a half turn goes clockwise). A field still at its fit is fitted again, turned;
 * otherwise the zoom and the field point in the middle of the pane stay. 100% in the zoom
 * controls is the turned field's fit. With `animate` it turns smoothly, the labels upright all
 * the way, unless motion is reduced or the field is in its low-quality mode.
 */
export function setViewTurn(turn: QuarterTurns, { animate = false } = {}) {
    finishTurn();
    const now = view();
    if (now.turn === turn) return;
    // The short way round: three quarters clockwise is one back
    const ahead = (((turn - now.turn) % 4) + 4) % 4;
    const toAngle = now.angle + (ahead === 3 ? -1 : ahead) * QUARTER;
    const restAngle = turn * QUARTER;
    if (now.width <= 0 || now.height <= 0 || now.field.width <= 0) {
        useFieldViewStore.setState({ turn, angle: restAngle });
        return;
    }
    stopGlide();
    const { middle, endMiddle, zoom, end, baseZoom } = turnLanding(now, turn);
    const land = () =>
        useFieldViewStore.setState({
            turn,
            angle: restAngle,
            zoom,
            panX: end.panX,
            panY: end.panY,
            baseZoom,
        });
    if (
        !animate ||
        prefersReducedMotion() ||
        !currentQualitySettings().animateView
    ) {
        land();
        return;
    }
    // On the way: the angle, the zoom and the field point in the middle of the pane all move
    // from where they were to where they land, and the pan follows from them
    const fromAngle = now.angle;
    const fromZoom = now.zoom;
    const id = ++turns;
    turning = { id, land };
    useFieldViewStore.setState({ turn, baseZoom });
    const along = (t: number) => {
        const { width, height, field } = view();
        const angle = fromAngle + (toAngle - fromAngle) * t;
        const z = fromZoom * Math.pow(zoom / fromZoom, t);
        const m = {
            x: middle.x + (endMiddle.x - middle.x) * t,
            y: middle.y + (endMiddle.y - middle.y) * t,
        };
        const p = shownPoint({ ...now, field, angle }, m.x, m.y);
        useFieldViewStore.setState({
            angle,
            zoom: z,
            panX: width / 2 - p.x * z,
            panY: height / 2 - p.y * z,
        });
    };
    turnSpring.set(0);
    void turnSpring.start({
        to: 1,
        config: TURN_CONFIG,
        onChange: () => {
            if (turning?.id === id) along(turnSpring.get());
        },
        onRest: () => {
            if (turning?.id !== id) return;
            turning = null;
            land();
        },
    });
}

/**
 * The field fitted for the mode the app is in, in the field's pane as it is
 * now: in Preview, Preview's own fit; otherwise the whole field centered with
 * a margin. Either is 100% in the zoom controls. Null before the pane has a
 * size.
 */
function fittedView(
    field: FieldSize = shown(),
    turn: number = view().turn,
): FieldView | null {
    const { width, height } = view();
    if (width <= 0 || height <= 0) return null;
    if (viewLocked()) {
        const touch = useInputModeStore.getState().mode === "touch";
        // The labels outside the field show too (owner: "zoom out so I can see all of the labels")
        return fieldEditFit(
            width,
            height,
            field,
            rulerPx(touch),
            OUTSIDE_LABEL_ROOM,
        );
    }
    if (isPreviewMode())
        return previewFit(
            { width, height, zoom: 1, panX: 0, panY: 0 },
            { width, height },
            field,
        );
    return centerAtBase(width, height, field, fitMargin(turn));
}

/**
 * Fits the field at once, as a show opens (the zoom percentage and switching
 * Preview glide there instead, `glideToFit`). The pane is measured now, so the
 * fit counts the timeline's current height.
 */
export function resetView() {
    const fit = fittedView();
    if (!fit) return;
    stopGlide();
    rebaseOnResize = false;
    navigated = false;
    useFieldViewStore.setState({ ...fit, baseZoom: fit.zoom });
}

/** How far along the glide to the fit is: 0 where it began, 1 at the fit. */
const glide = new SpringValue(0);

/** Quick, and it settles on the fit without overshooting it. */
const GLIDE_CONFIG = { tension: 280, friction: 30, clamp: true };

/**
 * The glide under way, if any, by number: a stopped glide's late callbacks
 * see a different number and do nothing.
 */
let gliding: number | null = null;
let glides = 0;

/** A glide waiting for the pane's new size (`glideToFitAfterResize`). */
let pendingGlide: ReturnType<typeof setTimeout> | null = null;

/**
 * A Preview switch's glide was stopped before it began: the next resize
 * still makes the new mode's fit 100%, without moving the view.
 */
let rebaseOnResize = false;

/** Stops the glide where it is, or one waiting to start. A turn under way lands. */
const stopGlide = () => {
    finishTurn();
    if (pendingGlide !== null) {
        clearTimeout(pendingGlide);
        pendingGlide = null;
        rebaseOnResize = true;
    }
    if (gliding === null) return;
    gliding = null;
    glide.stop();
};

const prefersReducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Glides from the current view to the fit for the mode the app is in, as
 * clicking the zoom percentage and switching Preview on or off do. The fit is
 * measured each frame, so it follows the pane as panels come and go, and
 * lands on the pane as it is. Any navigation along the way stops the glide
 * where it is. With reduced motion, or in the field's low-quality mode
 * (Performance mode, or a machine that draws WebGL in software), it jumps
 * there.
 */
export function glideToFit() {
    const current = view();
    const fit = fittedView();
    if (!fit) return;
    openedInTempo = false;
    if (prefersReducedMotion() || !currentQualitySettings().animateView)
        return resetView();
    const from: FieldView = {
        width: current.width,
        height: current.height,
        zoom: current.zoom,
        panX: current.panX,
        panY: current.panY,
    };
    stopGlide();
    rebaseOnResize = false;
    const id = ++glides;
    gliding = id;
    navigated = false;
    // The readout counts down to 100% as the field glides
    useFieldViewStore.setState({ baseZoom: fit.zoom });
    glide.set(0);
    void glide.start({
        to: 1,
        config: GLIDE_CONFIG,
        onChange: () => {
            // A pane squeezed to nothing has no fit: wait for it to come back
            const to = gliding === id ? fittedView() : null;
            if (!to) return;
            // A resize keeps where the glide began (its zoom and top-left)
            const start = { ...from, width: to.width, height: to.height };
            useFieldViewStore.setState({
                ...viewBetween(start, to, glide.get()),
                baseZoom: to.zoom,
            });
        },
        onRest: ({ finished }) => {
            if (gliding !== id) return;
            gliding = null;
            if (finished) resetView();
        },
    });
}

/**
 * Glides from the current view to `next`, within the zoom and pan limits, as
 * the floating editor does to keep a shape in view (#441). Like the glide to
 * the fit, any navigation or a press on the field stops it where it is, and
 * with reduced motion or in low quality it jumps. Returns the glide's number
 * for `isGliding`, or null when it jumped.
 */
export function glideTo(next: FieldView): number | null {
    // Stopped first: a turn under way lands here, so the glide starts from the view as landed
    // (Zoom to selection mid-turn, #443)
    stopGlide();
    const current = view();
    const to = clampPan(
        { ...next, zoom: clampZoom(next.zoom) },
        shownArea(current.field, current.turn),
    );
    if (prefersReducedMotion() || !currentQualitySettings().animateView) {
        setView(to);
        return null;
    }
    const from: FieldView = {
        width: current.width,
        height: current.height,
        zoom: current.zoom,
        panX: current.panX,
        panY: current.panY,
    };
    // A resize along the way keeps the pane's own size, as the glide to the fit does
    const along = (t: number) => {
        const { width, height } = view();
        return viewBetween(
            { ...from, width, height },
            { ...to, width, height },
            t,
        );
    };
    rebaseOnResize = false;
    const id = ++glides;
    gliding = id;
    navigated = true;
    glide.set(0);
    void glide.start({
        to: 1,
        config: GLIDE_CONFIG,
        onChange: () => {
            if (gliding === id) useFieldViewStore.setState(along(glide.get()));
        },
        onRest: ({ finished }) => {
            if (gliding !== id) return;
            gliding = null;
            if (finished) useFieldViewStore.setState(along(1));
        },
    });
    return id;
}

/** The view before the Edit field mode began, to go back to when it ends */
let beforeFieldEdit: {
    view: FieldView;
    field: { width: number; height: number };
    baseZoom: number;
} | null = null;

/**
 * The Edit field mode (#824) began: remember the view and glide to the mode's fit, which then
 * holds until the mode ends.
 */
export function enterFieldEditView() {
    const { width, height, zoom, panX, panY, field, baseZoom } = view();
    beforeFieldEdit = {
        view: { width, height, zoom, panX, panY },
        field,
        baseZoom,
    };
    glideToFit();
}

/**
 * The Edit field mode ended: glide back to the view from before it, or to the usual fit when
 * the field's size changed meanwhile.
 */
export function leaveFieldEditView() {
    const before = beforeFieldEdit;
    beforeFieldEdit = null;
    // Switching to Preview ends the mode: Preview's own glide takes the view
    if (isPreviewMode()) return;
    const { field } = view();
    // The pane's size changes as the Field panel closes beside it: the glide keeps the zoom and the
    // top-left as a resize does. Only a field of another size goes back to the fit
    const unchanged =
        before !== null &&
        before.field.width === field.width &&
        before.field.height === field.height;
    if (!unchanged) return glideToFit();
    // 100% in the zoom controls is the usual fit again. It's the one from before: the pane is
    // still narrowed by the panel here, so a fit measured now would read the view as zoomed in
    useFieldViewStore.setState({ baseZoom: before.baseZoom });
    glideTo(before.view);
}

/** Whether the glide `glideTo` returned is still under way */
export const isGliding = (id: number | null) => id !== null && gliding === id;

/** How long a switch's glide waits for the pane's new size before going anyway. */
const RESIZE_WAIT_MS = 100;

/**
 * Glides to the fit once the pane has its new size: switching Preview adds or
 * takes away the panels around the field, and the canvas learns its new size
 * a few frames later. Gliding at once would aim at the old pane's fit first.
 */
export function glideToFitAfterResize() {
    stopGlide();
    pendingGlide = setTimeout(() => {
        pendingGlide = null;
        glideToFit();
    }, RESIZE_WAIT_MS);
}

/** Fits the field, unless the user has already moved the view. A glide under way does it already. */
function fitUnlessMoved(): boolean {
    if (navigated || gliding !== null || pendingGlide !== null) return false;
    resetView();
    return true;
}

/**
 * Fits the field again while the panels around it settle, as the show opens,
 * unless the user has already moved the view. A glide under way follows the
 * pane already.
 */
export function settleView() {
    if (fitUnlessMoved()) openedInTempo = useTempoModeStore.getState().on;
}

/**
 * The show opened in tempo mode, whose tall timeline leaves the field a small pane: the view is
 * fitted to that one. It fits again in the pane the field gets as tempo mode is left.
 */
let openedInTempo = false;
/** Leaving tempo mode in such a show, by number, until the field's pane has taken its size */
let leavingTempo: number | null = null;
let leaves = 0;

/** How long the pane has to take its size, once the timeline is drawn without tempo mode */
const TEMPO_LEAVE_MS = 250;

useTempoModeStore.subscribe(({ on }, before) => {
    if (on || !before.on || !openedInTempo) return;
    openedInTempo = false;
    const id = ++leaves;
    leavingTempo = id;
    // From the next frame: a slow machine can take longer than that to get to it
    requestAnimationFrame(() =>
        setTimeout(() => {
            if (leavingTempo === id) leavingTempo = null;
        }, TEMPO_LEAVE_MS),
    );
});

/**
 * Fits the field again as more of an opening show is known (its strips, the pane's size). A view
 * the person has already moved stays, and 100% in the zoom controls becomes the new fit.
 */
export function refitOpeningView() {
    settleView();
    const fit = navigated ? fittedView() : null;
    if (fit) useFieldViewStore.setState({ baseZoom: fit.zoom });
}

/**
 * The pane was resized (after the show opened). In order: a Preview switch's
 * glide waiting for the new size starts; Preview keeps the field fitted; until
 * the view has `settled`, and as tempo mode is left in a show that opened in
 * it, the field fits again. Otherwise a resize keeps the zoom and the top-left
 * (UI-19), and a glide under way follows the pane.
 *
 * With `fieldResized` the field itself changed size (another template, or its undo): the view
 * from before was the old field's, so the new one is fitted and is 100%, wherever the user had
 * moved to. A glide to the fit already heads there.
 */
export function fitAfterResize(settled: boolean, fieldResized = false) {
    if (rebaseOnResize) {
        rebaseOnResize = false;
        const fit = fittedView();
        if (fit) useFieldViewStore.setState({ baseZoom: fit.zoom });
    }
    if (pendingGlide !== null) {
        clearTimeout(pendingGlide);
        pendingGlide = null;
        glideToFit();
    } else if (isPreviewMode() || viewLocked()) {
        if (gliding === null) resetView();
    } else if (fieldResized) {
        // `navigated` tells a glide elsewhere (`glideTo`) from the glide to the fit
        if (gliding === null || navigated) resetView();
    } else if (!settled || leavingTempo !== null) {
        fitUnlessMoved();
    }
}

/**
 * The zoom controls' view of the field, over the view store.
 */
export const threeZoomControls: ZoomControlsCanvas = {
    get width() {
        return view().width;
    },
    get height() {
        return view().height;
    },
    get fieldProperties() {
        const field = shown();
        return field.width > 0 && field.height > 0 ? field : undefined;
    },
    getWidth: () => view().width,
    getHeight: () => view().height,
    getZoom: () => view().zoom,
    getBaseZoom: () => view().baseZoom,
    zoomToPoint: (point: ElementPoint, zoom: number) =>
        setView(zoomAt(view(), point, zoom)),
    setZoom: (zoom: number) => setView({ ...view(), zoom }),
    setViewportTransform: ([zoom, , , , panX, panY]: number[]) =>
        setView({ ...view(), zoom, panX, panY }),
    centerAtBaseZoom: glideToFit,
    // The view store redraws the field itself
    requestRenderAll: () => {},
};

/**
 * Whether a press pans the field: right, middle, or Ctrl+left on a Mac. The
 * field's other pointer handling (selection, gestures) skips these.
 */
export const isPanPress = (event: PointerEvent) =>
    event.pointerType !== "touch" && isPanButton(event, isMacPlatform());

/**
 * Presses on the field's own controls (the isolation bar, badges, buttons in
 * the overlay, the Edit field mode's rulers) are theirs, not navigation's or the
 * gesture adapter's.
 */
export const onControl = (event: Event) =>
    event.target instanceof Element &&
    event.target.closest(
        "button, a, input, select, textarea, [role='button'], [role='menu'], [role='dialog'], [data-field-control]",
    ) !== null;

/**
 * Presses on the floating shape editor: a finger there is the editor's, even off its buttons
 * (#878), unless a second finger makes it a pinch (`fieldGestures.ts`). Not a control: the
 * wheel, a trackpad, pan drags and the press that stops a glide still reach the field over it.
 */
export const onShapeEditor = (event: Event) =>
    event.target instanceof Element &&
    event.target.closest("[data-shape-editor]") !== null;

type Local = (clientX: number, clientY: number) => ElementPoint;

/** Adds `listeners` to `target`; returns their removal. */
function listen(
    target: HTMLElement,
    listeners: Record<string, (event: never) => void>,
    options: AddEventListenerOptions,
) {
    const entries = Object.entries(listeners) as [string, EventListener][];
    for (const [type, listener] of entries)
        target.addEventListener(type, listener, options);
    return () => {
        for (const [type, listener] of entries)
            target.removeEventListener(type, listener, options);
    };
}

/**
 * Listens for navigation on `surface`, the element around the field (its
 * overlays included), and measures pointer positions from `field`, the
 * element the field draws into. Returns the cleanup.
 *
 * - Wheel: zooms at the pointer (mouse mode) or pans (trackpad mode); a pinch
 *   or Ctrl/Cmd+wheel zooms in either mode.
 * - Right-drag (Ctrl-drag on a Mac) and middle-drag pan, one to one. The
 *   field's other pointer handling skips these presses (`isPanPress`). In
 *   Preview, which edits nothing, a left-drag pans too.
 * - Fingers (and the pen's palm rule) are the gesture adapter's,
 *   `fieldGestures.ts`, attached beside this.
 *
 * Presses on the field's own controls are left to them.
 */
export function attachFieldNavigation(
    surface: HTMLElement,
    field: () => HTMLElement | null,
    settings: () => NavigationSettings,
): () => void {
    const local: Local = (clientX, clientY) => {
        const rect = (field() ?? surface).getBoundingClientRect();
        return { x: clientX - rect.left, y: clientY - rect.top };
    };
    // A press on the field (a drag, a marquee, a tool) stops a glide, so
    // the view holds still under it
    const onPress = (event: PointerEvent) => {
        if (!onControl(event)) stopGlide();
    };
    const detach = [
        listen(surface, { pointerdown: onPress }, { capture: true }),
        listenForWheel(surface, local, settings),
        listenForPanDrags(surface),
    ];
    return () => {
        detach.forEach((cleanup) => cleanup());
        // Nothing to glide once the field is gone
        stopGlide();
        rebaseOnResize = false;
    };
}

function listenForWheel(
    surface: HTMLElement,
    local: Local,
    settings: () => NavigationSettings,
) {
    const onWheel = (event: WheelEvent) => {
        if (onControl(event)) return;
        event.preventDefault();
        if (viewLocked()) return;
        const current = view();
        if (current.width <= 0) return;
        const next = wheel(
            current,
            {
                ...local(event.clientX, event.clientY),
                deltaX: event.deltaX,
                deltaY: event.deltaY,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
            },
            settings(),
            shownArea(current.field, current.turn),
        );
        if (next !== current) navigate(next);
    };
    return listen(surface, { wheel: onWheel }, { passive: false });
}

function listenForPanDrags(surface: HTMLElement) {
    let pan: { pointerId: number; x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
        const previewDrag =
            event.pointerType !== "touch" &&
            event.button === 0 &&
            isPreviewMode();
        if (viewLocked()) return;
        if (!(isPanPress(event) || previewDrag) || onControl(event)) return;
        event.preventDefault();
        if (pan) return;
        pan = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
        };
        surface.setPointerCapture?.(event.pointerId);
        useFieldViewStore.setState({ panning: true });
    };
    const onPointerMove = (event: PointerEvent) => {
        if (!pan || event.pointerId !== pan.pointerId) return;
        const dx = event.clientX - pan.x;
        const dy = event.clientY - pan.y;
        pan.x = event.clientX;
        pan.y = event.clientY;
        setView(panBy(view(), dx, dy));
    };
    const endPan = (event: PointerEvent) => {
        if (!pan || event.pointerId !== pan.pointerId) return;
        pan = null;
        useFieldViewStore.setState({ panning: false });
    };
    const detach = listen(
        surface,
        {
            pointerdown: onPointerDown,
            pointermove: onPointerMove,
            pointerup: endPan,
            pointercancel: endPan,
            lostpointercapture: endPan,
            // The browser's own use of these presses: middle-click autoscroll,
            // and the context menu at the end of a right-drag
            mousedown: (event: MouseEvent) => {
                if (event.button === 1 && !onControl(event))
                    event.preventDefault();
            },
            contextmenu: (event: MouseEvent) => {
                if (!onControl(event)) event.preventDefault();
            },
        },
        { capture: true },
    );
    return () => {
        detach();
        if (pan) useFieldViewStore.setState({ panning: false });
    };
}
