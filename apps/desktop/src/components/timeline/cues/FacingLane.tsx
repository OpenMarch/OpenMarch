/**
 * The timeline's Facing lane (fork #993; one row of keyframes, #1315; docs/timeline/ui.md UI-31),
 * under the Equipment lane. **One row, about the selection**, as the other cue lanes are
 * (`cues/kindRows.ts`, `keyRow`):
 *
 * - **Its name** says what the lane is and who the row is about ("Facing · Trumpet 12"), on a
 *   line of its own above the diamonds: a diamond is a point, so a name pinned over the row would
 *   always sit on some. A click on it opens the Facing tab in the toolbar.
 * - **Keyframes.** The row has a diamond on each count where the facing of everyone it is about
 *   changes. A change made for exactly them is a solid diamond; one made for more people (Brass,
 *   with the Trumpets selected) is an outlined one, whose tooltip says whose it is; one made for
 *   only some of them is a thin mark under the row, not a diamond. The cues on one count are
 *   taken together, since they share a diamond: two groups that each turn on count 12 have a
 *   solid stacked diamond there when both are selected. With nobody selected the row is
 *   about everyone who turns: every count where anyone's facing changes has its diamond, and cues
 *   for different performers on one count share it, drawn as a stack; its tooltip says how many.
 *   Click a diamond to select who changes there, as a movie editor selects a keyframe's layers;
 *   Shift-click (or the touch pill's Add) adds them, or takes them out when they're all selected
 *   already. Drag it to move every cue on it, each keeping its turn. Right-click or long-press it
 *   for its cue's menu, or, where several cues share it, to select one group. Double-click a
 *   diamond with one cue for its turn popover.
 * - **The selection's turns show while the Facing tab is open.** Under the diamonds, a row for
 *   each group of the selected performers with its own Facing history (a striped bar where they
 *   turn, a solid one where they hold an angle). Closed, the lane is its one row, and its name
 *   says how many rows it would unfold ("+2"). The rows are
 *   edited as before: click a bar to pick its cue (the cue commands act on it) and select its
 *   counts; right-click or long-press it for its menu; double-click it, or choose Edit turn…, for
 *   the turn popover. A cue is its result on its count; its turn leads into it. Drag a bar or its
 *   diamond to move the cue (its turn goes with it), with the timeline's edge snapping. Drag the
 *   start of the turn, or an instant cue's tab, to the left to set where the turn starts: the turn
 *   grows backwards and the hold before it shrinks. Dragged back to the cue's count it's instant;
 *   it never starts before the cue before it. Nothing selected, the lane is its keyframes alone,
 *   open or closed.
 * - **Edits follow the selection (#1318).** With only some of a cue's performers selected, an edit
 *   to its row (a drag, the turn popover, Move cue to playhead) changes only them: they split off
 *   into a cue of their own. The row's name says how many are selected ("Trumpets 3 of 12"); a
 *   click on it selects them all. After a split the rest of the old cue keeps a dimmed row under
 *   the selection's until the selection changes: no handles, but its menu (Add selected to this
 *   cue joins the selection back), and a click on its name selects them.
 * - A press on empty lane space is the timeline's, as on the audio lane.
 */
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
    type ReactNode,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { EyeSlashIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
    LANE_LABEL_INSET,
    LANE_LABEL_STICKY_CLASS,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import { CUES_ROW_MARK, cuesRowPath } from "@/cues/cuesRow";
import {
    busyRow,
    busyStretches,
    busyZoom,
    BUSY_TURN_OPEN_PX,
    itemsInView,
    reachesInto,
    type BusyBand,
    type BusyItem,
    type BusyRow,
    type BusySpacing,
} from "@/cues/busyBands";
import { useWhoNamer, type WhoNamer } from "@/cues/useWhoNamer";
import { useCueTabOpen } from "@/stores/ToolbarTabStore";
import { formatList } from "@/utilities/formatList";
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
import { TouchHitArea } from "@/components/timeline/TouchHitArea";
import { TOUCH_HIT_SIZE } from "@/components/timeline/touchTargets";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import Shortcut from "@/components/ui/Shortcut";
import { Tip } from "@/components/ui/Tip";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { cueNeighbours, turnCounts, turnStartDrag } from "@/cues/cueEdges";
import {
    equipmentSetIsEmpty,
    planCuesMove,
    withEquipmentSet,
} from "@/cues/equipment";
import {
    facingLane,
    facingRowsFor,
    formatDegrees,
    selectionAfterKeyClick,
    turnLabel,
    type FacingDirection,
    type FacingKey,
    type FacingLaneData,
    type FacingPiece,
    type FacingRow,
} from "@/cues/facing";
import { compileShowCues } from "@/cues/showCues";
import {
    cueLandedFor,
    partOf,
    planFacingEdit,
    selectionKey,
    useFacingSplitStore,
    useSplitRest,
} from "@/cues/facingSplit";
import {
    countToSpecBeat,
    foldRows,
    keyRow,
    MAX_PART_ROWS,
    partsOf,
    type RowKey,
} from "@/cues/kindRows";
import {
    facingMarcherIds,
    takesFacing,
    useShowCues,
    type EditorCues,
} from "@/cues/useShowCues";
import {
    pickedCueIn,
    useCueSelectionStore,
    usePickedCueIds,
} from "@/cues/cueSelectionStore";
import { cueChangeEdit, relabelIn } from "@/cues/useCueCommands";
import { useTurnPopoverStore } from "@/cues/turnPopoverStore";
import { editCuesMutationOptions, type CueEdit } from "@/hooks/queries/useCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { isPerformer } from "@/global/classes/Marcher";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { isShiftHeld } from "@/stores/TouchModifierStore";
import { beatOfPageCount, beatWhere } from "@/timeline/timelineRangeWords";
import {
    cuesToMove,
    keyIsSelected,
    keyWithCues,
    parseMoveCount,
    rovingIndex,
    keyTargetIn,
    useFacingKeyStore,
} from "@/cues/facingKeys";
import {
    isNudgeKey,
    spaceStaysPlay,
} from "@/components/timeline/timelineHotkeys";
import { formatShortcutParts } from "@/shortcuts/bindings";
import { isMacPlatform } from "@/shortcuts/platform";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
    subscribeToActionHandlers,
    subscribeToActionRuns,
} from "@/shortcuts/registry";
import {
    CUE_LANE_ACTION_IDS,
    CUE_LANE_KEY_ATTRIBUTE,
    type ActionId,
} from "@/shortcuts/definitions";
import { isActionKey } from "@/shortcuts/keymap";
import { getActionLabel } from "@/shortcuts/labels";
import { useCueLaneDrawn } from "@/timeline/cueLaneDrawn";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { useLatestCallback } from "../useLatestCallback";
import { useLaneReveal } from "@/timeline/laneReveal";
import { CueMenuAt } from "./CueMenu";
import { useLaneNameMenu } from "./LanesMenu";
import {
    BusyBandView,
    DRAG_SLOP_PX,
    EMPTY,
    HEADER,
    inLaneWindow,
    LaneNameButton,
    MARKS,
    MoreRow,
    PAD,
    pickedMarks,
    ROW,
    useBandWords,
    useBusySpacing,
    useLaneWindow,
    useLongPressMenu,
    useRowNameWidth,
    useWhereText,
    WHOLE_ONLY_CLASS,
    WHOLE_ONLY_ITEM_CLASS,
    WholeOnlyStrut,
    type BandParts,
    type LaneWindow,
} from "./cueLaneParts";
import {
    drawsOverName,
    nameHasNoRoom,
    nameOnTop,
    nameRoom,
    type BarExtent,
    type NameRoom,
} from "./laneNameRoom";
import { TurnPopover } from "./TurnPopover";
import { MoveToCountPopover } from "./MoveToCountPopover";
import { endlessBeatOfId } from "@/timeline/endlessTimeline";

/** A second click this soon after a bar's click is a double-click (the popover's) */
const DOUBLE_CLICK_MS = 600;

/** The grip where a turn starts: drawn 6 px wide, astride the edge */
const GRIP_PX = 6;

/**
 * The lane's height: its name, then its keyframes and, while its tab is open, a row per group of
 * the selection and of a split's rest (`rows`, never more than `MAX_PART_ROWS`: UI-33); or the
 * empty hint
 */
export function facingLaneHeight(
    lane: FacingLaneData | null,
    rows: number,
): number {
    if (!lane || lane.keys.length === 0) return HEADER + EMPTY + PAD;
    return HEADER + ROW + Math.min(rows, MAX_PART_ROWS) * ROW + PAD;
}

/** The counts a row's cues land on, for the row that sums up the rows not drawn */
function cueCounts(row: FacingRow): Iterable<number> {
    const counts = new Map<number, number>();
    for (const piece of row.pieces) {
        if (piece.cueId === null) continue;
        if (piece.kind === "hold") counts.set(piece.cueId, piece.from);
        else if (!counts.has(piece.cueId)) counts.set(piece.cueId, piece.to);
    }
    return counts.values();
}

/** A row the lane unfolds: the selection's, or the dimmed rest of a cue it split */
type DrawnRow = { readonly row: FacingRow; readonly rest: boolean };
const startsOfDrawn = ({ row }: DrawnRow) => cueCounts(row);
const NO_DRAWN: readonly DrawnRow[] = [];
const NO_IDS: readonly number[] = [];

/** How far along a row a bar can still be in its pinned name's way, in px (`nameRoom`) */
const NAME_REACH = 640;
/** How far a diamond reaches either side of its count, in px: a band of them is drawn that much wider */
const KEY_PAD = 7;

/**
 * The dimmed rows of the cue a split left behind (`useSplitRest`): the groups `restIds` are in
 * that the selection's rows don't already draw
 */
export function restRowsFor(
    rows: readonly FacingRow[],
    shown: readonly FacingRow[],
    restIds: readonly number[],
): readonly FacingRow[] {
    if (restIds.length === 0) return [];
    return facingRowsFor(rows, restIds).filter((r) => !shown.includes(r));
}

/**
 * The selected performers' and props' ids (who takes Facing, `takesFacing`), equipment left out,
 * kept the same while the selection is
 */
function useSelectedPerformerIds(show: EditorCues | null): readonly number[] {
    const selected = useSelectedMarchers()?.selectedMarchers;
    const key = (selected ?? [])
        .filter((m) => (show ? takesFacing(show, m) : isPerformer(m)))
        .map((m) => m.id)
        .sort((a, b) => a - b)
        .join(",");
    return useMemo(() => (key === "" ? [] : key.split(",").map(Number)), [key]);
}

/**
 * The Facing lane's part of the timeline's lanes area: its height (0 while hidden) and what it
 * draws at a geometry.
 */
export function useFacingLaneParts(): {
    height: number;
    /** `names`: a lane beside it has a column of row names left of the first count */
    render: (geometry: TimelineBandGeometry, names?: boolean) => ReactNode;
} {
    const shown = useCueLaneDrawn("facing");
    const show = useShowCues();
    const beats = useTimingObjects()?.beats;
    const selectedIds = useSelectedPerformerIds(show);
    const lane = useMemo(
        () =>
            show
                ? facingLane({
                      compiled: show.compiled,
                      cues: show.cues,
                      marcherIds: facingMarcherIds(show),
                  })
                : null,
        [show],
    );
    // Only the lane whose tab is open unfolds (UI-30): closed, it is its one row
    const open = useCueTabOpen("facing");
    const namer = useWhoNamer();
    const restIds = useSplitRest(selectedIds);
    const shownRows = lane ? facingRowsFor(lane.rows, selectedIds) : [];
    const rowCount =
        lane && open
            ? shownRows.length +
              restRowsFor(lane.rows, shownRows, restIds).length
            : 0;
    return useMemo(
        () => ({
            height: shown && beats ? facingLaneHeight(lane, rowCount) : 0,
            render: (geometry: TimelineBandGeometry, names?: boolean) =>
                shown && beats ? (
                    <FacingLaneView
                        geometry={geometry}
                        namesColumn={names === true}
                        lane={lane}
                        show={show}
                        beats={beats}
                        selectedIds={selectedIds}
                        open={open}
                        namer={namer}
                    />
                ) : null,
        }),
        [shown, lane, rowCount, show, beats, selectedIds, open, namer],
    );
}

/**
 * What a drag's tag says and where (#1384): the count it lands on, and for a turn's start the
 * turn's length, at `x` px along the lane, above the row whose top is `top`. `side` is where the tag
 * sits from `x`: past it for a move, before it for a turn's start (the turn is after it).
 */
type DragReadout = {
    x: number;
    top: number;
    side: "after" | "before";
    text: string;
};
/** A drag in progress: the cues it moves or turns, what the drop would write, and its tag */
type LaneDrag = {
    cueIds: readonly number[];
    edit: CueEdit | null;
    readout: DragReadout | null;
};
/** What a drag at a pointer position would write, and what its tag says */
type DragPlan = { edit: CueEdit | null; readout: DragReadout | null };
/**
 * What a press on a cue drags: the cue (its result or diamond), where its turn starts (its turn),
 * or a new turn out of an instant cue (the diamond's tab)
 */
type LaneDragMode = "move" | "resultStart" | "turnStart";
type CueMenu = { x: number; y: number; cueId: number };
/** The menu of a keyframe several cues share */
type KeyMenu = { x: number; y: number; count: number };

