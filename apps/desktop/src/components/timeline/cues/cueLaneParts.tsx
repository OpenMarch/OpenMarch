/**
 * What the cue lanes share (fork #992, #993): their sizes, a finger's long press for a cue's
 * menu, a lane's name, and the width of a row's pinned name.
 */
import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
    type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { openToolbarTab } from "@/components/toolbar/openToolbarTab";
import {
    LANE_LABEL_INSET,
    LANE_LABEL_STICKY_CLASS,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import {
    canvasWindowCovers,
    getCanvasWindow,
} from "@/components/timeline/TimelineGeometry";
import { spaceStaysPlay } from "@/components/timeline/timelineHotkeys";
import {
    busyRow,
    busySpacing,
    busyStretches,
    BUSY_LEVELS,
    itemsInView,
    type BusyBand,
    type BusyRow,
    type BusySpacing,
    type BusyStretch,
} from "@/cues/busyBands";
import type { CueKind } from "@/cues/cueChoice";
import { CUES_ROW_MARK, cuesRowPath } from "@/cues/cuesRow";
import type { MoreRows } from "@/cues/kindRows";
import type { WhoName } from "@/cues/whoName";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";

export const HEADER = 20;
export const ROW = 20;
/** The strip under a lane's one row, for the marks of cues made for part of who it's about */
export const MARKS = 4;
export const EMPTY = 22;
export const PAD = 4;
/** A mouse press on a cue moves this far before it drags, as a move's clip does */
export const DRAG_SLOP_PX = 3;

/** How long a finger holds still on a cue to open its menu. */
const LONG_PRESS_MS = 500;
/** How far a finger may drift during a long press. */
const LONG_PRESS_SLOP = 10;

/**
 * A finger held still on a cue (a bar or a mark) opens its menu, as a right-click does. `start`
 * goes in the press handler, the rest on the element.
 */
export function useLongPressMenu(
    onMenu: (clientX: number, clientY: number) => void,
) {
    const press = useRef<{
        x: number;
        y: number;
        timer: ReturnType<typeof setTimeout>;
    } | null>(null);
    const end = () => {
        if (press.current) clearTimeout(press.current.timer);
        press.current = null;
    };
    return {
        start: (e: ReactPointerEvent<HTMLElement>) => {
            if (e.pointerType === "mouse") return;
            const { clientX, clientY } = e;
            end();
            press.current = {
                x: clientX,
                y: clientY,
                timer: setTimeout(() => {
                    press.current = null;
                    onMenu(clientX, clientY);
                }, LONG_PRESS_MS),
            };
        },
        handlers: {
            onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
                const p = press.current;
                if (
                    p &&
                    Math.hypot(e.clientX - p.x, e.clientY - p.y) >
                        LONG_PRESS_SLOP
                )
                    end();
            },
            onPointerUp: end,
            onPointerCancel: end,
            onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
                e.preventDefault();
                e.stopPropagation();
                end();
                onMenu(e.clientX, e.clientY);
            },
        },
    };
}

/** The room between a row's pinned name and a bar's own name, in px */
export const ROW_NAME_GAP = 4;

/**
 * A row's name is pinned at the lane's left edge, over the start of whatever bar is there (fork
 * #985). Its width, kept current, so a bar can pin its own name just past it: a cue at the show's
 * start, or one scrolled past, still shows its whole name. 0 where nothing measures (jsdom).
 */
export function useRowNameWidth<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const measure = () => setWidth(element.offsetWidth);
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return { ref, width };
}

/**
 * The part of a row's name that is a button. Drawn the row's height on a tablet too, so it doesn't
 * spill over the rows beside it; an invisible margin makes a finger's target 44 px tall
 */
export const NAME_BUTTON_CLASS =
    "hover:text-accent focus-visible:text-accent touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-12 touch:before:content-[''] relative flex h-full min-w-0 items-center gap-4 overflow-x-clip outline-hidden";

/**
 * A cue lane's name (docs/timeline/ui.md, UI-30): what the lane is and who its row is about
 * ("Equipment · Trumpet 12"), cut short where there's no room, and "+3" for the rows it would
 * unfold while it's closed. A click opens the lane's tab in the toolbar, which is what unfolds it.
 */
