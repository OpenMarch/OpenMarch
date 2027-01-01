/**
 * The timeline's Equipment lane (ADR 0015 D-7; fork #991 option E, #992): under the drill rows,
 * shown while the show has Equipment cues or the user added it from the Lanes button. One row per
 * group of performers with the same Equipment history (a cue for the whole guard is one row of
 * bars), folding into a stacked summary of how many hold each thing.
 *
 * - A lasting cue is a bar to the performer's next cue, a momentary one a rounded pill; the
 *   section's usual (not a cue) is a dashed bar.
 * - Click a cue to pick it: the cue commands (Add selected to this cue, Remove selected from this
 *   cue, lasting or momentary, Move cue to playhead, Delete cue) act on it. The click also selects
 *   the cue's counts, as a click on a move's clip selects the move's: the start flag to its start,
 *   the playhead to its end. Right-click or long-press a cue for its menu.
 * - Drag a cue sideways to move it to another count, as a move's clip moves: whole beats, pulled to
 *   page lines (Alt drags free of them). Drag a momentary cue's end to change its length. Each drag
 *   is one undo step, and a cue whose performers span several rows moves in all of them.
 * - Click a row's name to select its performers.
 * - A press on empty lane space (or a dashed usual bar) is the timeline's, as on the audio lane: a
 *   click moves the playhead there, a drag scrubs. Presses on cues, the lane's name and its buttons
 *   stay in the lane. Cue bars and grips are timeline controls (`data-timeline-interactive`), so a
 *   finger drags them rather than panning, and a finger's tap on empty space seeks.
 *
 * The Visible lane (fork #1245) is this lane drawn from Visible cues (`kind` "visible"): rows of
 * performers and props, a "Hidden" bar while they're hidden and "Visible" once
 * they're back. Visible cues are lasting only, so their bars have no end edge and their menu no
 * momentary lengths.
 *
 * The Position lane (fork #1297) is this lane drawn from Position cues (`kind` "position"): a bar
 * for a position, a pill for a spin or a toss, named with a toss's number ("Toss 6"). A toss
 * always has a length, so its end edge stops at the next position and it stays momentary; a
 * spin's dragged there keeps going until that position. A
 * length is written when the drag is let go: the preview is the lane's own, and the 3D View
 * bakes a row per length only then. The counts a change takes are drawn faint before its cue's
 * count, where the compile puts them. Its cue menu also changes the value, a toss's number and
 * how long a change takes (`PositionCueMenu.tsx`). After a toss the performers stay in its catch
 * position until their next lasting cue, as the 3D View plays it: that stretch is drawn faint in
 * the catch position's name, not as the bar of the cue that was underneath. A cue that fits none
 * of its performers any more (they were given other equipment) has a hollow, red-edged bar on a
 * row of its own, so it can be picked, moved or deleted.
 *
 * The Lower body lane is this lane drawn from Lower body cues (`kind` "posture", the cue type's
 * stored name): a bar for a stance, a lunge, a kneel or a plié, a pill for a rond de jambe, and the
 * counts the way in takes drawn faint before it. A cue its performers march all through is
 * hollow, since legs only leave the step on a stop. Its menu is `LowerBodyCueMenu.tsx`'s.
 */
import {
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
    CaretDownIcon,
    CaretRightIcon,
    EyeSlashIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
    VISIBLE_OFF,
    cueLibraryValue,
    currentCueValueId,
} from "@openmarch/core";
import {
    LANE_LABEL_INSET,
    LANE_LABEL_STICKY_CLASS,
    type TimelineBand,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    TIMELINE_MENU_CONTENT_CLASS,
} from "@/components/timeline/TimelineRangeMenu";
import {
    clamp,
    isPageSnapDisabled,
} from "@/components/timeline/TimelineGeometry";
import { snapEdgeBeat } from "@/components/timeline/timelineEdgeSnap";
import { clipHandleWidth } from "@/components/timeline/TimelineClipResize";
import { TouchHitArea } from "@/components/timeline/TouchHitArea";
import { useLaneBeats } from "./useLaneBeats";
import {
    clipEdgeHitInside,
    TOUCH_HIT_SIZE,
} from "@/components/timeline/touchTargets";
import { cueEdgeDrag, cueNeighbours, turnCounts } from "@/cues/cueEdges";
import { START_INK } from "@/components/timeline/startFlagInk";
import {
    cueNaturalLength,
    isMomentaryOnly,
    isMove,
    cueLeastLength,
    positionKeyOf,
    positionRoom,
    tossNumberOf,
} from "@/cues/position";
import type { DatabaseCue } from "@/db-functions/cues";
import { PositionValueMenu, TossNumberField } from "./PositionCueMenu";
import { LowerBodyCueMenu } from "./LowerBodyCueMenu";
import { LOWER_BODY_STANDING } from "@/cues/lowerBody";
import { lowerBodyShapeName } from "@/cues/lowerBodyNames";
import { useShowPaths } from "@/cues/useTravelHeadings";
import { withEquipmentSet } from "@/cues/equipment";
import { compileShowCues } from "@/cues/showCues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import {
    actionDisabledReason,
    runAction,
    isActionChecked,
    isActionEnabled,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { getActionLabel } from "@/shortcuts/labels";
import { useIsPlaying } from "@/context/IsPlayingContext";
import {
    facingMarcherIds,
    useShowCues,
    type EditorCues,
} from "@/cues/useShowCues";
import { noteEditAhead, withEditsAhead } from "@/cues/cuesAhead";
import { pickedCueIn, useCueSelectionStore } from "@/cues/cueSelectionStore";
import { describePerformers } from "@/cues/cueLabel";
import { cueChangeEdit } from "@/cues/useCueCommands";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { itemKeyOf } from "@/cues/equipmentItems";
import { FlagPicture } from "@/components/assets/FlagPicture";
import type { ShowFlag } from "@/showAssets/flags";
import {
    setLaneFolded,
    useLaneFolded,
    useLaneShown,
} from "@/timeline/timelineLanes";
import { LanesButton, useLaneNameMenu } from "./LanesMenu";
import { useFacingLaneParts } from "./FacingLane";
import { useLaneReveal } from "@/timeline/laneReveal";
import {
    DRAG_SLOP_PX,
    EMPTY,
    HEADER,
    LANE_HEADER_BUTTON_CLASS,
    onPlaybackStart,
    PAD,
    ROW,
    ROW_NAME_GAP,
    SUMMARY,
    barName,
    isTightName,
    pieceProblem,
    useLongPressMenu,
    useRowNameWidth,
} from "./cueLaneParts";
import {
    countToSpecBeat,
    equipmentLane,
    lowerBodyLane,
    positionLane,
    visibleLane,
    type EquipmentLane as LaneData,
    type LanePiece,
    type LaneRow,
    type LaneTone,
} from "@/cues/equipmentLane";

/**
 * Which cue lane this is: Equipment, Position (fork #1297), Lower body or Visible (fork #1245),
 * drawn the same way
 */
export type ValueLaneKind = "equipment" | "position" | "posture" | "visible";