const NO_ROWS: readonly FacingRow[] = [];
const NO_KEYS: readonly FacingKey[] = [];

/** Selects `ids` on the field, as the field's own click would */
const selectPerformers = (ids: readonly number[]) =>
    activeFieldEditor()?.select(ids);

export function FacingLaneView({
    geometry,
    namesColumn = false,
    lane,
    show,
    beats,
    selectedIds,
    open,
    namer,
}: {
    geometry: TimelineBandGeometry;
    /** The lanes beside it have a names column left of the first count: it has one too */
    namesColumn?: boolean;
    lane: FacingLaneData | null;
    show: EditorCues | null;
    beats: readonly { id: number; duration: number; position: number }[];
    /** The selected performers: the lane's row is about them, and it unfolds their groups' rows */
    selectedIds: readonly number[];
    /** Its tab is open in the toolbar: the selection's rows show under its one row */
    open: boolean;
    /** Names who a cue or the row is for, as the who button does (`useWhoNamer`) */
    namer: WhoNamer;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    const pickedCueId = useCueSelectionStore((s) => s.cueId);
    const pickedAt = useCueSelectionStore((s) => s.createdAt);
    const picked = show
        ? (pickedCueIn(show.cues, { cueId: pickedCueId, createdAt: pickedAt })
              ?.id ?? null)
        : null;
    // Every picked cue, drawn picked: the one, or all alike (UI-32)
    const pickedAll = usePickedCueIds(show?.cues);
    const pickCue = useCueSelectionStore((s) => s.pick);
    // Each cue by its id: the lane asks for its cues by id for everything it draws
    const cueById = useMemo(
        () => new Map((show?.cues ?? []).map((c) => [c.id, c])),
        [show],
    );
    // Picking a cue (a group's bar, its menu, empty lane space) leaves the keyframe: the keyframe
    // commands act on the picked cue then (#1381). A diamond names its keyframe after the pick
    const pick = (cueId: number | null) => {
        pickCue(cueId === null ? null : (cueById.get(cueId) ?? null));
        useFacingKeyStore.getState().target(null);
    };
    /** The keyframe the keyframe commands act on (Move to count…, a count earlier or later) */
    const targetKey = (key: FacingKey) =>
        useFacingKeyStore
            .getState()
            .target(
                show ? key.cueIds.flatMap((id) => cueById.get(id) ?? []) : null,
            );
    const keyRefs = useFacingKeyStore((s) => s.refs);
    const keyTarget = keyTargetIn(show?.cues, keyRefs);
    /** The keyframe's cues still in the show, read now (not as of the last render) */
    const keyTargetNow = () =>
        keyTargetIn(show?.cues, useFacingKeyStore.getState().refs);
    const moveOpen = useFacingKeyStore((s) => s.moveOpen);
    const popoverCueId = useTurnPopoverStore((s) => s.cueId);
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const sides = useFieldProperties()?.sideDescriptions;
    const names: Record<FacingDirection, string> = {
        front: t("cues.facing.front"),
        back: t("cues.facing.back"),
        side1: sides?.verboseLeft ?? t("cues.facing.side1"),
        side2: sides?.verboseRight ?? t("cues.facing.side2"),
    };
    const turnWords = {
        full: (icon: string, amount: string, count: number) =>
            t("cues.lane.turnLabel", { icon, amount, count }),
        short: (icon: string, amount: string) =>
            t("cues.lane.turnLabelShort", { icon, amount }),
    };
    const [menu, setMenu] = useState<CueMenu | null>(null);
    const [keyMenu, setKeyMenu] = useState<KeyMenu | null>(null);
    const [drag, setDrag] = useState<LaneDrag | null>(null);
    // After an edit, pick the cue its performers landed in, so the next edit acts on them (and
    // reopen the turn popover there when the edit came from it)
    const landing = useFacingSplitStore((s) => s.follow);
    useEffect(() => {
        if (!landing || !show) return;
        // A move past the stored counts names an endless beat; once they're stored, it's the
        // stored beat there (fork #1545)
        const endless = endlessBeatOfId(landing.beatId);
        const beatId = endless === null ? landing.beatId : beats[endless]?.id;
        if (beatId === undefined) return;
        const landed = cueLandedFor(
            show.cues,
            landing.ids,
            beatId,
            landing.rest,
        );
        if (!landed) return;
        useFacingSplitStore.getState().followed();
        pickCue(landed);
        if (landing.popover) useTurnPopoverStore.getState().open(landed.id);
    }, [landing, show, beats, pickCue]);
    // A split's rest stays drawn until the selection changes
    const restSelection = useFacingSplitStore((s) => s.rest?.selection);
    const selectionNow = selectionKey(selectedIds);
    useEffect(() => {
        if (restSelection !== undefined && restSelection !== selectionNow)
            useFacingSplitStore.getState().clearRest();
    }, [restSelection, selectionNow]);
    const rootRef = useRef<HTMLDivElement>(null);
    // A cue just set shows the lane, below the fold or not
    useLaneReveal("facing", rootRef);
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
    // While dragging, the lane as the drop would leave it: the same edit, compiled
    const preview = useMemo(() => {
        if (!drag?.edit || !show) return null;
        // A split's new cue is drawn too, under a stand-in id
        const cues = withEquipmentSet(show.cues, drag.edit).concat(
            drag.edit.newCues.map((n, i) => ({
                id: -1 - i,
                type: n.type,
                beatId: n.beatId,
                value: n.value,
                settings: n.settings ?? {},
                length: n.length ?? null,
                transition: n.transition ?? null,
                marcherIds: [...n.marcherIds],
                label: n.label ?? null,
                notes: n.notes ?? null,
                createdAt: "",
                updatedAt: "",
            })),
        );
        return {
            cues,
            lane: facingLane({
                compiled: compileShowCues(
                    show.marchers,
                    beats,
                    cues,
                    show.values,
                    show.propIds,
                ).compiled,
                cues,
                marcherIds: facingMarcherIds(show),
            }),
        };
    }, [drag, show, beats]);
    const shownLane = preview?.lane ?? lane;
    const allRows = shownLane?.rows ?? NO_ROWS;
    // Every keyframe in the show, whoever it is for: where a cue's menu, turn popover and Move
    // field are placed when its diamond isn't on the row
    const allKeys = shownLane?.keys ?? NO_KEYS;
    // The one row (UI-31): the keyframes of who it is about, and marks where only part of them
    // changes
    const shownCues = preview?.cues ?? show?.cues;
    const mainRow = useMemo(
        () =>
            keyRow({
                keys: allKeys,
                cues: shownCues ?? [],
                takers: show ? facingMarcherIds(show) : [],
                selectedIds,
            }),
        [allKeys, shownCues, show, selectedIds],
    );
    const keys = mainRow.keys;
    const mainMarks = mainRow.marks;
    const who = mainRow.selected ? namer(mainRow.subject) : null;
    const selectionRows = useMemo(
        () => facingRowsFor(allRows, selectedIds),
        [allRows, selectedIds],
    );
    const restIds = useSplitRest(selectedIds);
    const selectionRest = useMemo(
        () => restRowsFor(allRows, selectionRows, restIds),
        [allRows, selectionRows, restIds],
    );
    // The selection's rows show only while the Facing tab is open; closed, the name counts them.
    // At most `MAX_PART_ROWS` unfold (UI-33): past that the last row sums up the rest
    const { shown: drawnRows, more: restOfRows } = useMemo(
        () =>
            foldRows<DrawnRow>(
                open
                    ? [
                          ...selectionRows.map((row) => ({ row, rest: false })),
                          ...selectionRest.map((row) => ({ row, rest: true })),
                      ]
                    : NO_DRAWN,
                startsOfDrawn,
            ),
        [open, selectionRows, selectionRest],
    );
    // The selection's rows that are drawn: they come first, so a row's place here is its place
    // in the lane
    const rows = useMemo(
        () => drawnRows.filter((drawn) => !drawn.rest).map(({ row }) => row),
        [drawnRows],
    );
    const moreRows = Math.min(
        MAX_PART_ROWS,
        selectionRows.length + selectionRest.length,
    );
    const selected = new Set(selectedIds);
    const words = {
        performers: (n: number) => t("cues.label.performers", { count: n }),
    };
    // As the app names performers everywhere (`whoName`): a section, a saved group, the cue's own
    // label, or who they are
    const rowName = (ids: readonly number[], label: string | null) =>
        namer(ids, label).name;
    /** Who a quiet diamond's cues were made for, with how many ("Brass 26") */
    const ownerOf = (key: RowKey) => {
        const cue = cueById.get(key.cueIds[0] ?? -1);
        const { name, count, counted } = namer(
            key.marcherIds,
            key.cueIds.length === 1 ? cue?.label : null,
        );
        return counted ? name : t("cues.who.named", { name, count });
    };
    /** A cue's menu heading: where it turns them, then who it's for ("Side 2 · 90° · Trumpets") */
    // Each cue's hold, in the first row that draws the cue: what a cue's heading says it turns to
    const holdOf = useMemo(() => {
        let holds: Map<number, FacingPiece | null> | null = null;
        return (cueId: number) => {
            if (!holds) {
                holds = new Map();
                const rowOf = new Map<number, FacingRow>();
                for (const row of allRows)
                    for (const piece of row.pieces) {
                        if (piece.cueId === null) continue;
                        const first = rowOf.get(piece.cueId);
                        if (first === undefined) {
                            rowOf.set(piece.cueId, row);
                            holds.set(piece.cueId, null);
                        } else if (first !== row) continue;
                        if (piece.kind === "hold" && !holds.get(piece.cueId))
                            holds.set(piece.cueId, piece);
                    }
            }
            return holds.get(cueId) ?? undefined;
        };
    }, [allRows]);
    const cueHeading = (cueId: number) => {
        const cue = cueById.get(cueId);
        const hold = holdOf(cueId);
        if (!cue) return "";
        return t("cues.lane.menuHeading", {
            value: hold ? turnLabel(hold, names) : "",
            name: rowName(cue.marcherIds, cue.label),
        });
    };
    /**
     * Where a menu's keyframe is and how many groups change there ("Page 3 count 1 · 2 groups"),
     * worded as the Move to count field says "Now on": the menu must say, on a tablet, which
     * count a long press landed on (#1399)
     */
    const keyWhereOf = (
        key: Pick<FacingKey, "count" | "cueIds"> | undefined,
    ) =>
        key && show
            ? t("cues.lane.menuWhere", {
                  where: whereText(
                      countToSpecBeat(key.count, show.beatIds, specOf),
                  ),
                  groups: key.cueIds.length,
              })
            : null;
    /** A keyframe's words: its one cue's heading, or how many cues share it and for whom */
    const keyLabel = (key: FacingKey) =>
        key.cueIds.length === 1
            ? cueHeading(key.cueIds[0]!)
            : t("cues.lane.keyShared", {
                  count: key.cueIds.length,
                  names: formatList(
                      key.cueIds.map((id) => {
                          const cue = cueById.get(id);
                          return cue ? rowName(cue.marcherIds, cue.label) : "";
                      }),
                  ),
              });

    // Set when a press opens a menu (a finger's long press): its release is no click (#1384)
    const menuOpened = useRef(false);
    const openMenu = (cueId: number, clientX: number, clientY: number) => {
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return;
        menuOpened.current = true;
        pick(cueId);
        setMenu({ x: clientX - rect.left, y: clientY - rect.top, cueId });
    };
    const openKeyMenu = (key: FacingKey, clientX: number, clientY: number) => {
        if (key.cueIds.length === 1) {
            openMenu(key.cueIds[0]!, clientX, clientY);
            targetKey(key);
            return;
        }
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return;
        menuOpened.current = true;
        targetKey(key);
        setKeyMenu({
            x: clientX - rect.left,
            y: clientY - rect.top,
            count: key.count,
        });
    };
    // The window before a bar's click selected its counts, so the double-click that opens the
    // popover leaves the playhead where it was (the simulated users' finding: the first click threw
    // it to the end of the show)
    const beforeClick = useRef<{
        at: number;
        startBeat: number;
        playheadBeat: number;
    } | null>(null);
    const openPopover = (cueId: number) => {
        pick(cueId);
        const before = beforeClick.current;
        beforeClick.current = null;
        if (before && performance.now() - before.at < DOUBLE_CLICK_MS) {
            const store = useTimelineSelectionStore.getState();
            if (before.startBeat < before.playheadBeat)
                store.selectRange(before.startBeat, before.playheadBeat);
            else store.seekKeepingStart(before.playheadBeat);
        }
        useTurnPopoverStore.getState().open(cueId);
    };

    /** Where spec beat `spec` is, in a drag's tag: "Page 2 count 8", as the turn popover says it */
    const whereText = useWhereText(show, beats);

    // ---- What is drawn (UI-33): what is in view, and a busy band where things are too close ----
    const view = useLaneWindow(geometry);
    const spacing = useBusySpacing();
    const turnSpacing = useBusySpacing(true);
    const bandWords = useBandWords();
    const countWhere = (count: number) =>
        whereText(countToSpecBeat(count, show?.beatIds ?? [], specOf));
    const bandWhere = (band: BusyBand) => ({
        from: countWhere(band.fromCount),
        to: countWhere(band.toCount),
    });
    /** A click on a band: zooms in about the count pressed until the changes there have room */
    const zoomOf = (
        row: BusyRow,
        band: BusyBand,
        by: BusySpacing,
        open?: number,
    ) =>
        geometry.onZoom
            ? (x: number, clientX: number) =>
                  geometry.onZoom?.(
                      ppb * busyZoom(row.items, band, by, x, open),
                      { beat: x / ppb, clientX },
                  )
            : undefined;
    const stretchesOf = (row: BusyRow, band: BusyBand, by: BusySpacing) =>
        busyStretches(
            row.items,
            band,
            by,
            view?.left ?? -Infinity,
            view?.right ?? Infinity,
        );
    // The row's diamonds and marks as things along it: where they are too close they are a band
    const keyBusy = useMemo(
        () =>
            busyRow(
                keys.map((key) => {
                    const x = xOf(key.count);
                    return {
                        left: x,
                        right: x,
                        count: key.count,
                        cues: key.cueIds.length,
                    };
                }),
                spacing,
            ),
        [keys, xOf, spacing],
    );
    const markBusy = useMemo(
        () =>
            busyRow(
                mainMarks.map((mark) => {
                    const x = xOf(mark.count);
                    return {
                        left: x,
                        right: x,
                        count: mark.count,
                        cues: mark.cueIds.length,
                    };
                }),
                spacing,
            ),
        [mainMarks, xOf, spacing],
    );
    const marksPath = useMemo(() => {
        const xs: number[] = [];
        const [from, to] = view
            ? itemsInView(markBusy, view.left, view.right)
            : [0, markBusy.items.length];
        for (let i = from; i < to; i++)
            if (markBusy.bandOf[i] === -1) xs.push(markBusy.items[i]!.left);
        return cuesRowPath(xs, {
            pixelsPerBeat: 1,
            top: 0,
            height: MARKS - 1,
        });
    }, [markBusy, view]);
    // Where each diamond is in the row, by its count and by its cues
    const keyPlaces = useMemo(() => {
        let byCue: Map<number, number> | null = null;
        return {
            atCount: new Map(keys.map((key, index) => [key.count, index])),
            ofCue: (cueId: number) => {
                if (!byCue) {
                    byCue = new Map();
                    keys.forEach((key, index) => {
                        for (const id of key.cueIds) byCue!.set(id, index);
                    });
                }
                return byCue.get(cueId);
            },
        };
    }, [keys]);
    // How the cues in a band of the one row split who it is about, worked out once per band
    const bandParts = useMemo(() => {
        const known = new Map<string, BandParts>();
        const subject = new Set(mainRow.subject);
        return (of: "keys" | "marks", band: BusyBand): BandParts => {
            const id = `${of}:${band.first}:${band.last}`;
            let parts = known.get(id);
            if (!parts) {
                const from = of === "keys" ? mainRow.keys : mainRow.marks;
                const cueIds: number[] = [];
                for (let i = band.first; i <= band.last; i++)
                    for (const cueId of from[i]?.cueIds ?? [])
                        cueIds.push(cueId);
                parts = {
                    ...partsOf(
                        cueIds,
                        (cueId) => cueById.get(cueId)?.marcherIds,
                        subject,
                    ),
                    of: subject.size,
                };
                known.set(id, parts);
            }
            return parts;
        };
    }, [mainRow, cueById]);
    // A diamond to draw whatever the view and the bands say: the one focus is going to, and the
    // one it is on (scrolled out of view, it keeps the focus)
    const [wantKey, setWantKey] = useState<number | null>(null);
    const [focusedKey, setFocusedKey] = useState<number | null>(null);
    /** A move's tag: the count the cue lands on, just past it, above the row at `top` */
    const moveReadout = (spec: number, top: number): DragReadout => ({
        x: axis.toView(spec) * ppb,
        top,
        side: "after",
        text: whereText(spec),
    });

    /** Where a drag from view beat `view` by `offset` beats lands, with the timeline's edge snapping, as an offset */
    const snapper = () => {
        const playhead = axis.toView(
            useTimelineSelectionStore.getState().playheadBeat,
        );
        return (ev: PointerEvent, view: number, offset: number) =>
            snapEdgeBeat({
                beat: view + offset,
                pageBeats: geometry.pageBeats ?? geometry.snapBeats,
                downbeats: geometry.downbeats ?? [],
                playheadBeat: playhead,
                pixelsPerBeat: ppb,
                snapDisabled: isPageSnapDisabled(ev),
                from: view,
            }) - view;
    };

    /**
     * Follows a press past the slop as a drag (`plan` gives what the drop would write, drawn as
     * the preview) and writes it on release as one undo step; short of the slop, `onClick`.
     */
    const follow = (
        e: ReactPointerEvent<HTMLElement>,
        cueIds: readonly number[],
        plan: ((ev: PointerEvent) => DragPlan) | null,
        onClick: () => void,
        /** Before the drop's write goes (a split tells the lane what it did) */
        onWrite?: () => void,
    ) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        menuOpened.current = false;
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        let dragging = false;
        let planned: CueEdit | null = null;
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId || !plan) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            const next = plan(ev);
            planned = next.edit;
            setDrag({ cueIds, edit: planned, readout: next.readout });
        };
        const done = (commit: boolean) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            // A long press that opened a menu isn't a click: its release selects nothing
            if (commit && !dragging && !menuOpened.current) onClick();
            const write = dragging && commit ? planned : null;
            if (!write) {
                setDrag(null);
                return;
            }
            onWrite?.();
            edit(write, { onSettled: () => setDrag(null) });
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

    /**
     * A press on a cue's bar (`move`), or on the grip at the start of its result's bar (`resultStart`)
     * or of its turn (`turnStart`): past the slop it drags with the timeline's edge snapping, and
     * on release writes the new count or turn as one undo step. Short of the slop it's a click: it
     * picks the cue and selects its counts (its turn and its result), as a move's bar does.
     */
    const startDrag = (
        e: ReactPointerEvent<HTMLElement>,
        cueId: number,
        mode: LaneDragMode,
        /** The top of the cue's row in the lane, px: the drag's tag goes above it */
        top: number,
    ) => {
        if (isPlaying || !show || e.button !== 0) return;
        const cue = cueById.get(cueId);
        const at = cue ? specOf.get(cue.beatId) : undefined;
        if (!cue || at === undefined) return;
        const specAt = (count: number) =>
            countToSpecBeat(count, show.beatIds, specOf);
        const near = cueNeighbours({
            cues: show.cues,
            cue,
            countOf: (beatId) => show.countOfBeat.get(beatId),
        });
        const until = specAt(near.nextLasting ?? show.beatIds.length);
        // Its turn leads into it, never from before the cue before it (or the first count)
        const turnStart = at - turnCounts(cue.transition);
        const floor = specAt(near.previous ?? 0);
        const landAt = snapper();
        const startX = e.clientX;
        // Only some of its performers selected, the edit is theirs alone: they split off (#1318)
        const part = partOf(cue, selectedIds);
        let landsOn = cue.beatId;
        const change = (c: { beatId?: number; transition?: number | null }) => {
            landsOn = c.beatId ?? cue.beatId;
            return part
                ? planFacingEdit({
                      cues: show.cues,
                      cueId,
                      part,
                      change: c,
                      relabelFor: relabelIn(show, words),
                  })
                : cueChangeEdit(show, cueId, c, words);
        };
        const plan = (ev: PointerEvent): DragPlan => {
            const offset = (ev.clientX - startX) / ppb;
            if (mode === "move") {
                const delta = clamp(
                    landAt(ev, axis.toView(at), offset),
                    1 - at,
                    beats.length - 1 - at,
                );
                return {
                    edit:
                        delta === 0
                            ? null
                            : change({ beatId: beats[at + delta]!.id }),
                    readout: moveReadout(at + delta, top),
                };
            }
            // The result's start begins the turn from the cue's count; the turn's, from its start
            const origin = mode === "resultStart" ? at : turnStart;
            const turned = turnStartDrag({
                count: at,
                transition: mode === "resultStart" ? null : cue.transition,
                floor,
                delta: landAt(ev, axis.toView(origin), offset),
            });
            const counts = turnCounts(turned.transition);
            return {
                edit:
                    turned.transition === cue.transition
                        ? null
                        : change({ transition: turned.transition }),
                // Where the turn starts and how long it is; dragged back to the cue, instant
                readout: {
                    x: axis.toView(turned.start) * ppb,
                    top,
                    side: "before",
                    text:
                        counts === 0
                            ? t("cues.lane.readoutInstant", {
                                  where: whereText(at),
                              })
                            : t("cues.lane.readoutTurn", {
                                  where: whereText(turned.start),
                                  count: counts,
                              }),
                },
            };
        };
        const ctrl = e.ctrlKey || e.metaKey;
        const onWrite = part
            ? () =>
                  useFacingSplitStore.getState().edited({
                      part,
                      beatId: landsOn,
                      rest: cue.marcherIds.filter((id) => !part.includes(id)),
                      selectedIds,
                      popover: false,
                  })
            : undefined;
        follow(
            e,
            [cueId],
            plan,
            () => {
                // A click selects the cue's counts, as a move's bar does (not with Ctrl or Cmd)
                if (ctrl) return;
                // A double-click's second click keeps what the first found: by then the first has
                // moved the playhead
                const now = performance.now();
                const earlier = beforeClick.current;
                if (!earlier || now - earlier.at >= DOUBLE_CLICK_MS) {
                    const { startBeat, playheadBeat } =
                        useTimelineSelectionStore.getState();
                    beforeClick.current = { at: now, startBeat, playheadBeat };
                }
                geometry.onSelectRange?.({
                    startBeatIndex: axis.toView(turnStart),
                    endBeatIndex: axis.toView(until),
                });
            },
            onWrite,
        );
    };

    /**
     * A press on a keyframe: a click selects who changes there (Shift, or the touch pill's Add,
     * adds them) and picks its cue when it has one; a drag moves every cue on its count, each
     * keeping its turn, as one undo step.
     */
    const pressKey = (e: ReactPointerEvent<HTMLElement>, key: RowKey) => {
        if (!show || e.button !== 0) return;
        const first = cueById.get(key.cueIds[0] ?? -1);
        const at = first ? specOf.get(first.beatId) : undefined;
        if (at === undefined) return;
        const add = isShiftHeld(e);
        const landAt = snapper();
        const startX = e.clientX;
        const plan = (ev: PointerEvent): DragPlan => {
            const delta = clamp(
                landAt(ev, axis.toView(at), (ev.clientX - startX) / ppb),
                1 - at,
                beats.length - 1 - at,
            );
            const readout = moveReadout(at + delta, HEADER);
            if (delta === 0) return { edit: null, readout };
            const moved = planCuesMove({
                cues: show.cues,
                cueIds: key.cueIds,
                beatId: beats[at + delta]!.id,
                relabelFor: relabelIn(show, words),
            });
            return {
                edit: equipmentSetIsEmpty(moved) ? null : moved,
                readout,
            };
        };
        follow(e, key.cueIds, isPlaying ? null : plan, () =>
            activateKey(key, add),
        );
    };
    /**
     * A keyframe's click: selects who changes there, and picks its cue when it has one. A quiet
     * diamond with one cue keeps the selection, as a quiet Equipment bar does: the cue is picked
     * for the performers selected and the playhead goes to it (where a click on a cue's bar
     * leaves it), so the Only / All switch says who a change is for (UI-31). Shift still adds the
     * rest of who it was made for
     */
    const activateKey = (key: RowKey, add: boolean) => {
        const only = key.cueIds.length === 1 ? key.cueIds[0]! : null;
        pick(only);
        targetKey(key);
        if (key.quiet && only !== null && !add) {
            const cue = cueById.get(only);
            const at = cue ? specOf.get(cue.beatId) : undefined;
            if (at !== undefined && !isPlaying)
                geometry.onSeek?.(axis.toView(at));
            return;
        }
        selectPerformers(selectionAfterKeyClick(selectedIds, key, add));
    };

    // ---- The keyframe row from the keyboard (#1381) ----
    const keysRowRef = useRef<HTMLDivElement>(null);
    const keyElementAt = (count: number) =>
        keysRowRef.current?.querySelector<HTMLElement>(
            `[data-testid="facing-lane-key"][data-count="${count}"]`,
        );
    /** Focuses the diamond on `count`; one out of view or inside a band is drawn first */
    const focusKeyAt = (count: number) => {
        const element = keyElementAt(count);
        if (element) element.focus();
        else setWantKey(count);
    };
    useEffect(() => {
        if (wantKey === null) return;
        keyElementAt(wantKey)?.focus();
        setWantKey(null);
    }, [wantKey]);
    // A focused diamond that went (an undo moved it) is focused no more
    useEffect(() => {
        if (
            focusedKey !== null &&
            !keysRowRef.current?.contains(document.activeElement)
        )
            setFocusedKey(null);
    }, [keys, focusedKey]);
    /** The diamonds the arrows go along: the ones drawn as diamonds, not those in a band */
    const freeKeys = useMemo(() => {
        const free: number[] = [];
        for (let i = 0; i < keyBusy.bandOf.length; i++)
            if (keyBusy.bandOf[i] === -1) free.push(i);
        return free;
    }, [keyBusy]);
    /**
     * Where focus goes from diamond `index` on `key` (`rovingIndex`), among the diamonds not in a
     * band: the arrows step, Home and End jump to the ends, and at an end the arrows stay put
     */
    const roveFrom = (key: string, index: number): number | null => {
        if (rovingIndex(key, 0, 1) === null) return null;
        // Where `index` is among them, or would be: a diamond drawn over its band is not one
        let at = 0;
        while (at < freeKeys.length && freeKeys[at]! < index) at++;
        const own = freeKeys[at] === index;
        switch (key) {
            case "Home":
                return freeKeys[0] ?? index;
            case "End":
                return freeKeys[freeKeys.length - 1] ?? index;
            case "ArrowLeft":
                return freeKeys[at - 1] ?? index;
            default:
                return freeKeys[own ? at + 1 : at] ?? index;
        }
    };
    // After a move from the keyboard, focus goes to the diamond where it landed (the old one is
    // gone), and the move is said: read out, and shown a moment beside it
    const refocus = useRef<{
        ids: readonly number[];
        to: number;
        at: number;
        /** Who moved, for the announcement */
        name: string;
        /** Put focus on it: the move came from the keyboard */
        focus: boolean;
    } | null>(null);
    // Whether keyboard focus was in the row: an undo or a menu that takes its diamond away gives
    // it back to the row, not to nothing (the simulated users lost it there, #1381)
    const rowHadFocus = useRef(false);
    useEffect(() => {
        const away = (e: PointerEvent) => {
            if (!keysRowRef.current?.contains(e.target as Node))
                rowHadFocus.current = false;
        };
        // Keyboard focus leaving the row for anything but nothing (Tab away, a panel's control)
        // lets go too: a later undo mustn't pull focus back into the timeline
        const left = (e: FocusEvent) => {
            const row = keysRowRef.current;
            if (
                row &&
                e.target instanceof Node &&
                row.contains(e.target) &&
                e.relatedTarget instanceof Node &&
                !row.contains(e.relatedTarget)
            )
                rowHadFocus.current = false;
        };
        window.addEventListener("pointerdown", away, true);
        window.addEventListener("focusout", left, true);
        return () => {
            window.removeEventListener("pointerdown", away, true);
            window.removeEventListener("focusout", left, true);
        };
    }, []);
    // Set when a menu opens from the keyboard (Shift+F10): focus goes back to the row as it closes
    const menuFromKeys = useRef(false);
    const [announce, setAnnounce] = useState("");
    const [keyReadout, setKeyReadout] = useState<DragReadout | null>(null);
    useEffect(() => {
        const want = refocus.current;
        if (!want) return;
        // A move that never lands (refused, or nothing to change) lets go after a while
        if (performance.now() - want.at > 3000) {
            refocus.current = null;
            return;
        }
        const landed = keys.find((k) => k.count === want.to);
        if (
            !landed ||
            (want.ids.length > 0 && !keyWithCues([landed], want.ids))
        )
            return;
        refocus.current = null;
        if (want.focus) {
            targetKey(landed);
            focusKeyAt(landed.count);
        }
        const where = whereText(
            countToSpecBeat(landed.count, show?.beatIds ?? [], specOf),
        );
        setAnnounce(t("cues.lane.keyMovedWho", { name: want.name, where }));
        setKeyReadout({
            x: xOf(landed.count),
            top: HEADER,
            side: "after",
            text: t("cues.lane.keyMoved", { where }),
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the keyframes change
    }, [keys]);
    // The focused diamond went (an undo moved it): focus its keyframe's diamond, or the row's stop
    useEffect(() => {
        if (
            !rowHadFocus.current ||
            moveOpen ||
            refocus.current ||
            (document.activeElement && document.activeElement !== document.body)
        )
            return;
        const key =
            keyWithCues(keys, keyTargetNow()) ?? keys[freeKeys[0] ?? -1];
        if (key) focusKeyAt(key.count);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the keyframes change
    }, [keys]);
    useEffect(() => {
        if (!announce) return;
        // Said once: an old note isn't read again with the next one
        const timer = window.setTimeout(() => setAnnounce(""), 4000);
        return () => window.clearTimeout(timer);
    }, [announce]);
    useEffect(() => {
        if (!keyReadout) return;
        const timer = window.setTimeout(() => setKeyReadout(null), 1600);
        return () => window.clearTimeout(timer);
    }, [keyReadout]);
    /** The last count a keyframe can move to */
    const lastCount = Math.max(1, (show?.beatIds.length ?? 1) - 1);
    /** The cues a diamond's keyboard edits move: its groups selected whole, else all (`cuesToMove`) */
    const movingOf = (key: FacingKey) =>
        cuesToMove(
            key.cueIds.flatMap((id) => {
                const cue = cueById.get(id);
                return cue ? [cue] : [];
            }),
            selected,
        );
    const namesOf = (
        cues: readonly { marcherIds: number[]; label: string | null }[],
    ) => formatList(cues.map((c) => rowName(c.marcherIds, c.label)));
    const openMove = (key: FacingKey) => {
        if (isPlaying) return;
        targetKey(key);
        useFacingKeyStore.getState().openMove();
    };
    // A count earlier or later from a focused diamond's keys (Alt+arrows by default, the
    // `cueLane` scope, #1493): the app's shortcuts run it, and focus follows the diamond to where
    // it lands. Read as the action starts, before it moves anything
    const keyMoveStarts = useLatestCallback((id: ActionId) => {
        if (id !== "cueMoveEarlier" && id !== "cueMoveLater") return;
        const focused = document.activeElement;
        if (!(focused instanceof HTMLElement)) return;
        if (!keysRowRef.current?.contains(focused)) return;
        const key = keys.find((k) => String(k.count) === focused.dataset.count);
        if (!key) return;
        targetKey(key);
        const to = Math.min(
            lastCount,
            Math.max(1, key.count + (id === "cueMoveEarlier" ? -1 : 1)),
        );
        if (to === key.count) return;
        const moving = movingOf(key);
        refocus.current = {
            ids: moving.map((c) => c.id),
            to,
            at: performance.now(),
            name: namesOf(moving),
            focus: true,
        };
    })!;
    useEffect(
        () =>
            subscribeToActionRuns((id, source) => {
                if (source === "key") keyMoveStarts(id);
            }),
        [keyMoveStarts],
    );
    /** A key press on a focused diamond: the row's keys, never the app's on the same keys */
    const keyDown = (
        e: ReactKeyboardEvent<HTMLButtonElement>,
        key: RowKey,
        index: number,
    ) => {
        // The cue lane's shortcuts (a count earlier or later, #1493) are the app's to run, on
        // whatever keys they're bound to: the dispatcher gives them this diamond
        if (
            isActionKey(
                e.nativeEvent,
                CUE_LANE_ACTION_IDS,
                useShortcutOverridesStore.getState().overrides,
            )
        )
            return;
        const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
        const next = plain ? roveFrom(e.key, index) : null;
        if (next !== null) {
            e.preventDefault();
            e.stopPropagation();
            const k = keys[next];
            if (k) focusKeyAt(k.count);
            return;
        }
        if (e.key === "Enter") {
            // As on a clip: Enter selects (as a click does), and on a selected diamond opens its
            // edit, here Move to count. Shift+Enter adds, as Shift-click
            e.preventDefault();
            e.stopPropagation();
            // Some of its groups selected whole is selected enough: Move moves them (#1381)
            if (e.shiftKey) activateKey(key, true);
            else if (
                keyIsSelected(key, selected) ||
                movingOf(key).length < key.cueIds.length ||
                // A quiet diamond is never "selected": its picked cue stands in for that
                (key.quiet && picked !== null && key.cueIds.includes(picked))
            )
                openMove(key);
            else activateKey(key, false);
            return;
        }
        if (e.key === "F2" && plain) {
            e.preventDefault();
            e.stopPropagation();
            openMove(key);
            return;
        }
        if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
            e.preventDefault();
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            menuFromKeys.current = true;
            openKeyMenu(key, box.left + box.width / 2, box.bottom);
            return;
        }
        if (e.key === " ") {
            // Space stays Play, as on the timeline's other controls
            spaceStaysPlay(e);
            return;
        }
        // Up and Down do nothing here: they would nudge the selected marchers unseen
        if (isNudgeKey(e)) {
            e.preventDefault();
            e.stopPropagation();
        }
    };

    const nameMenu = useLaneNameMenu("facing");
    const height = facingLaneHeight(
        lane,
        drawnRows.length + (restOfRows ? 1 : 0),
    );
    const lockedReason = isPlaying ? t("cues.reason.pausedFacing") : undefined;
    // The turn popover, at its cue's bar when its row shows, else at its keyframe
    const popoverRow =
        popoverCueId === null
            ? -1
            : rows.findIndex((r) =>
                  r.pieces.some((p) => p.cueId === popoverCueId),
              );
    const popoverCue =
        popoverCueId === null ? undefined : cueById.get(popoverCueId);
    const popoverKey =
        popoverCueId === null
            ? undefined
            : allKeys.find((k) => k.cueIds.includes(popoverCueId));
    const popoverPiece =
        popoverRow >= 0
            ? rows[popoverRow]!.pieces.find((p) => p.cueId === popoverCueId)
            : undefined;
    const popoverPart = popoverCue ? partOf(popoverCue, selectedIds) : null;
    // Who it turns, on the lane: the first of them faces as they all do
    const popoverFirst = popoverCue?.marcherIds.find((id) =>
        allRows.some((r) => r.marcherIds.includes(id)),
    );
    /**
     * A diamond's name, read out and its tooltip's first line: where it is, who changes there,
     * and which of its groups are selected when only some are ("Trumpets selected")
     */
    const keyName = (key: FacingKey) => {
        const moving = movingOf(key);
        const name = t("cues.lane.keyName", {
            where: whereText(
                countToSpecBeat(key.count, show?.beatIds ?? [], specOf),
            ),
            label: keyLabel(key),
        });
        return moving.length < key.cueIds.length
            ? t("cues.lane.keyPartSelected", {
                  name,
                  names: namesOf(moving),
              })
            : name;
    };
    // The row's one Tab stop: the keyframe's diamond, else the first selected one, else the first
    // A keyframe inside a busy band is no stop unless it is the keyframe the commands act on
    const targeted = keyWithCues(keys, keyTarget);
    const firstSelected = freeKeys.find((i) =>
        keyIsSelected(keys[i]!, selected),
    );
    const currentKeyIndex = targeted
        ? keys.indexOf(targeted)
        : (firstSelected ?? freeKeys[0] ?? -1);
    // The diamonds drawn: those in view that are in no band, and the few drawn whatever (the
    // row's Tab stop, the one with the focus or about to have it, the ones being dragged)
    const drawnKeys = (() => {
        const drawn = new Set<number>();
        const also = (index: number | undefined) => {
            if (index !== undefined && index >= 0) drawn.add(index);
        };
        also(currentKeyIndex);
        if (wantKey !== null) also(keyPlaces.atCount.get(wantKey));
        if (focusedKey !== null) also(keyPlaces.atCount.get(focusedKey));
        for (const cueId of drag?.cueIds ?? NO_IDS)
            also(keyPlaces.ofCue(cueId));
        const [from, to] = view
            ? itemsInView(keyBusy, view.left, view.right)
            : [0, keys.length];
        for (let i = from; i < to; i++)
            if (keyBusy.bandOf[i] === -1) drawn.add(i);
        return [...drawn].sort((a, b) => a - b);
    })();
    const keyXs = keyBusy.items;
    // The Move field opens on the keyframe's diamond, else on the picked cue's
    const moveKey =
        targeted ??
        (picked === null
            ? undefined
            : (keys[keyPlaces.ofCue(picked) ?? -1] ??
              allKeys.find((k) => k.cueIds.includes(picked))));
    const movePickedCue =
        targeted || picked === null ? undefined : cueById.get(picked);
    const moveName = !moveKey
        ? ""
        : movePickedCue
          ? rowName(
                partOf(movePickedCue, selectedIds) ?? movePickedCue.marcherIds,
                partOf(movePickedCue, selectedIds) ? null : movePickedCue.label,
            )
          : namesOf(movingOf(moveKey));
    // Nothing to move (the keyframe or cue went): the field goes
    useEffect(() => {
        if (moveOpen && !moveKey) useFacingKeyStore.getState().closeMove();
    }, [moveOpen, moveKey]);
    /** A menu closing: from the keyboard, focus goes back to the row's diamond */
    const menuCloseFocus = (e: Event) => {
        if (!menuFromKeys.current) return;
        menuFromKeys.current = false;
        e.preventDefault();
        // Move to count… opened from the menu: focus stays in its field (moving it to the
        // diamond would close the field, which closes when focus leaves it)
        if (useFacingKeyStore.getState().moveOpen) return;
        const key = keyWithCues(keys, keyTargetNow()) ?? keys[currentKeyIndex];
        if (key)
            requestAnimationFrame(() => {
                if (!useFacingKeyStore.getState().moveOpen)
                    focusKeyAt(key.count);
            });
    };
    const closeMove = (refocusKey: boolean) => {
        useFacingKeyStore.getState().closeMove();
        if (refocusKey && moveKey) {
            const count = moveKey.count;
            requestAnimationFrame(() => focusKeyAt(count));
        }
    };
    const pageCount = (page: string, count: number) => {
        const beat = beatOfPageCount(page, count, pageBoxes, beats.length - 1);
        return beat === null
            ? null
            : (show?.countOfBeat.get(beats[beat]?.id ?? -1) ?? null);
    };
    const sharedKey =
        keyMenu === null
            ? undefined
            : keys.find((k) => k.count === keyMenu.count);
    return (
        <div
            ref={rootRef}
            data-testid="facing-lane"
            className="border-stroke absolute left-0 border-t"
            style={{ top: geometry.top, width: geometry.width, height }}
            // A press on empty lane space goes on to the timeline, which moves the playhead or
            // scrubs as on the audio lane; the lane's name and buttons keep theirs (cues stop
            // their own)
            onPointerDown={(e) => {
                if (e.target === e.currentTarget) pick(null);
                // A press in the lane's menus and popovers (drawn elsewhere in the page, but
                // inside the lane for React) is theirs, not the timeline's
                if (
                    !(e.target instanceof Node) ||
                    !e.currentTarget.contains(e.target) ||
                    (e.target instanceof Element &&
                        e.target.closest(
                            '[data-testid="facing-lane-header"], button',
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
            {/* Beside lanes with a names column the lane has one too: its name is in it, and
                nothing of the lane is drawn left of the first count, at rest or scrolled (UI-41) */}
            {namesColumn && (
                <div
                    data-testid="facing-lane-names"
                    className="bg-bg-1 border-stroke sticky left-0 z-[9] border-r"
                    style={{
                        marginLeft: -geometry.leadingInset,
                        width: geometry.leadingInset,
                        height,
                        marginBottom: -height,
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                />
            )}
            <div
                data-testid="facing-lane-header"
                className={clsx(
                    "text-micro text-text-subtitle z-10 flex w-fit max-w-240 items-center gap-4 px-4 whitespace-nowrap",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={
                    namesColumn
                        ? {
                              height: HEADER,
                              marginLeft: `calc(${LANE_LABEL_INSET} - ${geometry.leadingInset}px)`,
                              maxWidth: `calc(${geometry.leadingInset}px - ${LANE_LABEL_INSET})`,
                          }
                        : { height: HEADER }
                }
                onContextMenu={nameMenu.onContextMenu}
            >
                {nameMenu.menu}
                <span className="text-text flex h-full min-w-0 items-center pl-4">
                    <LaneNameButton
                        kind="facing"
                        testId="facing-lane"
                        laneName={t("cues.lane.facing")}
                        who={who}
                        open={open}
                        more={moreRows}
                        compact={namesColumn}
                    />
                </span>
                <button
                    type="button"
                    data-testid="facing-lane-hide"
                    aria-label={t("cues.lane.hide")}
                    title={t("cues.lane.hide")}
                    className="hover:text-text touch:before:absolute touch:before:-inset-14 touch:before:content-[''] relative flex size-16 shrink-0 items-center justify-center rounded-full"
                    onClick={() => runAction("toggleFacingLane")}
                >
                    <EyeSlashIcon size={12} />
                </button>
            </div>
            {allKeys.length === 0 ? (
                <div
                    className={clsx(
                        "text-micro text-text-subtitle flex w-fit items-center px-24",
                        LANE_LABEL_STICKY_CLASS,
                    )}
                    // Past the names column, where there is one
                    style={{
                        height: EMPTY,
                        ...(namesColumn ? { left: geometry.leadingInset } : {}),
                    }}
                >
                    {t("cues.lane.facingEmpty")}
                </div>
            ) : (
                <>
                    <div
                        ref={keysRowRef}
                        data-testid="facing-lane-keys"
                        // One Tab stop: the arrows go along it (#1381)
                        role="listbox"
                        aria-label={t("cues.lane.keysLabel")}
                        aria-orientation="horizontal"
                        aria-multiselectable="true"
                        className="relative"
                        style={{ height: ROW }}
                    >
                        {drawnKeys.map((index) => {
                            const key = keys[index]!;
                            const name = keyName(key);
                            return (
                                <KeyMark
                                    key={key.count}
                                    keyframe={key}
                                    current={index === currentKeyIndex}
                                    selected={keyIsSelected(key, selected)}
                                    name={name}
                                    onKeyDown={(e) => keyDown(e, key, index)}
                                    onFocus={() => {
                                        rowHadFocus.current = true;
                                        setFocusedKey(key.count);
                                        targetKey(key);
                                    }}
                                    onBlur={() =>
                                        setFocusedKey((count) =>
                                            count === key.count ? null : count,
                                        )
                                    }
                                    left={keyXs[index]!.left}
                                    reach={keyHitReach(keyXs, index)}
                                    // One drawn over the band it is in shows above it
                                    raised={keyBusy.bandOf[index] !== -1}
                                    quiet={key.quiet}
                                    picked={key.cueIds.some((id) =>
                                        pickedAll.has(id),
                                    )}
                                    dragging={
                                        drag !== null &&
                                        key.cueIds.some((id) =>
                                            drag.cueIds.includes(id),
                                        )
                                    }
                                    label={name}
                                    hint={
                                        lockedReason ? (
                                            t("cues.lane.keyHintPlaying")
                                        ) : (
                                            <span className="text-text-subtitle text-sub block max-w-320">
                                                {key.quiet && (
                                                    // Whose change it is, when it reaches
                                                    // further than who is selected
                                                    <span
                                                        data-testid="facing-lane-key-owner"
                                                        className="text-text mb-2 block"
                                                    >
                                                        {t(
                                                            "cues.lane.keyMadeFor",
                                                            {
                                                                who: ownerOf(
                                                                    key,
                                                                ),
                                                            },
                                                        )}
                                                    </span>
                                                )}
                                                <T
                                                    keyName="cues.lane.keyTip"
                                                    params={{
                                                        keys: () => (
                                                            <Shortcut binding="Shift + Click" />
                                                        ),
                                                    }}
                                                />
                                                <span className="mt-2 block">
                                                    <T
                                                        keyName="cues.lane.keyKeysTip"
                                                        params={KEYS_TIP_PARAMS}
                                                    />
                                                </span>
                                            </span>
                                        )
                                    }
                                    onPress={(e) => pressKey(e, key)}
                                    onActivate={(add) => activateKey(key, add)}
                                    onMenu={(x, y) => openKeyMenu(key, x, y)}
                                    onOpen={() =>
                                        key.cueIds.length === 1 &&
                                        openPopover(key.cueIds[0]!)
                                    }
                                />
                            );
                        })}
                        {mainMarks.length > 0 && (
                            // Where only part of who the row is about changes: a mark, as the
                            // other cue lanes draw theirs, in the row's last pixels
                            <svg
                                aria-hidden
                                className="pointer-events-none absolute left-0"
                                style={{ top: ROW - MARKS + 1 }}
                                width={geometry.width}
                                height={MARKS}
                            >
                                <path
                                    data-testid="facing-lane-marks"
                                    data-counts={mainMarks
                                        .map((mark) => mark.count)
                                        .join(",")}
                                    d={marksPath}
                                    className="fill-accent"
                                />
                            </svg>
                        )}
                    </div>
                    {/* The row's busy bands (UI-33), beside its list of diamonds: where the
                        diamonds or the marks are too close to draw, one strip that zooms in */}
                    {keyBusy.bands
                        .filter((busy) =>
                            inLaneWindow(view, busy.left, busy.right),
                        )
                        .map((busy) => {
                            const parts = bandParts("keys", busy);
                            return (
                                <BusyBandView
                                    key={`keys-${busy.fromCount}-${busy.toCount}`}
                                    testId="facing-lane-keys"
                                    band={busy}
                                    stretches={stretchesOf(
                                        keyBusy,
                                        busy,
                                        spacing,
                                    )}
                                    top={HEADER + 2}
                                    height={ROW - 4}
                                    pad={{ before: KEY_PAD, after: KEY_PAD }}
                                    label={bandWords.label(busy, parts)}
                                    tip={bandWords.tip(
                                        busy,
                                        bandWhere(busy),
                                        geometry.onZoom !== undefined,
                                        parts,
                                    )}
                                    picked={
                                        pickedAll.size > 0
                                            ? pickedMarks(
                                                  keyBusy,
                                                  busy,
                                                  view,
                                                  (i) =>
                                                      keys[i]!.cueIds.some(
                                                          (id) =>
                                                              pickedAll.has(id),
                                                      ),
                                              )
                                            : undefined
                                    }
                                    onZoom={zoomOf(keyBusy, busy, spacing)}
                                />
                            );
                        })}
                    {markBusy.bands
                        .filter((busy) =>
                            inLaneWindow(view, busy.left, busy.right),
                        )
                        .map((busy) => {
                            // A band of marks takes the row where no diamond is over it; under
                            // one it keeps to the marks' own strip
                            const thin = reachesInto(
                                keyBusy,
                                busy.left - KEY_PAD,
                                busy.right + CUES_ROW_MARK + KEY_PAD,
                            );
                            const parts = bandParts("marks", busy);
                            return (
                                <BusyBandView
                                    key={`marks-${busy.fromCount}-${busy.toCount}`}
                                    testId="facing-lane-marks"
                                    band={busy}
                                    stretches={stretchesOf(
                                        markBusy,
                                        busy,
                                        spacing,
                                    )}
                                    top={
                                        thin
                                            ? HEADER + ROW - MARKS + 1
                                            : HEADER + 2
                                    }
                                    height={thin ? MARKS - 1 : ROW - 4}
                                    pad={{ before: 0, after: CUES_ROW_MARK }}
                                    thin={thin}
                                    label={
                                        thin
                                            ? null
                                            : bandWords.label(busy, parts)
                                    }
                                    tip={bandWords.tip(
                                        busy,
                                        bandWhere(busy),
                                        geometry.onZoom !== undefined,
                                        parts,
                                    )}
                                    picked={
                                        pickedAll.size > 0
                                            ? pickedMarks(
                                                  markBusy,
                                                  busy,
                                                  view,
                                                  (i) =>
                                                      mainMarks[i]!.cueIds.some(
                                                          (id) =>
                                                              pickedAll.has(id),
                                                      ),
                                              )
                                            : undefined
                                    }
                                    onZoom={zoomOf(markBusy, busy, spacing)}
                                />
                            );
                        })}
                    {drawnRows.map(({ row, rest }, rowIndex) => (
                        // A rest row is the rest of a cue the selection split off: drawn to show
                        // the split, with no handles; its menu (Add selected to this cue joins
                        // them back, #1318). It is dimmed by paler fills, not by opacity: its
                        // words and diamonds keep their contrast (WCAG 1.4.3, 1.4.11; #1384)
                        <TurnRow
                            key={row.key}
                            row={row}
                            rest={rest}
                            name={rowName(row.marcherIds, row.label)}
                            selected={selected}
                            xOf={xOf}
                            spacing={turnSpacing}
                            view={view}
                            dragCueIds={drag?.cueIds ?? NO_IDS}
                            bar={(piece, at) => (
                                <FacingBar
                                    key={`${piece.from}-${piece.kind}-${piece.cueId ?? "d"}`}
                                    piece={piece}
                                    left={xOf(piece.from)}
                                    width={xOf(piece.to) - xOf(piece.from)}
                                    overName={at.overName}
                                    afterOverName={at.afterOverName}
                                    {...(piece.kind === "turn"
                                        ? turnBarLabel(
                                              piece,
                                              xOf(piece.to) - xOf(piece.from),
                                              turnWords,
                                          )
                                        : holdBarLabel(
                                              piece,
                                              xOf(piece.to) - xOf(piece.from),
                                              names,
                                          ))}
                                    instant={!rest && at.instant}
                                    dragging={
                                        !rest &&
                                        drag !== null &&
                                        piece.cueId !== null &&
                                        drag.cueIds.includes(piece.cueId)
                                    }
                                    picked={
                                        !rest &&
                                        piece.cueId !== null &&
                                        pickedAll.has(piece.cueId)
                                    }
                                    lockedReason={
                                        rest ? undefined : lockedReason
                                    }
                                    readOnly={rest}
                                    dimmed={rest}
                                    onPress={(e, mode) => {
                                        if (rest || piece.cueId === null)
                                            return;
                                        if (e.button === 0) pick(piece.cueId);
                                        startDrag(
                                            e,
                                            piece.cueId,
                                            mode,
                                            HEADER + ROW + rowIndex * ROW,
                                        );
                                    }}
                                    onMenu={(x, y) =>
                                        piece.cueId !== null &&
                                        openMenu(piece.cueId, x, y)
                                    }
                                    onOpen={() =>
                                        !rest &&
                                        piece.cueId !== null &&
                                        openPopover(piece.cueId)
                                    }
                                />
                            )}
                            band={(layout, busy, nameInset, solid) => (
                                <BusyBandView
                                    key={`band-${busy.fromCount}-${busy.toCount}`}
                                    testId="facing-lane"
                                    band={busy}
                                    stretches={stretchesOf(
                                        layout.busy,
                                        busy,
                                        turnSpacing,
                                    )}
                                    top={2}
                                    height={ROW - 4}
                                    label={bandWords.label(busy)}
                                    tip={bandWords.tip(
                                        busy,
                                        bandWhere(busy),
                                        geometry.onZoom !== undefined,
                                    )}
                                    nameInset={nameInset}
                                    solid={solid}
                                    picked={
                                        !rest && pickedAll.size > 0
                                            ? pickedMarks(
                                                  layout.busy,
                                                  busy,
                                                  view,
                                                  (i) =>
                                                      pickedAll.has(
                                                          layout.cueIds[i]!,
                                                      ),
                                              )
                                            : undefined
                                    }
                                    onZoom={zoomOf(
                                        layout.busy,
                                        busy,
                                        turnSpacing,
                                        BUSY_TURN_OPEN_PX,
                                    )}
                                />
                            )}
                        />
                    ))}
                    {restOfRows && (
                        <MoreRow
                            testId="facing-lane"
                            more={restOfRows}
                            xOf={xOf}
                            spacing={spacing}
                            view={view}
                            whereOf={countWhere}
                            nameClassName={MORE_NAME_CLASS}
                            onZoom={
                                geometry.onZoom
                                    ? (row, busy, x, clientX) =>
                                          zoomOf(
                                              row,
                                              busy,
                                              spacing,
                                          )?.(x, clientX)
                                    : undefined
                            }
                        />
                    )}
                </>
            )}
            {drag?.readout && (
                // The drag's tag (#1384), as a move clip's edge drag has: the count it lands on,
                // and for a turn's start, the turn's length, so nobody counts ticks
                <span
                    data-testid="facing-lane-drag-readout"
                    role="status"
                    className={clsx(
                        // Opaque: it sits over the row above
                        "rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute z-[60] -translate-y-full border px-4 py-[1px] whitespace-nowrap shadow-sm",
                        drag.readout.side === "before" && "-translate-x-full",
                    )}
                    style={{
                        left:
                            drag.readout.x +
                            (drag.readout.side === "before" ? -4 : 4),
                        top: drag.readout.top,
                    }}
                >
                    {drag.readout.text}
                </span>
            )}
            {keyReadout && !drag && (
                // Where a move from the keyboard landed, a moment beside its diamond (#1381)
                <span
                    data-testid="facing-lane-key-readout"
                    aria-hidden
                    className="rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute z-[60] -translate-y-full border px-4 py-[1px] whitespace-nowrap shadow-sm"
                    style={{ left: keyReadout.x + 4, top: keyReadout.top }}
                >
                    {keyReadout.text}
                </span>
            )}
            <span
                data-testid="facing-lane-announce"
                role="status"
                className="sr-only"
            >
                {announce}
            </span>
            {moveOpen && moveKey && show && (
                <MoveToCountPopover
                    name={moveName}
                    nowWhere={whereText(
                        countToSpecBeat(moveKey.count, show.beatIds, specOf),
                    )}
                    landing={(text) => {
                        const count = parseMoveCount(text, {
                            from: moveKey.count,
                            last: lastCount,
                            pageCount,
                        });
                        return count === null
                            ? null
                            : {
                                  count,
                                  where: whereText(
                                      countToSpecBeat(
                                          count,
                                          show.beatIds,
                                          specOf,
                                      ),
                                  ),
                              };
                    }}
                    anchor={{ x: xOf(moveKey.count), y: HEADER }}
                    onMove={(count, viaKeys) => {
                        closeMove(viaKeys && count === moveKey.count);
                        if (count === moveKey.count) return;
                        refocus.current = {
                            // A picked cue split off lands under a new id: its count finds it
                            ids: movePickedCue
                                ? []
                                : movingOf(moveKey).map((c) => c.id),
                            to: count,
                            at: performance.now(),
                            name: moveName,
                            // A mouse's Move leaves focus be: on the diamond it shows its tooltip
                            focus: viaKeys,
                        };
                        runAction("cueMoveToCount", { count });
                    }}
                    onClose={(viaKeys) => closeMove(viaKeys)}
                />
            )}
            {menu && show && (
                <CueMenuAt
                    kind="facing"
                    onCloseAutoFocus={menuCloseFocus}
                    x={menu.x}
                    y={menu.y}
                    cue={cueById.get(menu.cueId)}
                    heading={cueHeading(menu.cueId)}
                    where={keyWhereOf(
                        allKeys.find((k) => k.cueIds.includes(menu.cueId)),
                    )}
                    onClose={() => setMenu(null)}
                />
            )}
            {keyMenu && sharedKey && show && (
                <KeyMenuView
                    onCloseAutoFocus={menuCloseFocus}
                    menu={keyMenu}
                    heading={keyLabel(sharedKey)}
                    where={keyWhereOf(sharedKey)}
                    groups={sharedKey.cueIds.flatMap((id) => {
                        const cue = cueById.get(id);
                        return cue
                            ? [{ cueId: id, label: cueHeading(id) }]
                            : [];
                    })}
                    onSelectAll={() => {
                        pick(null);
                        selectPerformers(sharedKey.marcherIds);
                    }}
                    onSelectGroup={(cueId) => {
                        const cue = cueById.get(cueId);
                        pick(cueId);
                        if (cue) selectPerformers(cue.marcherIds);
                    }}
                    onClose={() => setKeyMenu(null)}
                />
            )}
            {popoverCue &&
                popoverCueId !== null &&
                show &&
                popoverFirst !== undefined &&
                (popoverPiece || popoverKey) && (
                    <TurnPopover
                        cueId={popoverCueId}
                        show={show}
                        names={names}
                        dialNames={{
                            ...names,
                            side1: sides?.terseLeft ?? "S1",
                            side2: sides?.terseRight ?? "S2",
                        }}
                        rowName={
                            // Only some of its performers selected, the dial edits only them
                            popoverPart
                                ? t("cues.lane.popoverPart", {
                                      name: rowName(popoverPart, null),
                                      part: popoverPart.length,
                                      count: popoverCue.marcherIds.length,
                                  })
                                : popoverRow >= 0
                                  ? rowName(
                                        rows[popoverRow]!.marcherIds,
                                        rows[popoverRow]!.label,
                                    )
                                  : rowName(
                                        popoverCue.marcherIds,
                                        popoverCue.label,
                                    )
                        }
                        // Where they face as the turn starts: the turn's own start, which an
                        // instant turn has no bar for
                        fromDegrees={
                            show.compiled
                                .segments(popoverFirst, "facing")
                                .find(
                                    (seg) =>
                                        seg.cueId === popoverCueId &&
                                        seg.kind === "transition",
                                )?.fromDegrees ??
                            popoverPiece?.fromDegrees ??
                            0
                        }
                        whereOf={(count) => {
                            const where = beatWhere(
                                countToSpecBeat(count, show.beatIds, specOf),
                                pageBoxes,
                            );
                            return where
                                ? translateTimelineText(where)
                                : t("timeline.readout.home");
                        }}
                        anchor={
                            popoverPiece
                                ? {
                                      x: xOf(popoverPiece.from),
                                      y: HEADER + ROW + popoverRow * ROW + ROW,
                                  }
                                : {
                                      x: xOf(popoverKey!.count),
                                      y: HEADER + ROW,
                                  }
                        }
                        onClose={() => useTurnPopoverStore.getState().close()}
                    />
                )}
        </div>
    );
}

/**
 * A row's name: selects its performers. A row only some of whose performers are selected says
 * how many ("Trumpets 3 of 12", #1318): an edit there changes only them, and a click selects them
 * all. A split's `rest` row keeps its name in the full text color (#1384). It keeps clear of the
 * row's short bars at the start of the show (`nameRoom`, UI-31), as the other cue lanes' names do.
 */
function RowName({
    row,
    name,
    selected,
    room,
    rest = false,
    nameRef,
}: {
    row: FacingRow;
    name: string;
    selected: ReadonlySet<number>;
    /** The room the row's short cue bars leave it (`nameRoom`) */
    room: NameRoom;
    rest?: boolean;
    /** Measures it, so a busy band's words pin just past it */
    nameRef?: React.RefObject<HTMLButtonElement | null>;
}) {
    const { t } = useTranslate();
    const count = row.marcherIds.length;
    const part = row.marcherIds.filter((id) => selected.has(id)).length;
    const partial = !rest && part > 0 && part < count;
    return (
        <button
            ref={nameRef}
            type="button"
            // Drawn the row's height on a tablet too, so it doesn't spill over the rows
            // beside it; an invisible margin makes a finger's target 44 px tall
            data-testid={
                rest ? "facing-lane-rest-name" : "facing-lane-row-name"
            }
            style={{
                marginLeft: room.shift,
                maxWidth: Math.min(ROW_NAME_MAX, room.maxWidth),
            }}
            data-part={partial ? part : undefined}
            title={
                rest
                    ? t("cues.lane.restHint")
                    : partial
                      ? t("cues.lane.selectAllOf", { count })
                      : t("cues.lane.selectRow")
            }
            // A rest row's name keeps the full text color: dimmed, it fell under 4.5:1 (#1384)
            className={clsx(
                "bg-bg-1/80 text-micro text-text hover:text-accent touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-12 touch:before:content-[''] z-[5] flex h-full items-center gap-4 rounded-full px-6 whitespace-nowrap backdrop-blur-sm",
                LANE_LABEL_STICKY_CLASS,
            )}
            onClick={() => activeFieldEditor()?.select(row.marcherIds)}
        >
            <span className="truncate">{name}</span>
            {partial ? (
                <span
                    data-testid="facing-lane-row-part"
                    className="text-accent font-medium"
                >
                    {t("cues.lane.partOf", { part, count })}
                </span>
            ) : (
                <span className="text-text-subtitle">{count}</span>
            )}
        </button>
    );
}

/** The widest a Facing row's name gets, in px */
const ROW_NAME_MAX = 200;
/** The name of the row that sums up the rows not drawn: a row's name, quieter, and no button */
const MORE_NAME_CLASS =
    "bg-bg-1/80 text-micro text-text-subtitle flex h-full items-center rounded-full px-6 whitespace-nowrap backdrop-blur-sm";

/**
 * A row's cues as things along it (UI-33): each from where its turn starts to where its hold
 * ends, on the count it lands on. A cue's pieces (its turn, then its hold) are one thing: they
 * are drawn together or, where the row is too busy, are in a band together.
 */
interface TurnLayout {
    readonly busy: BusyRow;
    /** For each item: its cue, its pieces as indices `[from, to)`, and whether it has a turn */
    readonly cueIds: readonly number[];
    readonly pieceFrom: readonly number[];
    readonly pieceTo: readonly number[];
    readonly turns: readonly boolean[];
    /** The pieces that are no cue's: the default angle before any */
    readonly defaults: readonly number[];
}

function turnLayout(
    pieces: readonly FacingPiece[],
    xOf: (count: number) => number,
    spacing: BusySpacing,
): TurnLayout {
    const items: BusyItem[] = [];
    const cueIds: number[] = [];
    const pieceFrom: number[] = [];
    const pieceTo: number[] = [];
    const turns: boolean[] = [];
    const defaults: number[] = [];
    let i = 0;
    while (i < pieces.length) {
        const first = pieces[i]!;
        if (first.cueId === null) {
            defaults.push(i++);
            continue;
        }
        let j = i;
        let to = first.to;
        let turn = first.kind === "turn";
        let count = first.kind === "hold" ? first.from : null;
        while (j + 1 < pieces.length && pieces[j + 1]!.cueId === first.cueId) {
            const next = pieces[++j]!;
            if (next.to > to) to = next.to;
            if (next.kind === "turn") turn = true;
            else count ??= next.from;
        }
        items.push({
            left: xOf(first.from),
            right: xOf(to),
            count: count ?? to,
            cues: 1,
        });
        cueIds.push(first.cueId);
        pieceFrom.push(i);
        pieceTo.push(j + 1);
        turns.push(turn);
        i = j + 1;
    }
    return {
        busy: busyRow(items, spacing, { bars: true }),
        cueIds,
        pieceFrom,
        pieceTo,
        turns,
        defaults,
    };
}

/**
 * One row under the diamonds: a group's turns and holds, and its name pinned at the lane's left.
 * Only the cues in view are drawn (`view`), and where they are too close to draw and press they
 * are one busy band (`turnLayout`, UI-33). The name keeps clear of the row's short bars at the
 * start of the show (`nameRoom`, UI-31), as the other cue lanes' names do. `rest` is the dimmed
 * row of a cue the selection split off.
 */
function TurnRow({
    row,
    rest,
    name,
    selected,
    xOf,
    spacing,
    view,
    dragCueIds,
    bar,
    band,
}: {
    row: FacingRow;
    rest: boolean;
    name: string;
    selected: ReadonlySet<number>;
    /** Where a count is along the lane, in px */
    xOf: (count: number) => number;
    spacing: BusySpacing;
    /** What is in view of the lane; null draws all of it */
    view: LaneWindow | null;
    /** The cues being dragged: their bars are drawn whatever band they would be in */
    dragCueIds: readonly number[];
    bar: (
        piece: FacingPiece,
        at: { overName: boolean; afterOverName: boolean; instant: boolean },
    ) => ReactNode;
    band: (
        layout: TurnLayout,
        busy: BusyBand,
        nameInset: number,
        solid: boolean,
    ) => ReactNode;
}) {
    const rowName = useRowNameWidth<HTMLButtonElement>();
    const layout = useMemo(
        () => turnLayout(row.pieces, xOf, spacing),
        [row.pieces, xOf, spacing],
    );
    const { busy } = layout;
    // Where the row's cue bars are, so its pinned name can keep clear of the short ones. In the
    // row's own px: with the timeline at its start the name is at its left edge. Only what is
    // drawn near the row's start can be in its way: the bars there, and a band as the bar it is
    const room = useMemo(() => {
        const extents: BarExtent[] = [];
        for (let i = 0; i < busy.items.length; i++) {
            if (busy.items[i]!.left >= NAME_REACH) break;
            if (busy.bandOf[i] !== -1) continue;
            for (let p = layout.pieceFrom[i]!; p < layout.pieceTo[i]!; p++)
                extents.push({
                    left: xOf(row.pieces[p]!.from),
                    right: xOf(row.pieces[p]!.to),
                });
        }
        for (const found of busy.bands)
            if (found.left < NAME_REACH) extents.push(found);
        const place = nameRoom(extents, 0);
        // Short bars all along its start: the name stays on top, or the row would have none
        return nameHasNoRoom(extents, 0) ? nameOnTop(place) : place;
    }, [busy, layout, row.pieces, xOf]);
    /** Whether a piece is a cue's bar the name could cover whole, so it draws above it */
    const over = (piece: FacingPiece | undefined) =>
        piece !== undefined &&
        piece.cueId !== null &&
        drawsOverName(xOf(piece.to) - xOf(piece.from), room);
    const solidBand = (found: BusyBand) =>
        drawsOverName(found.right - found.left, room);
    const [from, to] = view
        ? itemsInView(busy, view.left, view.right)
        : [0, busy.items.length];
    // The pieces to draw, in the row's order: the default angle before any cue, and each cue in
    // view that is in no band (a dragged one always)
    const drawn: { piece: number; item: number }[] = [];
    for (const p of layout.defaults) {
        const piece = row.pieces[p]!;
        if (inLaneWindow(view, xOf(piece.from), xOf(piece.to)))
            drawn.push({ piece: p, item: -1 });
    }
    for (let i = from; i < to; i++) {
        if (busy.bandOf[i] !== -1 && !dragCueIds.includes(layout.cueIds[i]!))
            continue;
        if (view && busy.items[i]!.right < view.left) continue;
        for (let p = layout.pieceFrom[i]!; p < layout.pieceTo[i]!; p++)
            drawn.push({ piece: p, item: i });
    }
    drawn.sort((a, b) => a.piece - b.piece);
    return (
        <div
            data-testid={rest ? "facing-lane-rest-row" : "facing-lane-row"}
            data-marchers={row.marcherIds.join(",")}
            className="relative"
            style={{ height: ROW }}
        >
            {busy.bands
                .filter((found) => inLaneWindow(view, found.left, found.right))
                .map((found) =>
                    band(
                        layout,
                        found,
                        room.shift + rowName.width,
                        solidBand(found),
                    ),
                )}
            {drawn.map(({ piece: p, item }) => {
                // What is drawn just before it: a bar, or the band the cue before it is in
                const before = item > 0 ? busy.bandOf[item - 1]! : -1;
                const first = item >= 0 && p === layout.pieceFrom[item];
                return bar(row.pieces[p]!, {
                    overName: over(row.pieces[p]),
                    afterOverName:
                        first && before !== -1
                            ? solidBand(busy.bands[before]!)
                            : over(row.pieces[p - 1]),
                    instant: item >= 0 && !layout.turns[item],
                });
            })}
            <RowName
                row={row}
                name={name}
                selected={selected}
                room={room}
                rest={rest}
                nameRef={rowName.ref}
            />
        </div>
    );
}

/** The diamond that marks a cue on its count, in px */
const DIAMOND_PX = 13;
/** The tab on an instant cue's diamond that pulls out a turn, in px */
const TAB_W = 12;
const TAB_H = 18;
/** About how wide a character of a lane label is, in px, to pick the label that fits */
const LABEL_CHAR_PX = 6;

/**
 * One piece of a row (fork #993):
 *
 * - **A turn** is a pale bar with a dashed edge, labelled with how far and how long it turns
 *   ("↻ 180° · 2 counts"). Anything on it changes the turn's length: dragging it, or its left
 *   edge, moves where the turn starts (the cue stays on its count). Double-click opens the dial.
 * - **A result** (the hold from the cue's count) is solid. Dragging it moves the cue, its turn
 *   coming along at the same length. A diamond marks the cue on its count, and drags the same
 *   way; an instant cue's diamond has a tab on its left that pulls a turn out.
 * - **Their default before any cue** (front, or side 2 for bass drums) is dashed, and is empty
 *   lane space.
 */
function FacingBar({
    piece,
    left,
    width,
    label,
    fullLabel,
    instant,
    dragging,
    picked,
    lockedReason,
    readOnly = false,
    dimmed = false,
    overName = false,
    afterOverName = false,
    onPress,
    onMenu,
    onOpen,
}: {
    piece: FacingPiece;
    left: number;
    width: number;
    /** A cue's bar the row's name could cover whole: it draws above the name (`drawsOverName`) */
    overName?: boolean;
    /**
     * The bar before it draws above the name: this one's diamond and handles, which reach over
     * that bar's end, draw above it too
     */
    afterOverName?: boolean;
    label: string;
    /** The whole label, for the tooltip, where `label` is cut short to fit */
    fullLabel: string;
    /** A result whose cue has no turn: its diamond shows the tab that pulls one out */
    instant: boolean;
    dragging: boolean;
    picked: boolean;
    lockedReason?: string;
    /** No handles: it can't be dragged or opened, only its menu (a split's rest) */
    readOnly?: boolean;
    /** Paler fills and diamond, for a split's rest: its text keeps full contrast */
    dimmed?: boolean;
    onPress: (e: ReactPointerEvent<HTMLElement>, mode: LaneDragMode) => void;
    onMenu: (clientX: number, clientY: number) => void;
    onOpen: () => void;
}) {
    const { t } = useTranslate();
    const isCue = piece.cueId !== null;
    const turn = piece.kind === "turn";
    const longPress = useLongPressMenu(onMenu);
    const drawnWidth = Math.max(width - 1, 4);
    const editable = isCue && !lockedReason && !readOnly;
    /** A press on the bar: a turn changes its length, a result moves the cue */
    const press = (e: ReactPointerEvent<HTMLElement>, mode: LaneDragMode) => {
        e.stopPropagation();
        onPress(e, mode);
        longPress.start(e);
    };
    return (
        <div
            data-testid={
                isCue
                    ? turn
                        ? "facing-lane-turn"
                        : "facing-lane-hold"
                    : "facing-lane-default"
            }
            data-cue-id={piece.cueId ?? undefined}
            data-degrees={piece.degrees}
            data-timeline-interactive={isCue ? "" : undefined}
            title={isCue ? (lockedReason ?? fullLabel) : fullLabel}
            className={clsx(
                "text-micro rounded-4 absolute top-2 flex items-center leading-none whitespace-nowrap",
                isCue
                    ? clsx(
                          "text-text touch-none font-medium",
                          turn
                              ? "border-accent justify-center border border-dashed px-2"
                              : clsx(
                                    dimmed ? "bg-accent/20" : "bg-accent/40",
                                    "px-4",
                                ),
                          editable &&
                              (turn ? "cursor-ew-resize" : "cursor-grab"),
                      )
                    : "border-stroke text-text-subtitle border border-dashed px-4",
                picked && "ring-accent ring-2",
                // A cue's bar the row's name could cover whole shows over it (the name is z-5)
                overName && "z-[6]",
                dragging && "z-[6] cursor-grabbing opacity-90 shadow-lg",
            )}
            style={{
                left,
                width: drawnWidth,
                height: ROW - 4,
                ...(turn
                    ? {
                          backgroundColor: dimmed
                              ? "color-mix(in srgb, var(--color-accent) 11%, var(--color-bg-1))"
                              : "color-mix(in srgb, var(--color-accent) 22%, var(--color-bg-1))",
                      }
                    : overName
                      ? {
                            // Its fill is see-through: over the row's name it is made solid
                            backgroundColor: dimmed
                                ? "color-mix(in srgb, var(--color-accent) 20%, var(--color-bg-1))"
                                : "color-mix(in srgb, var(--color-accent) 40%, var(--color-bg-1))",
                        }
                      : {}),
            }}
            {...(isCue
                ? longPress.handlers
                : {
                      onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
                          e.preventDefault();
                          e.stopPropagation();
                      },
                  })}
            onDoubleClick={isCue && !readOnly ? onOpen : undefined}
            onPointerDown={(e) => {
                // The default before any cue is empty lane space: its press is the timeline's
                if (!isCue) return;
                press(e, turn ? "turnStart" : "move");
            }}
        >
            {/* The front before any cue keeps its words in the tooltip: drawn, they started under
                the row's name, which covered all but a clipped "0°" */}
            {/* Its words show whole or not at all (UI-33): the tooltip always says them */}
            {isCue && (
                <span
                    className={clsx(
                        WHOLE_ONLY_CLASS,
                        // A hold's words keep clear of its diamond, and of the diamond and tab
                        // of the cue after it, which sit over its end
                        turn ? "justify-center" : "mr-14 pl-8",
                    )}
                >
                    <WholeOnlyStrut />
                    <span
                        data-testid="facing-lane-label"
                        className={WHOLE_ONLY_ITEM_CLASS}
                    >
                        {label}
                    </span>
                </span>
            )}
            {turn && editable && (
                // The turn's left edge: where it starts, the one handle for its length
                <span
                    data-testid="facing-lane-turn-start"
                    data-timeline-interactive=""
                    title={t("cues.lane.dragTurnStart")}
                    aria-label={t("cues.lane.dragTurnStart")}
                    className={clsx(
                        "group/resize absolute top-0 h-full cursor-ew-resize touch-none",
                        afterOverName ? "z-[7]" : "z-[1]",
                    )}
                    style={{ left: -GRIP_PX / 2, width: GRIP_PX }}
                    onPointerDown={(e) => press(e, "turnStart")}
                >
                    <span
                        className={clsx(
                            "bg-text/60 pointer-events-none absolute inset-y-[2px] left-[2px] hidden w-[2px] rounded-full group-hover/resize:block",
                            picked && "touch:block",
                        )}
                    />
                    {picked && (
                        <TouchHitArea
                            selected
                            className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                            style={{
                                width: TOUCH_HIT_SIZE,
                                left: GRIP_PX / 2 - TOUCH_HIT_SIZE / 2,
                            }}
                        />
                    )}
                </span>
            )}
            {isCue && !turn && (
                // The cue on its count: drag it to move the cue
                <span
                    data-testid="facing-lane-diamond"
                    data-timeline-interactive=""
                    title={lockedReason ?? t("cues.lane.dragCue")}
                    aria-label={t("cues.lane.dragCue")}
                    className={clsx(
                        "ring-bg-1 absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 ring-2",
                        afterOverName ? "z-[8]" : "z-[2]",
                        dimmed ? "bg-text-subtitle" : "bg-text",
                        editable && "cursor-grab",
                    )}
                    style={{
                        left: 0,
                        width: DIAMOND_PX * 0.72,
                        height: DIAMOND_PX * 0.72,
                    }}
                    onPointerDown={(e) => press(e, "move")}
                />
            )}
            {isCue && !turn && instant && editable && (
                // An instant cue's tab: pull it left to turn over the counts before
                <span
                    data-testid="facing-lane-turn-tab"
                    data-timeline-interactive=""
                    title={t("cues.lane.dragToTurn")}
                    aria-label={t("cues.lane.dragToTurn")}
                    className={clsx(
                        "text-text-subtitle hover:text-text border-text-subtitle rounded-l-4 absolute top-1/2 flex -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center border border-r-0 leading-none",
                        afterOverName ? "z-[7]" : "z-[1]",
                    )}
                    style={{
                        left: -DIAMOND_PX / 2 - TAB_W + 1,
                        width: TAB_W,
                        height: TAB_H,
                    }}
                    onPointerDown={(e) => press(e, "resultStart")}
                >
                    ◂
                    {picked && (
                        <TouchHitArea
                            selected
                            className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                            style={{ width: TOUCH_HIT_SIZE, right: 0 }}
                        />
                    )}
                </span>
            )}
        </div>
    );
}

/**
 * A turn's words for its bar: which way and how far it turns (To minus From, signed) and its
 * counts, "↺ 180° · 2 counts", then "↺ 180°", then the icon alone, whichever fits `width` px;
 * and the whole words, for its tooltip. A positive angle turns to the performers' own left, which
 * is anticlockwise as the dial draws it (front at the bottom, side 2 to the right): ↺. Negative is ↻.
 */
export function turnBarLabel(
    piece: Pick<FacingPiece, "fromDegrees" | "degrees" | "from" | "to">,
    width: number,
    words: {
        full: (icon: string, amount: string, counts: number) => string;
        short: (icon: string, amount: string) => string;
    },
): { label: string; fullLabel: string } {
    const turned = piece.degrees - piece.fromDegrees;
    const icon = turned < 0 ? "↻" : "↺";
    const amount = formatDegrees(turned);
    const counts = Math.round(piece.to - piece.from);
    const fits = (text: string) => text.length * LABEL_CHAR_PX + 8 <= width;
    const full = words.full(icon, amount, counts);
    if (fits(full)) return { label: full, fullLabel: full };
    const short = words.short(icon, amount);
    return { label: fits(short) ? short : icon, fullLabel: full };
}

/**
 * A hold's words for its bar: where they face and its angle, "Side 2 · 90°", or the angle alone
 * where that is all `width` px has room for; and the whole words, for its tooltip.
 */
export function holdBarLabel(
    piece: Pick<FacingPiece, "kind" | "fromDegrees" | "degrees">,
    width: number,
    names: Readonly<Record<FacingDirection, string>>,
): { label: string; fullLabel: string } {
    const full = turnLabel(piece, names);
    // Its diamond and its padding take some of the bar
    const fits = full.length * LABEL_CHAR_PX + HOLD_LABEL_INSET <= width;
    return {
        label: fits ? full : formatDegrees(piece.degrees),
        fullLabel: full,
    };
}
/**
 * What a hold's bar keeps from its words, in px: its padding, the room past its diamond, and
 * the end the next cue's diamond and tab sit over
 */
const HOLD_LABEL_INSET = 32;

/** The keyboard line's key caps in a diamond's tooltip (#1381): ← →, Enter, F2, Alt+← → */
const ARROWS = "← →";
const KEYS_TIP_PARAMS = {
    arrows: () => <Shortcut keys={[ARROWS]} />,
    enter: () => <Shortcut binding="Enter" />,
    f2: () => <Shortcut keys={["F2"]} />,
    nudge: () => <CueNudgeKeys />,
};

/**
 * A count earlier or later's keys: Alt+← → as one cap while they're the defaults, else each
 * action's own key as the user bound it (#1493)
 */
function CueNudgeKeys() {
    const overrides = useShortcutOverridesStore((s) => s.overrides);
    if (!overrides.cueMoveEarlier && !overrides.cueMoveLater)
        return (
            <Shortcut
                keys={[
                    ...formatShortcutParts(
                        "Alt+ArrowLeft",
                        isMacPlatform(),
                    ).keys.slice(0, -1),
                    ARROWS,
                ]}
            />
        );
    return (
        <>
            <Shortcut action="cueMoveEarlier" />{" "}
            <Shortcut action="cueMoveLater" />
        </>
    );
}

/** How far a keyframe's hit area reaches each way from its diamond with a mouse, in px: 24 px wide (WCAG 2.5.8) */
const KEY_HIT_HALF = 12;
/** A keyframe's hit area with a finger, in px, centred on it (tablet parity) */
const KEY_TOUCH_HALF = TOUCH_HIT_SIZE / 2;

/**
 * How far keyframe `index`'s hit area reaches left and right of its diamond, in px, of keyframes
 * drawn at `xs` (in order): `KEY_HIT_HALF` each way (a 24 px target, WCAG 2.5.8), but never past
 * halfway to a neighbor, so a press always goes to the nearest diamond (#1384).
 */
export function keyHitReach(
    xs: readonly (number | { readonly left: number })[],
    index: number,
): { left: number; right: number } {
    const at = (i: number) => {
        const x = xs[i];
        return typeof x === "object" ? x.left : x;
    };
    const x = at(index)!;
    const before = at(index - 1);
    const after = at(index + 1);
    return {
        left:
            before === undefined
                ? KEY_HIT_HALF
                : Math.min(KEY_HIT_HALF, (x - before) / 2),
        right:
            after === undefined
                ? KEY_HIT_HALF
                : Math.min(KEY_HIT_HALF, (after - x) / 2),
    };
}

/** A diamond the row's own: solid */
const KEY_SOLID_CLASS = "bg-text group-hover/key:bg-accent";
/**
 * A diamond made for more people than the row is about: an outline around a faint flat fill
 * (never stripes), as a quiet Equipment bar. The fill is mixed with the lane's background, not
 * see-through, so the layers of a stack do not show through one another
 */
const KEY_QUIET_CLASS =
    "border-[1.5px] border-text-subtitle bg-[color-mix(in_srgb,var(--color-text)_12%,var(--color-bg-1))] group-hover/key:border-accent";
const KEY_DRAGGING_CLASS = "bg-accent border-accent";

/** How far each layer of a shared keyframe's stack sits above the one in front of it, in px */
const KEY_STACK_STEP = 4;

/**
 * The layers a keyframe draws for `cues` cues on its count (#1382): one diamond for one cue, a
 * stack of two for two, three for three or more, like the stacked-rhombus Layers icon of Figma
 * and Photoshop. `lift` moves the front diamond down so the stack stays centred in the row, and
 * `behind` lists each back layer's rise above the front one, in px. A bare number read as
 * "side 2" or a count (sims, fork #1382).
 */
export function keyStack(cues: number): {
    layers: number;
    lift: number;
    behind: number[];
} {
    const layers = Math.max(1, Math.min(3, cues));
    const behind = Array.from(
        { length: layers - 1 },
        (_, i) => (i + 1) * KEY_STACK_STEP,
    );
    return { layers, lift: ((layers - 1) * KEY_STACK_STEP) / 2, behind };
}

/**
 * A keyframe on the lane's one row: a diamond on a count where the facing of who the row is about
 * changes, drawn as a stack when several cues share it (`keyStack`). `quiet`, made for more people
 * than are selected, it is outlined around a faint flat fill, so the selection's own changes,
 * which are solid, stand out beside it. A press selects or drags (`onPress`); right-click or long
 * press opens its menu.
 * Its tooltip is the app's, with Shift-click as a keycap (#1384). With a mouse it takes presses
 * `reach` px each way; with a finger, 44 px around it.
 */
function KeyMark({
    keyframe,
    current,
    selected,
    name,
    left,
    reach,
    raised = false,
    quiet,
    picked,
    dragging,
    label,
    hint,
    onPress,
    onActivate,
    onMenu,
    onOpen,
    onKeyDown,
    onFocus,
    onBlur,
}: {
    keyframe: FacingKey;
    /** The row's one Tab stop (roving focus, #1381) */
    current: boolean;
    /** Everyone who changes here is selected */
    selected: boolean;
    /** Its accessible name: where it is, and who changes there and how */
    name: string;
    onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void;
    onFocus: () => void;
    onBlur: () => void;
    left: number;
    /** How far its hit area reaches each way with a mouse (`keyHitReach`) */
    reach: { left: number; right: number };
    /** Drawn over the busy band it is in (the keyframe the commands act on): above the band */
    raised?: boolean;
    /** Made for more performers than the row is about (`RowKey.quiet`) */
    quiet: boolean;
    picked: boolean;
    dragging: boolean;
    label: string;
    /** What a click and a drag do, under `label` in the tooltip */
    hint: ReactNode;
    onPress: (e: ReactPointerEvent<HTMLElement>) => void;
    /** A click with no pointer (a screen reader's): what a click does */
    onActivate: (add: boolean) => void;
    onMenu: (clientX: number, clientY: number) => void;
    onOpen: () => void;
}) {
    const longPress = useLongPressMenu(onMenu);
    const stack = keyStack(keyframe.cueIds.length);
    const touch = useIsTouchMode();
    const hit = touch ? { left: KEY_TOUCH_HALF, right: KEY_TOUCH_HALF } : reach;
    return (
        <Tip label={label} hint={hint}>
            <button
                type="button"
                data-testid="facing-lane-key"
                data-count={keyframe.count}
                data-cues={keyframe.cueIds.join(",")}
                data-quiet={quiet || undefined}
                data-selected={selected ? "" : undefined}
                data-timeline-interactive=""
                // Its Enter and arrows are its own (#1381), not the app's nudge or Enter; the
                // cue lane's own shortcuts work on it (#1493)
                data-timeline-own-keys="true"
                {...{ [CUE_LANE_KEY_ATTRIBUTE]: "" }}
                // A finger's long press opens its menu (useLongPressMenu), not the app's hint
                data-own-long-press=""
                role="option"
                aria-selected={selected}
                aria-label={name}
                tabIndex={current ? 0 : -1}
                className={clsx(
                    "group/key touch:h-44 focus-visible:ring-accent rounded-4 absolute top-1/2 h-24 -translate-y-1/2 cursor-grab touch-none outline-hidden focus-visible:ring-2",
                    raised && "z-[1]",
                )}
                style={{ left: left - hit.left, width: hit.left + hit.right }}
                {...longPress.handlers}
                onDoubleClick={onOpen}
                onKeyDown={onKeyDown}
                onKeyUp={spaceStaysPlay}
                onFocus={onFocus}
                onBlur={onBlur}
                // A click with no pointer press first: a screen reader's
                onClick={(e) => {
                    if (e.detail === 0) onActivate(e.shiftKey);
                }}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    onPress(e);
                    longPress.start(e);
                }}
            >
                {stack.behind.map((rise, i) => (
                    // A shared keyframe's back layers, behind the front diamond (#1382)
                    <span
                        key={rise}
                        data-testid="facing-lane-key-layer"
                        aria-hidden
                        className={clsx(
                            "ring-bg-1 absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 ring-1 transition-colors duration-150",
                            quiet ? KEY_QUIET_CLASS : KEY_SOLID_CLASS,
                            // Picked, every layer is outlined: the front one's outline alone
                            // would cover the layers behind it
                            picked &&
                                "outline-accent outline-2 outline-offset-1",
                            dragging && KEY_DRAGGING_CLASS,
                        )}
                        style={{
                            left: hit.left,
                            marginTop: stack.lift - rise,
                            width: DIAMOND_PX * 0.72,
                            height: DIAMOND_PX * 0.72,
                            zIndex: stack.behind.length - i,
                        }}
                    />
                ))}
                <span
                    data-testid={
                        stack.layers > 1 ? "facing-lane-key-shared" : undefined
                    }
                    data-layers={stack.layers > 1 ? stack.layers : undefined}
                    className={clsx(
                        // In a stack a thin gap, so the layers behind show as chevrons
                        "ring-bg-1 absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 transition-colors duration-150",
                        stack.layers > 1 ? "ring-1" : "ring-2",
                        quiet ? KEY_QUIET_CLASS : KEY_SOLID_CLASS,
                        picked && "outline-accent outline-2 outline-offset-1",
                        dragging && KEY_DRAGGING_CLASS,
                    )}
                    style={{
                        left: hit.left,
                        marginTop: stack.lift,
                        width: DIAMOND_PX * 0.72,
                        height: DIAMOND_PX * 0.72,
                        zIndex: stack.layers,
                    }}
                />
            </button>
        </Tip>
    );
}

/**
 * The menu of a keyframe several cues share: select everyone who changes there, or one cue's
 * performers (the touch path to one group, where a desktop Shift-clicks rows)
 */
function KeyMenuView({
    onCloseAutoFocus,
    menu,
    heading,
    where,
    groups,
    onSelectAll,
    onSelectGroup,
    onClose,
}: {
    menu: KeyMenu;
    heading: string;
    /** "Page 3 count 1 · 2 groups" */
    where: string | null;
    groups: readonly { cueId: number; label: string }[];
    onSelectAll: () => void;
    onSelectGroup: (cueId: number) => void;
    onClose: () => void;
    /** Opened from the keyboard, focus goes back to the diamond */
    onCloseAutoFocus: (e: Event) => void;
}) {
    const { t } = useTranslate();
    // Opened by the press that names the keyframe: Move to count catches up a moment later
    useSyncExternalStore(subscribeToActionHandlers, moveSnapshot);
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
                    data-testid="facing-key-menu"
                    onCloseAutoFocus={onCloseAutoFocus}
                    align="start"
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                        {heading}
                    </DropdownMenu.Label>
                    {where && (
                        <DropdownMenu.Label
                            data-testid="facing-key-menu-where"
                            className={MENU_LABEL_CLASS}
                        >
                            {where}
                        </DropdownMenu.Label>
                    )}
                    <DropdownMenu.Item
                        data-testid="facing-key-menu-all"
                        onSelect={onSelectAll}
                        className={MENU_ITEM_CLASS}
                    >
                        {t("cues.lane.keySelectAll")}
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {groups.map((g) => (
                        <DropdownMenu.Item
                            key={g.cueId}
                            data-testid="facing-key-menu-group"
                            data-cue-id={g.cueId}
                            onSelect={() => onSelectGroup(g.cueId)}
                            className={MENU_ITEM_CLASS}
                        >
                            {t("cues.lane.keySelectGroup", { name: g.label })}
                        </DropdownMenu.Item>
                    ))}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {/* Every change on the count, or only the groups selected whole when some are (#1381) */}
                    <MenuItemWithReason
                        testId="facing-key-menu-cueMoveToCount"
                        reasonTestId="facing-key-menu-cueMoveToCount-reason"
                        reason={
                            isActionEnabled("cueMoveToCount")
                                ? null
                                : (actionDisabledReason("cueMoveToCount") ??
                                  null)
                        }
                        onSelect={() => runAction("cueMoveToCount")}
                    >
                        {getActionLabel("cueMoveToCount", (key, params) =>
                            t(key, params as never),
                        )}
                    </MenuItemWithReason>
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

const moveSnapshot = () =>
    `${isActionEnabled("cueMoveToCount") ? 1 : 0}${actionDisabledReason("cueMoveToCount") ?? ""}`;