export function LaneNameButton({
    kind,
    testId,
    laneName,
    who,
    open,
    more,
    compact = false,
}: {
    kind: CueKind;
    /** The lane's test id: the button is `<testId>-name` */
    testId: string;
    laneName: string;
    /** Who the row is about, as the who button names them; null with nobody selected */
    who: WhoName | null;
    /**
     * The name is in a names column, which has no room for who: they are a dot and how many,
     * as the other lanes mark a selection, with the name in the tip and for a screen reader
     */
    compact?: boolean;
    /** The lane's tab is open in the toolbar, so its rows show */
    open: boolean;
    /** How many more rows it would unfold */
    more: number;
}) {
    const { t } = useTranslate();
    const folded = !open && more > 0;
    return (
        <Tip
            label={
                folded
                    ? t("cues.lane.moreRowsTip", {
                          lane: laneName,
                          count: more,
                      })
                    : t("cues.lane.openTab", { lane: laneName })
            }
        >
            <button
                type="button"
                data-testid={`${testId}-name`}
                aria-expanded={open}
                className={NAME_BUTTON_CLASS}
                onClick={() => openToolbarTab(kind)}
            >
                <span className="font-medium">{laneName}</span>
                {who && compact && (
                    <span
                        data-testid={`${testId}-who`}
                        title={who.name}
                        className="text-accent flex shrink-0 items-center gap-2"
                    >
                        <span
                            aria-hidden
                            className="bg-accent size-4 rounded-full"
                        />
                        <span className="sr-only">{who.name}</span>
                        <span aria-hidden={who.counted}>{who.count}</span>
                    </span>
                )}
                {who && !compact && (
                    <span
                        data-testid={`${testId}-who`}
                        className="before:text-text-subtitle flex min-w-0 items-center gap-4 before:content-['·']"
                    >
                        <span className="max-w-112 min-w-0 truncate">
                            {who.name}
                        </span>
                        {!who.counted && (
                            <span className="text-text-subtitle">
                                {who.count}
                            </span>
                        )}
                    </span>
                )}
                {folded && (
                    <span
                        data-testid={`${testId}-more`}
                        className="text-text-subtitle"
                    >
                        {t("cues.lane.moreRows", { count: more })}
                    </span>
                )}
            </button>
        </Tip>
    );
}

/**
 * Text in a bar that is drawn only where it fits whole (docs/timeline/ui.md, UI-33): never a
 * cut-off piece of a name. The holder is one line tall and wraps; `WholeOnlyStrut` goes first in
 * it, so a child too wide for the room left wraps onto a second line, which is out of sight. Each
 * child is decided on its own, in order: a bar's value name shows while its owner's doesn't fit.
 * `overflow: clip`, not `hidden`, so a pinned (sticky) name still follows the timeline's scroll.
 */
export const WHOLE_ONLY_CLASS =
    "flex h-full min-w-0 flex-wrap content-start items-center overflow-clip";
/** A child of a `WHOLE_ONLY_CLASS` holder: its own width, on one line */
export const WHOLE_ONLY_ITEM_CLASS = "shrink-0 whitespace-nowrap";
export function WholeOnlyStrut() {
    return <span aria-hidden className="h-full w-0 shrink-0" />;
}

/** What a lane draws of itself: the part of the row in view and some to either side, in px */
export interface LaneWindow {
    readonly left: number;
    readonly right: number;
}

/** Overscan either side of the view, as the timeline's canvases use: half a view, 128 px at least */
const overscanFor = (visibleWidth: number) =>
    Math.max(128, Math.round(visibleWidth / 2));

/**
 * The stretch of a lane to draw (UI-33): what the timeline's scroller shows of it and half a view
 * to either side, so a lane makes elements for what is in view and not for the whole show. It
 * follows the scroll as the timeline's canvases do (`getCanvasWindow`): drawn anew once the view
 * comes within half the overscan of an edge, not on every scrolled pixel. Null where the timeline
 * gives no scroller (a lane drawn on its own, as in a test): everything is drawn.
 */