/** Each thing held, or on or off the field, as a lane color. */
const FILL: Readonly<Record<LaneTone, string>> = {
    flag: "bg-accent/60",
    // swing flags are flags in the lane's colors
    swing: "bg-accent/60",
    rifle: "bg-yellow/70",
    sabre: "bg-green/70",
    winds: "bg-text/20",
    battery: "bg-red/30",
    none: "bg-text/10",
    on: "bg-green/40",
    // Lower body: in a shape, or standing
    shape: "bg-accent/40",
    stand: "bg-text/10",
    // Hidden: faint stripes, as the field draws hidden ones faint
    off: "bg-text/10 bg-[repeating-linear-gradient(135deg,transparent_0_4px,color-mix(in_srgb,currentColor_18%,transparent)_4px_8px)]",
};

/** Each lane's words and controls */
const KIND = {
    equipment: {
        testId: "equipment-lane",
        labelKey: "cues.lane.equipment",
        emptyKey: "cues.lane.empty",
        toggle: "toggleEquipmentLane",
    },
    position: {
        testId: "position-lane",
        labelKey: "cues.lane.position",
        emptyKey: "cues.lane.positionEmpty",
        toggle: "togglePositionLane",
    },
    posture: {
        testId: "lower-body-lane",
        labelKey: "cues.lane.lowerBody",
        emptyKey: "cues.lane.lowerBodyEmpty",
        toggle: "toggleLowerBodyLane",
    },
    visible: {
        testId: "visible-lane",
        labelKey: "cues.lane.visible",
        emptyKey: "cues.lane.visibleEmpty",
        toggle: "toggleVisibleLane",
    },
} as const satisfies Record<
    ValueLaneKind,
    { testId: string; labelKey: string; emptyKey: string; toggle: ActionId }
>;

/** The lane's rows from a show's cues */
function laneOf(
    kind: ValueLaneKind,
    show: Pick<EditorCues, "compiled" | "cues" | "usual" | "countOfBeat">,
    takers: () => readonly number[],
    /** The Lower body lane: each performer's path */
    paths?: ReturnType<typeof useShowPaths>,
): LaneData {
    if (kind === "posture")
        return lowerBodyLane({
            compiled: show.compiled,
            cues: show.cues,
            usual: show.usual,
            paths,
        });
    if (kind === "position")
        return positionLane({
            compiled: show.compiled,
            cues: show.cues,
            usual: show.usual,
            countOfBeat: show.countOfBeat,
        });
    return kind === "equipment"
        ? equipmentLane({
              compiled: show.compiled,
              cues: show.cues,
              usual: show.usual,
          })
        : visibleLane({
              compiled: show.compiled,
              cues: show.cues,
              takers: takers(),
          });
}

const MOMENTARY_LENGTHS = [1, 2, 4, 8, 16] as const;
/** The counts a position's change can take from its cue's menu: at once, or over these */
const CHANGE_COUNTS = [0, 1, 2, 4] as const;
/** A bar's padding inside each end, in px (`px-4`) */
const BAR_PADDING = 4;

/** The lane's height: its header, then its rows, the summary, or the empty hint. */
export function equipmentLaneHeight(
    lane: LaneData | null,
    folded: boolean,
): number {
    if (!lane || lane.rows.length === 0) return HEADER + EMPTY + PAD;
    return HEADER + (folded ? SUMMARY : lane.rows.length * ROW) + PAD;
}

/**
 * The Equipment lane as the timeline's `lanes`, or undefined while it's hidden (the Lanes menu and
 * the `toggleEquipmentLane` action, saved in the UI settings).
 */
export function useEquipmentLaneBand(): TimelineBand | undefined {
    const shown = useLaneShown("equipment");
    const folded = useLaneFolded("equipment");
    const positionShown = useLaneShown("position");
    const positionFolded = useLaneFolded("position");
    const lowerBodyShown = useLaneShown("posture");
    const lowerBodyFolded = useLaneFolded("posture");
    const visibleShown = useLaneShown("visible");
    const visibleFolded = useLaneFolded("visible");
    const facing = useFacingLaneParts();
    const show = useShowCues();
    const beats = useTimingObjects()?.beats;
    const lane = useMemo(
        () => (show ? laneOf("equipment", show, () => []) : null),
        [show],
    );
    const position = useMemo(
        () => (show ? laneOf("position", show, () => []) : null),
        [show],
    );
    // Paths are read only for a show with Lower body cues, and apart from its compile: an edit to
    // the drill draws this lane again and compiles nothing
    const paths = useShowPaths(
        beats,
        lowerBodyShown && !!show?.cues.some((c) => c.type === "posture"),
    );
    const lowerBody = useMemo(
        () => (show ? laneOf("posture", show, () => [], paths) : null),
        [show, paths],
    );
    const visible = useMemo(
        () =>
            show ? laneOf("visible", show, () => facingMarcherIds(show)) : null,
        [show],
    );
    return useMemo(() => {
        if (!beats) return undefined;
        // The lanes area: the cue lanes that show. The Lanes button isn't in it: it sits in the
        // timeline's bottom-left corner (`corner`), where it's in view however the timeline scrolls
        const equipmentHeight = shown ? equipmentLaneHeight(lane, folded) : 0;
        // Position sits under Equipment: how they hold what the lane above gives them
        const positionHeight = positionShown
            ? equipmentLaneHeight(position, positionFolded)
            : 0;
        const lowerBodyTop = equipmentHeight + positionHeight;
        const lowerBodyHeight = lowerBodyShown
            ? equipmentLaneHeight(lowerBody, lowerBodyFolded)
            : 0;
        const facingTop = lowerBodyTop + lowerBodyHeight;
        const facingHeight = facing.height;
        const visibleHeight = visibleShown
            ? equipmentLaneHeight(visible, visibleFolded)
            : 0;
        const lanesHeight = facingTop + facingHeight + visibleHeight;
        return {
            height: lanesHeight,
            // Only a shown cue lane keeps the playhead and start flag above it
            takesPresses:
                shown ||
                positionShown ||
                lowerBodyShown ||
                facingHeight > 0 ||
                visibleShown,
            render: (geometry) => (
                <>
                    {shown && (
                        <EquipmentLaneView
                            kind="equipment"
                            geometry={geometry}
                            lane={lane}
                            show={show}
                            beats={beats}
                            folded={folded}
                        />
                    )}
                    {positionShown && (
                        <EquipmentLaneView
                            kind="position"
                            geometry={{
                                ...geometry,
                                top: geometry.top + equipmentHeight,
                            }}
                            lane={position}
                            show={show}
                            beats={beats}
                            folded={positionFolded}
                        />
                    )}
                    {lowerBodyShown && (
                        <EquipmentLaneView
                            kind="posture"
                            geometry={{
                                ...geometry,
                                top: geometry.top + lowerBodyTop,
                            }}
                            lane={lowerBody}
                            paths={paths}
                            show={show}
                            beats={beats}
                            folded={lowerBodyFolded}
                        />
                    )}
                    {facing.render({
                        ...geometry,
                        top: geometry.top + facingTop,
                    })}
                    {visibleShown && (
                        <EquipmentLaneView
                            kind="visible"
                            geometry={{
                                ...geometry,
                                top: geometry.top + facingTop + facingHeight,
                            }}
                            lane={visible}
                            show={show}
                            beats={beats}
                            folded={visibleFolded}
                        />
                    )}
                </>
            ),
            corner: <LanesButton />,
        };
    }, [
        shown,
        folded,
        lane,
        positionShown,
        positionFolded,
        position,
        lowerBodyShown,
        lowerBodyFolded,
        lowerBody,
        paths,
        visibleShown,
        visibleFolded,
        visible,
        show,
        beats,
        facing,
    ]);
}

