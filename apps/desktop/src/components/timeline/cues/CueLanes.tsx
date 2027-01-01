/**
 * Animate's cue lanes (ADR 0015 D-7; docs/timeline/ui.md UI-30, UI-36, UI-39), under the drill
 * rows: Position, Posture, Facing, Equipment and Visible, each shown while the show has cues of
 * its kind or the user added it from the Lanes button.
 *
 * The four value lanes (all but Facing, which is `FacingLane.tsx`) are drawn here, from
 * **consolidated rows** (`cues/consolidate`): fixed rows about people, each drawing the shortest
 * true description of what its people do.
 *
 * - A lane whose tab isn't open is one row: the selected performers if any are, else everyone.
 * - The lane whose tab is open shows a row per family, which opens into its sections, and a
 *   Groups row that opens into the show's saved groups (`cues/rows/rowTree.ts`). Never a row per
 *   person, never "+N more". While performers are selected a "Selected" row is pinned on top,
 *   unless they are exactly one of the rows shown, which is marked instead.
 * - Above the rows, a map of the whole show (`RowsMap`); in their place, on the lane header's
 *   Rows | List switch, the exact-moves list (`MovesList`).
 * - The rows' names have a column of their own left of the first count (`TimelineBand.gutter`),
 *   so a name never covers a block. More rows than fit scroll inside the lane: the wheel, a drag
 *   on the names, or the bar at the right.
 *
 * A click on a block backed by cues picks them as a click on a cue's bar always has (the cue
 * commands, the toolbar's settings line and the cue's menu act on the pick), and a block backed
 * by one cue drags. A block that stands for more (a ripple, a repeat, parts) opens the list.
 *
 * Cues are added on the rows (UI-40, UI-41): a drag across a row of the open lane marks its
 * counts, a click marks one, and the add menu (`CueAddMenu`) opens there for the row's people.
 * What they hold covers most of a row, so its body is the row's own space (`pressMarks`): a
 * click on it opens the menu too, with what they hold there as its first line, and its name
 * and its start pick it. After a picked toss or spin a + writes it again: a click opens the
 * menu for the next stretch, a drag to the right writes one for each length it covers.
 *
 * A lane moves the playhead on its own page (`seekOnPage`): marking counts, a line of the list
 * and the add menu leave the edit window on the page of the count they go to (UI-41).
 *
 * Nothing here is worked out for the playhead: a lane consolidates when the cues, the roster,
 * the selection or its open rows change, and only the rows holding someone whose cues changed.
 */
import { createPortal } from "react-dom";
import {
    Fragment,
    memo,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import {
    CaretDownIcon,
    CaretRightIcon,
    EyeSlashIcon,
    PlusIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { toast } from "sonner";
import { cueLibraryValue, visibleAt, type CueFlagKind } from "@openmarch/core";
import {
    LANE_LABEL_INSET,
    type TimelineBand,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    createConsolidator,
    mapLevels,
    rosterOf,
    type KindHistory,
    type MapLevel,
    type Roster,
    type RowConsolidation,
    type RowInput,
    type What,
} from "@/cues/consolidate";
import { useCueAddStore, outlinedCounts } from "@/cues/cueAddStore";
import { useCountNumbers } from "@/cues/useCountsWhere";
import {
    draggedCopies,
    markedCounts,
    plusRows,
    pressMarks,
} from "@/cues/cueMark";
import { repeatTail } from "@/cues/cueRepeat";
import {
    useCueSelectionStore,
    usePickedCueIds,
} from "@/cues/cueSelectionStore";
import { latestCueCommands } from "@/cues/latestCueCommands";
import { countToSpecBeat } from "@/cues/kindRows";
import { isLibraryKind, isMomentaryValue } from "@/cues/libraryCues";
import { pageSpans } from "@/cues/rows/map";
import {
    BAND_KEY,
    buildRowTree,
    closedLaneRow,
    rowsRoomWith,
    SELECTED_KEY,
    selectionOnRows,
    shownRows,
    type RowSelection,
    type RowTree,
    type ShownRow,
} from "@/cues/rows/rowTree";
import { takersOf, useKindHistory } from "@/cues/rows/useKindHistory";
import { useShowCues, type EditorCues } from "@/cues/useShowCues";
import { useWhoTags } from "@/cues/useWhoNamer";
import type { WhoTag } from "@/cues/whoName";
import { useSelectBy } from "@/selection/useSelectBy";
import { isShiftHeld } from "@/stores/TouchModifierStore";
import { getSectionObjectByName } from "@/global/classes/Sections";
import { allMarcherRowsQueryOptions } from "@/hooks/queries";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import {
    useCueRowsStore,
    type ListTarget,
    type RowsLaneKind,
    type RowsView,
} from "@/stores/CueRowsStore";
import { useIsTouchMode } from "@/stores/InputModeStore";
import {
    TOUCH_HIT_SIZE,
    clipEdgeHitInside,
} from "@/components/timeline/touchTargets";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useCueTabOpen } from "@/stores/ToolbarTabStore";
import { useLaneReveal } from "@/timeline/laneReveal";
import { useCueLaneDrawn, useCueLanesLeftOut } from "@/timeline/cueLaneDrawn";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { cueCountsWhere } from "@/cues/countsWhere";
import { ownIconOfValue } from "@/cues/equipmentIconOf";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { openToolbarTab } from "@/components/toolbar/openToolbarTab";
import { CueMenuAt } from "./CueMenu";
import { DRAG_SLOP_PX, useLaneWindow } from "./cueLaneParts";
import { useFacingLaneParts } from "./FacingLane";
import { LanesButton, useLaneNameMenu } from "./LanesMenu";
import { useKindWords } from "./rows/kindWords";
import { LIST_HEADER, MovesList, type ListRow } from "./rows/MovesList";
import {
    ROW,
    RowBlocks,
    type BlockRef,
    type LaneActs,
    type LaneDraw,
} from "./rows/RowBlocks";
import { mapHeight, RowsMap, type MapRow } from "./rows/RowsMap";
import { useCueDrag, type DragTimeline } from "./rows/useCueDrag";

/** Which value lane: Position, Posture, Equipment or Visible, all drawn the same way */
export type ValueLaneKind = RowsLaneKind;

/**
 * How wide the column of row names is, in px: room the timeline keeps left of the first count
 * while a value lane shows (`TimelineBand.gutter`), so a name never covers a block.
 */
export const NAMES_WIDTH = 104;
/** An open lane's header line: its name, the Rows | List switch and its hide button */
const HEADER = 22;
/** The room under a lane's rows */
const PAD = 3;
/** How far a section's name is set in under its family's */
const INDENT = 10;
/** A drag this far up or down the names scrolls the rows, and isn't a click */
const SCROLL_SLOP = 6;
/** How far past the end of the picked run its + is drawn, in px */
const PLUS_GAP = 3;
/** The +'s width as drawn, and the air kept between it and a name beside it, in px */
const PLUS = 18;
const PLUS_AIR = 3;
/** How far the + reaches for a finger beyond what is drawn of it (18px drawn, 44 to press) */
const PLUS_TOUCH_REACH = 13;

/** Why the compile flagged a cue, in words, for its block's tooltip; the rest say `other` */
const FLAG_KEYS = {
    momentary_overlap: "cues.lane.flagOverlap",
    transition_cut: "cues.lane.flagCut",
    clash: "cues.lane.flagClash",
} as const satisfies Partial<Record<CueFlagKind, string>>;

/** Each lane's words and controls */
const KIND = {
    position: {
        testId: "position-lane",
        emptyKey: "cues.lane.positionEmpty",
        toggle: "togglePositionLane",
    },
    posture: {
        testId: "posture-lane",
        emptyKey: "cues.lane.postureEmpty",
        toggle: "togglePostureLane",
    },
    equipment: {
        testId: "equipment-lane",
        emptyKey: "cues.lane.empty",
        toggle: "toggleEquipmentLane",
    },
    visible: {
        testId: "visible-lane",
        emptyKey: "cues.lane.visibleEmpty",
        toggle: "toggleVisibleLane",
    },
} as const satisfies Record<
    ValueLaneKind,
    { testId: string; emptyKey: string; toggle: ActionId }
>;

const NO_IDS: readonly number[] = [];
/** The Equipment lane's short blocks: an item's own icon, as the field draws it */
const equipmentMark = (what: What) => ownIconOfValue(what.value);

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

function useWindowHeight(): number {
    const [height, setHeight] = useState(() =>
        typeof window === "undefined" ? 900 : window.innerHeight,
    );
    useEffect(() => {
        const read = () => setHeight(window.innerHeight);
        window.addEventListener("resize", read);
        return () => window.removeEventListener("resize", read);
    }, []);
    return height;
}

/** A value kept the same object while `same` says a newer one is equal to it */
function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
    const kept = useRef(value);
    if (kept.current !== value && !same(kept.current, value))
        kept.current = value;
    return kept.current;
}

const sameNumbers = (a: ArrayLike<number>, b: ArrayLike<number>) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

const sameWords = (
    a: ReadonlyMap<number, string>,
    b: ReadonlyMap<number, string>,
) => a.size === b.size && [...a].every(([id, why]) => b.get(id) === why);

const sameSet = (a: ReadonlySet<number>, b: ReadonlySet<number>) =>
    a.size === b.size && [...a].every((id) => b.has(id));

/** The exact-moves list's height for `room` rows, in px */
const listHeight = (room: number) => LIST_HEADER + (room + 2) * ROW;

/**
 * A value lane's height: one row while its tab is closed; open, its header, the map and as many
 * rows as fit (`room`), the rest scrolling inside it. An open lane shows its rows before the
 * show has a cue of its kind too: the first cue is added on a row like every other (UI-40).
 */