export function useLaneWindow(
    geometry: Pick<
        TimelineBandGeometry,
        "viewportRef" | "leadingInset" | "width"
    >,
): LaneWindow | null {
    const { viewportRef, leadingInset, width } = geometry;
    // Until the scroller is measured: the start of the show, a screen wide
    const [span, setSpan] = useState<LaneWindow>(() => ({
        left: -leadingInset,
        right: typeof window === "undefined" ? 2048 : window.innerWidth * 1.5,
    }));
    const drawn = useRef<{ left: number; width: number } | null>(null);
    const latest = useRef({ leadingInset, width });
    latest.current = { leadingInset, width };
    const measure = useRef((force: boolean, sync: boolean) => {
        const viewport = viewportRef?.current;
        if (!viewport) return;
        // The lane's own px: x 0 is beat 0, `leadingInset` into the scroller's content
        const inset = latest.current.leadingInset;
        const layerWidth = latest.current.width + inset;
        const visible = {
            layerWidth,
            visibleLeft: viewport.scrollLeft,
            visibleWidth: viewport.clientWidth,
        };
        const overscan = overscanFor(visible.visibleWidth);
        if (
            !force &&
            drawn.current &&
            canvasWindowCovers(drawn.current, visible, overscan / 2)
        )
            return;
        const next = getCanvasWindow({ ...visible, overscan });
        drawn.current = next;
        const update = () =>
            setSpan((current) => {
                const left = next.left - inset;
                const right = next.left + next.width - inset;
                return current.left === left && current.right === right
                    ? current
                    : { left, right };
            });
        // A scroll is drawn in its own frame, before the paint, as the canvases are
        if (sync) flushSync(update);
        else update();
    });
    useLayoutEffect(() => {
        measure.current(true, false);
    }, [leadingInset, width]);
    useEffect(() => {
        const viewport = viewportRef?.current;
        if (!viewport) return;
        // The scroller's ref is set after a lane mounted with it: measure once it is there
        measure.current(true, false);
        const onScroll = () => measure.current(false, true);
        viewport.addEventListener("scroll", onScroll, { passive: true });
        let observer: ResizeObserver | undefined;
        if (typeof ResizeObserver !== "undefined") {
            observer = new ResizeObserver(() => measure.current(true, false));
            observer.observe(viewport);
        }
        return () => {
            viewport.removeEventListener("scroll", onScroll);
            observer?.disconnect();
        };
    }, [viewportRef]);
    return viewportRef ? span : null;
}

/** Whether `[left, right]` reaches into a lane's window; all of it does without one */
export const inLaneWindow = (
    view: LaneWindow | null,
    left: number,
    right: number,
): boolean => view === null || (right >= view.left && left <= view.right);

/**
 * Where the picked cues inside a band start, in px along the row, for the band's markers: of the
 * band's items in view, those `holds` says hold a picked cue. Undefined where there are none.
 */
export function pickedMarks(
    row: BusyRow,
    band: BusyBand,
    view: LaneWindow | null,
    holds: (item: number) => boolean,
): readonly number[] | undefined {
    const [from, to] = view
        ? itemsInView(row, view.left, view.right)
        : [0, row.items.length];
    const at: number[] = [];
    const last = Math.min(to - 1, band.last);
    for (let i = Math.max(from, band.first); i <= last; i++) {
        if (!holds(i)) continue;
        const x = row.items[i]!.left;
        if (at[at.length - 1] !== x) at.push(x);
    }
    return at.length > 0 ? at : undefined;
}

/** The spacing a row's things need in this layout (`busySpacing`): more for a finger */
export function useBusySpacing(turns = false): BusySpacing {
    const touch = useIsTouchMode();
    return useMemo(
        () => busySpacing(touch ? "touch" : "mouse", turns),
        [touch, turns],
    );
}

/**
 * Where spec beat `spec` is, in the timeline's own words: "Page 2 count 8" (as the turn popover
 * and a drag's tag say it), "Count 8" where no page names it, "Start of the show" at the start.
 */
export function useWhereText(
    show: { readonly countOfBeat: ReadonlyMap<number, number> } | null,
    beats: readonly { readonly id: number }[],
): (spec: number) => string {
    const { t } = useTranslate();
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    return (spec: number) => {
        const where = beatWhere(spec, pageBoxes);
        if (where) return translateTimelineText(where);
        const count = show?.countOfBeat.get(beats[spec]?.id ?? -1);
        return count === undefined || spec === 0
            ? t("cues.lane.readoutShowStart")
            : t("cues.lane.readoutCount", { count });
    };
}

/** How the cues in a band split who its row is about (`partsOf`) */
export interface BandParts {
    readonly parts: number;
    readonly each: boolean;
    /** How many the row is about */
    readonly of: number;
}

