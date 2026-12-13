import type { PivotKey } from "../frame/frame";
import { create } from "zustand";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { FieldMode, FieldModeDrawing } from "@/field/editor/fieldEditor";
import {
    hoverPick,
    isPicking,
    movePick,
    pickOverlay,
    pickLongPress,
    pressPick,
    pressToPick,
    releasePick,
    takeBackPairAt,
    usePickStore,
    type PickSession,
} from "./pickByHand";
import { lineCoordinate } from "../field/lineCoordinate";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import type { ShapeField } from "../field/shapeField";
import type { XY } from "../types";
import { shapeOutline } from "../frame/gestures";
import { outlineGapAt } from "../distribute/outlineGap";
import {
    drillNumbers,
    frameDrawing,
    guideDrawing,
    handleDrawing,
    memoDrawing,
    shapeCursor,
    SPOT_LABEL_LIMIT,
} from "../field/fieldModeBase";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { toolEnvFor } from "./toolEnv";
import { strokeSamples } from "../pencil/pencilStroke";
import { rolesOf, type Roles } from "@/input/modifierRoles";
import { pressShapeKeys, type HeldFieldGesture } from "../field/heldGesture";
import {
    cancelGesture,
    losePress,
    onMirrorPoint,
    pickMenu,
    pointerMove,
    press,
    pressTarget,
    release,
    removeLastPoint,
    slotsOf,
    startsOf,
    targetsOf,
    type ToolState,
} from "./toolMachine";
import { updateTool, useShapeToolStore } from "./shapeToolStore";
import { useMovePreviewStore } from "./movePreview";
import { withMovePreview } from "./movePreviewDrawing";
import { ShapeGlide } from "./spotGlide";
import { handleMenuSections, openHandleMenu } from "../field/handleMenu";
import { groupDrawing } from "../field/groupDrawing";
import { stepDrawing } from "../field/stepDrawing";
import { rowsGapDrawing } from "../field/rowsGapDrawing";
import type { GroupMenuState } from "../field/shapePointer";
import {
    setShapePointerOver,
    shapeCalm,
    useShapePointerStore,
    guideGesture,
} from "../field/shapePointer";

/**
 * `hover`: the spot the pointer rests on, with who will stand there, on shapes too big to label
 * every spot (sims, F1: with 64 nobody could tell who goes where). Null otherwise.
 */
const useSpotHover = create<{
    hover: { at: XY; text: string } | null;
}>(() => ({
    hover: null,
}));

/**
 * Whether the pointer is over the shape, open or a selected placed one, or one of its controls,
 * with no gesture under way (#403, #430): the floating editor is solid then, and fades with the
 * pointer away (#426)
 */
export function useShapePointerOver(): boolean {
    const over = useShapePointerStore((s) => s.over && !s.dragging);
    const gesture = useShapeToolStore((s) => !!s.tool?.gesture);
    return over && !gesture;
}

interface Shown {
    readonly tool: ToolState;
    readonly hover: { at: XY; text: string } | null;
    /** The controls are calm (#403) */
    readonly calm: boolean;
    /** The walks are shown: the pathways toggle (#403) */
    readonly walks: boolean;
    /** The pivot a cell of the editor's pivot menu points at (#437), drawn by `frameDrawing` */
    readonly pivotPreview: PivotKey | null;
    /** A spacing number is being dragged: guides as for a move (#452) */
    readonly scrubbing: boolean;
    /** The editor's group menu is open, and the group lit (#526 follow-up) */
    readonly groupMenu: GroupMenuState | null;
    /** A number setting the kind's step is engaged: the step drawn (owner on #596) */
    readonly stepShown: boolean;
    /** A Rows apart or Slant number is engaged: the rows' gap drawn (#1190) */
    readonly rowsGapShown: boolean;
}
let shown: Shown | null = null;
const shownNow = (): Shown | null => {
    const { tool } = useShapeToolStore.getState();
    if (!tool) return null;
    const { hover } = useSpotHover.getState();
    const calm = shapeCalm(!!tool.gesture);
    const walks = useUiSettingsStore.getState().uiSettings.shapeWalks ?? false;
    const { pivotPreview, scrubbing, groupMenu, stepShown, rowsGapShown } =
        useShapePointerStore.getState();
    if (
        shown?.tool !== tool ||
        shown.hover !== hover ||
        shown.calm !== calm ||
        shown.walks !== walks ||
        shown.pivotPreview !== pivotPreview ||
        shown.scrubbing !== scrubbing ||
        shown.groupMenu !== groupMenu ||
        shown.stepShown !== stepShown ||
        shown.rowsGapShown !== rowsGapShown
    )
        shown = {
            tool,
            hover,
            calm,
            walks,
            pivotPreview,
            scrubbing,
            groupMenu,
            stepShown,
            rowsGapShown,
        };
    return shown;
};

