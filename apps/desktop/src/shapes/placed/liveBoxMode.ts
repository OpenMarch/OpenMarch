import { create } from "zustand";
import type { PivotKey } from "../frame/frame";
import type { QueryClient } from "@tanstack/react-query";
import type {
    FieldMode,
    FieldModeHover,
    FieldModePress,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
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
import {
    shapeOutline,
    shapeTargetAt,
    type ShapeTarget,
} from "../frame/gestures";
import { toolEnvFor } from "../tool/toolEnv";
import { pressShapeKeys, type HeldFieldGesture } from "../field/heldGesture";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { commitBox, sameParams } from "./commitBox";
import {
    clearLiveSelection,
    liveTargets,
    marcherOn,
    moveLive,
    openLive,
    pickLive,
    pressLive,
    releaseLive,
    reopenLive,
    type LiveBox,
    type LiveClick,
} from "./liveBox";
import type { PlacedBox } from "./placedBox";
import { enterBox } from "./boxSelection";
import {
    useBoxSelectionStore,
    usePlacedBoxPreviewStore,
    useSavingBoxStore,
} from "./boxSelectionStore";
import { outlineGapAt } from "../distribute/outlineGap";
import { closeHandleMenu, openHandleMenu } from "../field/handleMenu";
import { isRingBox } from "./ringSplit";
import { firstStop, movedFarEnd, nextStop, splitStops } from "./keyboardSplit";
import {
    type SplitAt,
    draggedScissors,
    isBoxKind,
    markNear,
    scissorsAt,
    splitCheck,
    splitMarks,
    splitSection,
    SPLIT_VALUE,
    type Scissors,
    type SplitEdgeMark,
} from "./splitShape";
import { splitThroughAction } from "./splitAction";
import {
    SCISSORS_RADIUS_PX,
    SCISSORS_RING_PX,
    showScissorsHot,
    showSplit,
    showSplitMark,
} from "./splitPreview";
import { groupDrawing } from "../field/groupDrawing";
import { stepDrawing } from "../field/stepDrawing";
import { rowsGapDrawing } from "../field/rowsGapDrawing";
import type { GroupMenuState } from "../field/shapePointer";
import type { AnyToolKind } from "../tool/toolKind";
import type { XY } from "../types";
import type { Roles } from "@/input/modifierRoles";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import {
    hoverPick,
    movePick,
    pickSubject,
    pickLongPress,
    pressPick,
    pressToPick,
    releasePick,
    setPlacedPickSubject,
    stopPicking,
    takeBackPairAt,
    usePickStore,
} from "../tool/pickByHand";
import { stopMovePreview, useMovePreviewStore } from "../tool/movePreview";
import { useShapeToolStore } from "../tool/shapeToolStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { moveStart, originsAtStart } from "../field/previewContext";
import {
    onPlacedStart,
    placedPickDrawing,
    placedPickSubject,
} from "./placedPick";
import {
    setShapeDragging,
    setShapePointerOver,
    shapeCalm,
    useShapePointerStore,
    guideGesture,
} from "../field/shapePointer";

/** What a press that reaches inside keeps for the box: its pivot, handles and knob */
const OWN_CONTROLS: ReadonlySet<ShapeTarget["type"]> = new Set([
    "pivot",
    "handle",
    "rotate",
]);

/**
 * Whether the shape's own control under the pointer keeps a split mark from showing (#1337): a
 * handle, the knob, the center or the pivot. Its body and the ring past a corner don't.
 */
const takesFromMarks = (target: ShapeTarget): boolean =>
    target.type === "handle" ||
    target.type === "center" ||
    target.type === "pivot" ||
    (target.type === "rotate" && target.from === "knob");

/** An odd-count outline's gap, the spot nobody stands on by design (#390) */
function gapsOf(kind: AnyToolKind, params: unknown, n: number) {
    const gap = outlineGapAt(kind, params, n);
    return gap ? [gap] : [];
}

/** The shape as drawn: mid-gesture, or as a number dragged in its floating editor has it */
interface Shown {
    readonly live: LiveBox;
    readonly preview: unknown;
    /** The controls are calm: the pointer away, as on the open shape (#430) */
    readonly calm: boolean;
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
    /** The editor's Pathways toggle (#403) is on: the walks from the start flag drawn */
    readonly walks: boolean;
    /** Where the move being edited starts, which the walks leave from */
    readonly start: number | null;
}

/**
 * The members' walks into the shape, each from where it stands at the start flag to its spot,
 * with those starts as rings, as the open shape draws them; none for a member that doesn't move
 * or with no move here
 */
function walksInto(
    box: PlacedBox,
    spots: readonly { marcherId: number; x: number; y: number }[],
) {
    const ids = box.recipe.members.map((m) => m.marcherId);
    const origins = originsAtStart(ids);
    if (origins.size === 0) return {};
    const walks = spots.flatMap((s) => {
        const from = origins.get(s.marcherId);
        return from && Math.hypot(from.x - s.x, from.y - s.y) > 1e-6
            ? [{ from, to: { x: s.x, y: s.y } }]
            : [];
    });
    const ringIds = ids.filter((id) => origins.has(id));
    return { walks, rings: ringIds.map((id) => origins.get(id)!), ringIds };
}

const drawingOf = memoDrawing(
    ({
        live: saved,
        preview,
        calm,
        scrubbing,
        groupMenu,
        stepShown,
        rowsGapShown,
        walks,
    }: Shown) => {
        const live =
            preview && !saved.gesture ? { ...saved, params: preview } : saved;
        const changing = live.gesture !== null || preview !== null;
        const field = currentShapeField();
        if (!field) return null;
        const { kind, spots: n } = live.box;
        const ctx = shapeContextFor(field);
        // Each member keeps their spot (or the box is laid out again for a new count across); a
        // spread drafts its spots while a handle is dragged (#439), and the commit lays them out
        const targets = changing
            ? liveTargets(
                  live.box,
                  live.params,
                  live.gesture ? { ...ctx, draft: true } : ctx,
              ).members
            : [];
        const names = drillNumbers(field);
        const env = toolEnvFor(field);
        return {
            stage: "open" as const,
            outline: shapeOutline(kind, live.params, n),
            openOutline: kind.outlineOpen?.(live.params, n) ?? false,
            rows: kind.rowOutlines?.(live.params, n, env.stepPx) ?? [],
            construction: kind.construction?.(live.params, n) ?? [],
            // While a gesture goes, where the marchers will stand, and who
            spots: targets,
            walks: [],
            ...(walks &&
                walksInto(
                    live.box,
                    changing ? targets : live.box.recipe.members,
                )),
            labels:
                targets.length <= SPOT_LABEL_LIMIT
                    ? targets.map((t) => ({
                          at: t,
                          text: names.get(t.marcherId) ?? "",
                      }))
                    : [],
            calm,
            ...handleDrawing(kind, live.params, n, live.selected),
            gaps: gapsOf(kind, live.params, n),
            ...stepDrawing(
                kind,
                live.params,
                n,
                stepShown,
                live.gesture,
                env.stepPx,
            ),
            ...rowsGapDrawing(kind, live.params, n, rowsGapShown, env.stepPx),
            ...frameDrawing(
                kind,
                live.params,
                n,
                live.gesture,
                live.pointer ?? null,
                env,
            ),
            ...guideDrawing(
                kind,
                live.params,
                n,
                targets,
                guideGesture(live.gesture, scrubbing),
                env,
                field,
            ),
            // The members stand on the spots, laid out in order along the shape
            ...(groupMenu
                ? groupDrawing(
                      kind,
                      live.params,
                      n,
                      kind.shape.generate(live.params, n, ctx),
                      groupMenu,
                      env.stepPx,
                  )
                : {}),
        };
    },
);

/** The live mode of the selected placed shape, for its keys; null with none selected */
let activeLive: LiveBoxMode | null = null;

/**
 * Whether **Shape: Split…** is stepping through the selected shape's marks from the keyboard
 * (#1358): the arrows, Enter and Escape are its while it is
 */
export const useKeyboardSplitStore = create<{ readonly active: boolean }>(
    () => ({ active: false }),
);

/** Sets the selected placed shape's live mode, or null when none is selected */
export const setActiveLiveBox = (mode: LiveBoxMode | null): void => {
    if (activeLive !== mode) activeLive?.endKeyboardSplit();
    activeLive = mode;
    // Picking who goes where by hand on it (09-who-goes-where.md) goes through the mode selected
    // at the time: a save read back as a new mode for the same marchers keeps the session
    setPlacedPickSubject(
        mode
            ? () =>
                  placedPickSubject({
                      box: () => (activeLive ?? mode).pickBox(),
                      saveSlots: (slots) =>
                          (activeLive ?? mode).saveSlots(slots),
                  })
            : null,
    );
    // Checked once the selection settles (a mode replaced is set to null first): a session or a
    // preview on a shape no longer selected ends
    queueMicrotask(() => {
        const on = pickSubject();
        if (on?.about === "placed") {
            const ids = activeLive
                ?.pickBox()
                .recipe.members.map((m) => m.marcherId);
            const same =
                ids !== undefined &&
                ids.length === on.ids().length &&
                on.ids().every((id) => ids.includes(id));
            if (!same) stopPicking();
        }
        if (!activeLive && !useShapeToolStore.getState().tool)
            stopMovePreview();
    });
};

/** **Shape: Split…** (#1358): the scissors on the selected shape's middle mark. Whether it could. */
export const startKeyboardSplit = (): boolean =>
    activeLive?.startKeyboardSplit() ?? false;

/** The arrows while splitting from the keyboard: the next or last mark, or a circle's far end */
export const stepKeyboardSplit = (by: -1 | 1, far: boolean): boolean =>
    activeLive?.stepKeyboardSplit(by, far) ?? false;

/** Enter while splitting from the keyboard: the cut shown */
export const finishKeyboardSplit = (): boolean =>
    activeLive?.finishKeyboardSplit() ?? false;

/**
 * The live mode to keep for `box`, though it's a new recipe: the one with a gesture under way on
 * these marchers at this moment. An earlier save reading back as this page's own copy of the shape
 * mustn't end a drag that's still held.
 */
export const liveBoxHolding = (box: PlacedBox): LiveBoxMode | null =>
    activeLive?.holds(box) ? activeLive : null;

/**
 * Escape on a selected placed shape with a handle selected (#557): clears that, and says whether
 * there was one, so the same press doesn't also deselect the shape
 */
export const clearLiveBoxSelection = (): boolean =>
    activeLive?.clearSelection() ?? false;

/**
 * Whether the selected placed shape has a handle selected or its scissors out, which Escape lets go
 * of before the shape: a key pressed now is meant for those, not for the shape's marchers
 */
export const liveBoxHasSelection = (): boolean =>
    activeLive?.hasSelection() ?? false;

/**
 * **Split from here…** on a selected circle (#1337, owner 2026-12-01): the scissors at the gap
 * where the menu was opened, armed, the cut's far end following the pointer until a click picks it
 * (a tap, on a tablet). Whether the selected shape took it.
 */
export const armCircleSplit = (check: SplitAt): boolean =>
    activeLive?.armSplit(check) ?? false;

/**
 * Whether the selected shape's scissors are held up where a menu's preview mustn't clear them:
 * armed from the menu (Split from here…) or shown by the keyboard (Split…)
 */
export const redrawHeldScissors = (): void => activeLive?.redrawHeldScissors();

/** The selected shape's keyboard split put away, nothing cut (its keys went elsewhere) */
export const endActiveKeyboardSplit = (): void =>
    activeLive?.endKeyboardSplit();

export const splitScissorsHeld = (): boolean =>
    (activeLive?.armed() ?? false) || useKeyboardSplitStore.getState().active;

/**
 * A selected placed shape of any kind, edited in place (07-placed-boxes.md), as a field editor
 * mode: it claims presses on its handles and inside it. Its handles resize it (a box's stretch it),
 * a drag inside moves it, and each gesture is saved when it ends, as one undo step. A double click
 * on a member goes inside the box. A press that reaches inside ($mod on a member, away from the
 * box's controls) and other presses go through the editor's rules as usual. The selection box's own handles (#198) are off while it's on.
 */
export class LiveBoxMode implements FieldMode {
    private live: LiveBox;
    private readonly listeners = new Set<() => void>();
    readonly ownsSelectionBox = true;
    // The box turns with its own knob; the selection's typed rotation would take its members off
    // their spots
    readonly locksSelection = true;
    readonly gesture = { kind: "box", always: false } as const;

    private shown: Shown | null = null;
    /** The held roles of the gesture under way, from its press to its end */
    private held: HeldFieldGesture | null = null;
    /** The shape this mode last saved, until it's read back: the selection outlives only that */
    private saved: unknown = undefined;
    /** The beat shown when the gesture under way was pressed */
    private pressedAt: number | null = null;
    /** The box as last read during a gesture, for when the gesture changes nothing */
    private readDuringGesture: PlacedBox | null = null;
    /** What made the last press: a held key's rerun goes on with its reach (tablet 1.4) */
    private pressKind: PointerKind = "mouse";
    /** The scissors shown over a gap of the line (#1336), while the pointer is there */
    private scissors: Scissors | null = null;
    /** A press on the scissors: it splits there when let go */
    private scissorsPress: Scissors | null = null;
    /**
     * The scissors pressed on a circle's mark, dragged round it (#1337): the cut to the gap nearest
     * the pointer, which letting go makes. Null until the pointer leaves the scissors.
     */
    private scissorsDrag: Scissors | null = null;
    /** The cut the pointer picks for scissors pressed or armed on a circle, if it picks one */
    private scissorsAim: Scissors | null = null;
    /**
     * A circle's scissors armed from the menu (**Split from here…**, #1337): the next click picks
     * the cut's far end. Escape, or a click where the pointer picks no gap, puts them away.
     */
    private scissorsArmed: Scissors | null = null;
    /** **Shape: Split…** from the keyboard (#1358): the stops, which one, and the cut shown there */
    private keySplit: {
        readonly stops: readonly Scissors[];
        index: number;
        shown: Scissors;
    } | null = null;
    /** The press that ended armed scissors: its move and release are its own */
    private armedPress = false;
    /** A press on a circle's scissors has left them: back on them, letting go cuts nothing */
    private scissorsLeft = false;
    /**
     * A finger's or pen's press on a gap of the line (#1336): with no hover to show the scissors,
     * a tap there shows them, and they stay until the next press
     */
    private gapPress: Scissors | null = null;
    /** The scissors were shown by a tap, not a hover: they stay when the pointer leaves */
    private scissorsTapped = false;
    /** The places the shape can be split, marked off its edge, for the shape and reach they're of */
    private marks: {
        readonly params: unknown;
        readonly spots: number;
        readonly reach: number;
        readonly list: readonly SplitEdgeMark[];
    } | null = null;

    constructor(
        box: PlacedBox,
        private readonly queryClient: QueryClient,
        /**
         * What's drawn under the box and clickable outside it (the group path its members walk,
         * pathways AP-O3): it's asked what the box doesn't claim. Inside the box stays the box's.
         */
        private readonly under?: Pick<
            FieldMode,
            "takeClick" | "fieldMenuAt" | "cursorAt"
        >,
    ) {
        this.live = openLive(box);
    }

    /**
     * The box was saved or changed elsewhere; mid-gesture, the gesture's own box stays. The
     * selected handle stays only through this mode's own save (#557): an undo or redo clears it.
     */
    setBox(box: PlacedBox): void {
        if (this.live.gesture) {
            this.readDuringGesture = box;
            return;
        }
        this.readDuringGesture = null;
        // Scissors over the shape as it was (an undo, another page) would cut where it isn't
        if (
            !this.scissorsPress &&
            (!sameParams(box.params, this.live.box.params) ||
                box.recipe.id !== this.live.box.recipe.id ||
                box.spots !== this.live.box.spots)
        ) {
            this.scissorsArmed = null;
            this.scissorsAim = null;
            this.showScissors(null);
            this.endKeyboardSplit();
        }
        const saved = this.saved;
        // Read again unchanged (the playhead moved), the save may still be on its way
        if (!sameParams(box.params, this.live.box.params))
            this.saved = undefined;
        this.live = reopenLive(this.live, box, saved);
        this.emit();
    }

    /** The shape as it is now, a save on its way included (picking by hand reads it) */
    pickBox(): PlacedBox {
        return this.live.box;
    }

    /**
     * Members' spots set by hand (By hand, 09-who-goes-where.md), saved as one
     * undo step with the shape By hand; the shape shows them at once
     */
    saveSlots(slots: ReadonlyMap<number, number>): void {
        const box = this.live.box;
        this.saved = box.params;
        void commitBox(
            box,
            box.params,
            this.queryClient,
            false,
            undefined,
            // By hand from now on: Recalculate keeps these spots (owner, 2026-11-30)
            "hand",
            slots,
        );
        const saving = useSavingBoxStore.getState().box;
        if (saving) this.live = openLive(saving, this.live.selected);
        this.emit();
    }

    /** A pick session is on for this shape: it takes every press, as on the open shape */
    private picking(): boolean {
        return activeLive === this && pickSubject()?.about === "placed";
    }

    /** Whether a gesture is under way on `box`'s marchers, at the moment it was pressed */
    holds(box: PlacedBox): boolean {
        if (!this.live.gesture) return false;
        if (
            this.pressedAt !==
            displayedBeat(useTimelineSelectionStore.getState())
        )
            return false;
        const ids = new Set(box.recipe.members.map((m) => m.marcherId));
        const { members } = this.live.box.recipe;
        return (
            members.length === ids.size &&
            members.every((m) => ids.has(m.marcherId))
        );
    }

    /** Starts **Shape: Split…** on this shape: the scissors on its middle mark. False with none. */
    startKeyboardSplit(): boolean {
        const field = currentShapeField();
        if (!field) return false;
        const box = { ...this.live.box, params: this.live.params };
        const stops = splitStops(box, toolEnvFor(field));
        if (stops.length === 0) return false;
        this.scissorsArmed = null;
        const index = firstStop(stops);
        this.keySplit = { stops, index, shown: stops[index]! };
        this.showScissors(stops[index]!);
        useKeyboardSplitStore.setState({ active: true });
        this.emit();
        return true;
    }

    /** The next or last stop, or with `far` a circle's far end one gap round */
    stepKeyboardSplit(by: -1 | 1, far: boolean): boolean {
        const split = this.keySplit;
        if (!split) return false;
        if (far && split.shown.check.cut.kind === "ring") {
            const moved = movedFarEnd(split.shown, by);
            if (moved) split.shown = moved;
        } else {
            split.index = nextStop(split.stops, split.index, by);
            split.shown = split.stops[split.index]!;
        }
        this.showScissors(split.shown);
        this.emit();
        return true;
    }

    /** Splits where the keyboard's scissors are, and puts them away */
    finishKeyboardSplit(): boolean {
        const split = this.keySplit;
        if (!split) return false;
        this.endKeyboardSplit();
        splitThroughAction(
            split.shown.check.box,
            split.shown.check.cut,
            this.queryClient,
        );
        return true;
    }

    /**
     * The scissors held up again (the keyboard's, or armed from the menu), where a menu's preview
     * drew over them
     */
    redrawHeldScissors(): void {
        if (this.keySplit) this.showScissors(this.keySplit.shown);
        else if (this.scissorsArmed)
            showSplit(
                (this.scissorsAim ?? this.scissorsArmed).check.gap,
                this.scissorsArmed.at,
                (this.scissorsAim ?? this.scissorsArmed).check.mark ?? null,
                (this.scissorsAim ?? this.scissorsArmed).sides ?? null,
            );
    }

    /** Puts the keyboard's scissors away, nothing cut */
    endKeyboardSplit(): void {
        if (!this.keySplit) return;
        this.keySplit = null;
        this.showScissors(null);
        useKeyboardSplitStore.setState({ active: false });
        this.emit();
    }

    /**
     * Arms the scissors at the gap `check` cuts from on this circle (**Split from here…**): shown
     * with the halves, then aimed by the pointer. False where the check isn't this circle's.
     */
    armSplit(check: SplitAt): boolean {
        const field = currentShapeField();
        this.endKeyboardSplit();
        const { cut } = check;
        if (!field || cut.kind !== "ring" || !isRingBox(this.live.box))
            return false;
        if (check.box.recipe.id !== this.live.box.recipe.id) return false;
        const env = toolEnvFor(field);
        const mark = splitMarks(
            { ...this.live.box, params: this.live.params },
            env,
        ).find(
            (m) => m.check.cut.kind === "ring" && m.check.cut.from === cut.from,
        );
        if (!mark) return false;
        const armed: Scissors = {
            check: mark.check,
            at: mark.at,
            sides: mark.sides,
        };
        this.showScissors(armed);
        this.scissorsArmed = armed;
        this.scissorsAim = armed;
        this.emit();
        return true;
    }

    /** Whether scissors are armed from the menu (Split from here…) */
    armed(): boolean {
        return this.scissorsArmed !== null;
    }

    /** Puts armed scissors away: nothing cut */
    private disarm(): void {
        this.scissorsArmed = null;
        this.scissorsAim = null;
        this.showScissors(null);
        this.emit();
    }

    /**
     * Escape with a handle selected (#557): clears it, and says whether there was one. Through a
     * press on the scissors, it puts them away instead: letting go then splits nothing (#1337)
     */
    clearSelection(): boolean {
        if (this.keySplit) {
            this.endKeyboardSplit();
            return true;
        }
        if (this.scissorsArmed) {
            this.disarm();
            return true;
        }
        if (this.scissorsPress) {
            this.scissorsPress = null;
            this.scissorsDrag = null;
            this.scissorsAim = null;
            this.scissorsLeft = false;
            this.showScissors(null);
            this.emit();
            return true;
        }
        if (!this.live.selected) return false;
        this.live = clearLiveSelection(this.live);
        this.emit();
        return true;
    }

    /** Whether {@link clearSelection} has anything to let go of */
    hasSelection(): boolean {
        return (
            !!this.keySplit ||
            !!this.scissorsArmed ||
            !!this.scissorsPress ||
            !!this.live.selected
        );
    }

    claims(pointer: FieldPointer, press: FieldModePress): boolean {
        if (this.picking()) return true;
        // Armed scissors take the next press, wherever it is: it picks the cut's far end, or ends
        if (this.scissorsArmed) return true;
        if (this.onScissors(pointer)) return true;
        // A finger or pen on a gap of the line: a tap there shows the scissors
        if (this.gapAt(pointer)) return true;
        if (this.yieldsToEditor(pointer, press)) return false;
        if (this.pressed(pointer) !== null) return true;
        // Off the shape's own controls and body, on where one of its marchers starts the move:
        // the press begins picking by hand. A marcher's dot there keeps the press (P-1)
        return !press.onDot() && this.onStart(pointer);
    }

    /**
     * Whether `pointer` is on where a member starts the move into the shape, with the shape
     * selected whole and at rest: a press there begins picking by hand (09-who-goes-where.md)
     */
    private onStart(pointer: FieldPointer): boolean {
        const field = currentShapeField();
        if (
            !field ||
            activeLive !== this ||
            this.live.gesture ||
            useBoxSelectionStore.getState().inside !== null
        )
            return false;
        return onPlacedStart(
            this.live.box,
            pointer.field,
            toolEnvFor(field, undefined, { kind: pointer.kind }).hitRadius,
        );
    }

    /** Whether `pointer` is on the scissors shown ({@link scissorsNear}) */
    private onScissors(pointer: FieldPointer): boolean {
        return (
            this.scissors !== null && this.scissorsNear(pointer, this.scissors)
        );
    }

    /**
     * The split mark the pointer is near off the shape's edge (#1337, edge marks), and how near:
     * at 1 it's the scissors a click splits on. Null with none near, and through a gesture.
     */
    private markFor(pointer: FieldPointer): ReturnType<typeof markNear> | null {
        const field = currentShapeField();
        if (!field || this.live.gesture) return null;
        const env = toolEnvFor(field, undefined, { kind: pointer.kind });
        const box = { ...this.live.box, params: this.live.params };
        const cached = this.marks;
        const list =
            cached &&
            cached.params === box.params &&
            cached.spots === box.spots &&
            cached.reach === env.hitRadius
                ? cached.list
                : splitMarks(box, env);
        this.marks = {
            params: box.params,
            spots: box.spots,
            reach: env.hitRadius,
            list,
        };
        return markNear(list, pointer.field, env.hitRadius);
    }

    /** The scissors a tap at `pointer` shows: a finger's or pen's, over a gap of the line */
    private gapAt(pointer: FieldPointer): Scissors | null {
        const field = currentShapeField();
        if (!field || pointer.kind === "mouse" || this.live.gesture)
            return null;
        return scissorsAt(
            { ...this.live.box, params: this.live.params },
            pointer.field,
            toolEnvFor(field, undefined, { kind: pointer.kind }),
        );
    }

    /**
     * The mark the pointer hovers near (#1337, edge marks): small and growing as it comes closer,
     * then the scissors once it's on the button; nothing with none near
     */
    private hoverMark(found: ReturnType<typeof markNear> | null): void {
        if (found === null) {
            this.showScissors(null);
            return;
        }
        if (found.near >= 1) {
            this.showScissors(found.mark);
            return;
        }
        if (this.scissors !== null) this.showScissors(null);
        showSplitMark({ at: found.mark.at, near: found.near });
    }

    private showScissors(scissors: Scissors | null): void {
        this.scissorsTapped = false;
        this.scissors = scissors;
        showSplit(
            scissors?.check.gap ?? null,
            scissors?.at ?? null,
            scissors?.check.mark ?? null,
            scissors?.sides ?? null,
        );
    }

    /**
     * A press that reaches inside a placed box, by the field editor's own rule: the editor's,
     * which picks that marcher out of the box. Where the editor says no (you're inside this box
     * already, no member under the press), $mod is `constrain` on the box's own move. The box's
     * controls drawn over a member keep their press: on the pivot (the crosshair, or the center
     * dot that $mod pulls the pivot out of) $mod is reach inside's, and on a handle or the knob
     * it's `constrain` (on a corner, an equal-spaced resize).
     */
    private yieldsToEditor(
        pointer: FieldPointer,
        press: FieldModePress,
    ): boolean {
        if (!press.reachesInside()) return false;
        const field = currentShapeField();
        if (!field) return false;
        const { kind, params, spots } = this.live.box;
        const target = shapeTargetAt(
            kind,
            params,
            spots,
            pointer.field,
            {
                ...toolEnvFor(field, undefined, { kind: pointer.kind }),
                reachInside: true,
            },
            this.live.selected,
        );
        return !target || !OWN_CONTROLS.has(target.type);
    }

    press(pointer: FieldPointer, { isMac }: FieldModePress): void {
        if (this.picking()) {
            pressPick(pointer.field, pointer.kind);
            return;
        }
        const field = currentShapeField();
        this.endHeld();
        if (!field) return;
        // A press on the keyboard's scissors is theirs, as on the pointer's: let go there, it cuts
        // what they show. Any other press puts them away, and goes on as any press
        const keyed = this.keySplit?.shown;
        if (keyed && this.onScissors(pointer)) {
            this.endKeyboardSplit();
            this.showScissors(keyed);
            this.scissorsPress = keyed;
            this.scissorsLeft = false;
            return;
        }
        this.endKeyboardSplit();
        // Armed scissors (Split from here…): the press is theirs, and its click picks the far end
        // (`release`), so a press that turns into a pinch or a drag cuts nothing
        if (this.scissorsArmed) {
            this.armedPress = true;
            return;
        }
        // On the scissors, the press is theirs: let go there, it splits (#1336)
        if (this.onScissors(pointer)) {
            this.scissorsPress = this.scissors;
            this.scissorsLeft = false;
            return;
        }
        // A mark the pointer was coming near doesn't show under a press
        showSplitMark(null);
        // Any other press puts away scissors a tap showed
        if (this.scissorsTapped) this.showScissors(null);
        this.gapPress = this.gapAt(pointer);
        // Where a member starts the move, off the shape itself: picking by hand begins with this
        // press (`claims` kept it from a marcher's dot)
        if (
            !this.gapPress &&
            this.pressed(pointer) === null &&
            this.onStart(pointer) &&
            pressToPick(pointer.field, pointer.kind)
        )
            return;
        const { held, reachInside } = pressShapeKeys(
            pointer,
            {
                kind: this.live.box.kind,
                params: this.live.box.params,
                n: this.live.box.spots,
            },
            (reachInside) =>
                shapeTargetAt(
                    this.live.box.kind,
                    this.live.box.params,
                    this.live.box.spots,
                    pointer.field,
                    {
                        ...toolEnvFor(field, undefined, { kind: pointer.kind }),
                        reachInside,
                    },
                    this.live.selected,
                ),
            (at, roles) => this.rerun(at, roles),
            isMac,
        );
        this.held = held;
        this.pressedAt = displayedBeat(useTimelineSelectionStore.getState());
        this.pressKind = pointer.kind;
        this.live =
            pressLive(this.live, pointer.field, {
                ...toolEnvFor(field, held.roles(), { kind: pointer.kind }),
                reachInside,
            }) ?? this.live;
        this.emit();
    }

    move(pointer: FieldPointer): void {
        if (this.picking()) {
            movePick(pointer.field);
            return;
        }
        const field = currentShapeField();
        if (!field || this.armedPress) return;
        if (this.scissorsPress) {
            this.dragScissors(pointer);
            return;
        }
        this.live = moveLive(
            this.live,
            pointer.field,
            toolEnvFor(field, this.held?.move(pointer), { kind: pointer.kind }),
        );
        this.emit();
    }

    /**
     * The pressed scissors of a circle dragged (#1337, owner 2026-12-01): the far end of the cut
     * follows the pointer round the circle, gap to gap; back on the scissors, it's the halves again
     */
    private dragScissors(pointer: FieldPointer): void {
        const pressed = this.scissorsPress;
        if (!pressed) return;
        if (!this.scissorsNear(pointer, pressed)) this.scissorsLeft = true;
        // Back where it started after leaving: no cut shown, and letting go cuts nothing
        if (this.scissorsLeft && this.scissorsNear(pointer, pressed)) {
            if (pressed.check.cut.kind !== "ring") return;
            this.scissorsDrag = null;
            this.scissorsAim = null;
            this.scissors = pressed;
            showSplit(null, pressed.at, null, null);
            return;
        }
        this.followScissors(pressed, pointer);
        this.scissorsDrag = this.scissors === pressed ? null : this.scissorsAim;
    }

    /**
     * Scissors on a circle, pressed or armed from the menu (#1337), aimed by the pointer: the cut to
     * the gap it picks, shown with what each piece gets ({@link scissorsAim}); the halves on the
     * scissors; no cut shown where it picks none, so letting go or clicking there cuts nothing
     */
    private followScissors(from: Scissors, pointer: FieldPointer): void {
        const field = currentShapeField();
        if (!field) return;
        const env = toolEnvFor(field, undefined, { kind: pointer.kind });
        const onThem = this.scissorsNear(pointer, from);
        const next = draggedScissors(
            from,
            pointer.field,
            onThem,
            env.hitRadius,
        );
        if (next === null) return;
        this.scissors = from;
        if (next === "none") {
            this.scissorsAim = null;
            showSplit(null, from.at, null, null);
            return;
        }
        this.scissorsAim = next;
        if (next !== from) this.scissors = next;
        showSplit(next.check.gap, next.at, next.check.mark ?? null, next.sides);
    }

    /** A role key pressed or released mid-drag: the last move again, at the last pointer */
    private rerun(at: XY, roles: Roles): void {
        const field = currentShapeField();
        if (!field) return;
        this.live = moveLive(
            this.live,
            at,
            toolEnvFor(field, roles, { kind: this.pressKind }),
        );
        this.emit();
    }

    private endHeld(): void {
        this.held?.end();
        this.held = null;
    }

    release(pointer: FieldPointer, click: LiveClick | null): void {
        if (this.picking()) {
            releasePick();
            return;
        }
        this.endHeld();
        if (this.armedPress) {
            this.armedPress = false;
            // A click picks the far end where it is and cuts, or cuts nothing where it picks no
            // gap; either way the scissors are put away. A drag leaves them armed.
            const armed = this.scissorsArmed;
            if (armed && click) {
                this.followScissors(armed, pointer);
                const aim = this.scissorsAim;
                this.disarm();
                if (aim)
                    splitThroughAction(
                        aim.check.box,
                        aim.check.cut,
                        this.queryClient,
                    );
            }
            this.emit();
            return;
        }
        const scissors = this.scissorsPress;
        if (scissors) {
            const dragged = this.scissorsDrag;
            const left = this.scissorsLeft;
            this.scissorsPress = null;
            this.scissorsDrag = null;
            this.scissorsAim = null;
            this.scissorsLeft = false;
            this.showScissors(null);
            // A circle's scissors dragged round it: the cut where the pointer took its far end
            if (dragged)
                splitThroughAction(
                    dragged.check.box,
                    dragged.check.cut,
                    this.queryClient,
                );
            // Let go off them (dragged away), or back on them after leaving, it does nothing; a
            // circle's let go on them unmoved past the click's slop still cuts in halves
            else if (
                (click || (scissors.check.cut.kind === "ring" && !left)) &&
                this.scissorsNear(pointer, scissors)
            )
                splitThroughAction(
                    scissors.check.box,
                    scissors.check.cut,
                    this.queryClient,
                );
            this.emit();
            return;
        }
        const gap = this.gapPress;
        this.gapPress = null;
        const before = this.live;
        const out = releaseLive(
            before,
            // Shift never narrows the selection to one marcher (review of #900); nor does a tap
            // the gap took, though a dot is near on a short one (#1336)
            click && {
                ...click,
                onDot:
                    !pointer.shift && !gap && this.memberAt(pointer) !== null,
            },
        );
        this.live = out.live;
        if (out.changed) {
            this.saved = out.live.params;
            void commitBox(before.box, out.live.params, this.queryClient);
            // The next press goes on from the shape as saved, before the selection hears of it
            const saving = useSavingBoxStore.getState().box;
            if (saving) this.live = openLive(saving, this.live.selected);
            this.readDuringGesture = null;
        }
        this.catchUp();
        // A finger's or pen's tap on a gap: the scissors there, to tap to split (no hover shows them)
        if (gap && click && !click.double && !out.changed && !out.enter) {
            this.showScissors(gap);
            this.scissorsTapped = true;
        }
        this.emit();
        if (!out.changed && out.enter)
            this.enterAt(out.enterAt ?? pointer.field);
    }

    /**
     * A press held still for a long press (a pen, tablet 1.5) gives way to the menus a right-click
     * there opens: a handle's, else the field's for the box's marchers. Cancelled, it saves
     * nothing.
     */
    longPress(): boolean {
        return this.picking() ? pickLongPress() : true;
    }

    /** A right-click on a handle with a menu (a Line's point or segment, #569) opens it */
    openMenu(pointer: FieldPointer): boolean {
        // Picking by hand: takes back the pair under it (09-who-goes-where.md)
        if (this.picking()) {
            takeBackPairAt(pointer.field, pointer.kind);
            return true;
        }
        const field = currentShapeField();
        if (!field || this.live.gesture) return false;
        const { kind, spots } = this.live.box;
        const env = toolEnvFor(field, undefined, { kind: pointer.kind });
        const target = shapeTargetAt(
            kind,
            this.live.params,
            spots,
            pointer.field,
            env,
            this.live.selected,
        );
        // A placed line splits where it's right-clicked (#1336): the host's entry, after the kind's;
        // on a marcher, just after it
        const at = pointer.field;
        const splitAt = (params: unknown) =>
            splitCheck({ ...this.live.box, params }, at, env.hitRadius);
        return openHandleMenu(
            kind,
            this.live.params,
            spots,
            target,
            pointer.screen,
            (key, value) =>
                value === SPLIT_VALUE
                    ? this.split(splitAt(this.live.params))
                    : this.pickMenu(key, value),
            (params) => {
                // A box's or loop's handles offer no Split here of their own: a right-click in a
                // gap is the field menu's, which offers it and Split from here… (`useSplitHere`)
                if (isBoxKind(this.live.box) || isRingBox(this.live.box))
                    return [];
                const check = splitAt(params);
                return check ? [splitSection(check)] : [];
            },
            // A point a marcher stands on is the marcher's to a double-click (#1700)
            { marcherOn: (point) => marcherOn(this.live, point) },
        );
    }

    /** Split here picked: the shape split in two where the menu was opened, the menu closed */
    private split(check: ReturnType<typeof splitCheck>): null {
        closeHandleMenu();
        if (check?.ok)
            splitThroughAction(check.box, check.cut, this.queryClient);
        return null;
    }

    /**
     * An entry of a handle's menu picked: saved as one undo step when it changed something. The
     * shape after it, for the menu.
     */
    private pickMenu(
        key: string,
        value: string,
    ): { params: unknown; n: number } | null {
        const field = currentShapeField();
        if (!field) return null;
        const before = this.live;
        const out = pickLive(before, key, value, toolEnvFor(field));
        this.live = out.live;
        if (out.changed) {
            this.saved = out.live.params;
            void commitBox(before.box, out.live.params, this.queryClient);
            const saving = useSavingBoxStore.getState().box;
            if (saving) this.live = openLive(saving, this.live.selected);
        }
        this.emit();
        return { params: this.live.params, n: this.live.box.spots };
    }

    /** A click outside the box may be on what's drawn under it */
    takeClick(pointer: FieldPointer, double: boolean): boolean {
        return this.under?.takeClick?.(pointer, double) ?? false;
    }

    /** A right-click outside the box may be on what's drawn under it; inside it's the box's */
    fieldMenuAt(pointer: FieldPointer): readonly string[] | null {
        if (this.pressed(pointer) !== null) return null;
        return this.under?.fieldMenuAt?.(pointer) ?? null;
    }

    /** Whether `pointer` is on `scissors`: on the button as drawn, or within a handle's reach */
    private scissorsNear(pointer: FieldPointer, scissors: Scissors): boolean {
        const field = currentShapeField();
        if (!field) return false;
        const env = toolEnvFor(field, undefined, { kind: pointer.kind });
        const reach = Math.max(
            env.hitRadius,
            (SCISSORS_RADIUS_PX + SCISSORS_RING_PX) / (env.zoom ?? 1),
        );
        return (
            Math.hypot(
                pointer.field.x - scissors.at.x,
                pointer.field.y - scissors.at.y,
            ) <= reach
        );
    }

    cancel(): void {
        this.endKeyboardSplit();
        this.scissorsArmed = null;
        this.armedPress = false;
        this.scissorsAim = null;
        this.scissorsPress = null;
        this.scissorsDrag = null;
        this.scissorsLeft = false;
        this.gapPress = null;
        this.showScissors(null);
        if (this.picking()) {
            releasePick();
            return;
        }
        this.endHeld();
        this.live = openLive(this.live.box, this.live.selected);
        this.catchUp();
        this.emit();
    }

    /** A gesture that ended without a save takes the box read while it was held */
    private catchUp(): void {
        if (this.readDuringGesture) this.setBox(this.readDuringGesture);
    }

    leave(): void {
        if (this.picking()) hoverPick(null);
        showSplitMark(null);
        setShapePointerOver(false);
        showScissorsHot(false);
        if (
            !this.scissorsPress &&
            !this.scissorsTapped &&
            !this.scissorsArmed &&
            !this.keySplit
        )
            this.showScissors(null);
    }

    cursorAt(pointer: FieldPointer, hover?: FieldModeHover) {
        if (this.picking()) {
            hoverPick(pointer.field, pointer.kind);
            return "crosshair";
        }
        const field = currentShapeField();
        if (!field) return null;
        // Armed scissors: the cut's far end follows the pointer round the circle
        if (this.scissorsArmed) {
            this.followScissors(this.scissorsArmed, pointer);
            setShapePointerOver(true);
            return this.scissorsAim ? "pointer" : null;
        }
        const { kind } = this.live.box;
        const target = shapeTargetAt(
            kind,
            this.live.params,
            this.live.box.spots,
            pointer.field,
            toolEnvFor(field, undefined, { kind: pointer.kind }),
            this.live.selected,
        );
        // The editor asks for the cursor as the pointer moves, so this is where hovering is seen.
        // Near a mark off the shape's edge (not on a handle, the knob or the pivot), scissors to
        // split there (#1337, edge marks)
        const near =
            target === null || !takesFromMarks(target)
                ? this.markFor(pointer)
                : null;
        // Scissors a tap showed stay until the next press, wherever a pen hovers meanwhile
        // The keyboard's scissors stay where the arrows put them
        if (
            !this.scissorsPress &&
            !this.keySplit &&
            !(this.scissorsTapped && !near)
        )
            this.hoverMark(near);
        const onThem = this.scissors !== null && this.onScissors(pointer);
        showScissorsHot(onThem);
        if (onThem) {
            setShapePointerOver(true);
            return "pointer";
        }
        setShapePointerOver(target !== null);
        if (target)
            return shapeCursor(
                kind,
                this.live.params,
                this.live.box.spots,
                target,
                this.live.selected,
            );
        // Where a member starts the move: a press there begins picking by hand
        if (!hover?.onDot() && this.onStart(pointer)) return "pointer";
        return this.under?.cursorAt(pointer, hover) ?? null;
    }

    drawing() {
        const preview = usePlacedBoxPreviewStore.getState().params;
        const calm = shapeCalm(this.live.gesture !== null);
        const { pivotPreview, scrubbing, groupMenu, stepShown, rowsGapShown } =
            useShapePointerStore.getState();
        const walks =
            useUiSettingsStore.getState().uiSettings.shapeWalks ?? false;
        const start = moveStart();
        if (
            this.shown?.walks !== walks ||
            this.shown.start !== start ||
            this.shown.live !== this.live ||
            this.shown.preview !== preview ||
            this.shown.calm !== calm ||
            this.shown.pivotPreview !== pivotPreview ||
            this.shown.scrubbing !== scrubbing ||
            this.shown.groupMenu !== groupMenu ||
            this.shown.stepShown !== stepShown ||
            this.shown.rowsGapShown !== rowsGapShown
        )
            this.shown = {
                live: this.live,
                preview,
                calm,
                pivotPreview,
                scrubbing,
                groupMenu,
                stepShown,
                rowsGapShown,
                walks,
                start,
            };
        const drawing = drawingOf(this.shown);
        // Picking by hand on it, or its move previewed (09-who-goes-where.md)
        return drawing && activeLive === this
            ? placedPickDrawing(
                  drawing,
                  this.live.box,
                  // At rest, selected whole: where its marchers start, faintly
                  this.live.gesture === null &&
                      preview === null &&
                      useBoxSelectionStore.getState().inside === null,
              )
            : drawing;
    }

    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        const unsubscribe = usePlacedBoxPreviewStore.subscribe(listener);
        const offPointer = useShapePointerStore.subscribe(listener);
        const offPick = usePickStore.subscribe(listener);
        const offPreview = useMovePreviewStore.subscribe(listener);
        // A save landing while its move is previewed: Preview walks where playback now has them
        const offResolver = useTimelineResolverStore.subscribe((now, was) => {
            if (
                now.version !== was.version &&
                useMovePreviewStore.getState().t !== null
            )
                listener();
        });
        // The Pathways toggle, and the move it draws the walks of
        const offSettings = useUiSettingsStore.subscribe(listener);
        let start = moveStart();
        const offSelection = useTimelineSelectionStore.subscribe(() => {
            // Not every playhead tick: only a new move
            const now = moveStart();
            if (now === start) return;
            start = now;
            listener();
        });
        return () => {
            this.listeners.delete(listener);
            unsubscribe();
            offPointer();
            offPick();
            offPreview();
            offResolver();
            offSettings();
            offSelection();
        };
    }

    private pressed(pointer: FieldPointer): LiveBox | null {
        const field = currentShapeField();
        if (!field) return null;
        return pressLive(
            this.live,
            pointer.field,
            toolEnvFor(field, undefined, { kind: pointer.kind }),
        );
    }

    /** The member whose dot is under `pointer`, within a handle's reach, if any */
    private memberAt(pointer: FieldPointer): number | null {
        const field = currentShapeField();
        if (!field) return null;
        const reach = toolEnvFor(field).hitRadius;
        const at = pointer.field;
        const hit = this.live.box.recipe.members.find(
            (m) => Math.hypot(m.x - at.x, m.y - at.y) <= reach,
        );
        return hit?.marcherId ?? null;
    }

    /** Goes inside the box at the member nearest `at` */
    private enterAt(at: XY): void {
        let best: { id: number; d: number } | null = null;
        for (const m of this.live.box.recipe.members) {
            const d = Math.hypot(m.x - at.x, m.y - at.y);
            if (!best || d < best.d) best = { id: m.marcherId, d };
        }
        if (best) enterBox(best.id);
    }

    private emit(): void {
        // The floating editor stays faded through a gesture, as the open shape's does (#426)
        setShapeDragging(this.live.gesture !== null);
        for (const listener of this.listeners) listener();
    }
}