export function valueLaneHeight({
    open,
    view,
    rows,
    pinned,
    room,
    map = true,
    drawn = rows,
}: {
    open: boolean;
    view: RowsView;
    /** How many rows the lane shows */
    rows: number;
    /**
     * How many of them the map has a line for: the "Groups" row draws nothing of its own. Left
     * out, all of them. The lane is exactly as tall as what is in it, so the rows stay where
     * they are on screen when the map appears above them (UI-43)
     */
    drawn?: number;
    /** Whether the Selected row is pinned above them */
    pinned: boolean;
    room: number;
    /** Whether the whole-show map is drawn: not while the whole show is in view (UI-41) */
    map?: boolean;
}): number {
    if (!open) return ROW + 1;
    if (view === "list") return 1 + HEADER + listHeight(room);
    return (
        1 +
        HEADER +
        (map ? mapHeight(drawn + (pinned ? 1 : 0), room) : 0) +
        (pinned ? ROW : 0) +
        Math.min(rows, room) * ROW +
        PAD
    );
}

/** One value lane as the band lays it out */
export interface LaneModel {
    readonly kind: ValueLaneKind;
    readonly shown: boolean;
    /** Its tab is open in the toolbar: its rows show */
    readonly open: boolean;
    readonly view: RowsView;
    /** The show has no cue of its kind yet */
    readonly empty: boolean;
    readonly history: KindHistory | null;
    readonly roster: Roster;
    readonly tree: RowTree;
    readonly rows: readonly ShownRow[];
    readonly selection: RowSelection;
    /** The one row it draws while closed */
    readonly closed: {
        readonly key: string;
        readonly people: readonly number[];
    };
    readonly list: ListTarget | undefined;
    readonly room: number;
    /** The whole-show map is drawn: the show is wider than the view */
    readonly map: boolean;
    readonly height: number;
}

function useValueLane(
    kind: ValueLaneKind,
    show: EditorCues | null,
    roster: Roster,
    selectedIds: readonly number[],
    room: number,
    map: boolean,
): LaneModel {
    const open = useCueTabOpen(kind);
    // The lane of the open tab shows before the show has a cue of its kind, so the first one
    // is added on its rows as any other is (UI-40); not once it has been hidden by hand
    const choice = useUiSettingsStore((s) => s.uiSettings.timelineLanes[kind]);
    // In Animate only the open tab's lane is drawn, and any kept in view (UI-41)
    const shown = useCueLaneDrawn(kind) || (open && choice === undefined);
    const history = useKindHistory(kind, show);
    const opened = useCueRowsStore((s) => s.open);
    const view = useCueRowsStore((s) => s.view[kind]) ?? "rows";
    const list = useCueRowsStore((s) => s.list[kind]);
    const marchers = show?.marchers;
    const propIds = show?.propIds;
    const tree = useMemo(() => {
        const takes = new Set(
            marchers && propIds ? takersOf(kind, { marchers, propIds }) : [],
        );
        return buildRowTree(roster, (id) => takes.has(id));
    }, [kind, roster, marchers, propIds]);
    const empty = !(show?.cues.some((cue) => cue.type === kind) ?? false);
    return useMemo(
        () =>
            laneModel({
                kind,
                shown,
                open,
                view,
                empty,
                history,
                roster,
                tree,
                opened,
                selectedIds,
                list,
                room,
                map,
            }),
        [
            kind,
            shown,
            open,
            view,
            empty,
            history,
            roster,
            tree,
            opened,
            selectedIds,
            list,
            room,
            map,
        ],
    );
}

/** A lane's rows, its selection and its height, from what the band knows of it */
export function laneModel({
    opened,
    selectedIds,
    ...lane
}: Pick<
    LaneModel,
    | "kind"
    | "shown"
    | "open"
    | "view"
    | "empty"
    | "history"
    | "roster"
    | "tree"
    | "list"
    | "room"
    | "map"
> & {
    /** The rows the user opened and closed, by key (`CueRowsStore`) */
    opened: Readonly<Record<string, boolean | undefined>>;
    selectedIds: readonly number[];
}): LaneModel {
    const rows = shownRows(lane.tree, opened);
    const selection = selectionOnRows(lane.tree, rows, selectedIds);
    return {
        ...lane,
        rows,
        selection,
        closed: closedLaneRow(lane.tree, selectedIds),
        height: lane.shown
            ? valueLaneHeight({
                  open: lane.open,
                  view: lane.view,
                  rows: rows.length,
                  drawn: rows.filter((row) => row.draws).length,
                  pinned: selection.pinned.length > 0,
                  room: lane.room,
                  map: lane.map,
              })
            : 0,
    };
}

/** The show's people in the app's own order: sections in score order, drill order inside each */
export function rosterFor(
    marchers: readonly {
        readonly id: number;
        readonly section: string;
        readonly drill_prefix: string;
        readonly drill_order: number;
    }[],
    tags: readonly WhoTag[],
): Roster {
    return rosterOf(
        [...marchers].sort(
            (a, b) =>
                getSectionObjectByName(a.section).compareTo(
                    getSectionObjectByName(b.section),
                ) || a.drill_order - b.drill_order,
        ),
        tags,
    );
}

/**
 * The cue lanes as the timeline's `lanes`, or undefined until the beats load. Each lane shows
 * while it isn't hidden (the Lanes menu and its toggle action, saved in the UI settings).
 */
export function useCueLanesBand(): TimelineBand | undefined {
    const facing = useFacingLaneParts();
    const show = useShowCues();
    const beats = useTimingObjects()?.beats;
    const selectedIds = useSelectedIds();
    const tags = useWhoTags();
    const ready = useDatabaseReady();
    // Every marchers row, props too: a prop takes Visible cues, and has a row in that lane
    const { data: allRows } = useQuery({
        ...allMarcherRowsQueryOptions(),
        enabled: ready,
    });
    const marchers = show?.marchers;
    const propIds = show?.propIds;
    const performers = useMemo(
        () => rosterFor(marchers ?? [], tags),
        [marchers, tags],
    );
    const withProps = useMemo(() => {
        const props = (allRows ?? []).filter((row) => propIds?.has(row.id));
        return props.length === 0
            ? performers
            : rosterFor([...(marchers ?? []), ...props], tags);
    }, [performers, marchers, allRows, propIds, tags]);
    // The rows take the height of the lanes Animate no longer draws under them (UI-41): a
    // closed lane was one row, so the timeline is no taller than it was and the field no smaller
    const room = rowsRoomWith(useWindowHeight(), useCueLanesLeftOut());
    const map = !useCueRowsStore((s) => s.fits);
    const position = useValueLane(
        "position",
        show,
        performers,
        selectedIds,
        room,
        map,
    );
    const posture = useValueLane(
        "posture",
        show,
        performers,
        selectedIds,
        room,
        map,
    );
    const equipment = useValueLane(
        "equipment",
        show,
        performers,
        selectedIds,
        room,
        map,
    );
    const visible = useValueLane(
        "visible",
        show,
        withProps,
        selectedIds,
        room,
        map,
    );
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
        const values = lanes.some(
            (lane) => lane.kind !== "facing" && lane.shown,
        );
        return {
            height: lanesHeight,
            // Only a shown cue lane keeps the playhead and start flag above it
            takesPresses: lanes.some((lane) => lane.height > 0),
            // The rows' names have a column of their own, left of the first count
            gutter: values ? NAMES_WIDTH : 0,
            // No clip is made in Animate: no empty clip row between the ruler and the lanes
            noSpareRow: true,
            render: (geometry) => (
                <CueLanesHost
                    geometry={geometry}
                    lanes={lanes}
                    tops={tops}
                    names={values}
                    facing={facing.render}
                    show={show}
                    beats={beats}
                />
            ),
            corner: <LanesButton />,
        };
    }, [position, posture, equipment, visible, show, beats, facing]);
}

type Beats = readonly { id: number; duration: number; position: number }[];

/** What a lane's presses need of the timeline, as of its latest render */
interface TimelineHooks extends DragTimeline {
    readonly onSeek?: (beat: number) => void;
}

/** What a lane needs of the timeline to draw: nothing that changes as the playhead moves */
interface LaneGeometry {
    readonly width: number;
    readonly pixelsPerBeat: number;
    readonly leadingInset: number;
    readonly viewportRef?: RefObject<HTMLElement | null>;
    /** The timeline's layer over its playhead, for the list (`TimelineBandGeometry.overlay`) */
    readonly overlay?: HTMLElement;
}

/**
 * The lanes for one render of the timeline. The timeline draws again as the playhead moves and
 * hands over fresh callbacks each time; this keeps them in a ref and gives the value lanes the
 * same geometry object while nothing they draw from has changed, so they stay as they are.
 */
export function CueLanesHost({
    geometry,
    lanes,
    tops,
    names = false,
    facing,
    show,
    beats,
}: {
    geometry: TimelineBandGeometry;
    lanes: readonly (LaneModel | { kind: "facing"; height: number })[];
    tops: readonly number[];
    /** A value lane shows: the lanes have a names column left of the first count */
    names?: boolean;
    facing: (geometry: TimelineBandGeometry, names?: boolean) => ReactNode;
    show: EditorCues | null;
    beats: Beats;
}) {
    const timeline = useRef<TimelineHooks>(null!);
    timeline.current = {
        pixelsPerBeat: geometry.pixelsPerBeat,
        pageBeats: geometry.pageBeats ?? geometry.snapBeats,
        downbeats: geometry.downbeats ?? [],
        onSelectRange: geometry.onSelectRange,
        onSeek: geometry.onSeek,
    };
    const { width, pixelsPerBeat, leadingInset, viewportRef, overlay } =
        geometry;
    const stable = useMemo(
        (): LaneGeometry => ({
            width,
            pixelsPerBeat,
            leadingInset,
            viewportRef,
            overlay,
        }),
        [width, pixelsPerBeat, leadingInset, viewportRef, overlay],
    );
    return (
        <>
            {lanes.map((lane, i) => {
                const top = geometry.top + tops[i]!;
                if (lane.kind === "facing")
                    return (
                        <Fragment key="facing">
                            {facing({ ...geometry, top }, names)}
                        </Fragment>
                    );
                return (
                    lane.shown && (
                        <ValueLane
                            key={lane.kind}
                            model={lane}
                            top={top}
                            geometry={stable}
                            timeline={timeline}
                            show={show}
                            beats={beats}
                        />
                    )
                );
            })}
        </>
    );
}