/**
 * `fn` of the tool as it is and the field, worked out once per tool state, field and settings:
 * hovering asks on every pointer move, and a glide on every frame (#455)
 */
function perToolState<T>(fn: (tool: ToolState, field: ShapeField) => T) {
    let last: {
        tool: ToolState;
        fieldProperties: unknown;
        uiSettings: unknown;
        value: T;
    } | null = null;
    return (tool: ToolState, field: ShapeField): T => {
        const { fieldProperties } = field;
        const { uiSettings } = useUiSettingsStore.getState();
        if (
            last?.tool !== tool ||
            last.fieldProperties !== fieldProperties ||
            last.uiSettings !== uiSettings
        )
            last = {
                tool,
                fieldProperties,
                uiSettings,
                value: fn(tool, field),
            };
        return last.value;
    };
}

const slotsNow = perToolState((tool, field) =>
    slotsOf(tool, shapeContextFor(field)),
);
const targetsNow = perToolState((tool, field) =>
    targetsOf(tool, shapeContextFor(field)),
);

/** Notes the spot under the pointer, on a shape that doesn't label every spot */
function hoverAt(tool: ToolState, at: XY, radius: number): void {
    const field = currentShapeField();
    let hover: { at: XY; text: string } | null = null;
    if (
        field &&
        !tool.gesture &&
        tool.params !== null &&
        tool.marchers.length > SPOT_LABEL_LIMIT
    ) {
        const names = drillNumbers(field);
        let best = radius;
        for (const t of targetsNow(tool, field)) {
            const d = Math.hypot(t.to.x - at.x, t.to.y - at.y);
            if (d <= best) {
                best = d;
                hover = { at: t.to, text: names.get(t.id) ?? "" };
            }
        }
    }
    const was = useSpotHover.getState().hover;
    if (was?.text !== hover?.text || was?.at !== hover?.at)
        useSpotHover.setState({ hover });
}

