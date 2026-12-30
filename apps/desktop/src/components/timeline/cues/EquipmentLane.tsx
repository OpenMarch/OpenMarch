/**
 * The timeline's Equipment lane (ADR 0015 D-7; fork #991, #992; docs/timeline/ui.md UI-30), under
 * the drill rows, shown while the show has Equipment cues or the user added it from the Lanes
 * button. **One row, about the selection** (`cues/kindRows.ts`): what the selected performers
 * hold, or with nobody selected what everyone does.
 *
 * - A cue made for all of them is a bar on the row. Made for more people than are selected (Brass,
 *   with the Trumpets selected) it is drawn quiet, with whose cue it is. A cue for only part of
 *   them is a thin mark under the row, on its count.
 * - The row's name says what the lane is and who it is about ("Equipment · Trumpets 24"). A click
 *   on it opens the lane's tab in the toolbar, and **only the lane whose tab is open unfolds**:
 *   under its row, a row for each section or saved group with a cue of its own, and the cues for
 *   hand-picked performers packed onto shared "Hand-picked" rows, each bar with its own name.
 *   In the Position and Posture lanes those rows are by what the performers hold, and named by
 *   it ("Flag 12", UI-38).
 * - A lasting cue is a bar to its performers' next cue, a momentary one a rounded pill. Where
 *   they're on their section's usual (no cue) the row is empty.
 * - Click a cue to pick it: the cue commands (Add selected to this cue, Remove selected from this
 *   cue, lasting or momentary, Move cue to playhead, Delete cue) act on it. The click also selects
 *   the cue's counts, as a click on a move's clip selects the move's: the start flag to its start,
 *   the playhead to its end. Right-click or long-press a cue for its menu.
 * - Drag a cue sideways to move it to another count, as a move's clip moves: whole beats, pulled to
 *   page lines (Alt drags free of them). Drag a momentary cue's end to change its length. Each drag
 *   is one undo step.
 * - Click a part row's name to select its performers.
 * - A press on empty lane space is the timeline's, as on the audio lane: a click moves the
 *   playhead there, a drag scrubs. Presses on cues, the lane's name and its buttons stay in the
 *   lane. Cue bars and grips are timeline controls (`data-timeline-interactive`), so a finger
 *   drags them rather than panning, and a finger's tap on empty space seeks.
 *
 * The Visible lane (fork #1245) is this lane drawn from Visible cues (`kind` "visible"): a
 * "Hidden" bar while they're hidden and "Visible" once they're back. Visible cues are lasting
 * only, so their bars have no end edge and their menu no momentary lengths.
 *
 * The Position and Posture lanes (docs/timeline/ui.md, UI-36) are this lane too, drawn from the
 * cue library's values. A lasting value's bar starts on its cue's count, with the counts its
 * change takes drawn in front of it as a pale, dashed lead-in whose left edge drags (as a Facing
 * turn's does); a toss or spin is a pill of its own counts whose end drags. A bar whose cue the
 * compile flagged (cut short by the next toss, its change cut by the cue before) is dimmed, and
 * its tooltip says why.
 *
 * Two tools for guard work live here too. A toss is drawn as an arc from its release count to its
 * catch count (UI-38), and while the Toss tool is on a drag along the Position lane's row writes
 * one. The picked toss or spin has a round Repeat handle just past its end (UI-37): dragged right,
 * it writes the cue again and again, back to back.
 */