/** The scroller's width, for what a lane pins across the view; `fallback` until it is measured */
function useViewWidth(
    viewportRef: RefObject<HTMLElement | null> | undefined,
    fallback: number,
): number {
    const [width, setWidth] = useState<number | null>(null);
    useEffect(() => {
        const viewport = viewportRef?.current;
        if (!viewport) return;
        const read = () => setWidth(viewport.clientWidth);
        read();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(read);
        observer.observe(viewport);
        return () => observer.disconnect();
    }, [viewportRef]);
    return width && width > 0 ? width : fallback;
}

/** Each row's map line, kept while the row and the pages are the same */
const LEVELS = new WeakMap<
    RowConsolidation,
    { pages: unknown; levels: readonly MapLevel[] }
>();

interface CueMenu {
    x: number;
    y: number;
    cueId: number;
    heading: string;
}

export interface ValueLaneProps {
    model: LaneModel;
    top: number;
    geometry: LaneGeometry;
    timeline: RefObject<TimelineHooks>;
    show: EditorCues | null;
    beats: Beats;
}

export const ValueLane = memo(function ValueLane({
    model,
    top,
    geometry,
    timeline,
    show,
    beats,
}: ValueLaneProps) {
    const { kind, history, roster, tree, rows, selection, room } = model;
    const { testId, emptyKey, toggle } = KIND[kind];
    const kindWords = useKindWords(show);
    const { t } = kindWords;
    const words = kindWords.words(kind);
    const laneName = kindWords.laneName(kind);
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const touch = useIsTouchMode();
    const rootRef = useRef<HTMLDivElement>(null);
    // A cue just set shows its lane, below the fold or not (#1315)
    useLaneReveal(kind, rootRef);
    const nameMenu = useLaneNameMenu(kind);
    const inset = geometry.leadingInset;
    const ppb = geometry.pixelsPerBeat;
    const viewWidth = useViewWidth(
        geometry.viewportRef,
        geometry.width + inset,
    );
    // Where each count is: on the timeline's beats, and on its view axis
    const made = useMemo(() => {
        const axis = createTimelineBeatAxis(beats);
        const specOf = new Map(beats.map((b, i) => [b.id, i]));
        const ids = show?.beatIds ?? [];
        const specs = new Float64Array(ids.length + 1);
        const views = new Float64Array(ids.length + 1);
        for (let c = 0; c <= ids.length; c++) {
            specs[c] = countToSpecBeat(c, ids, specOf);
            views[c] = axis.toView(specs[c]!);
        }
        return { axis, specOf, specs, views };
    }, [beats, show]);
    const specs = useStable(made.specs, sameNumbers);
    const views = useStable(made.views, sameNumbers);
    const counts = views.length - 1;
    const { axis, specOf } = made;
    // Whether the whole show (its counts, as the map draws them) is in view at this zoom, once
    // the view is measured: the lanes are then laid out without the whole-show map, which
    // would say nothing the rows don't (UI-41)
    const setFits = useCueRowsStore((s) => s.setFits);
    const laneOpen = model.open;
    const showWidth = (views[counts] ?? 0) * ppb + inset;
    const viewportRef = geometry.viewportRef;
    useEffect(() => {
        if (!laneOpen) return;
        const viewport = viewportRef?.current;
        if (!viewport || viewport.clientWidth <= 0) return;
        setFits(showWidth <= viewWidth);
    }, [laneOpen, viewportRef, showWidth, viewWidth, setFits]);

    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const pages = useMemo(
        () => pageSpans(pageBoxes, (count) => specs[count]!, counts),
        [pageBoxes, specs, counts],
    );
    const where = useMemo(
        () => (from: number, to: number) => {
            const last = Math.min(Math.max(to, from + 1), counts);
            // To the show's end, said as it is: its last count's number tells nobody that
            if (last === counts && last - from > 1) {
                if (from === 0) return t("cues.rows.wholeShow");
                // The count it starts on, as the ruler numbers it
                const start = cueCountsWhere(
                    specs[from]!,
                    specs[from]! + 1,
                    pageBoxes,
                );
                if (start)
                    return t("cues.rows.fromOn", {
                        from: translateTimelineText(start),
                    });
            }
            const at = cueCountsWhere(specs[from]!, specs[last]!, pageBoxes);
            if (at) return translateTimelineText(at);
            // From before the first page's box, where no page names the first count: the end
            // still has its page
            const end =
                from === 0 && last > 1
                    ? beatWhere(specs[last]!, pageBoxes)
                    : null;
            if (end)
                return t("cues.rows.fromStart", {
                    to: translateTimelineText(end),
                });
            return from === 0 && last === 1
                ? t("cues.rows.list.start")
                : t("cues.rows.counts", { from: from + 1, to: last });
        },
        [specs, counts, pageBoxes, t],
    );

    // The show's rehearsal marks, by count: the list's higher headings
    const measures = useTimingObjects()?.measures;
    const marks = useMemo(
        () =>
            (measures ?? []).flatMap((measure) => {
                const count = show?.countOfBeat.get(measure.startBeat.id);
                return measure.rehearsalMark && count !== undefined
                    ? [{ count, name: measure.rehearsalMark }]
                    : [];
            }),
        [measures, show],
    );

    // The cues the compile flagged, and why (UI-36): their blocks are dimmed and say so
    const flaggedNow = useMemo(() => {
        const why = new Map<number, string>();
        if (!isLibraryKind(kind) || !show) return why;
        const countOf = new Map(
            show.cues.map((cue) => [cue.id, show.countOfBeat.get(cue.beatId)]),
        );
        const inTime = (cueIds: readonly number[], last: boolean) =>
            [...cueIds].sort(
                (a, b) =>
                    ((countOf.get(a) ?? 0) - (countOf.get(b) ?? 0) || a - b) *
                    (last ? -1 : 1),
            )[0];
        for (const flag of show.compiled.flags) {
            // The cue the words are about: the toss the next one cuts short (the earlier), the
            // cue whose change is cut (the later), the cue that loses a clash (the older)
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
                    why.set(
                        cueId,
                        t(
                            flag.kind in FLAG_KEYS
                                ? FLAG_KEYS[flag.kind as keyof typeof FLAG_KEYS]
                                : "cues.lane.flagOther",
                        ),
                    );
        }
        return why;
    }, [kind, show, t]);
    const flagged = useStable(flaggedNow, sameWords);
    const picked = useStable(usePickedCueIds(show?.cues), sameSet);

    // What each person holds, read as it is asked for: the lane stays the same lane through an
    // edit, so only the rows holding someone who changed are drawn again
    const historyNow = useRef(history);
    historyNow.current = history;
    const heldBy = useRef((person: number, count: number) => {
        const spans = historyNow.current?.get(person)?.held;
        if (!spans) return undefined;
        let lo = 0;
        let hi = spans.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (spans[mid]!.from <= count) lo = mid;
            else hi = mid - 1;
        }
        return spans[lo];
    }).current;
    const startsNow = useRef<ReadonlyMap<number, number | undefined>>(
        new Map(),
    );
    startsNow.current = useMemo(
        () =>
            new Map(
                (show?.cues ?? []).map((cue) => [
                    cue.id,
                    show?.countOfBeat.get(cue.beatId),
                ]),
            ),
        [show],
    );
    const cueAt = useRef((cueId: number) =>
        startsNow.current.get(cueId),
    ).current;
    // A show flag's picture goes before its name, as on the toolbar's chips
    const flagPictures = useStable(
        useMemo(
            () =>
                new Map(
                    kind === "equipment"
                        ? (show?.flags ?? []).map(
                              (flag) => [flag.value, flag.thumbnail] as const,
                          )
                        : [],
                ),
            [kind, show],
        ),
        (a, b) =>
            a.size === b.size &&
            [...a].every(([k, v]) => b.has(k) && b.get(k) === v),
    );
    const lane = useMemo(
        (): LaneDraw => ({
            testId,
            views,
            pixelsPerBeat: ppb,
            tone: (what, person) =>
                kindWords.tone(kind, what, person) ?? "none",
            words,
            where,
            touch,
            flagged,
            locked: isPlaying,
            lastingEnds: kind === "equipment",
            leads: isLibraryKind(kind),
            labelInset: inset,
            heldBy,
            cueAt,
            // An item's icon says what a block too short for its name is (UI-43)
            ...(kind === "equipment" && { mark: equipmentMark }),
            ...(flagPictures.size > 0 && {
                picture: (what) =>
                    what.value !== null && flagPictures.has(what.value)
                        ? { hash: flagPictures.get(what.value) }
                        : undefined,
            }),
        }),
        [
            heldBy,
            cueAt,
            flagPictures,
            testId,
            views,
            ppb,
            kindWords,
            kind,
            words,
            where,
            touch,
            flagged,
            isPlaying,
            inset,
        ],
    );

    // The rows this lane draws, consolidated: only those holding someone whose cues changed
    // are worked out again (`createConsolidator`)
    const showsRows = model.open && model.view === "rows";
    const single = !model.open;
    const inputs = useMemo((): RowInput[] => {
        if (single) return [model.closed];
        if (!showsRows) return [];
        return [
            ...(selection.pinned.length > 0
                ? [{ key: SELECTED_KEY, people: selection.pinned }]
                : []),
            ...rows
                .filter((row) => row.draws)
                .map((row) => ({ key: row.key, people: row.people })),
        ];
    }, [single, showsRows, model.closed, selection.pinned, rows]);
    const consolidator = useRef(createConsolidator());
    const worked = useRef(0);
    const consolidated = useMemo(() => {
        const byKey = new Map<string, RowConsolidation>();
        if (!history) return byKey;
        for (const row of consolidator.current.rows(inputs, history, roster))
            byKey.set(row.key, row);
        worked.current += consolidator.current.recomputed;
        return byKey;
    }, [inputs, history, roster]);

    // What is in view of the lane: only that is drawn
    const view = useLaneWindow(geometry);
    const span = useMemo(() => {
        if (!view) return { from: 0, to: counts };
        const at = (x: number) => {
            let lo = 0;
            let hi = counts;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (views[mid]! * ppb <= x) lo = mid;
                else hi = mid - 1;
            }
            return lo;
        };
        return {
            from: at(view.left),
            to: Math.min(at(view.right) + 1, counts),
        };
    }, [view, views, ppb, counts]);

    const cueById = useMemo(
        () => new Map((show?.cues ?? []).map((cue) => [cue.id, cue])),
        [show],
    );
    const pickCue = useCueSelectionStore((s) => s.pick);
    const pickAlike = useCueSelectionStore((s) => s.pickAlike);
    const pickCues = (cueIds: readonly number[]) => {
        const cues = cueIds.flatMap((id) => cueById.get(id) ?? []);
        if (cues.length === 0) pickCue(null);
        else if (cues.length === 1) pickCue(cues[0]!);
        else pickAlike(cues[0]!, cues.slice(1));
    };
    const [menu, setMenu] = useState<CueMenu | null>(null);
    const drag = useCueDrag({
        kind,
        show,
        beats,
        isPlaying,
        specOf,
        toView: axis.toView,
        timeline: () => timeline.current,
        laneTop: () => rootRef.current?.getBoundingClientRect().top ?? 0,
        performers: (count) => t("cues.label.performers", { count }),
    });
    const openList = useCueRowsStore((s) => s.openList);
    const setView = useCueRowsStore((s) => s.setView);
    const setOpen = useCueRowsStore((s) => s.setOpen);
    // The who panel's own way of selecting: it reaches performers who are hidden on this
    // count too, which the field's own select does not
    const by = useSelectBy();

    /** A row the list can be about, by its key */
    const named = (name: string, count: number) =>
        t("cues.who.named", { name, count });
    const rowText = (row: Pick<ShownRow, "kind" | "name">) =>
        row.kind === "family"
            ? words.family(row.name)
            : row.kind === "groups"
              ? t("cues.rows.groups")
              : row.kind === "band"
                ? t("cues.rows.band")
                : row.name;
    /**
     * A row's name selects its people, as a selection made on the field would (UI-41): alone, or
     * added to who is selected with Shift held (or the tablet's Add toggle)
     */
    const selectRow = (
        people: readonly number[],
        event: { shiftKey: boolean },
    ) => by.selectIds(people, isShiftHeld(event));
    /**
     * The list's "Select them": its people, selected as a row's name selects them. Someone
     * hidden on the playhead's count is selected all the same (the field draws a selected one
     * faint), and a notice says how many are, so a selection nobody can see is explained (UI-43)
     */
    const selectListed = (people: readonly number[]) => {
        by.selectIds(people, false);
        const count = latestCueCommands()?.count;
        if (!show || count === null || count === undefined) return;
        const hidden = people.filter(
            (id) => !visibleAt(show.compiled, id, count),
        ).length;
        if (hidden > 0)
            toast.info(t("cues.rows.list.selectedHidden", { count: hidden }));
    };
    const listRow = (key: string): ListRow | null => {
        if (key === SELECTED_KEY) {
            const people =
                selection.pinned.length > 0
                    ? selection.pinned
                    : model.closed.key === SELECTED_KEY
                      ? model.closed.people
                      : [];
            return people.length === 0
                ? null
                : {
                      key,
                      name: named(t("cues.rows.selected"), people.length),
                      people,
                  };
        }
        if (key === BAND_KEY)
            return {
                key,
                name: named(t("cues.rows.band"), tree.everyone.length),
                people: tree.everyone,
            };
        for (const row of [...tree.top, ...(tree.groups?.children ?? [])])
            for (const found of [row, ...row.children])
                if (found.key === key)
                    return {
                        key,
                        name: named(rowText(found), found.people.length),
                        people: found.people,
                        ...(found.kind === "section" && {
                            section: found.name,
                        }),
                    };
        return null;
    };
    const sectionOf = (id: number): ListRow | null => {
        for (const row of tree.top)
            for (const found of [row, ...row.children])
                if (found.kind === "section" && found.people.includes(id))
                    return listRow(found.key);
        return null;
    };

    // Adding (UI-40): the counts being marked on a row, then those the add menu is open for
    const adding = useCueAddStore((s) =>
        s.at?.kind === kind && s.at.rowKey !== null ? s.at : null,
    );
    const [mark, setMark] = useState<{
        rowKey: string;
        from: number;
        to: number;
    } | null>(null);
    /** The count under a point on screen, on a row's track */
    const countUnder = (track: Element, clientX: number) => {
        const x = clientX - track.getBoundingClientRect().left;
        let lo = 0;
        let hi = Math.max(0, counts - 1);
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (views[mid]! * ppb <= x) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    };
    /**
     * The playhead goes to `count`, on its own page (UI-41, `seekOnPage`): the edit window is
     * that page's counts up to it, wherever the start flag was. While the show plays, playback
     * jumps there as any seek does.
     */
    const seekTo = (count: number) => {
        const at = Math.min(Math.max(count, 0), counts);
        if (isPlaying) timeline.current.onSeek?.(views[at]!);
        else
            useTimelineSelectionStore
                .getState()
                .seekOnPage(axis.toSpec(Math.round(views[at]!)));
    };
    /**
     * Opens the add menu for `people` on the counts `from` up to `to`, on row `rowKey`.
     * `covered` is what they hold on the one count clicked, which the menu offers first.
     */
    const openAdd = (
        track: Element,
        rowKey: string,
        people: readonly number[],
        range: { from: number; to: number },
        covered?: Pick<BlockRef, "cueIds" | "text" | "from">,
    ) => {
        const box = track.getBoundingClientRect();
        // In the window: a range that starts scrolled out of view opens the menu at its edge
        const view = geometry.viewportRef?.current?.getBoundingClientRect();
        const least = (view?.left ?? box.left) + inset;
        const left = Math.max(box.left + views[range.from]! * ppb, least);
        const right = Math.max(box.left + views[range.to]! * ppb, left + 1);
        useCueAddStore.getState().open({
            kind,
            ids: people,
            rowKey,
            count: range.from,
            length: range.to - range.from,
            anchor: {
                x: left,
                y: box.top,
                width: right - left,
                height: box.height,
            },
            again: false,
            ...(covered &&
                covered.cueIds.length > 0 &&
                range.to - range.from === 1 && {
                    covered: {
                        cueIds: covered.cueIds,
                        name: covered.text,
                        since: Math.min(
                            covered.from,
                            ...covered.cueIds.map(
                                (id) => cueAt(id) ?? covered.from,
                            ),
                        ),
                    },
                }),
        });
        // The playhead goes to the first of them: the field shows what a pick would do there,
        // and the menu and the clock say the same count
        seekTo(range.from);
    };
    /**
     * A press that marks counts on a row: dragged, from the count pressed to the count under
     * the pointer; let go, the add menu opens there. A press let go without a drag marks the
     * one count pressed; `covered` is what the row's people hold there, when the press was on
     * it, which the menu then offers first.
     */
    const startMark = (
        e: React.PointerEvent<HTMLElement>,
        track: Element,
        rowKey: string,
        people: readonly number[],
        covered?: Pick<BlockRef, "cueIds" | "text" | "from">,
        /**
         * What a press let go without a drag does, in place of opening the menu on the count
         * pressed: a block that isn't picked is picked by it
         */
        onClick?: (count: number) => void,
    ) => {
        if (e.button !== 0 || isPlaying || counts < 1 || people.length === 0)
            return;
        const { pointerId, clientX } = e;
        const first = countUnder(track, clientX);
        let range = markedCounts(first, first, counts);
        let moved = false;
        // A finger wanders further than a mouse before it means to drag
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (!moved && Math.abs(ev.clientX - clientX) < slop) return;
            moved = true;
            range = markedCounts(first, countUnder(track, ev.clientX), counts);
            setMark({ rowKey, ...range });
        };
        let over = false;
        const stop = () => {
            over = true;
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            window.removeEventListener("keydown", onKey, true);
            setMark(null);
        };
        const done = (ev: PointerEvent, commit: boolean) => {
            if (ev.pointerId !== pointerId || over) return;
            stop();
            if (!commit) return;
            if (!moved && onClick) onClick(first);
            else
                openAdd(
                    track,
                    rowKey,
                    people,
                    range,
                    moved ? undefined : covered,
                );
        };
        const onUp = (ev: PointerEvent) => done(ev, true);
        const onCancel = (ev: PointerEvent) => done(ev, false);
        // Escape gives the drag up: nothing is marked, and the selection stays
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== "Escape" || !moved) return;
            ev.preventDefault();
            ev.stopPropagation();
            stop();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        window.addEventListener("keydown", onKey, true);
    };

    const numbers = useCountNumbers(show);
    // The + after the picked tosses and spins (UI-40): where their run ends, and on which rows
    const tail = useMemo(() => {
        if (!isLibraryKind(kind) || !show || picked.size === 0) return null;
        return repeatTail(
            [...picked].flatMap((id) => {
                const cue = cueById.get(id);
                // Not after something held for counts (UI-41): its people go back when it
                // ends, and "Same again" is a toss's or a spin's
                return cue?.type === kind &&
                    isMomentaryValue(cueLibraryValue(cue.value))
                    ? [cue]
                    : [];
            }),
            (beatId) => show.countOfBeat.get(beatId),
        );
    }, [kind, show, picked, cueById]);
    const plus = useMemo(() => {
        if (!tail || !showsRows || tail.end >= counts) return null;
        const ids = [...new Set(tail.cues.flatMap((cue) => cue.marcherIds))];
        return { ids, rows: new Set(plusRows(inputs, ids)) };
    }, [tail, showsRows, counts, inputs]);
    // How far past the run's end the + sits. A finger's press reaches a picked block's end
    // from well outside it (`clipEdgeHitInside`), and the + has a finger's reach of its own:
    // on a touch screen it stands clear of both, so the end still drags and the + still taps
    const plusGap =
        touch && tail
            ? TOUCH_HIT_SIZE -
              clipEdgeHitInside(
                  (views[tail.end]! -
                      views[Math.max(0, tail.end - tail.length)]!) *
                      ppb,
                  0,
              ) +
              PLUS_TOUCH_REACH
            : PLUS_GAP;
    // Where the + stands on its rows, with a little air: a name there starts after it
    const plusLeft =
        tail && plus && !isPlaying && !adding
            ? views[tail.end]! * ppb + plusGap
            : null;
    const plusSpan = useMemo(
        () =>
            plusLeft === null
                ? undefined
                : { from: plusLeft - PLUS_AIR, to: plusLeft + PLUS + PLUS_AIR },
        [plusLeft],
    );
    // A + being dragged: how many more it would write, on which row
    const [more, setMore] = useState<{
        rowKey: string;
        copies: number;
    } | null>(null);
    /** A press on the +: a click opens the add menu after the run, a drag writes it again */
    const startPlus = (e: React.PointerEvent<HTMLElement>, rowKey: string) => {
        e.stopPropagation();
        const track = e.currentTarget.closest("[data-row-track]");
        if (e.button !== 0 || !tail || !plus || !track) return;
        const button = e.currentTarget;
        button.setPointerCapture?.(e.pointerId);
        const { pointerId, clientX } = e;
        const room = latestCueCommands()?.repeatRoom()?.copies ?? 0;
        let moved = false;
        let copies = 0;
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            if (!moved && Math.abs(ev.clientX - clientX) < DRAG_SLOP_PX) return;
            moved = true;
            copies = draggedCopies({
                end: tail.end,
                length: tail.length,
                // Counted from the run's end, however far past it the + stands
                count: countUnder(track, ev.clientX - (plusGap - PLUS_GAP)),
                room,
            });
            setMore({ rowKey, copies });
        };
        let over = false;
        const stop = () => {
            over = true;
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            window.removeEventListener("keydown", onKey, true);
            setMore(null);
        };
        // Escape gives the drag up: nothing is written
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== "Escape" || !moved) return;
            ev.preventDefault();
            ev.stopPropagation();
            stop();
        };
        const done = (ev: PointerEvent, commit: boolean) => {
            if (ev.pointerId !== pointerId || over) return;
            stop();
            if (!commit) return;
            if (moved) {
                // The run and its copies, as one undo step (`CueCommands.repeat`)
                if (copies > 0) latestCueCommands()?.repeat(copies + 1);
                return;
            }
            const box = button.getBoundingClientRect();
            useCueAddStore.getState().open({
                kind,
                ids: plus.ids,
                rowKey,
                count: tail.end,
                length: Math.min(tail.length, counts - tail.end),
                anchor: {
                    x: box.left,
                    y: box.top,
                    width: box.width,
                    height: box.height,
                },
                again: true,
            });
            seekTo(tail.end);
        };
        const onUp = (ev: PointerEvent) => done(ev, true);
        const onCancel = (ev: PointerEvent) => done(ev, false);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        window.addEventListener("keydown", onKey, true);
    };

    // What the blocks do when pressed: one object for the lane's life, reading the latest
    const latest = useRef({
        pickCues,
        cueById,
        listRow,
        drag,
        lane,
        startMark,
        seekTo,
        countUnder,
        consolidatedRow: (key: string) => consolidated.get(key),
    });
    latest.current = {
        pickCues,
        cueById,
        listRow,
        drag,
        lane,
        startMark,
        seekTo,
        countUnder,
        consolidatedRow: (key: string) => consolidated.get(key),
    };
    const acts = useMemo((): LaneActs => {
        const list = (block: BlockRef) => {
            const now = latest.current;
            const everyone = now.consolidatedRow(block.rowKey)?.people ?? [];
            openList(kind, {
                rowKey: block.rowKey,
                people:
                    block.people.length > 0 &&
                    block.people.length < everyone.length
                        ? block.people
                        : null,
                at: block.from,
                block: {
                    text: block.text,
                    from: block.from,
                    to: block.to,
                    cueIds: block.behind,
                },
            });
        };
        return {
            press(e, block, mode) {
                const now = latest.current;
                // The body of what they hold, on a row of the open lane, is the row's own
                // space (UI-41, `pressMarks`): a drag across it marks counts, and a click opens
                // the add menu on the count clicked, with what they hold there first
                const track = e.currentTarget.closest("[data-row-track]");
                const people = now.consolidatedRow(block.rowKey)?.people;
                if (
                    track &&
                    people &&
                    e.button === 0 &&
                    pressMarks({
                        layer: block.layer,
                        mode,
                        locked: now.lane.locked,
                    })
                ) {
                    now.pickCues([]);
                    now.startMark(e, track, block.rowKey, people, block);
                    return;
                }
                // A click anywhere on a block puts the playhead on the count clicked, and
                // nowhere else (UI-43): not on the count a cue ends, which for something held
                // from here on is the end of the show
                // A closed lane's one row has no counts to mark, but its counts are drawn
                // the same way
                const drawn =
                    track ?? e.currentTarget.closest("[data-closed-track]");
                const seekClicked = drawn
                    ? (count: number) => now.seekTo(count)
                    : undefined;
                const { clientX } = e;
                // A block that isn't picked is never dragged (UI-43): a drag that starts on
                // it marks counts, as anywhere on its row, and a click picks it. Moving and
                // resizing start from a picked block
                if (e.button === 0 && !block.picked && !now.lane.locked) {
                    // A closed lane's one row marks nothing: the press picks, and the
                    // playhead goes to the count pressed
                    if (!track || !people) {
                        now.pickCues(block.cueIds);
                        if (drawn && !e.ctrlKey && !e.metaKey)
                            seekClicked?.(now.countUnder(drawn, clientX));
                    } else
                        now.startMark(
                            e,
                            track,
                            block.rowKey,
                            people,
                            undefined,
                            (count) => {
                                now.pickCues(block.cueIds);
                                if (!e.ctrlKey && !e.metaKey)
                                    seekClicked?.(count);
                            },
                        );
                    return;
                }
                now.pickCues(block.cueIds);
                if (e.button !== 0) return;
                const clickSeeks =
                    drawn && seekClicked
                        ? () => seekClicked(now.countUnder(drawn, clientX))
                        : undefined;
                if (block.cueIds.length === 1) {
                    now.drag.start(
                        e,
                        block.cueIds[0]!,
                        block.to,
                        mode === "name" ? "move" : mode,
                        clickSeeks,
                    );
                    return;
                }
                // Several cues alike: a click goes to the count clicked, as on one cue
                const { ctrlKey, metaKey, pointerId } = e;
                const onUp = (ev: PointerEvent) => {
                    if (ev.pointerId !== pointerId) return;
                    window.removeEventListener("pointerup", onUp);
                    if (
                        ctrlKey ||
                        metaKey ||
                        Math.abs(ev.clientX - clientX) > 3
                    )
                        return;
                    clickSeeks?.();
                };
                window.addEventListener("pointerup", onUp);
            },
            menu(block, clientX, clientY) {
                const now = latest.current;
                const rect = rootRef.current?.getBoundingClientRect();
                const cueId = block.cueIds[0];
                if (!rect || cueId === undefined) return;
                now.pickCues(block.cueIds);
                setMenu({
                    x: clientX - rect.left,
                    y: clientY - rect.top,
                    cueId,
                    heading: now.lane.words.t("cues.lane.menuHeading", {
                        value: block.text,
                        name: now.listRow(block.rowKey)?.name ?? "",
                    }),
                });
            },
            pick(block) {
                latest.current.pickCues(block.cueIds);
            },
            list,
        };
    }, [kind, openList]);

    // The rows area scrolls inside itself: the wheel, a drag on the names, the bar at its right
    const visibleRows = Math.min(rows.length, room);
    const maxScroll = Math.max(0, rows.length - visibleRows) * ROW;
    const [scrolled, setScrolled] = useState(0);
    const scrollTop = Math.min(scrolled, maxScroll);
    const areaRef = useRef<HTMLDivElement>(null);
    const scrollState = useRef({ scrollTop, maxScroll });
    scrollState.current = { scrollTop, maxScroll };
    // The row that is the selection comes into view when it becomes the selection: nothing
    // else on screen says which row that is. Later scrolling is the user's
    const exactAt =
        selection.exact === null
            ? -1
            : rows.findIndex((row) => row.key === selection.exact);
    const exactShown = useRef(-1);
    useEffect(() => {
        if (exactAt === exactShown.current) return;
        exactShown.current = exactAt;
        if (exactAt < 0) return;
        const { scrollTop: at, maxScroll: max } = scrollState.current;
        const top = exactAt * ROW;
        if (top < at) setScrolled(top);
        else if (top + ROW > at + visibleRows * ROW)
            setScrolled(Math.min(top + ROW - visibleRows * ROW, max));
    }, [exactAt, visibleRows]);
    useEffect(() => {
        const area = areaRef.current;
        if (!area || !showsRows) return;
        const onWheel = (e: WheelEvent) => {
            const { scrollTop: at, maxScroll: max } = scrollState.current;
            if (e.ctrlKey || e.metaKey || max === 0) return;
            if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
            const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
            const next = Math.min(Math.max(at + delta, 0), max);
            // At either end the wheel is the timeline's again
            if (next === at) return;
            e.preventDefault();
            e.stopPropagation();
            setScrolled(next);
        };
        area.addEventListener("wheel", onWheel, { passive: false });
        return () => area.removeEventListener("wheel", onWheel);
    }, [showsRows]);
    const dragged = useRef(false);
    /** A drag up or down the names (or the scroll bar, `scale` times as far) scrolls the rows */
    const startScroll = (e: React.PointerEvent<HTMLElement>, scale: number) => {
        if (e.button !== 0 || maxScroll === 0) return;
        const { pointerId, clientY } = e;
        const from = scrollTop;
        dragged.current = false;
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            const dy = ev.clientY - clientY;
            if (!dragged.current && Math.abs(dy) < SCROLL_SLOP) return;
            dragged.current = true;
            setScrolled(Math.min(Math.max(from - dy * scale, 0), maxScroll));
        };
        const onUp = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
    };

    const trackStyle = { left: inset, width: geometry.width };
    const cellStyle = {
        width: inset,
        paddingLeft: `calc(${LANE_LABEL_INSET} + 2px)`,
    };
    const blocks = (key: string, name: string, section?: string) => {
        const row = consolidated.get(key);
        return (
            row && (
                <RowBlocks
                    lane={lane}
                    acts={acts}
                    row={row}
                    rowKey={key}
                    rowName={name}
                    section={section}
                    from={span.from}
                    to={span.to}
                    picked={picked}
                    keepClear={plus?.rows.has(key) ? plusSpan : undefined}
                />
            )
        );
    };
    const hide = (
        <button
            type="button"
            data-testid={`${testId}-hide`}
            aria-label={t("cues.lane.hide")}
            title={t("cues.lane.hide")}
            className="text-text-subtitle hover:text-text touch:before:absolute touch:before:-inset-14 touch:before:content-[''] touch:mr-4 relative ml-auto flex size-16 shrink-0 items-center justify-center rounded-full"
            onClick={() => runAction(toggle)}
        >
            <EyeSlashIcon size={12} />
        </button>
    );
    const laneButton = (
        <button
            type="button"
            data-testid={`${testId}-name`}
            aria-expanded={model.open}
            title={t("cues.lane.openTab", { lane: laneName })}
            className={NAME_CLASS}
            onClick={() => openToolbarTab(kind)}
        >
            <span className="truncate font-medium">{laneName}</span>
        </button>
    );

    /**
     * The exact-moves list where it belongs: over the timeline's playhead, flags and selection
     * tint, which are lines on the time axis and the list is not on it. Where the timeline has
     * no layer for that, in the lane.
     */
    const inOverlay = (list: ReactNode) => {
        const pinned = (
            <div className="sticky left-0 z-[6]" style={{ width: viewWidth }}>
                {list}
            </div>
        );
        if (!geometry.overlay) return pinned;
        return (
            <>
                {/* Its room in the lane */}
                <div style={{ height: listHeight(room) }} />
                {createPortal(
                    <div
                        className="pointer-events-auto absolute"
                        style={{
                            top: top + 1 + HEADER,
                            left: -inset,
                            width: geometry.width + inset,
                        }}
                    >
                        {pinned}
                    </div>,
                    geometry.overlay,
                )}
            </>
        );
    };

    let body: ReactNode;
    if (single) {
        // One row: the selection if there is one, else the whole band
        const about = listRow(model.closed.key);
        const selected = model.closed.key === SELECTED_KEY;
        body = (
            <div
                data-testid={`${testId}-main`}
                data-row-key={model.closed.key}
                className="relative flex"
                style={{ height: ROW }}
            >
                <div
                    data-testid={`${testId}-header`}
                    data-rows-gutter=""
                    className={CELL_CLASS}
                    style={cellStyle}
                    onContextMenu={nameMenu.onContextMenu}
                >
                    {nameMenu.menu}
                    {laneButton}
                    {selected && about && (
                        <span
                            data-testid={`${testId}-who`}
                            title={about.name}
                            className="text-accent flex shrink-0 items-center gap-2"
                        >
                            <span
                                aria-hidden
                                className="bg-accent size-4 rounded-full"
                            />
                            {about.people.length}
                        </span>
                    )}
                    {hide}
                </div>
                <div
                    className="absolute inset-y-0"
                    style={trackStyle}
                    data-closed-track=""
                >
                    {model.empty ? (
                        <span
                            data-testid={`${testId}-empty`}
                            className="text-micro text-text-subtitle sticky flex h-full w-max items-center whitespace-nowrap"
                            style={{ left: inset + 8 }}
                        >
                            {t(emptyKey)}
                        </span>
                    ) : (
                        blocks(model.closed.key, about?.name ?? laneName)
                    )}
                </div>
            </div>
        );
    } else {
        const target: ListTarget = model.list ?? {
            rowKey:
                selection.pinned.length > 0 || selection.exact !== null
                    ? (selection.exact ?? SELECTED_KEY)
                    : BAND_KEY,
            people: null,
        };
        const drawn = rows.filter((row) => row.draws);
        const pinned =
            selection.pinned.length > 0 ? listRow(SELECTED_KEY) : null;
        const mapRows: MapRow[] = showsRows
            ? [
                  ...(pinned ? [{ key: SELECTED_KEY, name: pinned.name }] : []),
                  ...drawn.map((row) => ({
                      key: row.key,
                      name: named(rowText(row), row.people.length),
                  })),
              ].map((row) => {
                  const made = consolidated.get(row.key);
                  let kept = made && LEVELS.get(made);
                  if (made && kept?.pages !== pages) {
                      kept = { pages, levels: mapLevels(made, pages) };
                      LEVELS.set(made, kept);
                  }
                  return { ...row, levels: kept?.levels ?? [] };
              })
            : [];
        // The counts marked: while they are dragged, then while the add menu is open on them
        const marked =
            mark ??
            (adding?.rowKey && adding.count !== null
                ? {
                      rowKey: adding.rowKey,
                      from: adding.count,
                      // The counts it would write: the ones typed in the menu, or the
                      // first alone for something that lasts from there on (UI-43)
                      to: Math.min(
                          adding.count + outlinedCounts(adding),
                          counts,
                      ),
                  }
                : null);
        const first = Math.floor(scrollTop / ROW);
        const last = Math.min(
            rows.length,
            Math.ceil((scrollTop + visibleRows * ROW) / ROW),
        );
        const rowLine = (row: ShownRow, rowTop: number | null) => {
            const some = selection.counts.get(row.key);
            const exact = selection.exact === row.key;
            const text = rowText(row);
            // The Groups row is no group itself: it says how many it opens into
            const name = named(text, row.draws ? row.people.length : row.opens);
            const toggleOpen = () => setOpen(row.key, !row.open);
            return (
                <div
                    key={row.key}
                    data-testid={`${testId}-row`}
                    data-row-key={row.key}
                    data-row-kind={row.kind}
                    data-open={row.opens > 0 ? row.open : undefined}
                    data-selection={exact ? "exact" : some ? "some" : undefined}
                    className={clsx(
                        "border-stroke/40 left-0 flex w-full border-b",
                        rowTop === null ? "relative" : "absolute",
                    )}
                    style={{ top: rowTop ?? undefined, height: ROW }}
                >
                    <div
                        data-rows-gutter=""
                        className={CELL_CLASS}
                        style={{
                            ...cellStyle,
                            paddingLeft: `calc(${LANE_LABEL_INSET} + ${2 + row.depth * INDENT}px)`,
                        }}
                        onPointerDown={(e) => startScroll(e, 1)}
                        onClickCapture={(e) => {
                            // The press scrolled the rows: it isn't a click on a name
                            if (!dragged.current) return;
                            dragged.current = false;
                            e.stopPropagation();
                            e.preventDefault();
                        }}
                    >
                        {row.opens > 0 ? (
                            <button
                                type="button"
                                data-testid={`${testId}-row-toggle`}
                                aria-expanded={row.open}
                                aria-label={t(
                                    row.open
                                        ? "cues.rows.close"
                                        : "cues.rows.open",
                                    { name: text },
                                )}
                                title={t(
                                    row.open
                                        ? "cues.rows.close"
                                        : "cues.rows.open",
                                    { name: text },
                                )}
                                className="text-text-subtitle hover:text-text touch:before:absolute touch:before:-inset-x-8 touch:before:-inset-y-12 touch:before:content-[''] relative flex size-12 shrink-0 items-center justify-center"
                                onClick={toggleOpen}
                            >
                                {row.open ? (
                                    <CaretDownIcon size={10} weight="bold" />
                                ) : (
                                    <CaretRightIcon size={10} weight="bold" />
                                )}
                            </button>
                        ) : (
                            <span className="w-12 shrink-0" />
                        )}
                        <button
                            type="button"
                            data-testid={`${testId}-row-name`}
                            aria-label={
                                exact
                                    ? t("cues.rows.isSelection", { name })
                                    : name
                            }
                            title={
                                row.kind === "selected"
                                    ? t("cues.rows.openList", { name })
                                    : row.draws
                                      ? t("cues.rows.selectRow", { name })
                                      : undefined
                            }
                            className={clsx(NAME_CLASS, exact && "text-accent")}
                            onClick={(e) => {
                                if (!row.draws) toggleOpen();
                                // They are the selection already: their name opens their list
                                else if (row.kind === "selected")
                                    openList(kind, {
                                        rowKey: row.key,
                                        people: null,
                                    });
                                else selectRow(row.people, e);
                            }}
                        >
                            <span
                                className={clsx(
                                    "truncate",
                                    row.depth === 0 && "font-medium",
                                )}
                            >
                                {text}
                            </span>
                            <span
                                className={clsx(
                                    "shrink-0",
                                    !exact && "text-text-subtitle",
                                )}
                            >
                                {row.draws ? row.people.length : row.opens}
                            </span>
                        </button>
                        {some !== undefined && !exact && (
                            <span
                                data-testid={`${testId}-row-selected`}
                                title={t("cues.rows.selectedCount", {
                                    count: some,
                                })}
                                aria-label={t("cues.rows.selectedCount", {
                                    count: some,
                                })}
                                className="text-accent ml-auto flex shrink-0 items-center gap-2"
                            >
                                <span
                                    aria-hidden
                                    className="bg-accent size-4 rounded-full"
                                />
                                {some}
                            </span>
                        )}
                    </div>
                    <div
                        className="absolute inset-y-0"
                        style={trackStyle}
                        // The row's bare space marks counts to add on (UI-40). A finger's
                        // press stays the timeline's (it pans, a tap seeks): its long press
                        // comes here as a context menu
                        data-row-track={row.draws ? row.key : undefined}
                        // How wide a beat is drawn, for whoever reads a count's place
                        data-beat-px={ppb}
                        onPointerDown={(e) => {
                            if (
                                !row.draws ||
                                e.target !== e.currentTarget ||
                                e.pointerType === "touch" ||
                                e.button !== 0 ||
                                isPlaying
                            )
                                return;
                            e.stopPropagation();
                            pickCue(null);
                            startMark(e, e.currentTarget, row.key, row.people);
                        }}
                        onContextMenu={(e) => {
                            if (
                                !row.draws ||
                                e.target !== e.currentTarget ||
                                isPlaying ||
                                counts < 1
                            )
                                return;
                            e.preventDefault();
                            e.stopPropagation();
                            const at = countUnder(e.currentTarget, e.clientX);
                            openAdd(e.currentTarget, row.key, row.people, {
                                from: at,
                                to: at + 1,
                            });
                        }}
                    >
                        {row.draws &&
                            blocks(
                                row.key,
                                name,
                                row.kind === "section" ? row.name : undefined,
                            )}
                        {marked?.rowKey === row.key && (
                            <>
                                <div
                                    aria-hidden
                                    data-testid={`${testId}-mark`}
                                    data-from={marked.from}
                                    data-to={marked.to}
                                    className="rounded-4 border-accent bg-accent/15 pointer-events-none absolute inset-y-[1px] z-[8] border"
                                    style={{
                                        left: views[marked.from]! * ppb,
                                        width: Math.max(
                                            (views[marked.to]! -
                                                views[marked.from]!) *
                                                ppb -
                                                1,
                                            3,
                                        ),
                                    }}
                                />
                                {/* Named while the drag is on; the open menu names them itself */}
                                {mark && (
                                    <span
                                        role="status"
                                        data-testid={`${testId}-mark-label`}
                                        className="rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute top-1/2 z-[9] -translate-y-1/2 border px-4 py-[1px] whitespace-nowrap shadow-sm"
                                        style={{
                                            left: views[marked.to]! * ppb + 4,
                                        }}
                                    >
                                        {t("cues.add.range", {
                                            where: where(
                                                marked.from,
                                                marked.to,
                                            ),
                                            count: marked.to - marked.from,
                                        })}
                                    </span>
                                )}
                            </>
                        )}
                        {/* The + after the picked run; not while the add menu is open, whose
                            counts are outlined where it was */}
                        {tail &&
                            plus?.rows.has(row.key) &&
                            !isPlaying &&
                            !adding && (
                                <>
                                    {/* What a drag of the + would write: one outline for each */}
                                    {more?.rowKey === row.key &&
                                        Array.from(
                                            { length: more.copies },
                                            (_, i) => {
                                                const from =
                                                    tail.end + i * tail.length;
                                                return (
                                                    <div
                                                        key={i}
                                                        aria-hidden
                                                        data-testid={`${testId}-more`}
                                                        className="rounded-4 border-accent bg-accent/15 pointer-events-none absolute inset-y-[2px] z-[8] border border-dashed"
                                                        style={{
                                                            left:
                                                                views[from]! *
                                                                ppb,
                                                            width: Math.max(
                                                                (views[
                                                                    from +
                                                                        tail.length
                                                                ]! -
                                                                    views[
                                                                        from
                                                                    ]!) *
                                                                    ppb -
                                                                    1,
                                                                3,
                                                            ),
                                                        }}
                                                    />
                                                );
                                            },
                                        )}
                                    <button
                                        type="button"
                                        data-testid={`${testId}-plus`}
                                        data-timeline-interactive=""
                                        data-end={tail.end}
                                        // Where the next one starts (UI-43), in the
                                        // ruler's numbers, as the menu it opens says it
                                        aria-label={t("cues.add.plus", {
                                            count: numbers.starts(tail.end),
                                        })}
                                        title={t("cues.add.plusHint", {
                                            count: numbers.starts(tail.end),
                                        })}
                                        className="bg-accent text-text-invert touch:before:absolute touch:before:-inset-13 touch:before:content-[''] absolute top-1/2 z-[9] flex size-18 -translate-y-1/2 cursor-pointer touch-none items-center justify-center rounded-full shadow-sm"
                                        style={{
                                            left:
                                                views[
                                                    tail.end +
                                                        (more?.rowKey ===
                                                        row.key
                                                            ? more.copies *
                                                              tail.length
                                                            : 0)
                                                ]! *
                                                    ppb +
                                                plusGap,
                                        }}
                                        onPointerDown={(e) =>
                                            startPlus(e, row.key)
                                        }
                                        // The keyboard's click: the pointer's is its press let go
                                        onClick={(e) => {
                                            if (e.detail !== 0) return;
                                            const box =
                                                e.currentTarget.getBoundingClientRect();
                                            useCueAddStore.getState().open({
                                                kind,
                                                ids: plus.ids,
                                                rowKey: row.key,
                                                count: tail.end,
                                                length: Math.min(
                                                    tail.length,
                                                    counts - tail.end,
                                                ),
                                                anchor: {
                                                    x: box.left,
                                                    y: box.top,
                                                    width: box.width,
                                                    height: box.height,
                                                },
                                                again: true,
                                            });
                                            seekTo(tail.end);
                                        }}
                                    >
                                        <PlusIcon size={12} weight="bold" />
                                    </button>
                                    {more?.rowKey === row.key && (
                                        <span
                                            role="status"
                                            data-testid={`${testId}-more-label`}
                                            data-times={tail.runs + more.copies}
                                            className="rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute top-1/2 z-[9] -translate-y-1/2 border px-4 py-[1px] whitespace-nowrap shadow-sm"
                                            style={{
                                                left:
                                                    views[
                                                        tail.end +
                                                            more.copies *
                                                                tail.length
                                                    ]! *
                                                        ppb +
                                                    plusGap +
                                                    23,
                                            }}
                                        >
                                            {t("cues.add.timesInAll", {
                                                count: tail.runs + more.copies,
                                            })}
                                        </span>
                                    )}
                                </>
                            )}
                    </div>
                </div>
            );
        };
        body = (
            <>
                <div className="relative flex" style={{ height: HEADER }}>
                    <div
                        data-testid={`${testId}-header`}
                        data-rows-gutter=""
                        className={CELL_CLASS}
                        style={cellStyle}
                        onContextMenu={nameMenu.onContextMenu}
                    >
                        {nameMenu.menu}
                        {laneButton}
                        {hide}
                    </div>
                    <div
                        className="sticky z-[4] flex h-full w-max items-center gap-8 pl-8"
                        style={{ left: inset }}
                    >
                        <ViewSwitch
                            testId={testId}
                            view={model.view}
                            label={t("cues.rows.view.label")}
                            rows={t("cues.rows.view.rows")}
                            list={t("cues.rows.view.list")}
                            onChange={(next) =>
                                // The list is about who is selected, or everyone (UI-41);
                                // a block that stands for many cues opens it at itself
                                next === "list"
                                    ? openList(kind, {
                                          rowKey:
                                              selection.exact ??
                                              (selection.pinned.length > 0
                                                  ? SELECTED_KEY
                                                  : BAND_KEY),
                                          people: null,
                                      })
                                    : setView(kind, next)
                            }
                        />
                        {model.empty && model.view === "rows" && (
                            // No cue of this kind yet: how the first one is added
                            <span
                                data-testid={`${testId}-add-hint`}
                                className="text-micro text-text-subtitle whitespace-nowrap"
                            >
                                {t(
                                    touch
                                        ? "cues.rows.addHintTouch"
                                        : "cues.rows.addHint",
                                )}
                            </span>
                        )}
                    </div>
                </div>
                {model.view === "list" && show && history ? (
                    inOverlay(
                        <MovesList
                            // A list about someone else starts over: its find box and its scroll
                            key={`${target.rowKey}:${target.at ?? ""}:${target.people?.join(",") ?? ""}`}
                            kind={kind}
                            testId={testId}
                            target={target}
                            row={listRow(target.rowKey)}
                            sectionOf={sectionOf}
                            show={show}
                            roster={roster}
                            history={history}
                            kindWords={kindWords}
                            pages={pages}
                            marks={marks}
                            width={viewWidth}
                            height={listHeight(room)}
                            where={where}
                            onLine={(line) => {
                                // A held line also lists the later cues that set the same
                                // thing again: the line is the cue that started it
                                const started = line.cueIds.filter(
                                    (id) =>
                                        (cueAt(id) ?? line.from) <= line.from,
                                );
                                pickCues(
                                    started.length > 0 ? started : line.cueIds,
                                );
                                seekTo(line.from);
                            }}
                            onPickAll={pickCues}
                            onSelect={selectListed}
                        />,
                    )
                ) : (
                    <>
                        <div
                            className={clsx(
                                "relative flex",
                                !model.map && "hidden",
                            )}
                            style={{ height: mapHeight(mapRows.length, room) }}
                        >
                            <div
                                data-rows-gutter=""
                                className={CELL_CLASS}
                                style={cellStyle}
                            />
                            <div
                                className="sticky z-[4]"
                                style={{ left: inset }}
                            >
                                <RowsMap
                                    testId={testId}
                                    label={t("cues.rows.map.label", {
                                        lane: laneName,
                                    })}
                                    rows={mapRows}
                                    pages={pages}
                                    views={views}
                                    pixelsPerBeat={ppb}
                                    width={Math.max(viewWidth - inset, 40)}
                                    height={mapHeight(mapRows.length, room)}
                                    leadingInset={inset}
                                    viewportRef={geometry.viewportRef}
                                    toView={axis.toView}
                                    t={t}
                                />
                            </div>
                        </div>
                        {pinned &&
                            rowLine(
                                {
                                    key: SELECTED_KEY,
                                    kind: "selected",
                                    name: t("cues.rows.selected"),
                                    people: pinned.people,
                                    depth: 0,
                                    opens: 0,
                                    open: false,
                                    draws: true,
                                },
                                null,
                            )}
                        <div
                            ref={areaRef}
                            id={`${testId}-rows`}
                            data-testid={`${testId}-rows`}
                            data-rows={rows.length}
                            data-scroll={scrollTop}
                            className="relative overflow-y-clip"
                            style={{ height: visibleRows * ROW }}
                        >
                            {maxScroll > 0 && (
                                <div
                                    className="sticky z-[7] h-0"
                                    style={{ left: viewWidth - 10, width: 8 }}
                                >
                                    <div
                                        role="scrollbar"
                                        aria-label={t("cues.rows.scroll")}
                                        aria-orientation="vertical"
                                        aria-controls={`${testId}-rows`}
                                        aria-valuemin={0}
                                        aria-valuemax={maxScroll}
                                        aria-valuenow={scrollTop}
                                        tabIndex={0}
                                        data-testid={`${testId}-rows-scroll`}
                                        data-timeline-interactive=""
                                        className="bg-text/30 hover:bg-text/50 touch:before:absolute touch:before:-inset-x-18 touch:before:inset-y-0 touch:before:content-[''] absolute w-[6px] cursor-ns-resize touch-none rounded-full"
                                        style={{
                                            top:
                                                (scrollTop /
                                                    (rows.length * ROW)) *
                                                visibleRows *
                                                ROW,
                                            height:
                                                (visibleRows / rows.length) *
                                                visibleRows *
                                                ROW,
                                        }}
                                        onPointerDown={(e) => {
                                            e.stopPropagation();
                                            startScroll(
                                                e,
                                                -rows.length / visibleRows,
                                            );
                                        }}
                                        onKeyDown={(e) => {
                                            const step =
                                                e.key === "ArrowDown"
                                                    ? ROW
                                                    : e.key === "ArrowUp"
                                                      ? -ROW
                                                      : 0;
                                            if (step === 0) return;
                                            e.preventDefault();
                                            e.stopPropagation();
                                            setScrolled(
                                                Math.min(
                                                    Math.max(
                                                        scrollTop + step,
                                                        0,
                                                    ),
                                                    maxScroll,
                                                ),
                                            );
                                        }}
                                    />
                                </div>
                            )}
                            {rows
                                .slice(first, last)
                                .map((row, i) =>
                                    rowLine(row, (first + i) * ROW - scrollTop),
                                )}
                        </div>
                    </>
                )}
            </>
        );
    }

    const ghost = drag.drag;
    return (
        <div
            ref={rootRef}
            data-testid={testId}
            data-open={model.open || undefined}
            data-view={single ? undefined : model.view}
            data-consolidated={worked.current}
            className="border-stroke text-micro text-text absolute border-t"
            style={{
                top,
                left: -inset,
                width: geometry.width + inset,
                height: model.height,
            }}
            // A press on empty lane space goes on to the timeline, which moves the playhead or
            // scrubs as on the audio lane; the names, the buttons and the blocks keep theirs
            onPointerDown={(e) => {
                const target = e.target;
                const inside =
                    target instanceof Node && e.currentTarget.contains(target);
                if (
                    inside &&
                    target instanceof Element &&
                    !target.closest(
                        "button, [data-timeline-interactive], [data-rows-gutter]",
                    )
                )
                    pickCue(null);
                // A press in the lane's menus (drawn elsewhere in the page, but inside the lane
                // for React), on its names or its buttons is theirs, not the timeline's
                if (
                    !inside ||
                    (target instanceof Element &&
                        target.closest("button, [data-rows-gutter]"))
                )
                    e.stopPropagation();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
        >
            {body}
            {ghost && (
                <>
                    <div
                        aria-hidden
                        data-testid={`${testId}-drag`}
                        data-start={ghost.start}
                        data-end={ghost.end}
                        data-mode={ghost.mode}
                        className={clsx(
                            "rounded-4 pointer-events-none absolute z-[8] border border-dashed",
                            ghost.changes
                                ? "border-accent bg-accent/15"
                                : "border-text/40",
                        )}
                        style={{
                            left: inset + axis.toView(ghost.start) * ppb,
                            width: Math.max(
                                (axis.toView(ghost.end) -
                                    axis.toView(ghost.start)) *
                                    ppb -
                                    1,
                                3,
                            ),
                            top: ghost.top,
                            height: ghost.height,
                        }}
                    />
                    <span
                        role="status"
                        data-testid={`${testId}-drag-label`}
                        className="rounded-4 bg-bg-1 border-stroke text-sub text-text pointer-events-none absolute z-[60] -translate-y-full border px-4 py-[1px] whitespace-nowrap shadow-sm"
                        style={{
                            left: inset + axis.toView(ghost.start) * ppb,
                            top: ghost.top - 2,
                        }}
                    >
                        {ghost.mode === "move" || ghost.mode === "start"
                            ? translateOrCount(ghost.start, pageBoxes, t)
                            : t("cues.lane.forCounts", {
                                  count: Math.max(
                                      Math.round(ghost.end - ghost.start),
                                      0,
                                  ),
                              })}
                    </span>
                </>
            )}
            {menu && show && (
                <CueMenuAt
                    kind={kind}
                    x={menu.x}
                    y={menu.y}
                    cue={cueById.get(menu.cueId)}
                    heading={menu.heading}
                    onClose={() => setMenu(null)}
                />
            )}
        </div>
    );
});