const drawingOf = memoDrawing(
    ({
        tool,
        hover,
        calm,
        walks,
        scrubbing,
        groupMenu,
        stepShown,
        rowsGapShown,
    }: Shown) => {
        const field = currentShapeField();
        if (!field) return null;
        const n = tool.spots;
        const spots = slotsNow(tool, field);
        // The marchers' ghosts stand where they start the move: at the start flag (#346, #417). They
        // always show, so where the marchers come from reads; the pathways toggle is only the walks
        // (owner lab feedback on #417)
        const rings = startsOf(tool);
        const ringIds = tool.marchers.map((m) => m.id);
        if (tool.params === null)
            return {
                outline: null,
                spots,
                walks: [],
                handles: [],
                rings,
                ringIds,
            };
        // While a drag or clicked points draw a new shape: its spots and a dashed outline, no walks
        // yet (06). Every other gesture holds who goes where, so the walks follow it live.
        const drawing =
            tool.gesture?.type === "draw" || tool.gesture?.type === "points";
        const targets = drawing ? [] : targetsNow(tool, field);
        const names = drillNumbers(field);
        const env = toolEnvFor(field);
        const gap = drawing ? null : outlineGapAt(tool.kind, tool.params, n);
        const g =
            tool.gesture &&
            tool.gesture.type !== "draw" &&
            tool.gesture.type !== "points" &&
            tool.gesture.type !== "edit" &&
            tool.gesture.type !== "mirror"
                ? tool.gesture
                : null;
        return {
            stage: drawing ? ("drawing" as const) : ("open" as const),
            outline: shapeOutline(tool.kind, tool.params, n),
            openOutline: tool.kind.outlineOpen?.(tool.params, n) ?? false,
            rows: tool.kind.rowOutlines?.(tool.params, n, env.stepPx) ?? [],
            construction: tool.kind.construction?.(tool.params, n) ?? [],
            spots,
            walks: walks
                ? targets.map((t) => ({ from: t.from, to: t.to }))
                : [],
            rings,
            ringIds,
            // The controls stay at full strength while the pointer is on the shape, a gesture runs or
            // the keyboard is in its editor
            calm,
            gaps: gap ? [gap] : [],
            emptySpots:
                tool.kind.emptySpots?.(tool.params, n, env.stepPx) ?? [],
            labels:
                n <= SPOT_LABEL_LIMIT
                    ? targets.map((t) => ({
                          at: t.to,
                          text: names.get(t.id) ?? "",
                      }))
                    : [],
            ...(drawing
                ? { handles: [] }
                : handleDrawing(tool.kind, tool.params, n, tool.selected)),
            ...(drawing
                ? {}
                : stepDrawing(
                      tool.kind,
                      tool.params,
                      n,
                      stepShown,
                      tool.gesture,
                      env.stepPx,
                  )),
            ...(drawing
                ? {}
                : rowsGapDrawing(
                      tool.kind,
                      tool.params,
                      n,
                      rowsGapShown,
                      env.stepPx,
                  )),
            ...(drawing
                ? {}
                : frameDrawing(
                      tool.kind,
                      tool.params,
                      n,
                      g,
                      tool.pointer ?? null,
                      env,
                  )),
            ...guideDrawing(
                tool.kind,
                tool.params,
                n,
                spots,
                guideGesture(tool.gesture, scrubbing),
                env,
                field,
            ),
            ...(drawing
                ? {}
                : groupDrawing(
                      tool.kind,
                      tool.params,
                      n,
                      spots,
                      groupMenu,
                      env.stepPx,
                  )),
            ...(hover && !tool.gesture
                ? { labels: [{ at: hover.at, text: hover.text }] }
                : {}),
            ...(tool.mirror && !drawing ? mirrorDrawing(tool) : {}),
            // A mirrored paste only mirrors: no knob, handles or pivot to turn or resize it
            ...(tool.mirror && !drawing
                ? {
                      handles: [],
                      addHandles: [],
                      selectedHandles: [],
                      barHandles: [],
                      knob: undefined,
                      pivotMark: undefined,
                      pivotPreview: undefined,
                  }
                : {}),
        };
    },
);

/**
 * A mirrored paste's mirror point (Paste mirrored): the point, a line through it each way, the
 * one it mirrors across drawn solid, each named as the coordinate sheet writes it
 */
function mirrorDrawing(tool: ToolState): Pick<FieldModeDrawing, "mirror"> {
    const mirror = tool.mirror!;
    const { point } = mirror;
    const across = mirror.across ? lineCoordinate("x", point.x) : null;
    const deep = mirror.deep ? lineCoordinate("y", point.y) : null;
    return {
        mirror: {
            at: point,
            across: mirror.across,
            deep: mirror.deep,
            ...(across ? { acrossLabel: across } : {}),
            ...(deep ? { deepLabel: deep } : {}),
            dragging: tool.gesture?.type === "mirror",
        },
    };
}

/**
 * The open shape's marchers glide to their new spots when it changes without a gesture (a press
 * of − or +, a layout picked, a quarter turn): the owner picked it in the lab (#387)
 */
const glide = new ShapeGlide();
const glideListeners = new Set<() => void>();
let gliding = false;
/** Counts the glide's frames: the overlay reads the drawing as a snapshot, so one per frame */
let glideStamp = 0;
let glideCache: {
    shown: Shown | null;
    stamp: number;
    drawing: ReturnType<typeof drawingOf>;
} | null = null;

/** Redraws every frame while a glide runs, then once more where it lands */
function glideFrame() {
    glideStamp++;
    glideListeners.forEach((listener) => listener());
    if (glide.active(performance.now())) requestAnimationFrame(glideFrame);
    else {
        gliding = false;
        glideStamp++;
        glideListeners.forEach((listener) => listener());
    }
}