import {
    Fragment,
    useMemo,
    useRef,
    useState,
    type ReactNode,
    type PointerEvent as ReactPointerEvent,
} from "react";
import { EyeSlashIcon, RepeatIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
    cueLibraryValue,
    VISIBLE_OFF,
    type CueFlagKind,
} from "@openmarch/core";
import {
    LANE_LABEL_INSET,
    LANE_LABEL_STICKY_CLASS,
    type TimelineBand,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import {
    clamp,
    isPageSnapDisabled,
} from "@/components/timeline/TimelineGeometry";
import { snapEdgeBeat } from "@/components/timeline/timelineEdgeSnap";
import { clipHandleWidth } from "@/components/timeline/TimelineClipResize";
import { TouchHitArea } from "@/components/timeline/TouchHitArea";
import {
    clipEdgeHitInside,
    TOUCH_HIT_SIZE,
} from "@/components/timeline/touchTargets";
import {
    cueEdgeDrag,
    cueNeighbours,
    turnCounts,
    turnStartDrag,
} from "@/cues/cueEdges";
import {
    isLibraryKind,
    isMomentaryValue,
    leadCounts,
    leadRoom,
    POSITION_GROUPS,
    sharedCarry,
    storedTransition,
    tossRotations,
    transitionForLead,
    type LibraryGroupKey,
    type LibraryKind,
} from "@/cues/libraryCues";
import { copyWho, cueRepeatRoom, planCuesRepeat } from "@/cues/cueRepeat";
import { tossGroupsAt, tossLength } from "@/cues/cueToss";
import { useCueTossStore } from "@/cues/cueTossStore";
import { latestCueCommands } from "@/cues/latestCueCommands";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { pageCountAt } from "@/timeline/timelineRangeWords";
import { libraryGroupName, libraryValueName } from "@/cues/libraryValueName";
import { useSay } from "@/components/toolbar/cues/useCueWords";
import { withEquipmentSet } from "@/cues/equipment";
import { compileShowCues } from "@/cues/showCues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { editCuesMutationOptions } from "@/hooks/queries/useCues";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    facingMarcherIds,
    useShowCues,
    type EditorCues,
} from "@/cues/useShowCues";
import {
    useCueSelectionStore,
    usePickedCueIds,
} from "@/cues/cueSelectionStore";
import { cueChangeEdit, relabelIn } from "@/cues/useCueCommands";
import { useWhoNamer, useWhoTags, type WhoNamer } from "@/cues/useWhoNamer";
import type { WhoTag } from "@/cues/whoName";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useCueTabOpen } from "@/stores/ToolbarTabStore";
import { equipmentValueName } from "@/cues/equipmentValueName";
import { CUES_ROW_MARK, cuesRowPath } from "@/cues/cuesRow";
import {
    busyRow,
    busyStretches,
    busyZoom,
    itemsInView,
    reachesInto,
    type BusyBand,
    type BusyRow,
    type BusySpacing,
} from "@/cues/busyBands";
import { FlagPicture } from "@/components/assets/FlagPicture";
import type { ShowFlag } from "@/showAssets/flags";
import { sectionsOf } from "@/selection/selectBy";
import { useLaneShown } from "@/timeline/timelineLanes";
import { CueMenuAt } from "./CueMenu";
import { LanesButton, useLaneNameMenu } from "./LanesMenu";
import { useFacingLaneParts } from "./FacingLane";
import { useLaneReveal } from "@/timeline/laneReveal";
import {
    BusyBandView,
    DRAG_SLOP_PX,
    inLaneWindow,
    LaneNameButton,
    MARKS,
    MoreRow,
    NAME_BUTTON_CLASS,
    PAD,
    pickedMarks,
    ROW,
    ROW_NAME_GAP,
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
import { LANE_FILL } from "@/cues/laneTones";
import {
    countToSpecBeat,
    cueHistory,
    foldRows,
    kindRows,
    MAX_PART_ROWS,
    partsOf,
    type CueHistory,
    type KindRows,
    type LaneTone,
    type PartRow,
    type RowGroup,
    type RowPiece,
} from "@/cues/kindRows";

/**
 * Which cue lane this is: Equipment, Visible (fork #1245), or Position or Posture (UI-36), all
 * drawn the same way
 */
export type ValueLaneKind = "equipment" | "visible" | LibraryKind;

/** Each thing held, or on or off the field, as a lane color: the legend's and the field's too */
const FILL = LANE_FILL;

/**
 * The same, for a cue made for more people than the row is about: an outline of its color around
 * a faint flat fill (never stripes), so the row's own cues, which are solid, stand out beside it.
 * The outline is what tells a quiet "Nothing" from the row's own, both being gray
 */
const QUIET_FILL: Readonly<Record<LaneTone, string>> = {
    flag: "bg-accent/12 border border-accent/50",
    rifle: "bg-yellow/12 border border-yellow/60",
    sabre: "bg-green/12 border border-green/60",
    winds: "bg-text/5 border border-text/30",
    battery: "bg-red/8 border border-red/40",
    none: "border border-text/30",
    on: "bg-green/8 border border-green/50",
    off: "border border-text/30",
    pose0: "bg-text/5 border border-text/30",
    pose1: "bg-accent/12 border border-accent/50",
    pose2: "bg-yellow/12 border border-yellow/60",
    pose3: "bg-green/12 border border-green/60",
    pose4: "bg-red/8 border border-red/40",
    pose5: "bg-text/8 border border-text/50",
};

/**
 * A lead-in's outline, in its bar's color: the counts a Position or Posture change takes before
 * its cue (UI-36), dashed as a Facing turn is
 */
const LEAD_BORDER: Readonly<Record<LaneTone, string>> = {
    flag: "border-accent",
    rifle: "border-yellow",
    sabre: "border-green",
    winds: "border-text/50",
    battery: "border-red",
    none: "border-text/50",
    on: "border-green",
    off: "border-text/50",
    pose0: "border-text/50",
    pose1: "border-accent",
    pose2: "border-yellow",
    pose3: "border-green",
    pose4: "border-red",
    pose5: "border-text/70",
};

/** A toss's arc, in the color its bar would be filled with (UI-38) */
const ARC_COLOR: Readonly<Record<LaneTone, string>> = {
    flag: "text-accent",
    rifle: "text-yellow",
    sabre: "text-green",
    winds: "text-text/70",
    battery: "text-red",
    none: "text-text/70",
    on: "text-green",
    off: "text-text/70",
    pose0: "text-text/70",
    pose1: "text-accent",
    pose2: "text-yellow",
    pose3: "text-green",
    pose4: "text-red",
    pose5: "text-text/70",
};

/** A drag's tag, above its row: what the drop would write (as the Facing lane's) */
const TAG_CLASS =
    "rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute z-[60] -translate-y-full border px-4 py-[1px] whitespace-nowrap shadow-sm";

/** Why the compile flagged a cue, in words, for its bar's tooltip; the rest say `other` */
const FLAG_KEYS = {
    momentary_overlap: "cues.lane.flagOverlap",
    transition_cut: "cues.lane.flagCut",
    clash: "cues.lane.flagClash",
} as const satisfies Partial<Record<CueFlagKind, string>>;

/** Each lane's words and controls */
const KIND = {
    equipment: {
        testId: "equipment-lane",
        labelKey: "cues.lane.equipment",
        emptyKey: "cues.lane.empty",
        toggle: "toggleEquipmentLane",
        // As the Cues row marks each kind (`CuesRow.tsx`)
        markFill: "fill-yellow",
    },
    visible: {
        testId: "visible-lane",
        labelKey: "cues.lane.visible",
        emptyKey: "cues.lane.visibleEmpty",
        toggle: "toggleVisibleLane",
        markFill: "fill-green",
    },
    position: {
        testId: "position-lane",
        labelKey: "cues.lane.position",
        emptyKey: "cues.lane.positionEmpty",
        toggle: "togglePositionLane",
        markFill: "fill-red",
    },
    posture: {
        testId: "posture-lane",
        labelKey: "cues.lane.posture",
        emptyKey: "cues.lane.postureEmpty",
        toggle: "togglePostureLane",
        markFill: "fill-text-subtitle",
    },
} as const satisfies Record<
    ValueLaneKind,
    {
        testId: string;
        labelKey: string;
        emptyKey: string;
        toggle: ActionId;
        markFill: string;
    }
>;

/** Everyone who takes a kind's cues, and their cue pieces: performers, and for Visible props too */
function historyOf(
    kind: ValueLaneKind,
    show: Pick<EditorCues, "compiled" | "usual" | "marchers" | "propIds">,
): CueHistory {
    return cueHistory({
        type: kind,
        compiled: show.compiled,
        // Performers take Equipment, Position and Posture; props take Visible too
        usual:
            kind === "visible"
                ? new Map(
                      facingMarcherIds(show).map((id) => [id, "on" as const]),
                  )
                : show.usual,
    });
}

/** The show's sections with who is in each, in score order, for the part rows */
function sectionGroups(
    marchers: readonly { id: number; section: string }[],
): RowGroup[] {
    return sectionsOf(marchers).map((section) => ({
        name: section.name,
        ids: marchers
            .filter((m) => m.section === section.name)
            .map((m) => m.id),
    }));
}

/** How wide the handle at the start of a lead-in is, in px */
const LEAD_GRIP = 6;
/** A bar's padding inside each end, in px (`px-4`) */
const BAR_PADDING = 4;
/** A bar narrower than this shows no name: it would only be cut off. Its menu and tooltip say it */
const NAMED_BAR_MIN = 40;
/** The main row: its bars, then the marks under them */
const MAIN = ROW + MARKS;

/**
 * The lane's height: its one row, and the part rows under it while its tab is open, never more
 * than `MAX_PART_ROWS` of them (UI-33): past that the last row sums up the rest.
 */
export function equipmentLaneHeight(
    rows: KindRows | null,
    open: boolean,
): number {
    const parts = Math.min(rows?.parts.length ?? 0, MAX_PART_ROWS);
    return MAIN + (open ? parts * ROW : 0) + PAD;
}

/** The counts a part row's bars start on, for the row that sums up the rows not drawn */
const startsOfPart = (part: PartRow) => part.pieces.map((piece) => piece.from);

/** `pieces` in order of where they start (they nearly always are already) */
function inOrder(pieces: readonly RowPiece[]): readonly RowPiece[] {
    for (let i = 1; i < pieces.length; i++)
        if (pieces[i]!.from < pieces[i - 1]!.from)
            return [...pieces].sort((a, b) => a.from - b.from);
    return pieces;
}

/** How far along a row a bar can still be in its pinned name's way, in px (`nameRoom`) */
const NAME_REACH = 640;

const NO_IDS: readonly number[] = [];

/** The selected marchers' ids (props too), the same list while the selection is the same */
function useSelectedIds(): readonly number[] {
    const selected = useSelectedMarchers()?.selectedMarchers;
    const key = (selected ?? [])
        .map((m) => m.id)
        .sort((a, b) => a - b)
        .join(",");
    return useMemo(
        () => (key === "" ? NO_IDS : key.split(",").map(Number)),
        [key],
    );
}

/** What names the part rows: the show's sections and its saved groups */
interface LaneGroups {
    readonly sections: readonly RowGroup[];
    readonly tags: readonly WhoTag[];
}

/**
 * One lane's rows for the selection, from the show's compile. Position and Posture keep the
 * hand-picked cues of each thing held on rows of their own (UI-38), so a toss for flags and
 * rifles together unfolds as a Flag row and a Rifle row and not two rows with the same name.
 */
function rowsOf(
    kind: ValueLaneKind,
    show: Pick<EditorCues, "cues" | "countOfBeat" | "compiled">,
    history: CueHistory,
    selectedIds: readonly number[],
    groups: LaneGroups,
): KindRows {
    return kindRows({
        type: kind,
        cues: show.cues,
        history,
        countOfBeat: show.countOfBeat,
        selectedIds,
        sections: groups.sections,
        tags: groups.tags,
        byHeld: isLibraryKind(kind)
            ? {
                  order: POSITION_GROUPS,
                  of: (cue, ids) =>
                      sharedCarry(
                          show.compiled,
                          ids,
                          show.countOfBeat.get(cue.beatId),
                      ),
              }
            : undefined,
    });
}

/**
 * The cue lanes as the timeline's `lanes`, or undefined until the beats load. Each lane shows
 * while it isn't hidden (the Lanes menu and its toggle action, saved in the UI settings).
 */
/** One value lane's state: whether it draws, whether its tab is open, and its rows */
function useValueLane(
    kind: ValueLaneKind,
    show: EditorCues | null,
    selectedIds: readonly number[],
    groups: LaneGroups,
) {
    const laneShown = useLaneShown(kind);
    // The Toss tool (UI-38) works on the Position lane's row, so while it is on the lane draws,
    // with no Position cue in the show yet or hidden in the Lanes menu
    const tossOn = useCueTossStore((s) => s.on);
    const animate = useIsAnimateMode();
    const shown = laneShown || (kind === "position" && tossOn && animate);
    const open = useCueTabOpen(kind);
    const history = useMemo(
        () => (show ? historyOf(kind, show) : null),
        [kind, show],
    );
    const rows = useMemo(
        () =>
            show && history
                ? rowsOf(kind, show, history, selectedIds, groups)
                : null,
        [kind, show, history, selectedIds, groups],
    );
    return useMemo(
        () => ({
            kind,
            shown,
            open,
            rows,
            height: shown ? equipmentLaneHeight(rows, open) : 0,
        }),
        [kind, shown, open, rows],
    );
}

export function useEquipmentLaneBand(): TimelineBand | undefined {
    const facing = useFacingLaneParts();
    const show = useShowCues();
    const beats = useTimingObjects()?.beats;
    const selectedIds = useSelectedIds();
    const tags = useWhoTags();
    const namer = useWhoNamer();
    const marchers = show?.marchers;
    const groups = useMemo(
        (): LaneGroups => ({ sections: sectionGroups(marchers ?? []), tags }),
        [marchers, tags],
    );
    const position = useValueLane("position", show, selectedIds, groups);
    const posture = useValueLane("posture", show, selectedIds, groups);
    const equipment = useValueLane("equipment", show, selectedIds, groups);
    const visible = useValueLane("visible", show, selectedIds, groups);
    return useMemo(() => {
        if (!beats) return undefined;
        // The lanes area: the cue lanes that show, in the order of Animate's tabs (UI-36). The
        // Lanes button isn't in it: it sits in the timeline's bottom-left corner (`corner`),
        // where it's in view however the timeline scrolls
        const lanes = [
            position,
            posture,
            { kind: "facing" as const, height: facing.height },
            equipment,
            visible,
        ];
        const tops: number[] = [];
        let lanesHeight = 0;
        for (const lane of lanes) {
            tops.push(lanesHeight);
            lanesHeight += lane.height;
        }
        return {
            height: lanesHeight,
            // Only a shown cue lane keeps the playhead and start flag above it
            takesPresses: lanes.some((lane) => lane.height > 0),
            render: (geometry) => (
                <>
                    {lanes.map((lane, i) => {
                        const at = {
                            ...geometry,
                            top: geometry.top + tops[i]!,
                        };
                        if (lane.kind === "facing")
                            return (
                                <Fragment key="facing">
                                    {facing.render(at)}
                                </Fragment>
                            );
                        return (
                            lane.shown && (
                                <EquipmentLaneView
                                    key={lane.kind}
                                    kind={lane.kind}
                                    geometry={at}
                                    rows={lane.rows}
                                    show={show}
                                    beats={beats}
                                    open={lane.open}
                                    selectedIds={selectedIds}
                                    groups={groups}
                                    namer={namer}
                                />
                            )
                        );
                    })}
                </>
            ),
            corner: <LanesButton />,
        };
    }, [
        position,
        posture,
        equipment,
        visible,
        show,
        beats,
        facing,
        selectedIds,
        groups,
        namer,
    ]);
}

type CueMenu = { x: number; y: number; cueId: number };
/** The Repeat handle being dragged (UI-37): whose, and how many copies the drop would write */
type RepeatDrag = { cueId: number; copies: number };
/**
 * A toss being drawn with the Toss tool (UI-38): its release and catch counts, and whether anyone
 * selected can toss on the release count
 */
type TossDrag = { from: number; to: number; can: boolean };
/** A cue being dragged: moved by `delta` beats, or its length changed by `delta` counts. */
/**
 * A cue being dragged: its body (`move`), or its start or end edge, and how far each end of its bar
 * has gone, in beats
 */
type LaneDrag = {
    cueId: number;
    /** `lead`: the start of a Position or Posture change's lead-in (its transition) */
    mode: "move" | "start" | "end" | "lead";
    /** What the drop would write, drawn as the preview; null while it would change nothing */
    edit: CueEdit | null;
};

export function EquipmentLaneView({
    kind = "equipment",
    geometry,
    rows: saved,
    show,
    beats,
    open,
    selectedIds,
    groups,
    namer,
}: {
    kind?: ValueLaneKind;
    geometry: TimelineBandGeometry;
    /** The lane's rows for the selection (`kindRows`); null until the show loads */
    rows: KindRows | null;
    show: EditorCues | null;
    beats: readonly { id: number; duration: number; position: number }[];
    /** Its tab is open in the toolbar: the part rows show under its one row */
    open: boolean;
    selectedIds: readonly number[];
    groups: LaneGroups;
    /** Names who a cue or the row is for, as the who button does (`useWhoNamer`) */
    namer: WhoNamer;
}) {
    const { t } = useTranslate();
    const say = useSay();
    const queryClient = useQueryClient();
    // Like move clips, cues don't drag or resize while the show plays
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const { mutate: edit } = useMutation(editCuesMutationOptions(queryClient));
    // The picked cues, if they're this show's (ids are per file): one, or all alike (UI-32)
    const picked = usePickedCueIds(show?.cues);
    const pickCue = useCueSelectionStore((s) => s.pick);
    // Each cue by its id: a row asks for its cues by id for every bar it draws
    const cueById = useMemo(
        () => new Map((show?.cues ?? []).map((c) => [c.id, c])),
        [show],
    );
    const pick = (cueId: number | null) =>
        pickCue(cueId === null ? null : (cueById.get(cueId) ?? null));
    const [menu, setMenu] = useState<CueMenu | null>(null);
    const [drag, setDrag] = useState<LaneDrag | null>(null);
    const [repeatDrag, setRepeatDrag] = useState<RepeatDrag | null>(null);
    const [tossDrag, setTossDrag] = useState<TossDrag | null>(null);
    // Who a repeat is for follows the cue tab's Only/All switch, as a copy does (UI-32)
    const scope = useCueSelectionStore((s) => s.scope);
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const animate = useIsAnimateMode();
    const tossOn = useCueTossStore((s) => s.on);
    const rootRef = useRef<HTMLDivElement>(null);
    // A cue just set shows its lane, below the fold or not (#1315)
    useLaneReveal(kind, rootRef);
    const lane = KIND[kind];
    const testId = lane.testId;
    // Only Equipment's lasting cues have an end to drag (which makes them momentary). Visible
    // cues are lasting only, and so is a lasting Position or Posture cue; a toss or spin, which
    // is momentary only, keeps its end edge
    const lastingOnly = kind !== "equipment";
    const library = isLibraryKind(kind);
    // The cues the compile flagged, and why (UI-36): their bars are dimmed and say so
    const flagged = useMemo(() => {
        const why = new Map<number, CueFlagKind>();
        if (!library || !show) return why;
        const countOf = (cueId: number) => {
            const beatId = cueById.get(cueId)?.beatId;
            return beatId === undefined
                ? undefined
                : show.countOfBeat.get(beatId);
        };
        /** Of a flag's cues, the one that starts first (or last), by count then id */
        const inTime = (cueIds: readonly number[], last: boolean) =>
            [...cueIds].sort(
                (a, b) =>
                    ((countOf(a) ?? 0) - (countOf(b) ?? 0) || a - b) *
                    (last ? -1 : 1),
            )[0];
        for (const flag of show.compiled.flags) {
            // The cue the words are about: the toss the next one cuts short (the earlier), the
            // cue whose change is cut (the later), the cue that loses a clash (the older); any
            // other flag, every cue it names
            const about =
                flag.kind === "momentary_overlap"
                    ? [inTime(flag.cueIds, false)]
                    : flag.kind === "transition_cut"
                      ? [inTime(flag.cueIds, true)]
                      : flag.kind === "clash"
                        ? [Math.min(...flag.cueIds)]
                        : flag.cueIds;
            for (const cueId of about)
                if (cueId !== undefined && !why.has(cueId))
                    why.set(cueId, flag.kind);
        }
        return why;
    }, [library, show, cueById]);
    const flagWords = (cueId: number): string | undefined => {
        const why = flagged.get(cueId);
        if (why === undefined) return undefined;
        return t(
            why in FLAG_KEYS
                ? FLAG_KEYS[why as keyof typeof FLAG_KEYS]
                : "cues.lane.flagOther",
        );
    };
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
    const preview = useMemo(() => {
        if (!drag?.edit || !show) return null;
        const cues = withEquipmentSet(show.cues, drag.edit);
        const compiled = compileShowCues(
            show.marchers,
            beats,
            cues,
            show.values,
            show.propIds,
        );
        return rowsOf(
            kind,
            {
                cues,
                countOfBeat: compiled.countOfBeat,
                compiled: compiled.compiled,
            },
            historyOf(kind, { ...show, ...compiled }),
            selectedIds,
            groups,
        );
    }, [drag, show, beats, kind, selectedIds, groups]);
    const rows = preview ?? saved;
    const flagOf = (value: string | null): ShowFlag | undefined => {
        const flags = show?.flags ?? [];
        return value ? flags.find((f) => f.value === value) : undefined;
    };
    const valueName = (value: string | null) => {
        if (library) return libraryValueName(value, say);
        if (kind === "visible")
            return t(
                value === VISIBLE_OFF
                    ? "cues.value.visibleOff"
                    : "cues.value.visibleOn",
            );
        return equipmentValueName(value, show?.flags ?? [], (key) =>
            t(key as never),
        );
    };
    const words = {
        performers: (n: number) => t("cues.label.performers", { count: n }),
    };
    /** Who a cue was made for: a section, a saved group, its own label, or who they are */
    const ownerOf = (cueId: number) => {
        const cue = cueById.get(cueId);
        return cue ? namer(cue.marcherIds, cue.label).name : "";
    };
    /** A cue's menu heading: what it sets, then who it's for ("Flag · Rifles") */
    const cueHeading = (cueId: number) => {
        const cue = cueById.get(cueId);
        if (!cue) return "";
        return t("cues.lane.menuHeading", {
            value: valueName(cue.value),
            name: ownerOf(cueId),
        });
    };
    /** The count a cue starts on */
    const startCountOf = (cueId: number) => {
        const cue = cueById.get(cueId);
        return cue ? show?.countOfBeat.get(cue.beatId) : undefined;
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
        piece: RowPiece,
        mode: LaneDrag["mode"],
    ) => {
        if (isPlaying) return;
        const cueId = piece.cueId;
        const cue = cueById.get(cueId);
        const at = cue ? specOf.get(cue.beatId) : undefined;
        if (!cue || !show || at === undefined || e.button !== 0) return;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const specAt = (count: number) =>
            countToSpecBeat(count, show.beatIds, specOf);
        // Its performers' cues around it: a lasting cue runs until their next lasting cue (or the
        // show's end); a momentary one stops at their next momentary cue; a start edge stops just
        // after the cue before it
        const near = cueNeighbours({
            cues: show.cues,
            cue,
            countOf: (beatId) => show.countOfBeat.get(beatId),
        });
        const until = specAt(near.nextLasting ?? show.beatIds.length);
        const pieceEnd = specAt(piece.to);
        const span = { start: at, length: cue.length };
        let dragging = false;
        let result = { ...span, end: pieceEnd };
        // A lead-in's drag: the counts the change takes, as a Facing turn's start is dragged
        const poseValue = library ? cueLibraryValue(cue.value) : undefined;
        const lead = leadCounts(poseValue, cue.transition);
        let leadTo = lead;
        // Where a lead-in can start: back to its performers' cue before it, and for a toss or
        // spin where that ends (`leadRoom`, the limit a typed lead-in has too)
        const count = show.countOfBeat.get(cue.beatId);
        const leadFloor =
            count === undefined
                ? at
                : specAt(
                      count -
                          leadRoom({
                              cues: show.cues,
                              type: cue.type,
                              marcherIds: cue.marcherIds,
                              count,
                              countOf: (beatId) => show.countOfBeat.get(beatId),
                              except: cue.id,
                          }),
                  );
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
            if (mode === "lead") {
                // It never starts before the cue before it for its performers, where the
                // compile would cut it
                const turned = turnStartDrag({
                    count: at,
                    transition: transitionForLead(lead),
                    floor: leadFloor,
                    delta: landAt(ev, axis.toView(at - lead), offset),
                });
                leadTo = turnCounts(turned.transition);
                return result;
            }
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
            const edged = cueEdgeDrag({
                edge: mode,
                cue: span,
                until,
                nextMomentary:
                    near.nextMomentary === null
                        ? null
                        : specAt(near.nextMomentary),
                previous: near.previous === null ? null : specAt(near.previous),
                delta: landAt(ev, axis.toView(edgeAt), offset),
            });
            // A toss or spin is momentary only: dragged to its performers' next cue or the
            // show's end it stops there, and never becomes lasting
            const kept =
                library && span.length !== null && edged.length === null
                    ? { ...edged, length: edged.end - edged.start }
                    : edged;
            return {
                ...kept,
                start: Math.min(kept.start, beats.length - 1),
            };
        };
        /** The one write the drop makes, its performers winning where it lands; null for none */
        const planned = () => {
            const transition = storedTransition(
                poseValue,
                transitionForLead(leadTo),
            );
            const change = {
                ...(result.start !== at && {
                    beatId: beats[result.start]!.id,
                }),
                ...(result.length !== cue.length && { length: result.length }),
                ...(mode === "lead" &&
                    transition !==
                        storedTransition(poseValue, cue.transition) && {
                        transition,
                    }),
            };
            return Object.keys(change).length === 0
                ? null
                : cueChangeEdit(show, cueId, change, words);
        };
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            result = resultAt(ev);
            // Drawn from the same edit the drop writes, so the preview is what lands
            setDrag({ cueId, mode, edit: planned() });
        };
        const done = (commit: boolean) => {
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
            if (!plan) {
                setDrag(null);
                return;
            }
            // The preview stays as dropped until the cues reload
            edit(plan, { onSettled: () => setDrag(null) });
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
    };

    /**
     * The room after a picked toss or spin (UI-37): its Repeat handle shows while at least one
     * more of it fits before its performers' next cue or the show's end. Null for any other cue
     */
    const repeatOf = (cueId: number) => {
        const cue = cueById.get(cueId);
        if (!cue || !show || cue.length === null || isPlaying) return null;
        // Only a toss or a spin repeats: Equipment for some counts doesn't
        if (!library || !picked.has(cueId)) return null;
        const start = show.countOfBeat.get(cue.beatId);
        const room = cueRepeatRoom({
            cues: show.cues,
            cue,
            marcherIds: copyWho(cue, selectedIds, scope),
            countOf: (beatId) => show.countOfBeat.get(beatId),
            showEnd: show.beatIds.length,
        });
        return start !== undefined && room && room.copies > 0
            ? { end: start + cue.length, length: cue.length, room }
            : null;
    };
    /**
     * A press on a picked cue's Repeat handle: dragged right, each copy shows as a dashed
     * outline once the pointer is past its middle, never more than fit; the drop writes them all
     * for every picked toss or spin, as one undo step. Escape cancels.
     */
    const startRepeat = (e: ReactPointerEvent<HTMLElement>, cueId: number) => {
        const from = repeatOf(cueId);
        if (!from || !show || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const endX = xOf(from.end);
        let copies = 0;
        let dragging = false;
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            const x = endX + (ev.clientX - startX);
            copies = 0;
            while (copies < from.room.copies) {
                const left = xOf(from.end + copies * from.length);
                const right = xOf(from.end + (copies + 1) * from.length);
                if (x < (left + right) / 2) break;
                copies++;
            }
            setRepeatDrag({ cueId, copies });
        };
        const done = (commit: boolean) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            window.removeEventListener("keydown", onKey, true);
            setRepeatDrag(null);
            if (!commit || copies < 1) return;
            const plan = planCuesRepeat({
                cues: show.cues,
                // Every picked toss or spin, the dragged one first (UI-32, UI-38)
                repeats: [cueId, ...[...picked].filter((id) => id !== cueId)]
                    .flatMap((id) => cueById.get(id) ?? [])
                    .filter((cue) => cue.type === kind && cue.length !== null)
                    .map((cue) => ({
                        cue,
                        marcherIds: copyWho(cue, selectedIds, scope),
                    })),
                copies,
                countOf: (beatId) => show.countOfBeat.get(beatId),
                beatIdAt: (count) => show.beatIds[count],
                showEnd: show.beatIds.length,
                relabelFor: relabelIn(show, words),
            });
            if (plan) edit(plan);
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(true);
        };
        const onCancel = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(false);
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== "Escape") return;
            // The drag's own Escape: it never reaches the field's
            ev.preventDefault();
            ev.stopPropagation();
            done(false);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        window.addEventListener("keydown", onKey, true);
    };

    // The Toss tool (UI-38): on, in Animate, the Position lane's row takes a drag from a toss's
    // release count to its catch count. Not while the show plays, nor with nobody selected
    const tossing =
        kind === "position" &&
        animate &&
        tossOn &&
        !isPlaying &&
        show !== null &&
        saved?.selected === true;
    /** The count nearest `x` px along the lane */
    const countNear = (x: number) => {
        let low = 0;
        let high = show?.beatIds.length ?? 0;
        while (low < high) {
            const mid = (low + high) >> 1;
            if (xOf(mid) < x) low = mid + 1;
            else high = mid;
        }
        return low > 0 && x - xOf(low - 1) <= xOf(low) - x ? low - 1 : low;
    };
    /**
     * A press on the Position lane's row while the Toss tool is on: the press is the release
     * count and the drop the catch count (either way round), at least one count apart, and a
     * click with no drag is a toss of its own counts. The drop writes a toss for everyone
     * selected who can toss on the release count (`CueCommands.tossAt`). Escape cancels.
     */
    const startToss = (e: ReactPointerEvent<HTMLElement>) => {
        if (!show || e.button !== 0) return;
        e.stopPropagation();
        const row = e.currentTarget;
        row.setPointerCapture(e.pointerId);
        const left = row.getBoundingClientRect().left;
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const last = show.beatIds.length;
        // Home and the fixed first beat are one moment: a cue goes no earlier than beat 1
        let first = 0;
        while (
            first < last - 1 &&
            countToSpecBeat(first, show.beatIds, specOf) < 1
        )
            first++;
        const countAt = (clientX: number) =>
            clamp(countNear(clientX - left), first, last);
        const groupsOn = (count: number) =>
            tossGroupsAt(
                show.compiled,
                selectedIds,
                count,
                useCueTossStore.getState().rotations,
            );
        const release = Math.min(countAt(startX), last - 1);
        let from = release;
        let to = release;
        let dragging = false;
        const draw = () => {
            const groups = groupsOn(from);
            setTossDrag({
                from,
                // A click's toss takes its own counts
                to: dragging ? to : Math.min(from + tossLength(groups), last),
                can: groups.length > 0,
            });
        };
        draw();
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            const there = countAt(ev.clientX);
            from = Math.min(release, there);
            // Never shorter than a count
            to = Math.max(release, there, from + 1);
            draw();
        };
        const done = (commit: boolean) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            window.removeEventListener("keydown", onKey, true);
            setTossDrag(null);
            if (commit)
                latestCueCommands()?.tossAt(from, dragging ? to - from : null);
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(true);
        };
        const onCancel = (ev: PointerEvent) => {
            if (ev.pointerId === e.pointerId) done(false);
        };
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== "Escape") return;
            // The drag's own Escape: the tool stays on
            ev.preventDefault();
            ev.stopPropagation();
            done(false);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        window.addEventListener("keydown", onKey, true);
    };

    const nameMenu = useLaneNameMenu(kind);
    const height = equipmentLaneHeight(saved, open);
    const main = rows?.main ?? [];
    const marks = rows?.marks;
    const allParts = rows?.parts;
    // At most `MAX_PART_ROWS` rows unfold (UI-33): past that the last sums up the rest
    const { shown: parts, more } = useMemo(
        () => foldRows(allParts ?? [], startsOfPart),
        [allParts],
    );
    // No cue of this kind in the show at all: the row says how to make one
    const empty = useMemo(
        () => show !== null && !show.cues.some((c) => c.type === kind),
        [show, kind],
    );
    // The subject, as the who button names them; nobody selected, the row is everyone's
    const who = rows?.selected ? namer(rows.subject) : null;
    const laneName = t(lane.labelKey);
    // What is in view of the lane (UI-33): only that is drawn
    const view = useLaneWindow(geometry);
    const spacing = useBusySpacing();
    const whereOf = useWhereText(show, beats);
    const bandWords = useBandWords();
    const countWhere = (count: number) =>
        whereOf(countToSpecBeat(count, show?.beatIds ?? [], specOf));
    const bandWhere = (band: BusyBand) => ({
        from: countWhere(band.fromCount),
        to: countWhere(band.toCount),
    });
    /** A click on a band: zooms in about the count pressed until the changes there have room */
    const zoomOf = (row: BusyRow, band: BusyBand) =>
        geometry.onZoom
            ? (x: number, clientX: number) =>
                  geometry.onZoom?.(
                      ppb * busyZoom(row.items, band, spacing, x),
                      { beat: x / ppb, clientX },
                  )
            : undefined;
    const stretchesOf = (row: BusyRow, band: BusyBand) =>
        busyStretches(
            row.items,
            band,
            spacing,
            view?.left ?? -Infinity,
            view?.right ?? Infinity,
        );
    // The main row's marks as things along the row: where they are too close they are a band
    const markRow = useMemo(
        () =>
            busyRow(
                (marks ?? []).map((mark) => {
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
        [marks, xOf, spacing],
    );
    const marksPath = useMemo(() => {
        const xs: number[] = [];
        const [from, to] = view
            ? itemsInView(markRow, view.left, view.right)
            : [0, markRow.items.length];
        for (let i = from; i < to; i++)
            if (markRow.bandOf[i] === -1) xs.push(markRow.items[i]!.left);
        return cuesRowPath(xs, {
            pixelsPerBeat: 1,
            top: 0,
            height: MARKS - 1,
        });
    }, [markRow, view]);
    // How the cues in a band of marks split who the row is about, worked out once per band
    const markParts = useMemo(() => {
        const known = new Map<string, BandParts>();
        const subject = new Set(rows?.subject ?? []);
        return (band: BusyBand): BandParts => {
            const key = `${band.first}:${band.last}`;
            let parts = known.get(key);
            if (!parts) {
                const cueIds: number[] = [];
                for (let i = band.first; i <= band.last; i++)
                    for (const id of marks?.[i]?.cueIds ?? []) cueIds.push(id);
                parts = {
                    ...partsOf(
                        cueIds,
                        (id) => cueById.get(id)?.marcherIds,
                        subject,
                    ),
                    of: subject.size,
                };
                known.set(key, parts);
            }
            return parts;
        };
    }, [marks, rows?.subject, cueById]);
    // Whose a hand-picked row is, where it turns out to be one set of performers' own: several
    // cues, every one for the same people (UI-33). Such a row is named for them, as a section's
    // is, and its bars need not each repeat it. Worked out once per row
    const rowOwners = useMemo(
        () => new WeakMap<PartRow, string | null>(),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- names change with these
        [cueById, namer],
    );
    const rowsOneWho = useMemo(
        () => new WeakMap<PartRow, { cueId: number; cues: number } | null>(),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- who a cue is for changes with these
        [cueById],
    );
    /** The first of a row's cues when every one of them is for the same performers; else null */
    const oneWho = (part: PartRow): { cueId: number; cues: number } | null => {
        if (rowsOneWho.has(part)) return rowsOneWho.get(part) ?? null;
        const cueIds = new Set(part.pieces.map((piece) => piece.cueId));
        const [first] = cueIds;
        const whoOf = (cueId: number) =>
            cueById.get(cueId)?.marcherIds.join(",");
        const who = first === undefined ? undefined : whoOf(first);
        let same = first !== undefined && who !== undefined;
        for (const cueId of cueIds) {
            if (!same) break;
            same = whoOf(cueId) === who;
        }
        const one = same ? { cueId: first!, cues: cueIds.size } : null;
        rowsOneWho.set(part, one);
        return one;
    };
    const rowOwner = (part: PartRow): string | null => {
        if (part.group) return null;
        if (rowOwners.has(part)) return rowOwners.get(part) ?? null;
        const one = oneWho(part);
        const owner = one && one.cues > 1 ? ownerOf(one.cueId) : null;
        rowOwners.set(part, owner);
        return owner;
    };
    // Whose each band's cues are, worked out once per band (a band lasts while its row does)
    const bandOwners = useMemo(
        () => new WeakMap<BusyBand, string | null>(),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- names change with these
        [cueById, namer],
    );
    /** A row's bar: the real cue, picked, dragged and resized as a bar always was */
    const bar =
        (owner: "quiet" | "all") =>
        (piece: RowPiece, nameInset: number, room: NameRoom) => {
            // A toss is an arc with its short name (UI-38); a drop spin stays a pill
            const turns =
                library && piece.kind === "momentary"
                    ? tossRotations(cueLibraryValue(piece.value ?? ""))
                    : null;
            // The picked toss or spin's Repeat handle (UI-37), not while it is being dragged
            const repeat =
                piece.kind === "momentary" && drag?.cueId !== piece.cueId
                    ? repeatOf(piece.cueId)
                    : null;
            const copies =
                repeat && repeatDrag?.cueId === piece.cueId
                    ? repeatDrag.copies
                    : null;
            return (
                <Piece
                    testId={testId}
                    toss={
                        turns === null
                            ? undefined
                            : t("cues.lane.tossShort", { count: turns })
                    }
                    above={tossing}
                    repeat={
                        repeat
                            ? {
                                  onPress: (e) => startRepeat(e, piece.cueId),
                                  ghosts: Array.from(
                                      { length: copies ?? 0 },
                                      (_, i) => {
                                          const from = xOf(
                                              repeat.end + i * repeat.length,
                                          );
                                          return {
                                              left: from,
                                              width:
                                                  xOf(
                                                      repeat.end +
                                                          (i + 1) *
                                                              repeat.length,
                                                  ) - from,
                                          };
                                      },
                                  ),
                                  label:
                                      copies === null
                                          ? null
                                          : t("cues.lane.repeatLabel", {
                                                times: copies + 1,
                                                where: countWhere(
                                                    repeat.end +
                                                        copies * repeat.length,
                                                ),
                                            }),
                              }
                            : undefined
                    }
                    endEdge={!lastingOnly || piece.kind === "momentary"}
                    // A lasting Position or Posture cue's change has a start to drag
                    leadEdge={
                        library &&
                        piece.kind === "lasting" &&
                        !isMomentaryValue(cueLibraryValue(piece.value ?? ""))
                    }
                    leadLeft={xOf(piece.from - (piece.lead ?? 0))}
                    flag={flagWords(piece.cueId)}
                    key={`${piece.from}-${piece.cueId}`}
                    piece={piece}
                    left={xOf(piece.from)}
                    width={xOf(piece.to) - xOf(piece.from)}
                    dragging={drag !== null && drag.cueId === piece.cueId}
                    name={valueName(piece.value)}
                    // Whose cue it is, where the row doesn't say: a wider cue on the main row,
                    // and every cue on a hand-picked row
                    owner={
                        owner === "all" || piece.quiet
                            ? ownerOf(piece.cueId)
                            : undefined
                    }
                    picture={flagOf(piece.value)}
                    nameInset={nameInset}
                    overName={drawsOverName(
                        xOf(piece.to) - xOf(piece.from),
                        room,
                    )}
                    // A start edge only where the cue starts (not where it shows again after a
                    // momentary one)
                    startsHere={startCountOf(piece.cueId) === piece.from}
                    lockedReason={
                        isPlaying ? t("cues.reason.paused") : undefined
                    }
                    picked={picked.has(piece.cueId)}
                    onPress={(e, mode) => {
                        if (e.button === 0) pick(piece.cueId);
                        startDrag(e, piece, mode);
                    }}
                    onMenu={(x, y) => openMenu(piece.cueId, x, y)}
                />
            );
        };
    /**
     * Whose the cues in a band are, where they are all for the same performers: what each of its
     * bars would say in a row of hand-picked cues, said once for the band. Null where they differ
     */
    const bandOwner = (pieces: readonly RowPiece[], busy: BusyBand) => {
        if (bandOwners.has(busy)) return bandOwners.get(busy) ?? null;
        const whoOf = (cueId: number) =>
            cueById.get(cueId)?.marcherIds.join(",");
        const first = pieces[busy.first]!.cueId;
        const who = whoOf(first);
        let same = who !== undefined;
        for (let i = busy.first + 1; same && i <= busy.last; i++)
            same = whoOf(pieces[i]!.cueId) === who;
        const owner = same ? ownerOf(first) : null;
        bandOwners.set(busy, owner);
        return owner;
    };
    /** A row's busy band: its bars too close to draw, as one strip (UI-33) */
    const band =
        (owner: "quiet" | "all") =>
        (
            row: BusyRow,
            pieces: readonly RowPiece[],
            busy: BusyBand,
            nameInset: number,
            room: NameRoom,
        ) => {
            const whose = owner === "all" ? bandOwner(pieces, busy) : null;
            return (
                <BusyBandView
                    key={`band-${busy.fromCount}-${busy.toCount}`}
                    testId={testId}
                    band={busy}
                    stretches={stretchesOf(row, busy)}
                    top={2}
                    height={ROW - 4}
                    label={bandWords.label(busy, whose)}
                    tip={bandWords.tip(
                        busy,
                        bandWhere(busy),
                        geometry.onZoom !== undefined,
                        whose,
                    )}
                    nameInset={nameInset}
                    solid={drawsOverName(busy.right - busy.left, room)}
                    picked={
                        picked.size > 0
                            ? pickedMarks(row, busy, view, (i) =>
                                  picked.has(pieces[i]!.cueId),
                              )
                            : undefined
                    }
                    onZoom={zoomOf(row, busy)}
                />
            );
        };
    /**
     * The main row's marks: each on its count, and where they are too close a band. A band of
     * marks takes the row where no bar is over it; under a bar it keeps to the marks' own strip
     */
    const underMain = (bars: BusyRow, nameInset: number, room: NameRoom) =>
        marks !== undefined &&
        marks.length > 0 && (
            <>
                <svg
                    aria-hidden
                    className="pointer-events-none absolute left-0"
                    style={{ top: ROW - 1 }}
                    width={geometry.width}
                    height={MARKS}
                >
                    <path
                        data-testid={`${testId}-marks`}
                        data-counts={marks.map((mark) => mark.count).join(",")}
                        d={marksPath}
                        className={lane.markFill}
                    />
                </svg>
                {markRow.bands
                    .filter((busy) => inLaneWindow(view, busy.left, busy.right))
                    .map((busy) => {
                        const thin = reachesInto(
                            bars,
                            busy.left,
                            busy.right + CUES_ROW_MARK,
                        );
                        const parts = markParts(busy);
                        return (
                            <BusyBandView
                                key={`marks-${busy.fromCount}-${busy.toCount}`}
                                testId={`${testId}-marks`}
                                band={busy}
                                stretches={stretchesOf(markRow, busy)}
                                top={thin ? ROW - 1 : 2}
                                height={thin ? MARKS - 1 : ROW - 4}
                                pad={{ before: 0, after: CUES_ROW_MARK }}
                                thin={thin}
                                label={
                                    thin ? null : bandWords.label(busy, parts)
                                }
                                tip={bandWords.tip(
                                    busy,
                                    bandWhere(busy),
                                    geometry.onZoom !== undefined,
                                    parts,
                                )}
                                nameInset={nameInset}
                                solid={
                                    !thin &&
                                    drawsOverName(busy.right - busy.left, room)
                                }
                                picked={
                                    picked.size > 0
                                        ? pickedMarks(
                                              markRow,
                                              busy,
                                              view,
                                              (i) =>
                                                  marks[i]!.cueIds.some((id) =>
                                                      picked.has(id),
                                                  ),
                                          )
                                        : undefined
                                }
                                onZoom={zoomOf(markRow, busy)}
                            />
                        );
                    })}
            </>
        );
    /** What a toss from `from` to `to` is, for its tag: "Release 5 · catch 7 · 2 counts" */
    const tossWords = (from: number, to: number) => {
        const specAt = (count: number) =>
            countToSpecBeat(count, show?.beatIds ?? [], specOf);
        const release = pageCountAt(specAt(from), pageBoxes);
        const caught = pageCountAt(specAt(to), pageBoxes);
        // On one page the counts alone say it; across a page line, each says its page
        const short = release && caught && release.page === caught.page;
        return t("cues.lane.tossPreview", {
            release: short ? String(release.count) : countWhere(from),
            catch: short ? String(caught.count) : countWhere(to),
            count: to - from,
        });
    };
    /**
     * The Toss tool's part of the main row: the strip that takes the drag (over the row's
     * lasting bars and under its tosses and spins, which stay their own), and the toss being
     * drawn, as an arc with its tag
     */
    const tossRow = tossing && (
        <>
            <div
                data-testid={`${testId}-toss-row`}
                data-timeline-interactive=""
                title={t("cues.lane.tossRow")}
                className="absolute inset-x-0 top-0 z-[1] cursor-crosshair touch-none"
                style={{ height: MAIN }}
                onPointerDown={startToss}
            />
            {/* On a tablet the strip is thinner than a finger: a hit area a finger's height
            over it, the row drawn no taller. It is a target of its own beside the strip and
            not the strip's, so the strip still keeps the presses on it, and no bigger than a
            point, so a press is never "right on" it: around the row it takes a press only
            from bare lane, never from a bar, a name or a button there, and where another
            target's hit area reaches the same spot (the playhead's, a picked cue's edges)
            the nearer of the two as drawn has it (`pickTouchTarget`) */}
            <div
                data-testid={`${testId}-toss-reach`}
                data-timeline-interactive=""
                className="pointer-events-none absolute top-0 left-0 size-0 touch-none"
                onPointerDown={startToss}
            >
                <span
                    data-touch-drawn=""
                    className="pointer-events-none absolute top-0 left-0"
                    style={{ width: geometry.width, height: MAIN }}
                />
                <TouchHitArea
                    className="touch:block pointer-events-auto absolute left-0 hidden"
                    style={{
                        width: geometry.width,
                        height: TOUCH_HIT_SIZE,
                        top: (MAIN - TOUCH_HIT_SIZE) / 2,
                    }}
                />
            </div>
            {tossDrag?.can && (
                <span
                    aria-hidden
                    data-testid={`${testId}-toss-preview`}
                    data-from={tossDrag.from}
                    data-to={tossDrag.to}
                    className="text-accent pointer-events-none absolute top-2 z-[6]"
                    style={{ left: xOf(tossDrag.from) }}
                >
                    <TossArc
                        width={Math.max(
                            xOf(tossDrag.to) - xOf(tossDrag.from) - 1,
                            4,
                        )}
                        dashed
                    />
                </span>
            )}
            {tossDrag && (
                <span
                    role="status"
                    data-testid={`${testId}-toss-label`}
                    className={TAG_CLASS}
                    style={{ left: xOf(tossDrag.from), top: 0 }}
                >
                    {tossDrag.can
                        ? tossWords(tossDrag.from, tossDrag.to)
                        : t("cues.reason.tossNobody")}
                </span>
            )}
        </>
    );
    const rowProps = {
        xOf,
        spacing,
        view,
        dragCueId: drag?.cueId ?? repeatDrag?.cueId ?? null,
    };
    return (
        <div
            ref={rootRef}
            data-testid={testId}
            data-open={open || undefined}
            className="border-stroke absolute left-0 border-t"
            style={{ top: geometry.top, width: geometry.width, height }}
            // A press on empty lane space goes on to the timeline, which moves the playhead or
            // scrubs as on the audio lane; the lane's name and buttons keep theirs (cues stop
            // their own)
            onPointerDown={(e) => {
                if (
                    e.target instanceof Element &&
                    e.currentTarget.contains(e.target) &&
                    !e.target.closest("button, [data-timeline-interactive]")
                )
                    pick(null);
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
            <LaneRow
                {...rowProps}
                testId={`${testId}-main`}
                height={MAIN}
                pieces={main}
                bar={bar("quiet")}
                band={band("quiet")}
                under={(row, nameInset, room) => (
                    <>
                        {tossRow}
                        {tossing && empty && !tossDrag && (
                            // In place of the empty lane's hint: what the row takes now. Not
                            // in the press's way
                            <span
                                data-testid={`${testId}-toss-hint`}
                                className="text-micro text-text-subtitle pointer-events-none absolute z-[1] flex items-center whitespace-nowrap"
                                style={{
                                    left: nameInset + 8,
                                    top: 0,
                                    height: ROW,
                                }}
                            >
                                {t("cues.lane.tossRow")}
                            </span>
                        )}
                        {underMain(row, nameInset, room)}
                    </>
                )}
                after={
                    // Not while the Toss tool has the row: the hint would be in the drag's way
                    empty &&
                    !tossing && (
                        <span
                            data-testid={`${testId}-empty`}
                            className="text-micro text-text-subtitle whitespace-nowrap"
                        >
                            {t(lane.emptyKey)}
                        </span>
                    )
                }
            >
                {(ref, maxWidth) => (
                    <div
                        ref={ref}
                        data-testid={`${testId}-header`}
                        className={NAME_CLASS}
                        style={{ maxWidth }}
                        // Right-click (or a long press) on the lane's name: hide it, or the lanes
                        onContextMenu={nameMenu.onContextMenu}
                    >
                        {nameMenu.menu}
                        <LaneNameButton
                            kind={kind}
                            testId={testId}
                            laneName={laneName}
                            who={who}
                            open={open}
                            more={Math.min(
                                allParts?.length ?? 0,
                                MAX_PART_ROWS,
                            )}
                        />
                        <button
                            type="button"
                            data-testid={`${testId}-hide`}
                            aria-label={t("cues.lane.hide")}
                            title={t("cues.lane.hide")}
                            className="text-text-subtitle hover:text-text touch:before:absolute touch:before:-inset-14 touch:before:content-[''] relative flex size-16 shrink-0 items-center justify-center rounded-full"
                            onClick={() => runAction(lane.toggle)}
                        >
                            <EyeSlashIcon size={12} />
                        </button>
                    </div>
                )}
            </LaneRow>
            {open &&
                parts.map((part) => {
                    // A row of one thing held is named by it ("Flag 12", UI-38), whoever its
                    // cues are for; any other hand-picked row by its performers, where it is
                    // one set of performers' own
                    const held =
                        part.held === undefined
                            ? null
                            : libraryGroupName(
                                  part.held as LibraryGroupKey,
                                  say,
                              );
                    const owner = held === null ? rowOwner(part) : null;
                    // A row that says whose its cues are leaves that off its bars: a row named
                    // by what is held does while every cue on it is for the same performers
                    const says =
                        part.group ||
                        owner !== null ||
                        (held !== null && oneWho(part) !== null)
                            ? "quiet"
                            : "all";
                    return (
                        <LaneRow
                            {...rowProps}
                            key={part.key}
                            testId={`${testId}-part`}
                            part={part}
                            height={ROW}
                            pieces={part.pieces}
                            bar={bar(says)}
                            band={band(says)}
                            indent={PART_INDENT}
                        >
                            {(ref, maxWidth) => (
                                <PartName
                                    nameRef={ref}
                                    maxWidth={maxWidth}
                                    testId={testId}
                                    part={part}
                                    owner={owner}
                                    held={held}
                                    of={
                                        rows?.selected
                                            ? rows.subject.length
                                            : null
                                    }
                                />
                            )}
                        </LaneRow>
                    );
                })}
            {open && more && (
                <MoreRow
                    testId={testId}
                    more={more}
                    xOf={xOf}
                    spacing={spacing}
                    view={view}
                    whereOf={countWhere}
                    indent={PART_INDENT}
                    nameClassName={clsx(NAME_CLASS, "text-text-subtitle")}
                    onZoom={
                        geometry.onZoom
                            ? (row, busy, x, clientX) =>
                                  zoomOf(row, busy)?.(x, clientX)
                            : undefined
                    }
                />
            )}
            {menu && show && (
                <CueMenuAt
                    kind={kind}
                    x={menu.x}
                    y={menu.y}
                    cue={cueById.get(menu.cueId)}
                    heading={cueHeading(menu.cueId)}
                    onClose={() => setMenu(null)}
                />
            )}
        </div>
    );
}

/**
 * A row's name: a pill pinned at the lane's left, over the start of whatever wide bar is there.
 * Short bars it would hide it gives way to (`laneNameRoom.ts`)
 */
const NAME_CLASS =
    "bg-bg-1/80 text-micro text-text flex h-full min-w-0 items-center gap-4 rounded-full px-6 whitespace-nowrap backdrop-blur-sm";
/** How far a part row's name is set in from the lane's, in px */
const PART_INDENT = 12;

/**
 * One row: its bars, and its name pinned at the lane's left. Only the bars in view are drawn
 * (`view`), and where they are too close to draw they are one busy band (`busyRow`, UI-33). The
 * bars get the name's width, to pin their own names just past it. The name gets the room the
 * row's short bars leave it (`nameRoom`): it is cut short before one, or starts after it, so none
 * sits out of sight under it at the start of the show. `under` is drawn below the bars (the main
 * row's marks), and `after` beside the name (the empty lane's hint).
 */
function LaneRow({
    testId,
    part,
    height,
    pieces: given,
    xOf,
    spacing,
    view,
    dragCueId,
    bar,
    band,
    indent = 0,
    under,
    after,
    children,
}: {
    testId: string;
    /** A part row: who it is, for tests and tools */
    part?: PartRow;
    height: number;
    /** The row's bars */
    pieces: readonly RowPiece[];
    /** Where a count is along the lane, in px */
    xOf: (count: number) => number;
    spacing: BusySpacing;
    /** What is in view of the lane; null draws all of it */
    view: LaneWindow | null;
    /** The cue being dragged: its bar is drawn whatever band it would be in */
    dragCueId: number | null;
    bar: (piece: RowPiece, nameInset: number, room: NameRoom) => ReactNode;
    band: (
        row: BusyRow,
        pieces: readonly RowPiece[],
        busy: BusyBand,
        nameInset: number,
        room: NameRoom,
    ) => ReactNode;
    /** How far the name is set in from the lane's own, in px */
    indent?: number;
    under?: (row: BusyRow, nameInset: number, room: NameRoom) => ReactNode;
    after?: ReactNode;
    /** The row's name, which takes the ref that measures it and the widest it may be */
    children: (
        ref: React.RefObject<HTMLDivElement | null>,
        maxWidth: number,
    ) => ReactNode;
}) {
    const rowName = useRowNameWidth<HTMLDivElement>();
    const pieces = useMemo(() => inOrder(given), [given]);
    const row = useMemo(
        () =>
            busyRow(
                pieces.map((piece) => ({
                    left: xOf(piece.from),
                    right: xOf(piece.to),
                    count: piece.from,
                    cues: 1,
                })),
                spacing,
                { bars: true },
            ),
        [pieces, xOf, spacing],
    );
    // In the row's own px: with the timeline at its start the name is pinned at the row's left
    // edge, where count 0 is (`LANE_LABEL_INSET` is the home column's width). Only what is drawn
    // near the row's start can be in its way: the bars there, and a band as the wide bar it is
    const room = useMemo(() => {
        const extents: BarExtent[] = [];
        for (let i = 0; i < row.items.length; i++) {
            const item = row.items[i]!;
            if (item.left >= NAME_REACH) break;
            if (row.bandOf[i] === -1) extents.push(item);
        }
        for (const busy of row.bands)
            if (busy.left < NAME_REACH) extents.push(busy);
        const found = nameRoom(extents, indent);
        // Short bars all along its start: the name stays on top, or the row would have none
        return nameHasNoRoom(extents, indent) ? nameOnTop(found) : found;
    }, [row, indent]);
    const shift = indent + room.shift;
    const nameInset = shift + rowName.width;
    const [from, to] = view
        ? itemsInView(row, view.left, view.right)
        : [0, pieces.length];
    const bars: ReactNode[] = [];
    for (let i = from; i < to; i++) {
        const piece = pieces[i]!;
        if (row.bandOf[i] !== -1 && piece.cueId !== dragCueId) continue;
        if (view && row.items[i]!.right < view.left) continue;
        bars.push(bar(piece, nameInset, room));
    }
    return (
        <div
            data-testid={testId}
            data-part={part ? (part.group?.kind ?? "picked") : undefined}
            data-marchers={part?.marcherIds.join(",")}
            className="relative"
            style={{ height }}
        >
            {row.bands
                .filter((busy) => inLaneWindow(view, busy.left, busy.right))
                .map((busy) => band(row, pieces, busy, nameInset, room))}
            {bars}
            {under?.(row, nameInset, room)}
            <div
                data-testid={`${testId}-pinned`}
                className={clsx(
                    "z-[5] flex w-fit items-center gap-8",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={{ height: ROW, marginLeft: shift }}
            >
                {children(rowName.ref, room.maxWidth)}
                {after}
            </div>
        </div>
    );
}

/**
 * A part row's name: the section or saved group and how many of the selection are in it
 * ("Soloists · 1 of 24"; with nobody selected, its size), which selects its performers; or
 * "Hand-picked", whose bars carry their own names. A hand-picked row whose several cues are all
 * for the same performers is theirs: it is named for them (`owner`) and selects them. In the
 * Position and Posture lanes a hand-picked row whose cues are all for people holding the same
 * thing is named by it and how many they are, as that group's chip is ("Flag 12", `held`).
 */
function PartName({
    nameRef,
    maxWidth,
    testId,
    part,
    owner = null,
    held = null,
    of,
}: {
    nameRef: React.RefObject<HTMLDivElement | null>;
    /** The widest it may be, in px (`nameRoom`) */
    maxWidth: number;
    testId: string;
    part: PartRow;
    /** Whose a hand-picked row is, where every one of its several cues is theirs (UI-33) */
    owner?: string | null;
    /** What everyone a hand-picked row's cues are for holds, by its group's name (UI-38) */
    held?: string | null;
    /** How many are selected; null with nobody selected */
    of: number | null;
}) {
    const { t } = useTranslate();
    if (!part.group && held !== null)
        return (
            <div ref={nameRef} className={NAME_CLASS} style={{ maxWidth }}>
                <button
                    type="button"
                    data-testid={`${testId}-part-name`}
                    data-held={part.held}
                    title={t("cues.lane.selectRow")}
                    className={NAME_BUTTON_CLASS}
                    onClick={() => activeFieldEditor()?.select(part.marcherIds)}
                >
                    <span className="max-w-112 min-w-0 truncate">{held}</span>
                    <span className="text-text-subtitle">
                        {part.marcherIds.length}
                    </span>
                </button>
            </div>
        );
    if (!part.group && owner !== null)
        return (
            <div ref={nameRef} className={NAME_CLASS} style={{ maxWidth }}>
                <button
                    type="button"
                    data-testid={`${testId}-part-name`}
                    title={t("cues.lane.selectRow")}
                    className={NAME_BUTTON_CLASS}
                    onClick={() => activeFieldEditor()?.select(part.marcherIds)}
                >
                    <span className="max-w-112 min-w-0 truncate">{owner}</span>
                </button>
            </div>
        );
    if (!part.group)
        return (
            <div
                ref={nameRef}
                data-testid={`${testId}-part-name`}
                className={clsx(NAME_CLASS, "text-text-subtitle")}
                style={{ maxWidth }}
            >
                {t("cues.lane.handPicked")}
            </div>
        );
    return (
        <div ref={nameRef} className={NAME_CLASS} style={{ maxWidth }}>
            <button
                type="button"
                data-testid={`${testId}-part-name`}
                title={t("cues.lane.selectRow")}
                className={NAME_BUTTON_CLASS}
                onClick={() => activeFieldEditor()?.select(part.marcherIds)}
            >
                <span className="max-w-112 min-w-0 truncate">
                    {part.group.name}
                </span>
                <span className="text-text-subtitle">
                    {of === null
                        ? part.marcherIds.length
                        : t("cues.lane.partOf", {
                              part: part.inSubject,
                              count: of,
                          })}
                </span>
            </button>
        </div>
    );
}

/** How big a toss arc's release dot and catch ring are across, in px */
const ARC_END = 5;

/**
 * A toss, drawn as what it is (UI-38): a filled dot on the release count, a curve up to the top
 * of the row, and an open ring on the catch count, in the color of whatever holds it
 * (`currentColor`). `dashed` is one being drawn with the Toss tool; `thin` a quiet cue's.
 */
function TossArc({
    width,
    dashed = false,
    thin = false,
}: {
    width: number;
    dashed?: boolean;
    thin?: boolean;
}) {
    const height = ROW - 4;
    const radius = ARC_END / 2;
    const y = height - radius - 1;
    const from = radius + 1;
    const to = Math.max(from, width - radius - 1);
    // A quadratic curve peaks halfway between its ends and its control point: 1.5 px from the top
    const control = 2 * 1.5 - y;
    return (
        <svg
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width={width}
            height={height}
        >
            <path
                d={`M${from} ${y}Q${(from + to) / 2} ${control} ${to} ${y}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={thin ? 1 : 1.5}
                strokeLinecap="round"
                strokeDasharray={dashed ? "3 2" : undefined}
            />
            <circle cx={from} cy={y} r={radius} fill="currentColor" />
            {/* Too short for both ends: the dot alone says where it starts */}
            {to - from >= ARC_END && (
                <circle
                    cx={to}
                    cy={y}
                    r={radius - 0.5}
                    className="fill-bg-1"
                    stroke="currentColor"
                    strokeWidth={1}
                />
            )}
        </svg>
    );
}

/** How wide the Repeat handle is, and how far past the bar's end it sits, in px */
const REPEAT_GRIP = 12;
const REPEAT_GAP = 3;

/** A picked toss or spin's Repeat handle (UI-37), and the copies its drag would write */
interface PieceRepeat {
    readonly onPress: (e: ReactPointerEvent<HTMLElement>) => void;
    /** Each copy the drop would write, as px along the lane; none while it isn't dragged */
    readonly ghosts: readonly { left: number; width: number }[];
    /** The drag's tag ("×4 · to Page 1 count 9"); null while it isn't dragged */
    readonly label: string | null;
}

/** One bar: a cue's bar or pill. */
function Piece({
    testId,
    toss,
    above = false,
    repeat,
    endEdge,
    leadEdge = false,
    leadLeft,
    flag,
    piece,
    left,
    width,
    dragging,
    name,
    owner,
    picture,
    nameInset,
    overName,
    startsHere,
    lockedReason,
    picked,
    onPress,
    onMenu,
}: {
    testId: string;
    /**
     * A toss's short name ("1×"): it is drawn as an arc from release to catch, not a filled
     * pill (UI-38). Everything else a bar does it still does, over its whole box
     */
    toss?: string;
    /** Drawn over the Toss tool's strip, so a press on it is still its own */
    above?: boolean;
    /** The picked toss or spin's Repeat handle (UI-37); left out, it has none */
    repeat?: PieceRepeat;
    /** Whether its end can be dragged (not a Visible cue's: they last until the next one) */
    endEdge: boolean;
    /**
     * Whether the start of its change can be dragged: a lasting Position or Posture cue's, whose
     * lead-in is drawn from `leadLeft` to the bar (UI-36)
     */
    leadEdge?: boolean;
    /** Where the lead-in starts, in px along the lane; the bar's own left when it has none */
    leadLeft?: number;
    /** Why the compile flagged its cue, in words: the bar is dimmed and its tooltip says so */
    flag?: string;
    piece: RowPiece;
    left: number;
    width: number;
    dragging: boolean;
    /** What it sets */
    name: string;
    /** Whose cue it is, where the row doesn't say */
    owner?: string;
    /** The show's flag it hands out, whose picture goes before its name */
    picture: ShowFlag | undefined;
    /** How wide the row's pinned name is: the bar's own name pins just past it */
    nameInset: number;
    /** A bar the row's name could cover whole: it draws above the name (`drawsOverName`) */
    overName: boolean;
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
    const momentary = piece.kind === "momentary";
    const longPress = useLongPressMenu(onMenu);
    const drawnWidth = Math.max(width - 1, 4);
    // As a move's clip: up to 6 px handles inside each edge, none on a very short bar
    const handleWidth = clipHandleWidth(drawnWidth);
    const edges = !lockedReason && handleWidth > 0;
    // What it sets and for whom, for a bar too short to say so and for screen readers
    const said = owner
        ? t("cues.lane.menuHeading", { value: name, name: owner })
        : name;
    const words = flag
        ? t("cues.lane.flagged", { name: said, why: flag })
        : said;
    // The lead-in: the counts its change takes, in front of the bar
    const leadWidth =
        leadEdge && startsHere && leadLeft !== undefined
            ? Math.max(0, left - leadLeft)
            : 0;
    const leadLabel = t("cues.lane.dragLead");
    // Where the last copy of a repeat being dragged ends, in px; undefined with none
    const lastGhost = repeat?.ghosts.at(-1);
    const repeatEnd = lastGhost
        ? lastGhost.left + Math.max(lastGhost.width - 1, 4)
        : undefined;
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
        <>
            {leadWidth > 0 && (
                // The change under way: pale and dashed in the bar's color, as a Facing turn is
                <span
                    aria-hidden
                    data-testid={`${testId}-cue-lead`}
                    data-cue-id={piece.cueId}
                    data-counts={piece.lead ?? 0}
                    className={clsx(
                        "rounded-l-4 pointer-events-none absolute top-2 border border-r-0 border-dashed",
                        LEAD_BORDER[piece.holds],
                        FILL[piece.holds],
                        "opacity-45",
                        dragging && "z-[6]",
                    )}
                    style={{
                        left: left - leadWidth,
                        width: leadWidth,
                        height: ROW - 4,
                    }}
                />
            )}
            {leadEdge && startsHere && !lockedReason && (
                // Where the change starts: the one handle for how many counts it takes. With
                // none (a snap) it sits just in front of the bar, to be pulled out
                <span
                    data-testid={`${testId}-cue-lead-start`}
                    data-timeline-interactive=""
                    title={leadLabel}
                    aria-label={leadLabel}
                    className={clsx(
                        "group/lead absolute top-2 cursor-ew-resize touch-none",
                        dragging || overName ? "z-[7]" : "z-[2]",
                    )}
                    style={{
                        left: left - leadWidth - LEAD_GRIP,
                        width: LEAD_GRIP,
                        height: ROW - 4,
                    }}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        onPress(e, "lead");
                    }}
                >
                    <span
                        data-touch-drawn=""
                        className={clsx(
                            "bg-text/60 pointer-events-none absolute inset-y-[2px] right-0 w-[2px] rounded-full",
                            // Always there on the picked cue, where a finger looks for it
                            !picked && "hidden group-hover/lead:block",
                        )}
                    />
                    {picked && (
                        <TouchHitArea
                            selected
                            className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                            style={{
                                width: TOUCH_HIT_SIZE,
                                right: 0,
                            }}
                        />
                    )}
                </span>
            )}
            {overName && (
                // Its fill is see-through: over the row's name it needs something solid under it
                <span
                    aria-hidden
                    className={clsx(
                        "bg-bg-1 pointer-events-none absolute top-2 z-[6]",
                        momentary ? "rounded-full" : "rounded-4",
                    )}
                    style={{ left, width: drawnWidth, height: ROW - 4 }}
                />
            )}
            <div
                data-testid={`${testId}-cue`}
                data-cue-id={piece.cueId}
                data-holds={piece.holds}
                data-value={piece.value ?? undefined}
                data-quiet={piece.quiet || undefined}
                data-picked={picked || undefined}
                data-lead={piece.lead ?? undefined}
                data-flagged={flag ? "" : undefined}
                data-timeline-interactive=""
                title={lockedReason ?? words}
                aria-label={words}
                data-toss={toss}
                className={clsx(
                    "text-micro absolute top-2 flex touch-none items-center px-4 leading-none whitespace-nowrap",
                    momentary ? "rounded-full" : "rounded-4",
                    toss !== undefined
                        ? // An arc in its own color, on nothing: the box is still all of it
                          clsx(ARC_COLOR[piece.holds], "hover:bg-text/8")
                        : piece.quiet
                          ? clsx(QUIET_FILL[piece.holds], "text-text-subtitle")
                          : clsx(FILL[piece.holds], "text-text font-medium"),
                    above && momentary && "z-[2]",
                    !lockedReason && "cursor-grab",
                    // Flagged by the compile: part of it doesn't show as written
                    flag && "opacity-60",
                    picked && "ring-accent ring-2",
                    // A bar the row's name could cover whole shows over it (the name is z-5)
                    overName && "z-[6]",
                    dragging && "z-[6] cursor-grabbing opacity-90 shadow-lg",
                )}
                style={{
                    left,
                    width: drawnWidth,
                    height: ROW - 4,
                }}
                {...longPress.handlers}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    onPress(e, "move");
                    longPress.start(e);
                }}
            >
                {/* Clear of the row's name: pushed past it where the bar starts under it, and
                pinned past it once the bar's start scrolls away; it never leaves the bar. A name
                shows whole or not at all (UI-33): what the bar sets where that fits, and whose it
                is where that fits too; the bar's tooltip says both always. A bar that draws over
                the row's name (`overName`) is never under it, so its own name stays put */}
                {toss !== undefined && (
                    <TossArc width={drawnWidth} thin={piece.quiet} />
                )}
                {toss !== undefined && drawnWidth >= NAMED_BAR_MIN && (
                    // Its short name under the top of the arc, where the curve leaves room;
                    // whose it is beside that where it fits whole. The tooltip says both
                    <span
                        data-testid={`${testId}-cue-name`}
                        className="pointer-events-none absolute bottom-0 flex h-[11px] flex-wrap content-start justify-center overflow-clip leading-[11px]"
                        style={{
                            left: drawnWidth / 4,
                            right: drawnWidth / 4,
                        }}
                    >
                        <span
                            data-testid={`${testId}-cue-value`}
                            className={clsx(
                                WHOLE_ONLY_ITEM_CLASS,
                                piece.quiet
                                    ? "text-text-subtitle"
                                    : "text-text font-medium",
                            )}
                        >
                            {toss}
                        </span>
                        {owner && (
                            <span
                                data-testid={`${testId}-cue-owner`}
                                className={clsx(
                                    WHOLE_ONLY_ITEM_CLASS,
                                    "text-text-subtitle ml-4 font-normal",
                                )}
                            >
                                {owner}
                            </span>
                        )}
                    </span>
                )}
                {toss === undefined && drawnWidth >= NAMED_BAR_MIN && (
                    <span
                        data-testid={`${testId}-cue-name`}
                        className={clsx(
                            WHOLE_ONLY_CLASS,
                            !overName && "sticky",
                        )}
                        style={
                            overName
                                ? undefined
                                : {
                                      left: `calc(${LANE_LABEL_INSET} + ${nameInset + ROW_NAME_GAP}px)`,
                                      marginLeft: Math.max(
                                          0,
                                          nameInset +
                                              ROW_NAME_GAP -
                                              left -
                                              BAR_PADDING,
                                      ),
                                  }
                        }
                    >
                        <WholeOnlyStrut />
                        {picture && (
                            <FlagPicture
                                hash={picture.thumbnail}
                                className="mr-4 size-14 shrink-0"
                            />
                        )}
                        <span
                            data-testid={`${testId}-cue-value`}
                            className={WHOLE_ONLY_ITEM_CLASS}
                        >
                            {name}
                        </span>
                        {owner && (
                            <span
                                data-testid={`${testId}-cue-owner`}
                                className={clsx(
                                    WHOLE_ONLY_ITEM_CLASS,
                                    "text-text-subtitle ml-4 font-normal",
                                )}
                            >
                                {owner}
                            </span>
                        )}
                    </span>
                )}
                {edges && startsHere && edge("start")}
                {edges && endEdge && edge("end")}
            </div>
            {repeat?.ghosts.map((ghost) => (
                // One more of it, as the drop would write it
                <span
                    key={ghost.left}
                    aria-hidden
                    data-testid={`${testId}-repeat-ghost`}
                    className={clsx(
                        "border-accent pointer-events-none absolute top-2 z-[6] border border-dashed",
                        momentary ? "rounded-full" : "rounded-4",
                    )}
                    style={{
                        left: ghost.left,
                        width: Math.max(ghost.width - 1, 4),
                        height: ROW - 4,
                    }}
                />
            ))}
            {repeat && !lockedReason && (
                // Round and outside the bar, where the end edge's handle is a line inside it:
                // dragged right, it writes the cue again, back to back
                <span
                    role="button"
                    data-testid={`${testId}-cue-repeat`}
                    data-cue-id={piece.cueId}
                    data-timeline-interactive=""
                    title={t("cues.lane.repeatHandle")}
                    aria-label={t("cues.lane.repeatHandle")}
                    className="border-accent bg-bg-1 text-accent hover:bg-accent/20 absolute z-[7] flex cursor-copy touch-none items-center justify-center rounded-full border"
                    style={{
                        // It rides the end of the last copy while it is dragged
                        left: (repeatEnd ?? left + drawnWidth) + REPEAT_GAP,
                        top: 2 + (ROW - 4 - REPEAT_GRIP) / 2,
                        width: REPEAT_GRIP,
                        height: REPEAT_GRIP,
                    }}
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        repeat.onPress(e);
                    }}
                >
                    <RepeatIcon data-touch-drawn="" size={8} weight="bold" />
                    <TouchHitArea selected />
                </span>
            )}
            {repeat?.label != null && (
                <span
                    role="status"
                    data-testid={`${testId}-repeat-label`}
                    className={TAG_CLASS}
                    style={{ left: left + drawnWidth + REPEAT_GAP, top: 0 }}
                >
                    {repeat.label}
                </span>
            )}
        </>
    );
}