/**
 * A busy band's words (UI-33). `label` is drawn in it where it fits: how many changes, and in a
 * lane's one row how they split who it is about ("64 changes · Each of 48 differs"). `tip` is its
 * tooltip and name: the same, where it is, and what a click does. `about` is how its cues split
 * who the row is about, or, in a row whose bars each say whose they are, the one name all the
 * band's cues share ("64 changes · T1"): a band stands for those bars, so it says what they did.
 */
export function useBandWords(): {
    label: (band: BusyBand, about?: BandParts | string | null) => string;
    tip: (
        band: BusyBand,
        where: { from: string; to: string },
        zooms: boolean,
        about?: BandParts | string | null,
    ) => string;
} {
    const { t } = useTranslate();
    const touch = useIsTouchMode();
    return {
        label: (band, about) =>
            typeof about === "string"
                ? t("cues.lane.busyFor", {
                      changes: band.changes,
                      name: about,
                  })
                : about?.each
                  ? t("cues.lane.busyEach", {
                        changes: band.changes,
                        count: about.of,
                    })
                  : about && about.parts > 0
                    ? t("cues.lane.busyParts", {
                          changes: band.changes,
                          parts: about.parts,
                      })
                    : t("cues.lane.busyChanges", { count: band.changes }),
        tip: (band, where, zooms, about) => {
            const args = { changes: band.changes, ...where };
            const what =
                typeof about === "string"
                    ? t("cues.lane.busyWhereFor", { ...args, name: about })
                    : about?.each
                      ? t("cues.lane.busyWhereEach", {
                            ...args,
                            count: about.of,
                        })
                      : about && about.parts > 0
                        ? t("cues.lane.busyWhereParts", {
                              ...args,
                              parts: about.parts,
                          })
                        : t("cues.lane.busyWhere", args);
            if (!zooms) return what;
            return touch
                ? t("cues.lane.busyZoomTouch", { what })
                : t("cues.lane.busyZoom", { what });
        },
    };
}

/** Each level's share of the text color in a band's fill, in percent: darker where more changes */
const LEVEL_INK = [0, 13, 21, 31, 43] as const;
const inkOf = (level: number) =>
    `color-mix(in srgb, var(--color-text) ${LEVEL_INK[Math.max(1, Math.min(BUSY_LEVELS, level))]}%, transparent)`;

/** A band's fill: its stretches as one gradient with hard stops, so it is one element */
function bandFill(stretches: readonly BusyStretch[], lead: number): string {
    if (stretches.length === 0) return inkOf(1);
    if (stretches.length === 1) return inkOf(stretches[0]!.level);
    const stops = stretches.flatMap((stretch, i) => {
        const ink = inkOf(stretch.level);
        // The ends run on to the band's own, past what is in view
        const from = i === 0 ? "0px" : `${Math.round(stretch.from + lead)}px`;
        const to =
            i === stretches.length - 1
                ? "100%"
                : `${Math.round(stretch.to + lead)}px`;
        return [`${ink} ${from}`, `${ink} ${to}`];
    });
    return `linear-gradient(to right, ${stops.join(", ")})`;
}

/** How far a band is drawn either side of its first and last start, in px */
export interface BandPad {
    readonly before: number;
    readonly after: number;
}
const NO_PAD: BandPad = { before: 0, after: 0 };
/** A band is drawn at least this wide, in px, so three marks in a few px can still be pressed */
const BAND_MIN_WIDTH = 12;

/**
 * A busy band (UI-33): one strip where a row's bars, marks or diamonds are too close to draw,
 * darker where more changes. With `onZoom` it is a button: a click, a tap or Enter zooms the
 * timeline in about the count pressed, and nothing else (no pick, no drag, no menu; the playhead
 * stays). Space stays Play, as on the timeline's other controls. Its words show where they fit
 * whole; its tooltip and name always say them.
 */