/** {@link glidingDrawing}, worked out once per state and glide frame */
function glidingSnapshot(shown: Shown | null) {
    if (glideCache?.shown !== shown || glideCache.stamp !== glideStamp)
        glideCache = {
            shown,
            stamp: glideStamp,
            drawing: glidingDrawing(shown),
        };
    return glideCache.drawing;
}

/** People who ask their system for less motion get no glide, as the timeline's follow does */
const reducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/**
 * The drawing, with each marcher's spot, walk and label part way to where it's going while a
 * glide runs: a change without a gesture slides, not jumps
 */
function glidingDrawing(shown: Shown | null) {
    const drawing = drawingOf(shown);
    if (!shown) {
        // Closed: whatever opens next starts afresh (review on #459)
        glide.reset();
        return drawing;
    }
    const { tool } = shown;
    const field = currentShapeField();
    if (!drawing || tool.params === null || !field || reducedMotion())
        return drawing;
    const targets = targetsNow(tool, field);
    const now = performance.now();
    glide.update(
        {
            // The marchers it opened with: a new list is another shape, opened or brought back
            session: tool.marchers,
            kind: tool.kind,
            params: tool.params,
            rotation: tool.kind.frameOf(tool.params, tool.spots).rotation,
            gesture: tool.gesture !== null && tool.gesture !== undefined,
        },
        targets,
        drawing,
        now,
    );
    const at = glide.positions(now);
    if (!at) return drawing;
    if (!gliding) {
        gliding = true;
        requestAnimationFrame(glideFrame);
    }
    const shownAt = (t: { id: number; to: XY }) => at.get(t.id) ?? t.to;
    const labels = drawing.labels ?? [];
    return {
        ...drawing,
        ...glide.frame(now, drawing),
        gliding: true,
        spots:
            drawing.spots.length === targets.length
                ? targets.map(shownAt)
                : drawing.spots,
        walks: shown.walks
            ? targets.map((t) => ({ from: t.from, to: shownAt(t) }))
            : [],
        labels:
            labels.length === targets.length
                ? labels.map((l, i) => ({ ...l, at: shownAt(targets[i]!) }))
                : labels,
    };
}

/**
 * The env for the roles held, with the reach of the pointer `kind` pressing (tablet 1.4): a dragged
 * pivot also snaps to the open shape's spots (#350)
 */
const envOf = (
    field: ShapeField,
    tool: ToolState,
    roles?: Roles,
    kind: PointerKind = pressKind,
) =>
    toolEnvFor(field, roles, {
        spots: () => slotsOf(tool, shapeContextFor(field)),
        kind,
    });

/** What made the last press: a held key's rerun and a keyed change go on with its reach */
let pressKind: PointerKind = "mouse";

/** The held roles of the gesture under way, from its press to its end */
let held: HeldFieldGesture | null = null;

const endHeld = () => {
    held?.end();
    held = null;
};

/** A role key pressed or released mid-drag: the last move again, at the last pointer */
function rerun(at: XY, roles: Roles) {
    const field = currentShapeField();
    if (!field) return;
    updateTool((t) => pointerMove(t, at, envOf(field, t, roles)));
}

/**
 * Escape mid-gesture: the shape as it was at the press, and the keys no longer followed, though
 * the pointer is still down
 */
export function cancelShapeGesture(): void {
    endHeld();
    updateTool(cancelGesture);
}

/**
 * While clicking a line's points: the last one taken back (owner, option A on #522). Says whether
 * points are being clicked, so the right-click or key is used up even when only the first is left.
 */
export function removeLastShapePoint(): boolean {
    const field = currentShapeField();
    const tool = useShapeToolStore.getState().tool;
    if (!field || tool?.gesture?.type !== "points") return false;
    updateTool((t) => removeLastPoint(t, envOf(field, t)));
    return true;
}

/**
 * The drawing with picking by hand's marks laid over it (09-who-goes-where.md), while a session is
 * on: no handles or knob then, since presses pick instead of editing the shape, and, picking, no
 * drill numbers on the spots
 */