type CueMenu = { x: number; y: number; cueId: number };
/** A cue being dragged: moved by `delta` beats, or its length changed by `delta` counts. */
/**
 * A cue being dragged: its body (`move`), or its start or end edge, and how far each end of its bar
 * has gone, in beats
 */
type LaneDrag = {
    cueId: number;
    mode: "move" | "start" | "end";
    /** What the drop would write, drawn as the preview; null while it would change nothing */
    edit: CueEdit | null;
};

export function EquipmentLaneView({
    kind = "equipment",
    geometry,
    lane,
    paths,
    show,
    beats: storedBeats,
    folded,
}: {
    kind?: ValueLaneKind;
    geometry: TimelineBandGeometry;
    lane: LaneData | null;
    /** The Lower body lane: each performer's path, for a drag's preview */
    paths?: ReturnType<typeof useShowPaths>;
    show: EditorCues | null;
    beats: readonly { id: number; duration: number; position: number }[];
    folded: boolean;
}) {
    // Past the stored counts too, as far as the timeline draws (#338)
    const beats = useLaneBeats(storedBeats, geometry.beatCount);
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    // Like move clips, cues don't drag or resize while the show plays
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    // The picked cue, if it's one of this show's (ids are per file)
    const pickedCueId = useCueSelectionStore((s) => s.cueId);
    const pickedAt = useCueSelectionStore((s) => s.createdAt);
    const picked = show
        ? (pickedCueIn(show.cues, { cueId: pickedCueId, createdAt: pickedAt })
              ?.id ?? null)
        : null;
    const pickCue = useCueSelectionStore((s) => s.pick);
    const pick = (cueId: number | null) =>
        pickCue(
            cueId === null
                ? null
                : (show?.cues.find((c) => c.id === cueId) ?? null),
        );
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const [menu, setMenu] = useState<CueMenu | null>(null);
    const [drag, setDrag] = useState<LaneDrag | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    // A cue just set shows its lane, below the fold or not (#1315)
    useLaneReveal(kind, rootRef);
    const parts = KIND[kind];
    const testId = parts.testId;
    // Visible cues are lasting only: no end edge, no momentary lengths
    const lastingOnly = kind === "visible";
    const ppb = geometry.pixelsPerBeat;
    const { xOf, axis, specOf } = useMemo(() => {
        const axis = createTimelineBeatAxis(beats);
        const specOf = new Map(beats.map((b, i) => [b.id, i]));
        const ids = show?.beatIds ?? [];
        return {
            axis,
            specOf,
            xOf: (count: number) =>
                axis.toView(countToSpecBeat(count, ids, specOf)) * ppb,
        };
    }, [beats, show, ppb]);
    // While dragging, the lane as the drop would leave it: the same planned edit, compiled
    const previewLane = useMemo(() => {
        if (!drag?.edit || !show) return null;
        const cues = withEquipmentSet(
            withEditsAhead(show, storedBeats).cues,
            drag.edit,
        );
        const compiled = compileShowCues(
            show.marchers,
            beats,
            cues,
            show.values,
            show.propIds,
        );
        return laneOf(
            kind,
            {
                compiled: compiled.compiled,
                cues,
                usual: compiled.usual,
                countOfBeat: compiled.countOfBeat,
            },
            () => facingMarcherIds(show),
            paths,
        );
    }, [drag, show, beats, storedBeats, kind, paths]);
    const rows = (previewLane ?? lane)?.rows ?? [];
    const flagOf = (value: string | null): ShowFlag | undefined => {
        const flags = show?.flags ?? [];
        return value ? flags.find((f) => f.value === value) : undefined;
    };
    const valueName = (value: string | null) => {
        if (kind === "visible")
            return t(
                value === VISIBLE_OFF
                    ? "cues.value.visibleOff"
                    : "cues.value.visibleOn",
            );
        if (kind === "position") {
            const key = positionKeyOf(value);
            return key ? t(`cues.position.${key}`) : (value ?? "");
        }
        // one of the show's flags (fork #985): its own name
        const flag = flagOf(value);
        if (flag) return flag.name;
        const key = value === null ? "none" : itemKeyOf(value);
        if (key === "none" || key === "winds" || key === "battery")
            return t(`cues.value.${key}`);
        return key ? t(`cues.item.${key}`) : (value ?? "");
    };
    /**
     * What a cue sets, a toss with its number ("Toss 6"). `short` gives a Position value's
     * abbreviation ("R flat", "Hilt 4") for a bar too narrow for its name, or undefined where
     * there is none.
     */
    const cueValueName = (
        cue: DatabaseCue | undefined,
        value: string | null,
        short = false,
    ) => {
        if (kind === "posture")
            return lowerBodyShapeName(
                {
                    value: value ?? LOWER_BODY_STANDING,
                    settings: cue?.settings ?? {},
                },
                (key, params) => t(key, params),
                short,
            );
        const key = kind === "position" ? positionKeyOf(value) : null;
        if (short && !key) return undefined;
        const name = short ? t(`cues.positionShort.${key}`) : valueName(value);
        const number =
            kind === "position" &&
            cue &&
            value !== null &&
            // an id the library renamed is its new value (the compile gives the new one)
            currentCueValueId(cue.value) === currentCueValueId(value)
                ? tossNumberOf(cue)
                : null;
        return number === null
            ? name
            : t("cues.lane.tossName", { name, number });
    };
    const cueOf = (cueId: number | null) =>
        cueId === null ? undefined : show?.cues.find((c) => c.id === cueId);
    const words = {
        performers: (n: number) => t("cues.label.performers", { count: n }),
    };
    const rowName = (ids: readonly number[], label: string | null) =>
        label ??
        describePerformers({ ids, marchers: show?.marchers ?? [], words });
    /** A cue's menu heading: what it sets, then who it's for ("Flag · Rifles") */
    const cueHeading = (cueId: number) => {
        const cue = show?.cues.find((c) => c.id === cueId);
        if (!cue) return "";
        return t("cues.lane.menuHeading", {
            value: cueValueName(cue, cue.value),
            name: rowName(cue.marcherIds, cue.label),
        });
    };
    /**
     * Where a menu's cue is ("Page 3 count 1"), so a long press on a tablet says which count it
     * landed on, as the Facing lane's menus do (#1399)
     */
    const menuWhere = (cueId: number) => {
        const cue = show?.cues.find((c) => c.id === cueId);
        const at = cue && specOf.get(cue.beatId);
        const where = at === undefined ? null : beatWhere(at, pageBoxes);
        return where ? translateTimelineText(where) : null;
    };
    /** Why a menu's cue doesn't play whole, or null: a finger has no tooltip to read it in */
    const menuProblem = (cueId: number) => {
        for (const row of rows)
            for (const piece of row.pieces) {
                const problem =
                    piece.cueId === cueId ? pieceProblem(piece, t) : null;
                if (problem) return problem;
            }
        return null;
    };
    /** The count a cue starts on */
    const startCountOf = (cueId: number) => {
        const cue = show?.cues.find((c) => c.id === cueId);
        return cue ? show?.countOfBeat.get(cue.beatId) : undefined;
    };
    /** A cue's name, what it sets and where, for a mark that only shows its color */
    const cueWords = (cueId: number) => {
        const cue = show?.cues.find((c) => c.id === cueId);
        if (!cue || !show) return "";
        const where = beatWhere(specOf.get(cue.beatId) ?? 0, pageBoxes);
        return t("cues.lane.markLabel", {
            name: rowName(cue.marcherIds, cue.label),
            value: cueValueName(cue, cue.value),
            where: where ? translateTimelineText(where) : "",
        });
    };

    const openMenu = (cueId: number, clientX: number, clientY: number) => {
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return;
        pick(cueId);
        setMenu({ x: clientX - rect.left, y: clientY - rect.top, cueId });
    };

    /**
     * A press on a cue's body (`move`) or one of its edges (`start`, `end`), as on a move's clip:
     * past the slop it drags, pulled to page flags and measures (Alt: any count), and on release it
     * writes the new start or length as one undo step, its performers winning where it lands. The
     * end edge of a lasting cue makes it momentary; dragged back to the row's next cue it lasts
     * again. Short of the slop it's a click: it picks the cue and selects its counts, as a click
     * on a move's clip does (not with Ctrl or Cmd, which a clip leaves to the range and the menu).
     */
    const startDrag = (
        e: ReactPointerEvent<HTMLElement>,
        piece: LanePiece,
        row: LaneRow,
        mode: LaneDrag["mode"],
    ) => {
        if (isPlaying || piece.cueId === null) return;
        const cueId = piece.cueId;
        const read = show;
        if (!read) return;
        // Planned from the edits not read back yet too: a toss's number typed just before
        const now = withEditsAhead(read, storedBeats);
        const cue = now.cues.find((c) => c.id === cueId);
        const at = cue ? specOf.get(cue.beatId) : undefined;
        if (!cue || at === undefined || e.button !== 0) return;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const specAt = (count: number) =>
            countToSpecBeat(count, now.beatIds, specOf);
        // Its performers' cues around it: a lasting cue runs until their next lasting cue (or the
        // show's end); a momentary one stops at their next momentary cue; a start edge stops just
        // after the cue before it
        const near = cueNeighbours({
            cues: now.cues,
            cue,
            countOf: (beatId) => now.countOfBeat.get(beatId),
        });
        const startCount = now.countOfBeat.get(cue.beatId);
        // A Position cue reaches no further than its performers' next change of piece, where
        // its value stops fitting them (#1297)
        const reach =
            kind === "position" && startCount !== undefined
                ? startCount +
                  positionRoom({
                      cues: now.cues,
                      marcherIds: cue.marcherIds,
                      beatId: cue.beatId,
                      exceptId: cue.id,
                      countOf: (beatId) => now.countOfBeat.get(beatId),
                      showEnd: now.beatIds.length,
                      types: ["equipment"],
                  })
                : Infinity;
        const until = specAt(
            Math.min(near.nextLasting ?? now.beatIds.length, reach),
        );
        const pieceEnd = specAt(piece.to);
        const span = { start: at, length: cue.length };
        // A toss or a rond de jambe keeps a length: its end stops at the next position (#1297)
        const momentaryOnly = isMomentaryOnly(cue.value);
        let dragging = false;
        let result = { ...span, end: pieceEnd };
        /** The fewest counts it's kept at, and whether the drag last asked for fewer */
        const leastOn = (start: number) =>
            kind === "position"
                ? cueLeastLength(now, cue, beats[start]?.id ?? cue.beatId)
                : 1;
        let least = leastOn(at);
        let tooShort = false;
        /**
         * Where an edge at view beat `view` lands for a pointer `offset` beats away: every timeline
         * edge's rule (`snapEdgeBeat`, as a move's clip edge): page lines and the paused playhead
         * pull from 12 px, downbeats from 6 px, and never back to where it started; Alt keeps only
         * the whole count. Else exactly as far as the pointer went, in whole counts.
         */
        const playhead = axis.toView(
            useTimelineSelectionStore.getState().playheadBeat,
        );
        const landAt = (ev: PointerEvent, view: number, offset: number) =>
            snapEdgeBeat({
                beat: view + offset,
                pageBeats: geometry.pageBeats ?? geometry.snapBeats,
                downbeats: geometry.downbeats ?? [],
                playheadBeat: playhead,
                pixelsPerBeat: ppb,
                snapDisabled: isPageSnapDisabled(ev),
                from: view,
            }) - view;
        const resultAt = (ev: PointerEvent) => {
            const offset = (ev.clientX - startX) / ppb;
            if (mode === "move") {
                // The bar moves whole: by its start's landing, or a momentary cue's end's when
                // that one is pulled to a line and the start isn't
                const byStart = landAt(ev, axis.toView(at), offset);
                const byEnd =
                    span.length === null
                        ? byStart
                        : landAt(ev, axis.toView(at + span.length), offset);
                const raw = Math.round(offset);
                const requested =
                    byStart === raw && byEnd !== raw ? byEnd : byStart;
                // Home and the fixed first beat are one moment: a cue goes no earlier than beat 1
                const delta = clamp(requested, 1 - at, beats.length - 1 - at);
                return { ...span, start: at + delta, end: pieceEnd + delta };
            }
            // An edge lands on a page flag, the playhead or a measure near it, as a clip's edge does
            const edgeAt =
                mode === "start"
                    ? at
                    : span.length !== null
                      ? at + span.length
                      : until;
            const edges = {
                edge: mode,
                cue: span,
                until,
                nextMomentary:
                    near.nextMomentary === null
                        ? null
                        : specAt(near.nextMomentary),
                previous: near.previous === null ? null : specAt(near.previous),
                delta: landAt(ev, axis.toView(edgeAt), offset),
                momentaryOnly,
            };
            // A value that needs some counts to play whole keeps them: a flourish's 3, a cone's
            // one whole figure from the position underneath
            // Asked for less: the drop says why it stopped there
            const asked = cueEdgeDrag(edges);
            // A start edge reads it where the start lands: the position underneath there
            least = leastOn(mode === "start" ? asked.start : at);
            const edged = cueEdgeDrag({
                ...edges,
                minLength: least,
                minLengthAt: leastOn,
            });
            tooShort =
                least > 1 && asked.length !== null && asked.length < least;
            return {
                ...edged,
                start: Math.min(edged.start, beats.length - 1),
            };
        };
        /** The one write the drop makes, its performers winning where it lands; null for none */
        const planned = () => {
            const change = {
                ...(result.start !== at && {
                    beatId: beats[result.start]!.id,
                }),
                ...(result.length !== cue.length && { length: result.length }),
            };
            return Object.keys(change).length === 0
                ? null
                : // a moved toss at its natural length takes the natural length there
                  cueChangeEdit(now, cueId, change, words, beats);
        };
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            const landed = resultAt(ev);
            // Most moves land on the count the last one did: the preview is already drawn, and
            // drawing it compiles the show
            if (
                dragging &&
                landed.start === result.start &&
                landed.length === result.length
            )
                return;
            dragging = true;
            result = landed;
            // Drawn from the same edit the drop writes, so the preview is what lands
            setDrag({ cueId, mode, edit: planned() });
        };
        const done = (commit: boolean) => {
            stopListening();
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            if (commit && !dragging && !e.ctrlKey && !e.metaKey)
                geometry.onSelectRange?.({
                    startBeatIndex: axis.toView(at),
                    endBeatIndex: axis.toView(
                        span.length === null ? until : at + span.length,
                    ),
                });
            const plan = dragging && commit ? planned() : null;
            // A refused drop says why, as a refused clip drop does: it stopped at its least
            // length, with the menu's own words
            if (dragging && commit && mode !== "move" && tooShort)
                toast.info(t("cues.reason.tooShort", { count: least }), {
                    id: "cue-too-short",
                });
            if (!plan) {
                setDrag(null);
                return;
            }
            // The preview stays as dropped until the cues reload
            const readBack = noteEditAhead(read, plan);
            edit(plan, {
                onSettled: () => {
                    readBack();
                    setDrag(null);
                },
            });
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(true);
        };
        const onCancel = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(false);
        };
        // On the window: the preview may draw the dragged bar anew, and its element with it
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        const stopListening = onPlaybackStart(() => done(false));
    };

    const nameMenu = useLaneNameMenu(kind);
    const height = equipmentLaneHeight(lane, folded);
    return (
        <div
            ref={rootRef}
            data-testid={testId}
            className="border-stroke absolute left-0 border-t"
            style={{ top: geometry.top, width: geometry.width, height }}
            // A press on empty lane space goes on to the timeline, which moves the playhead or
            // scrubs as on the audio lane; the lane's name and buttons keep theirs (cues stop
            // their own)
            onPointerDown={(e) => {
                // The middle button pans the timeline, and changes nothing
                if (e.target === e.currentTarget && e.button !== 1) pick(null);
                // A press in the lane's menus and popovers (drawn elsewhere in the page, but
                // inside the lane for React) is theirs, not the timeline's
                if (
                    !(e.target instanceof Node) ||
                    !e.currentTarget.contains(e.target) ||
                    (e.target instanceof Element &&
                        e.target.closest(
                            `[data-testid="${testId}-header"], button`,
                        ))
                )
                    e.stopPropagation();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            <div
                data-testid={`${testId}-header`}
                className={clsx(
                    "text-micro text-text-subtitle z-10 flex w-fit items-center gap-4 px-4",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={{ height: HEADER }}
                // Right-click (or a long press) on the lane's name: hide it, fold it, or the lanes
                onContextMenu={nameMenu.onContextMenu}
            >
                {nameMenu.menu}
                <button
                    type="button"
                    data-testid={`${testId}-fold`}
                    // The same words as the lane name's menu
                    aria-label={t(
                        folded
                            ? "cues.lane.expandRows"
                            : "cues.lane.collapseRows",
                    )}
                    title={t(
                        folded
                            ? "cues.lane.expandRows"
                            : "cues.lane.collapseRows",
                    )}
                    aria-expanded={!folded}
                    className={LANE_HEADER_BUTTON_CLASS}
                    onClick={() => setLaneFolded(kind, !folded)}
                >
                    {folded ? (
                        <CaretRightIcon size={12} />
                    ) : (
                        <CaretDownIcon size={12} />
                    )}
                </button>
                <span className="text-text font-medium">
                    {t(parts.labelKey)}
                </span>
                {folded && rows.length > 0 && (
                    <span>
                        {t("cues.lane.foldedCount", {
                            groups: rows.length,
                            count: lane?.marcherIds.length ?? 0,
                        })}
                    </span>
                )}
                <button
                    type="button"
                    data-testid={`${testId}-hide`}
                    aria-label={t("cues.lane.hide")}
                    title={t("cues.lane.hide")}
                    className={LANE_HEADER_BUTTON_CLASS}
                    onClick={() => runAction(parts.toggle)}
                >
                    <EyeSlashIcon size={12} />
                </button>
            </div>
            {rows.length === 0 ? (
                <div
                    className={clsx(
                        "text-micro text-text-subtitle flex w-fit items-center px-24",
                        LANE_LABEL_STICKY_CLASS,
                    )}
                    style={{ height: EMPTY }}
                >
                    {t(parts.emptyKey)}
                </div>
            ) : folded ? (
                <Summary
                    testId={testId}
                    lane={lane!}
                    xOf={xOf}
                    picked={picked}
                    pick={pick}
                    nameOf={cueWords}
                    onMenu={openMenu}
                />
            ) : (
                rows.map((row) => (
                    <EquipmentRow
                        testId={testId}
                        key={row.key}
                        row={row}
                        name={rowName(row.marcherIds, row.label)}
                        lead={rowNameLead(row, xOf)}
                    >
                        {(nameInset) =>
                            row.pieces.map((piece) => {
                                const dragged =
                                    drag !== null && drag.cueId === piece.cueId;
                                const lead = rowNameLead(row, xOf);
                                return (
                                    <Piece
                                        testId={testId}
                                        endEdge={
                                            !lastingOnly ||
                                            piece.kind === "momentary"
                                        }
                                        key={`${piece.from}-${piece.cueId ?? "d"}`}
                                        piece={piece}
                                        left={xOf(piece.from)}
                                        width={xOf(piece.to) - xOf(piece.from)}
                                        dragging={dragged}
                                        name={
                                            cueValueName(
                                                cueOf(piece.cueId),
                                                piece.value,
                                            )!
                                        }
                                        shortName={cueValueName(
                                            cueOf(piece.cueId),
                                            piece.value,
                                            true,
                                        )}
                                        picture={flagOf(piece.value)}
                                        nameInset={nameInset + lead}
                                        clear={xOf(piece.to) <= lead}
                                        // A start edge only where the cue starts (not a later row's
                                        // continuation of it)
                                        startsHere={
                                            piece.cueId !== null &&
                                            startCountOf(piece.cueId) ===
                                                piece.from
                                        }
                                        lockedReason={
                                            isPlaying
                                                ? t("cues.reason.paused")
                                                : undefined
                                        }
                                        picked={
                                            piece.cueId !== null &&
                                            piece.cueId === picked
                                        }
                                        onPress={(e, mode) => {
                                            if (piece.cueId === null) return;
                                            if (e.button === 0)
                                                pick(piece.cueId);
                                            startDrag(e, piece, row, mode);
                                        }}
                                        onMenu={(x, y) =>
                                            piece.cueId !== null &&
                                            openMenu(piece.cueId, x, y)
                                        }
                                    />
                                );
                            })
                        }
                    </EquipmentRow>
                ))
            )}
            {menu && show && (
                <CueMenuView
                    kind={kind}
                    lastingOnly={lastingOnly}
                    menu={menu}
                    show={show}
                    beats={beats}
                    heading={cueHeading(menu.cueId)}
                    where={menuWhere(menu.cueId)}
                    problem={menuProblem(menu.cueId)}
                    isPlaying={isPlaying}
                    onClose={() => setMenu(null)}
                />
            )}
        </div>
    );
}

/**
 * One row: its bars, and its name pinned at the lane's left, which selects its performers. The
 * bars get the name's width, to pin their own names just past it.
 */
function EquipmentRow({
    testId,
    row,
    name,
    lead,
    children,
}: {
    testId: string;
    row: LaneRow;
    name: string;
    /** How far in from the row's start its name sits before any scrolling (`rowNameLead`) */
    lead: number;
    children: (nameInset: number) => ReactNode;
}) {
    const { t } = useTranslate();
    const rowName = useRowNameWidth<HTMLButtonElement>();
    return (
        <div
            data-testid={`${testId}-row`}
            data-marchers={row.marcherIds.join(",")}
            className="relative"
            style={{ height: ROW }}
        >
            {children(rowName.width)}
            <button
                ref={rowName.ref}
                type="button"
                // Drawn the row's height on a tablet too, so it doesn't spill over the rows
                // beside it; an invisible margin makes a finger's target 44 px tall
                data-testid={`${testId}-row-name`}
                title={t("cues.lane.selectRow")}
                className={clsx(
                    "bg-bg-1/80 text-micro text-text hover:text-accent touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-12 touch:before:content-[''] z-[5] flex h-full max-w-160 items-center gap-4 rounded-full px-6 whitespace-nowrap backdrop-blur-sm",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={lead > 0 ? { marginLeft: lead } : undefined}
                onClick={() => activeFieldEditor()?.select(row.marcherIds)}
            >
                <span className="truncate">{name}</span>
                <span className="text-text-subtitle">
                    {row.marcherIds.length}
                </span>
            </button>
        </div>
    );
}

/** The widest a cue at a row's start may be for the row's name to start after it, in px */
const ROW_NAME_LEAD_MAX = 96;

/**
 * How far in a row's name starts: past the short cues at the very start of the row (a toss on
 * count 1), which it would otherwise sit on, hiding the bar and taking its tooltip. Scrolled, it
 * pins at the lane's edge as ever. 0 where the row starts with anything long enough to show
 * beside the name.
 */
function rowNameLead(row: LaneRow, xOf: (count: number) => number): number {
    let lead = 0;
    for (const piece of row.pieces) {
        const end = xOf(piece.to);
        if (piece.cueId === null || piece.kind === "transition") break;
        if (end - xOf(row.pieces[0]!.from) > ROW_NAME_LEAD_MAX) break;
        lead = end;
    }
    return lead > 0 ? lead - xOf(0) : 0;
}

/** One piece of a row: a cue's bar or pill, or the dashed default. */
function Piece({
    testId,
    endEdge,
    piece,
    left,
    width,
    dragging,
    name,
    shortName,
    picture,
    nameInset,
    clear = false,
    startsHere,
    lockedReason,
    picked,
    onPress,
    onMenu,
}: {
    testId: string;
    /** Whether its end can be dragged (not a Visible cue's: they last until the next one) */
    endEdge: boolean;
    piece: LanePiece;
    left: number;
    width: number;
    dragging: boolean;
    name: string;
    /** Its abbreviation, shown when the bar is too narrow for its name (the Position lane) */
    shortName?: string;
    /** The show's flag it hands out, whose picture goes before its name */
    picture: ShowFlag | undefined;
    /** Where the row's name ends when the row is at its start: this bar's own name goes past it */
    nameInset: number;
    /** A short cue at the row's start, which the row's name starts after: its name isn't pushed */
    clear?: boolean;
    /** Whether the cue starts at this bar's start, so its start edge can be dragged here */
    startsHere: boolean;
    /** Why it can't be dragged now (while playing), or undefined when it can */
    lockedReason?: string;
    picked: boolean;
    onPress: (
        e: ReactPointerEvent<HTMLElement>,
        mode: LaneDrag["mode"],
    ) => void;
    onMenu: (clientX: number, clientY: number) => void;
}) {
    const { t } = useTranslate();
    const isCue = piece.cueId !== null;
    const momentary = piece.kind === "momentary";
    // The counts a change takes before its cue's count (the Position lane): faint, unnamed, and
    // without edges of its own. A press on it is a press on its cue
    const lead = piece.kind === "transition";
    const longPress = useLongPressMenu(onMenu);
    const drawnWidth = Math.max(width - 1, 4);
    // As a move's clip: up to 6 px handles inside each edge, none on a very short bar
    const handleWidth = clipHandleWidth(drawnWidth);
    const edges = isCue && !lead && !lockedReason && handleWidth > 0;
    // A short bar shows the value's abbreviation, and its whole name in its tooltip
    // Under the row's pinned name there is less room for its own
    // A bar the row's name starts after (`rowNameLead`) is clear of it: nothing to push
    const push = clear
        ? 0
        : Math.max(0, nameInset + ROW_NAME_GAP - left - BAR_PADDING);
    const shown = barName(
        name,
        shortName,
        drawnWidth - push,
        // a catch piece too narrow for its abbreviation is bare; a cue's pill keeps what fits
        shortName === undefined ? false : piece.caught ? "bare" : "cut",
    );
    // The Position lane's bars are often a count wide: their names get closer to the bar's ends
    // before they lose a letter, and are cut off rather than ending in "…", which would take two
    const tight =
        shortName !== undefined && isTightName(shown, drawnWidth - push);
    /** Too short to turn, but played: a warning's edge, which is part of its padding */
    const warned = piece.short !== undefined && !piece.unfit;
    /** A note about the piece, after its name where the bar doesn't show the whole of it */
    const noted = (note: string) =>
        shown === name ? note : t("cues.lane.nameAndNote", { name, note });
    const problem = pieceProblem(piece, t);
    /** One edge's handle: an ew-resize cursor, a bar on hover, and a finger's 44 px while picked */
    const edge = (side: "start" | "end") => {
        const label = t(
            side === "start" ? "cues.lane.dragStart" : "cues.lane.dragEnd",
        );
        return (
            <span
                data-testid={`${testId}-cue-${side}`}
                data-timeline-interactive=""
                title={label}
                aria-label={label}
                className="group/resize absolute top-0 z-[1] h-full cursor-ew-resize touch-none"
                style={{
                    width: handleWidth,
                    ...(side === "start" ? { left: 0 } : { right: 0 }),
                }}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    onPress(e, side);
                }}
            >
                <span
                    data-touch-drawn=""
                    className={clsx(
                        "bg-text/60 pointer-events-none absolute inset-y-[2px] hidden w-[2px] rounded-full group-hover/resize:block",
                        side === "start" ? "left-0" : "right-0",
                        picked && "touch:block",
                    )}
                />
                {picked && (
                    <TouchHitArea
                        selected
                        className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                        style={{
                            width: TOUCH_HIT_SIZE,
                            left:
                                side === "start"
                                    ? clipEdgeHitInside(
                                          drawnWidth,
                                          handleWidth,
                                      ) - TOUCH_HIT_SIZE
                                    : handleWidth -
                                      clipEdgeHitInside(
                                          drawnWidth,
                                          handleWidth,
                                      ),
                        }}
                    />
                )}
            </span>
        );
    };
    return (
        <div
            data-testid={
                lead
                    ? `${testId}-lead`
                    : isCue
                      ? `${testId}-cue`
                      : `${testId}-default`
            }
            data-cue-id={piece.cueId ?? undefined}
            data-holds={piece.holds}
            data-value={piece.value ?? undefined}
            data-timeline-interactive={isCue ? "" : undefined}
            data-unfit={piece.unfit ? "" : undefined}
            data-caught={piece.caught ? "" : undefined}
            data-unprepared={piece.prep !== undefined ? "" : undefined}
            data-short={piece.short !== undefined ? "" : undefined}
            title={
                problem
                    ? noted(problem)
                    : piece.caught
                      ? noted(t("cues.lane.caught"))
                      : isCue && lockedReason
                        ? lockedReason
                        : shown !== name
                          ? name
                          : undefined
            }
            className={clsx(
                "text-micro absolute top-2 flex items-center leading-none whitespace-nowrap",
                warned
                    ? // with the edge's 2 px, the room any other bar's name has
                      clsx(
                          "border-2",
                          START_INK.border,
                          tight ? "px-0" : "px-2",
                      )
                    : tight
                      ? "px-2"
                      : "px-4",
                // a spin that keeps going is still a spin
                momentary ||
                    (testId === "position-lane" && isMove(piece.value ?? ""))
                    ? "rounded-full"
                    : "rounded-4",
                isCue
                    ? clsx(
                          // hollow where it does nothing (below): no fill to fight it
                          !piece.unfit && FILL[piece.holds],
                          "text-text touch-none font-medium",
                          !lockedReason && "cursor-grab",
                      )
                    : "border-stroke text-text-subtitle border border-dashed",
                // A cue that does nothing (it fits nobody, or it isn't played): drawn hollow,
                // struck through, with an error's edge
                piece.unfit &&
                    "border-red border border-dashed bg-transparent line-through",
                // Where they stay after a catch: the position's color, faint, not a cue's bar
                piece.caught && clsx(FILL[piece.holds], "opacity-50"),
                picked && !lead && "ring-accent ring-2",
                lead && "opacity-40",
                dragging && "z-[6] cursor-grabbing opacity-90 shadow-lg",
            )}
            style={{
                left,
                width: drawnWidth,
                height: ROW - 4,
            }}
            {...(isCue
                ? longPress.handlers
                : {
                      onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
                          e.preventDefault();
                          e.stopPropagation();
                      },
                  })}
            onPointerDown={(e) => {
                // A dashed usual bar is empty lane space: its press is the timeline's
                if (!isCue) return;
                e.stopPropagation();
                onPress(e, "move");
                longPress.start(e);
            }}
        >
            {/* Clear of the row's name: pushed past it where the bar starts under it, and
                pinned past it once the bar's start scrolls away; it never leaves the bar */}
            <span
                data-testid={`${testId}-cue-name`}
                className={clsx(
                    "sticky flex min-w-0 items-center gap-4",
                    lead && "hidden",
                )}
                style={{
                    left: `calc(${LANE_LABEL_INSET} + ${nameInset + ROW_NAME_GAP}px)`,
                    marginLeft: push,
                }}
            >
                {picture && (
                    <FlagPicture hash={picture.thumbnail} className="size-14" />
                )}
                <span
                    className={clsx(
                        "min-w-0",
                        shortName !== undefined
                            ? "overflow-hidden text-clip"
                            : "truncate",
                    )}
                >
                    {shown}
                </span>
            </span>
            {edges && startsHere && edge("start")}
            {edges && endEdge && edge("end")}
        </div>
    );
}

/** The folded lane: how many hold each thing, slice by slice, and a mark on every cue. */
function Summary({
    testId,
    lane,
    xOf,
    picked,
    pick,
    nameOf,
    onMenu,
}: {
    testId: string;
    lane: LaneData;
    xOf: (count: number) => number;
    picked: number | null;
    pick: (cueId: number | null) => void;
    /** A cue's name, what it sets and where, for its mark's label */
    nameOf: (cueId: number) => string;
    /** Opens a cue's menu at a point (a right-click or a long press on its mark) */
    onMenu: (cueId: number, clientX: number, clientY: number) => void;
}) {
    const total = lane.marcherIds.length || 1;
    return (
        <div
            data-testid={`${testId}-summary`}
            className="relative"
            style={{ height: SUMMARY }}
        >
            {lane.summary.map((slice) => (
                <div
                    key={slice.from}
                    className="rounded-4 absolute top-4 flex flex-col overflow-hidden"
                    style={{
                        left: xOf(slice.from),
                        width: Math.max(xOf(slice.to) - xOf(slice.from) - 1, 2),
                        height: SUMMARY - 6,
                    }}
                >
                    {slice.counts.map(({ holds, count }) => (
                        <div
                            key={holds}
                            className={FILL[holds]}
                            style={{ flexGrow: count / total }}
                        />
                    ))}
                </div>
            ))}
            {lane.marks.map((mark) => (
                <SummaryMarkButton
                    testId={testId}
                    key={mark.cueId}
                    mark={mark}
                    left={xOf(mark.count)}
                    picked={mark.cueId === picked}
                    label={nameOf(mark.cueId)}
                    onPick={() => pick(mark.cueId)}
                    onMenu={(x, y) => onMenu(mark.cueId, x, y)}
                />
            ))}
        </div>
    );
}

/**
 * A cue's mark in the folded lane: a diamond in what it sets' color. A click picks the cue, and a
 * right-click or a long press opens its menu, as on a bar. A finger gets the timeline's 44 px
 * target around it.
 */
function SummaryMarkButton({
    testId,
    mark,
    left,
    picked,
    label,
    onPick,
    onMenu,
}: {
    testId: string;
    mark: LaneData["marks"][number];
    left: number;
    picked: boolean;
    label: string;
    onPick: () => void;
    onMenu: (clientX: number, clientY: number) => void;
}) {
    const longPress = useLongPressMenu(onMenu);
    return (
        <button
            type="button"
            data-testid={`${testId}-mark`}
            data-cue-id={mark.cueId}
            data-timeline-interactive=""
            aria-label={label}
            title={label}
            className="touch:size-44 absolute top-4 flex size-16 -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center"
            style={{ left }}
            {...longPress.handlers}
            onPointerDown={(e) => {
                e.stopPropagation();
                if (e.button !== 1) onPick();
                longPress.start(e);
            }}
        >
            <span
                className={clsx(
                    "size-8 rotate-45",
                    FILL[mark.holds],
                    picked && "ring-accent ring-2",
                )}
            />
        </button>
    );
}

/** The commands a cue's menu offers */
const CUE_MENU_ACTIONS: readonly ActionId[] = [
    "cueTossNumber",
    "cueNaturalLength",
    "cueChangeOver",
    "cueAddSelected",
    "cueRemoveSelected",
    "cueMoveToPlayhead",
    "cueEndAtPlayhead",
    "cueMakeLasting",
    "cueMakeMomentary",
    "cueDelete",
];

/** Each cue command's state as one string, so a change draws the menu again */
const cueMenuSnapshot = () =>
    CUE_MENU_ACTIONS.map(
        (id) =>
            `${isActionEnabled(id) ? 1 : 0}${isActionChecked(id) ? 1 : 0}${actionDisabledReason(id) ?? ""}`,
    ).join("\n");

/** A cue's menu: the cue commands, which act on the picked cue, and selecting its performers. */
function CueMenuView({
    kind,
    lastingOnly,
    menu,
    show,
    beats,
    heading,
    where,
    problem,
    isPlaying,
    onClose,
}: {
    /** The lane it opened in: a Position cue's menu also changes its value, number and change */
    kind: ValueLaneKind;
    /** A Visible cue's menu: no end, lasting or momentary choices, as it lasts until the next */
    lastingOnly: boolean;
    menu: CueMenu;
    show: EditorCues;
    /** The show's beats, for a toss's natural length at the tempo on its counts */
    beats: readonly { id: number; duration: number }[];
    /** What the cue sets and for whom ("Flag · Rifles"), so it's plain which cue it is */
    heading: string;
    /** "Page 3 count 1" */
    where: string | null;
    /** Why it doesn't play whole here ("Too short here: …"), or null */
    problem: string | null;
    isPlaying: boolean;
    onClose: () => void;
}) {
    const { t } = useTranslate();
    // Opened by the same press that picks the cue: the commands catch up with the pick a moment
    // later, so the menu follows them rather than showing them as they were (greyed out)
    useSyncExternalStore(subscribeToActionHandlers, cueMenuSnapshot);
    const cue = show.cues.find((c) => c.id === menu.cueId);
    const label = (id: ActionId) =>
        getActionLabel(id, (key, params) => t(key, params as never));
    /** A cue command: runnable, greyed out with its reason (#1039), or left out without one */
    const item = (
        id: ActionId,
        args?: Record<string, number>,
        text = label(id),
    ) => {
        // In effect (a lasting cue's Make cue lasting) it shows chosen, not greyed out
        const checked = isActionChecked(id);
        const reason =
            isActionEnabled(id) || checked
                ? null
                : (actionDisabledReason(id) ?? undefined);
        if (reason === undefined) return null;
        return (
            <MenuItemWithReason
                key={`${id}${args ? JSON.stringify(args) : ""}`}
                testId={`cue-menu-${id}`}
                reason={reason}
                reasonTestId={`cue-menu-${id}-reason`}
                checked={checked || undefined}
                onSelect={() => !checked && runAction(id, args)}
            >
                {text}
            </MenuItemWithReason>
        );
    };
    const position = kind === "position" && cue ? cue : null;
    const lowerBody = kind === "posture" && cue ? cue : null;
    /** Why a Position or Lower body cue's own entries can't change it now: the show plays */
    const paused = isPlaying
        ? t(
              lowerBody
                  ? "cues.reason.pausedLowerBody"
                  : "cues.reason.pausedPosition",
          )
        : null;
    // A position's change takes counts; a toss or spin cuts in (the library's rule)
    const changing = position ?? lowerBody;
    const changeDefault = changing
        ? cueLibraryValue(changing.value)?.defaultTransition
        : undefined;
    // Worked out here from the menu's own cue, not read from the commands' last pick
    // The fewest counts it's kept at: a flourish's 3, a cone's whole figure from where they are
    const least = position
        ? cueLeastLength(show, position, position.beatId)
        : 1;
    const natural = position
        ? (cueNaturalLength({ ...show, beats }, position, {
              beatId: position.beatId,
          })?.length ?? null)
        : null;
    return (
        <DropdownMenu.Root
            open
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <DropdownMenu.Trigger asChild>
                <div
                    aria-hidden
                    className="pointer-events-none absolute h-0 w-0"
                    style={{ left: menu.x, top: menu.y }}
                />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    data-testid="cue-menu"
                    align="start"
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    {cue && (
                        <DropdownMenu.Label
                            data-testid="cue-menu-heading"
                            className={MENU_LABEL_CLASS}
                        >
                            {heading}
                        </DropdownMenu.Label>
                    )}
                    {cue && where && (
                        <DropdownMenu.Label
                            data-testid="cue-menu-where"
                            className={MENU_LABEL_CLASS}
                        >
                            {where}
                        </DropdownMenu.Label>
                    )}
                    {cue && problem && (
                        <DropdownMenu.Label
                            data-testid="cue-menu-problem"
                            className={clsx(
                                MENU_LABEL_CLASS,
                                "text-text max-w-240 whitespace-normal",
                            )}
                        >
                            {problem}
                        </DropdownMenu.Label>
                    )}
                    {item("cueAddSelected")}
                    {item("cueRemoveSelected")}
                    <DropdownMenu.Item
                        data-testid="cue-menu-select"
                        disabled={!cue}
                        onSelect={() =>
                            cue && activeFieldEditor()?.select(cue.marcherIds)
                        }
                        className={MENU_ITEM_CLASS}
                    >
                        {t("cues.lane.selectPerformers")}
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {position && (
                        <>
                            <PositionValueMenu
                                cue={position}
                                show={show}
                                reason={paused}
                            />
                            <TossNumberField
                                key={position.id}
                                cue={position}
                                reason={paused}
                            />
                            <DropdownMenu.Separator
                                className={MENU_SEPARATOR_CLASS}
                            />
                        </>
                    )}
                    {lowerBody && (
                        <>
                            <LowerBodyCueMenu cue={lowerBody} reason={paused} />
                            <DropdownMenu.Separator
                                className={MENU_SEPARATOR_CLASS}
                            />
                        </>
                    )}
                    {item("cueMoveToPlayhead")}
                    {!lastingOnly && item("cueEndAtPlayhead")}
                    {!lastingOnly &&
                        item(
                            "cueMakeLasting",
                            undefined,
                            // a spin lasts by going on, over and over
                            position &&
                                isMove(position.value) &&
                                !isMomentaryOnly(position.value)
                                ? t("cues.lane.keepGoing")
                                : undefined,
                        )}
                    {position && natural != null && (
                        <MenuItemWithReason
                            testId="cue-menu-cueNaturalLength"
                            reason={paused}
                            reasonTestId="cue-menu-cueNaturalLength-reason"
                            checked={position.length === natural}
                            onSelect={() =>
                                position.length !== natural &&
                                runAction("cueNaturalLength")
                            }
                        >
                            {t("cues.lane.naturalFor", { count: natural })}
                        </MenuItemWithReason>
                    )}
                    {!lastingOnly && (
                        <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                            {label("cueMakeMomentary")}
                        </DropdownMenu.Label>
                    )}
                    {(lastingOnly ? [] : MOMENTARY_LENGTHS).map((length) => (
                        // The length in effect shows chosen; greyed out, the reason says why
                        <MenuItemWithReason
                            key={length}
                            testId={`cue-menu-momentary-${length}`}
                            reason={
                                isActionEnabled("cueMakeMomentary")
                                    ? position && length < least
                                        ? t("cues.reason.tooShort", {
                                              count: least,
                                          })
                                        : null
                                    : (actionDisabledReason(
                                          "cueMakeMomentary",
                                      ) ?? null)
                            }
                            reasonTestId={`cue-menu-momentary-${length}-reason`}
                            checked={cue?.length === length}
                            onSelect={() =>
                                cue?.length !== length &&
                                runAction("cueMakeMomentary", { length })
                            }
                        >
                            {t("cues.lane.forCounts", { count: length })}
                        </MenuItemWithReason>
                    ))}
                    {changing && changeDefault !== undefined && (
                        <>
                            <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                                {t("cues.lane.changeTakes")}
                            </DropdownMenu.Label>
                            {CHANGE_COUNTS.map((counts) => {
                                const now =
                                    turnCounts(
                                        changing.transition ?? changeDefault,
                                    ) === counts;
                                return (
                                    <MenuItemWithReason
                                        key={counts}
                                        testId={`cue-menu-change-${counts}`}
                                        reason={
                                            isActionEnabled("cueChangeOver")
                                                ? null
                                                : (actionDisabledReason(
                                                      "cueChangeOver",
                                                  ) ?? null)
                                        }
                                        reasonTestId={`cue-menu-change-${counts}-reason`}
                                        checked={now}
                                        onSelect={() =>
                                            !now &&
                                            runAction("cueChangeOver", {
                                                counts,
                                            })
                                        }
                                    >
                                        {counts === 0
                                            ? t("cues.lane.changeAtOnce")
                                            : t("cues.lane.changeOver", {
                                                  count: counts,
                                              })}
                                    </MenuItemWithReason>
                                );
                            })}
                        </>
                    )}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {item("cueDelete")}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}