export function BusyBandView({
    testId,
    band,
    stretches,
    top,
    height,
    pad = NO_PAD,
    label,
    tip,
    nameInset = 0,
    solid = false,
    thin = false,
    picked,
    onZoom,
}: {
    /** The lane's test id: the band is `<testId>-band` */
    testId: string;
    band: BusyBand;
    /** How dark it is along what is in view (`busyStretches`) */
    stretches: readonly BusyStretch[];
    top: number;
    height: number;
    pad?: BandPad;
    /** Its words, drawn where they fit whole; null for none (a thin band) */
    label: string | null;
    tip: string;
    /** How wide the row's pinned name is: the band's words keep clear of it */
    nameInset?: number;
    /** Drawn over the row's name, on a solid ground (`drawsOverName`) */
    solid?: boolean;
    /** The strip of a row's marks: a few px tall, with no words */
    thin?: boolean;
    /** Where the picked cues inside it start, in px along the row */
    picked?: readonly number[];
    /** Zooms in about `x`, px along the row, the pointer at `clientX`; absent: not a button */
    onZoom?: (x: number, clientX: number) => void;
}) {
    const ref = useRef<HTMLElement | null>(null);
    const left = band.left - pad.before;
    const width = Math.max(
        band.right + pad.after - left,
        thin ? 4 : BAND_MIN_WIDTH,
    );
    const style: CSSProperties = {
        left,
        width,
        top,
        height,
        background: bandFill(stretches, pad.before),
        ...(solid && { backgroundColor: "var(--color-bg-1)" }),
    };
    const className = clsx(
        "absolute block p-0 text-left outline-hidden",
        thin
            ? "rounded-full before:absolute before:inset-x-0 before:-inset-y-4 before:content-['']"
            : "rounded-4 border-text/25 border",
        solid && "z-[6]",
        onZoom &&
            clsx(
                "focus-visible:ring-accent cursor-zoom-in transition-colors duration-150 focus-visible:ring-2",
                thin
                    ? "hover:ring-accent touch:before:-inset-y-12 hover:ring-1"
                    : "hover:border-accent focus-visible:border-accent",
            ),
    );
    const inside = (
        <>
            {label !== null && !thin && (
                // Pinned past the row's name as a bar's own name is, and never out of the band
                <span
                    className={clsx(
                        WHOLE_ONLY_CLASS,
                        "pointer-events-none sticky w-fit max-w-full px-2",
                    )}
                    style={{
                        left: `calc(${LANE_LABEL_INSET} + ${nameInset + ROW_NAME_GAP}px)`,
                        marginLeft: Math.max(
                            0,
                            nameInset + ROW_NAME_GAP - left - 1,
                        ),
                    }}
                >
                    <WholeOnlyStrut />
                    <span
                        data-testid={`${testId}-band-label`}
                        className={clsx(
                            WHOLE_ONLY_ITEM_CLASS,
                            "bg-bg-1 text-micro text-text border-stroke rounded-full border px-6 leading-[12px] font-medium",
                        )}
                    >
                        {label}
                    </span>
                </span>
            )}
            {picked?.map((x) => (
                // A picked cue in the band stays picked: a line in the pick's color at its start
                <span
                    key={x}
                    data-testid={`${testId}-band-picked`}
                    aria-hidden
                    className="bg-accent ring-bg-1 pointer-events-none absolute -inset-y-1 w-3 rounded-full ring-1"
                    style={{ left: Math.round(x - left) - 2 }}
                />
            ))}
        </>
    );
    const shared = {
        "data-testid": `${testId}-band`,
        "data-changes": band.changes,
        "data-cues": band.cues,
        "data-from": band.fromCount,
        "data-to": band.toCount,
        "data-thin": thin || undefined,
        title: tip,
        "aria-label": tip,
        className,
        style,
    };
    if (!onZoom)
        return (
            <div
                ref={ref as RefObject<HTMLDivElement>}
                role="img"
                {...shared}
                onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                }}
            >
                {inside}
            </div>
        );
    /** Where a press at `clientX` is along the row, in px */
    const rowX = (clientX: number) => {
        const rect = ref.current?.getBoundingClientRect();
        return rect ? left + (clientX - rect.left) : band.left;
    };
    return (
        <button
            ref={ref as RefObject<HTMLButtonElement>}
            type="button"
            {...shared}
            // Its Enter is its own (not the app's Enter); Space stays Play
            data-timeline-own-keys="true"
            // A long press explains it, as the app does for any control; it opens no menu
            onKeyDown={spaceStaysPlay}
            onKeyUp={spaceStaysPlay}
            // The press is the band's: the timeline neither seeks nor scrubs under it, and the
            // picked cue and the selection stay
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onClick={(e) => {
                e.stopPropagation();
                // From the keyboard there is no pointer: about the middle of what shows of it
                if (e.detail === 0) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const from = Math.max(rect.left, 0);
                    const to = Math.min(rect.right, window.innerWidth);
                    const middle = (from + to) / 2;
                    onZoom(rowX(middle), middle);
                    return;
                }
                onZoom(rowX(e.clientX), e.clientX);
            }}
        >
            {inside}
        </button>
    );
}