/** A name in the names column: a row's, or the lane's own */
const NAME_CLASS =
    "hover:text-accent focus-visible:text-accent touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-10 touch:before:content-[''] relative flex h-full min-w-0 items-center gap-4 outline-hidden";

/**
 * A cell of the names column: it stays at the view's left edge as the timeline scrolls, over
 * whatever of the row has scrolled under it
 */
const CELL_CLASS =
    "bg-bg-1 border-stroke text-micro text-text sticky left-0 z-[5] flex h-full shrink-0 items-center gap-2 overflow-hidden border-r pr-4 whitespace-nowrap";

/**
 * Where a dragged cue would start, the count the ruler numbers there ("Page 2, count 8"), or its
 * count where no page names it
 */
function translateOrCount(
    spec: number,
    pageBoxes: readonly { start: number; end: number; name?: string }[],
    t: (key: string, params?: Record<string, string | number>) => string,
): string {
    const at = cueCountsWhere(spec, spec + 1, pageBoxes);
    return at
        ? translateTimelineText(at)
        : t("cues.lane.readoutCount", { count: spec });
}

/** The lane header's two-way switch: its rows on the timeline, or the exact-moves list */
function ViewSwitch({
    testId,
    view,
    label,
    rows,
    list,
    onChange,
}: {
    testId: string;
    view: RowsView;
    label: string;
    rows: string;
    list: string;
    onChange: (view: RowsView) => void;
}) {
    const side = (value: RowsView, text: string) => (
        <button
            type="button"
            role="radio"
            aria-checked={view === value}
            data-testid={`${testId}-view-${value}`}
            className={clsx(
                "text-micro touch:before:absolute touch:before:-inset-y-14 touch:before:inset-x-0 touch:before:content-[''] relative rounded-full px-8 leading-[14px] font-medium",
                view === value
                    ? "bg-bg-1 text-text shadow-sm"
                    : "text-text-subtitle hover:text-text",
            )}
            onClick={() => onChange(value)}
        >
            {text}
        </button>
    );
    return (
        <div
            role="radiogroup"
            aria-label={label}
            data-testid={`${testId}-view`}
            className="border-stroke bg-fg-2 flex items-center rounded-full border p-[1px]"
        >
            {side("rows", rows)}
            {side("list", list)}
        </div>
    );
}