function withPick<D extends FieldModeDrawing | null>(drawing: D): D {
    const tool = useShapeToolStore.getState().tool;
    const session = usePickStore.getState().session;
    if (!drawing || !tool || !session) return drawing;
    // The same object for the same drawing, shape and session: the field reads it as a snapshot
    if (
        lastPick?.drawing === drawing &&
        lastPick.tool === tool &&
        lastPick.session === session
    )
        return lastPick.value as D;
    // Too many to name: no names where they start either, as none on the spots
    const value = pickOverlay(drawing, !!drawing.labels?.length);
    lastPick = { drawing, tool, session, value };
    return value as D;
}

let lastPick: {
    drawing: FieldModeDrawing;
    tool: ToolState;
    session: PickSession;
    value: FieldModeDrawing;
} | null = null;

/**
 * The open shape tool on the field (docs/timeline/research/shapes/06-box-v1.md): a field editor
 * mode that takes every edit press while the tool is open and hands it to the tool's state
 * machine, so nothing selects, drags or lassos underneath. Navigation keeps its presses (right and
 * middle drags, the wheel). Alt is `fromCenter` here (version A, through `pressShapeKeys`), not a
 * pan.
 */
export const shapeToolMode: FieldMode = {
    claims: () => useShapeToolStore.getState().tool !== null,
    press(pointer, { isMac }) {
        // Picking who goes where by hand (09-who-goes-where.md) takes every press
        if (isPicking()) {
            pressPick(pointer.field, pointer.kind);
            return;
        }
        const field = currentShapeField();
        const tool = useShapeToolStore.getState().tool;
        if (!field || !tool) return;
        // On where a marcher starts, off the shape's own handles and body (a press that would
        // only draw the shape again): picking by hand begins with this press
        if (
            tool.params !== null &&
            !tool.gesture &&
            !tool.mirror &&
            pressTarget(
                tool,
                pointer.field,
                envOf(field, tool, undefined, pointer.kind),
            ).type === "draw" &&
            pressToPick(pointer.field, pointer.kind)
        )
            return;
        endHeld();
        pressKind = pointer.kind;
        const pressed = pressShapeKeys(
            pointer,
            { kind: tool.kind, params: tool.params, n: tool.spots },
            (reachInside) =>
                pressTarget(tool, pointer.field, {
                    ...envOf(field, tool),
                    reachInside,
                }),
            rerun,
            isMac,
        );
        held = pressed.held;
        const roles = held.roles();
        updateTool((t) =>
            press(t, pointer.field, {
                ...envOf(field, t, roles),
                reachInside: pressed.reachInside,
            }),
        );
    },
    move(pointer) {
        if (isPicking()) {
            movePick(pointer.field);
            return;
        }
        const field = currentShapeField();
        if (!field) return;
        const roles = held?.move(pointer);
        updateTool((t) =>
            pointerMove(
                t,
                pointer.field,
                envOf(field, t, roles, pointer.kind),
                strokeSamples(pointer),
            ),
        );
    },
    release(_pointer, click) {
        if (isPicking()) {
            releasePick();
            return;
        }
        endHeld();
        const field = currentShapeField();
        if (!field) return;
        updateTool((t) => release(t, shapeContextFor(field), click));
    },
    // A press lost (a second finger landed to pan, the window lost focus): while clicking a line's
    // points only that press's point is dropped, not the points already down
    cancel() {
        if (isPicking()) {
            releasePick();
            return;
        }
        endHeld();
        updateTool(losePress);
    },
    // A right-click on a handle with a menu (a Line's point or segment, #569) opens it. While
    // clicking a line's points it takes the last one back instead, a Mac's Ctrl-click and a long
    // press too, as they open the menu (owner, option A on #522)
    openMenu(pointer) {
        // Picking by hand: takes back the pair under it (09-who-goes-where.md)
        if (isPicking()) {
            takeBackPairAt(pointer.field, pointer.kind);
            return true;
        }
        if (removeLastShapePoint()) return true;
        const tool = useShapeToolStore.getState().tool;
        const field = currentShapeField();
        if (!tool || !field || tool.gesture || tool.params === null)
            return false;
        return openHandleMenu(
            tool.kind,
            tool.params,
            tool.spots,
            pressTarget(
                tool,
                pointer.field,
                envOf(field, tool, undefined, pointer.kind),
            ),
            pointer.screen,
            (key, value) => {
                const now = currentShapeField();
                if (!now) return null;
                updateTool((t) =>
                    pickMenu(
                        t,
                        key,
                        value,
                        shapeContextFor(now),
                        envOf(now, t),
                    ),
                );
                const after = useShapeToolStore.getState().tool;
                return after ? { params: after.params, n: after.spots } : null;
            },
        );
    },
    // A pen held still on a handle with a menu (a Line's point, tablet 1.5): the press gives way
    // to the menu, as a right-click there opens it. Any other press is kept: cancelling one while
    // clicking a line's points would drop the whole line
    longPress() {
        if (isPicking()) return pickLongPress();
        const tool = useShapeToolStore.getState().tool;
        const g = tool?.gesture;
        return (
            tool !== null &&
            tool !== undefined &&
            tool.params !== null &&
            g?.type === "handle" &&
            handleMenuSections(tool.kind, tool.params, tool.spots, g.key) !==
                null
        );
    },
    cursorAt(pointer) {
        if (isPicking()) {
            hoverPick(pointer.field, pointer.kind);
            return "crosshair";
        }
        const tool = useShapeToolStore.getState().tool;
        const field = currentShapeField();
        if (!tool || !field) return null;
        const env = envOf(field, tool, undefined, pointer.kind);
        // Between clicked points the next segment follows the pointer (#524), with the roles the
        // pointer's keys hold, so it lands where a click would. A role key pressed or released
        // without a move shows at the next move: no gesture follows the keyboard between clicks.
        if (tool.gesture?.type === "points") {
            const roles = rolesOf(pointer, "shape");
            updateTool((t) =>
                pointerMove(
                    t,
                    pointer.field,
                    envOf(field, t, roles, pointer.kind),
                ),
            );
            return "crosshair";
        }
        // The editor asks for the cursor as the pointer moves, so this is where hovering is seen
        hoverAt(tool, pointer.field, env.hitRadius);
        if (tool.gesture?.type === "mirror") return "move";
        if (onMirrorPoint(tool, pointer.field, env)) {
            setShapePointerOver(true);
            return "grab";
        }
        const target = pressTarget(tool, pointer.field, env);
        setShapePointerOver(target.type !== "draw");
        // Where a marcher starts, off the shape: a press there begins picking by hand
        if (
            target.type === "draw" &&
            tool.params !== null &&
            !tool.mirror &&
            startsOf(tool).some(
                (p) =>
                    Math.hypot(p.x - pointer.field.x, p.y - pointer.field.y) <=
                    env.hitRadius,
            )
        )
            return "pointer";
        if (target.type === "draw") return "crosshair";
        return shapeCursor(
            tool.kind,
            tool.params,
            tool.spots,
            target,
            tool.selected,
        );
    },
    leave() {
        hoverPick(null);
        setShapePointerOver(false);
        if (useSpotHover.getState().hover)
            useSpotHover.setState({ hover: null });
    },
    drawing: () => withMovePreview(withPick(glidingSnapshot(shownNow()))),
    subscribe: (listener) => {
        const offTool = useShapeToolStore.subscribe(listener);
        const offPick = usePickStore.subscribe(listener);
        const offPreview = useMovePreviewStore.subscribe(listener);
        const offHover = useSpotHover.subscribe(listener);
        const offPointer = useShapePointerStore.subscribe(listener);
        const offSettings = useUiSettingsStore.subscribe(listener);
        glideListeners.add(listener);
        return () => {
            offTool();
            offPick();
            offPreview();
            offHover();
            offPointer();
            offSettings();
            glideListeners.delete(listener);
        };
    },
    // The tool's handles move the shape; the marchers stay put until Place
    ownsSelectionBox: true,
    locksSelection: true,
    // The field's menu acts on the selection, not the shape being edited
    blocksFieldMenu: true,
    gesture: { kind: "shape", always: true },
};