/** How tall a tick in the row that sums up the rest is, in px */
const MORE_TICK = 8;

/**
 * The last row of an unfolded lane that has more parts than it draws (UI-33): "+41 more", and
 * where the cues of all those parts start, as one row. A small tick on each such count where
 * there is room, a busy band where there isn't. Nothing in it is a cue to pick: a band zooms,
 * and selecting fewer performers shows each part. Its name is no button; its tooltip says how to
 * see each.
 */
export function MoreRow({
    testId,
    more,
    xOf,
    spacing,
    view,
    whereOf,
    indent = 0,
    nameClassName,
    onZoom,
}: {
    /** The lane's test id: the row is `<testId>-more-rows` */
    testId: string;
    more: MoreRows;
    /** Where a count is along the lane, in px */
    xOf: (count: number) => number;
    spacing: BusySpacing;
    /** What is in view of the lane; null draws all of it */
    view: LaneWindow | null;
    /** Where a count is, in the timeline's words */
    whereOf: (count: number) => string;
    /** How far the name is set in from the lane's own, in px */
    indent?: number;
    nameClassName: string;
    onZoom?: (row: BusyRow, busy: BusyBand, x: number, clientX: number) => void;
}) {
    const { t } = useTranslate();
    const rowName = useRowNameWidth<HTMLDivElement>();
    const bandWords = useBandWords();
    const row = useMemo(
        () =>
            busyRow(
                more.changes.map((change) => {
                    const x = xOf(change.count);
                    return {
                        left: x,
                        right: x,
                        count: change.count,
                        cues: change.cues,
                    };
                }),
                spacing,
            ),
        [more, xOf, spacing],
    );
    const ticks = useMemo(() => {
        const xs: number[] = [];
        const [from, to] = view
            ? itemsInView(row, view.left, view.right)
            : [0, row.items.length];
        for (let i = from; i < to; i++)
            if (row.bandOf[i] === -1) xs.push(row.items[i]!.left);
        return cuesRowPath(xs, {
            pixelsPerBeat: 1,
            top: (ROW - MORE_TICK) / 2,
            height: MORE_TICK,
        });
    }, [row, view]);
    const last = row.items[row.items.length - 1]?.left ?? 0;
    return (
        <div
            data-testid={`${testId}-more-rows`}
            data-rows={more.rows}
            className="relative"
            style={{ height: ROW }}
        >
            {row.bands
                .filter((busy) => inLaneWindow(view, busy.left, busy.right))
                .map((busy) => (
                    <BusyBandView
                        key={`band-${busy.fromCount}-${busy.toCount}`}
                        testId={testId}
                        band={busy}
                        stretches={busyStretches(
                            row.items,
                            busy,
                            spacing,
                            view?.left ?? -Infinity,
                            view?.right ?? Infinity,
                        )}
                        top={2}
                        height={ROW - 4}
                        pad={{ before: 0, after: CUES_ROW_MARK }}
                        label={bandWords.label(busy)}
                        tip={bandWords.tip(
                            busy,
                            {
                                from: whereOf(busy.fromCount),
                                to: whereOf(busy.toCount),
                            },
                            onZoom !== undefined,
                        )}
                        nameInset={indent + rowName.width}
                        onZoom={
                            onZoom
                                ? (x, clientX) => onZoom(row, busy, x, clientX)
                                : undefined
                        }
                    />
                ))}
            <svg
                aria-hidden
                className="pointer-events-none absolute top-0 left-0"
                width={Math.max(0, last) + CUES_ROW_MARK}
                height={ROW}
            >
                <path
                    data-testid={`${testId}-more-rows-ticks`}
                    d={ticks}
                    className="fill-text-subtitle"
                />
            </svg>
            <div
                className={clsx(
                    "z-[5] flex w-fit items-center",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={{ height: ROW, marginLeft: indent }}
            >
                <Tip label={t("cues.lane.morePartsTip", { count: more.rows })}>
                    <div
                        ref={rowName.ref}
                        data-testid={`${testId}-more-rows-name`}
                        className={nameClassName}
                    >
                        {t("cues.lane.moreParts", { count: more.rows })}
                    </div>
                </Tip>
            </div>
        </div>
    );
}
