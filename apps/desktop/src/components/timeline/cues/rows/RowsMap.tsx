/**
 * The whole-show map above a lane's rows (docs/timeline/ui.md, UI-39): one thin line per row the
 * lane shows, one cell per page, darker where more happens (`mapLevels`: together, in groups, a
 * ripple or many parts). It always spans the whole show, whatever the zoom. A box shows the
 * counts the timeline has in view; a click or a drag on the map moves the view there. The
 * playhead is a tick.
 *
 * The box and the tick are moved by hand, on the scroll and from the playhead's own store: the
 * map never draws its rows again for either.
 */
import {
    memo,
    useEffect,
    useLayoutEffect,
    useRef,
    type RefObject,
} from "react";
import type { MapLevel } from "@/cues/consolidate";
import { MAP_ALPHA, spanAt, type CountSpan } from "@/cues/rows/map";
import type { Translate } from "@/cues/rows/words";
import { getLivePlaybackPosition } from "@/components/timeline/audio/AudioPlayer";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";

/** A map line's height, and the most the lines take together for each row of room, in px */
const LINE = 3;
const LINES_PER_ROOM = 4;
const PAD = 3;

/**
 * The map's height for `rows` lines, in px, in a lane with room for `room` rows: a short window
 * keeps its height for the field, so the map's lines get thinner there, never the map taller.
 */
export const mapHeight = (rows: number, room: number): number =>
    Math.min(room * LINES_PER_ROOM, Math.max(2, rows) * LINE) + 2 * PAD;

export interface MapRow {
    readonly key: string;
    /** The row's name with its head count, for a cell's tooltip */
    readonly name: string;
    readonly levels: readonly MapLevel[];
}

const LEVEL_WORDS = {
    1: "cues.rows.map.together",
    2: "cues.rows.map.groups",
    3: "cues.rows.map.busy",
} as const;

export const RowsMap = memo(function RowsMap({
    testId,
    label,
    rows,
    pages,
    views,
    pixelsPerBeat,
    width,
    height,
    leadingInset,
    viewportRef,
    toView,
    t,
}: {
    testId: string;
    /** Its accessible name */
    label: string;
    rows: readonly MapRow[];
    pages: readonly CountSpan[];
    /** Each count's place on the view axis, in beats */
    views: Float64Array;
    pixelsPerBeat: number;
    /** The map's width and height (`mapHeight`), in px */
    width: number;
    height: number;
    /** The room the timeline keeps left of beat 0, in px: the rows' names */
    leadingInset: number;
    viewportRef?: RefObject<HTMLElement | null>;
    /** A timeline beat on the view axis */
    toView: (spec: number) => number;
    t: Translate;
}) {
    const rootRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const boxRef = useRef<HTMLDivElement>(null);
    const end = views[views.length - 1] ?? 0;
    const line = (height - 2 * PAD) / Math.max(rows.length, 1);
    /** A count's place along the map, in px */
    const xOf = (count: number) =>
        end > 0 ? (views[Math.min(count, views.length - 1)]! / end) * width : 0;

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        // jsdom has no canvas, and says so loudly
        if (!canvas || navigator.userAgent.includes("jsdom")) return;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const style = getComputedStyle(canvas);
        const text = style.getPropertyValue("--color-text").trim();
        ctx.scale(ratio, ratio);
        ctx.clearRect(0, 0, width, height);
        rows.forEach((row, r) => {
            const y = PAD + r * line;
            const tall = Math.max(line - (line >= 2 ? 0.5 : 0), 0.75);
            pages.forEach((page, p) => {
                const level = row.levels[p] ?? 0;
                const x = xOf(page.from);
                const wide = Math.max(xOf(page.to) - x - 0.5, 0.5);
                // In the text color, not the accent: it is a map of where things happen, and
                // must not read as the cues themselves (UI-41)
                ctx.globalAlpha = level === 0 ? 0.04 : MAP_ALPHA[level];
                ctx.fillStyle = text || "#888";
                ctx.fillRect(x, y, wide, tall);
            });
        });
        ctx.globalAlpha = 1;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, pages, views, width, height]);

    // The box: what the timeline shows, kept in step with its scroll
    useLayoutEffect(() => {
        const viewport = viewportRef?.current;
        const box = boxRef.current;
        if (!viewport || !box) return;
        const place = () => {
            const total = end * pixelsPerBeat;
            if (total <= 0) return;
            const shown = Math.max(viewport.clientWidth - leadingInset, 0);
            const left = Math.min(viewport.scrollLeft / total, 1) * width;
            const wide = Math.min(shown / total, 1) * width;
            box.style.left = `${left}px`;
            box.style.width = `${Math.max(Math.min(wide, width - left), 3)}px`;
        };
        place();
        viewport.addEventListener("scroll", place, { passive: true });
        const observer =
            typeof ResizeObserver === "undefined"
                ? undefined
                : new ResizeObserver(place);
        observer?.observe(viewport);
        return () => {
            viewport.removeEventListener("scroll", place);
            observer?.disconnect();
        };
    }, [viewportRef, end, pixelsPerBeat, width, leadingInset]);

    /** Moves the timeline's view so the count under `clientX` is in its middle */
    const moveViewTo = (clientX: number) => {
        const viewport = viewportRef?.current;
        const root = rootRef.current;
        if (!viewport || !root || width <= 0) return;
        const at = (clientX - root.getBoundingClientRect().left) / width;
        const total = end * pixelsPerBeat;
        const shown = Math.max(viewport.clientWidth - leadingInset, 0);
        viewport.scrollLeft = Math.max(0, at * total - shown / 2);
    };

    /** The tooltip for the cell under the pointer: the row, the page, and what happens there */
    const describe = (clientX: number, clientY: number) => {
        const root = rootRef.current;
        if (!root) return;
        const rect = root.getBoundingClientRect();
        const r = Math.floor((clientY - rect.top - PAD) / line);
        const row = rows[r];
        const beat = ((clientX - rect.left) / width) * end;
        // The count whose place is nearest under the pointer
        let lo = 0;
        let hi = views.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (views[mid]! <= beat) lo = mid;
            else hi = mid - 1;
        }
        const p = spanAt(pages, lo);
        const level = row?.levels[p] ?? 0;
        const page = pages[p]?.name;
        root.title =
            row && level !== 0 && page !== undefined
                ? t("cues.rows.map.cell", {
                      row: row.name,
                      page,
                      what: t(LEVEL_WORDS[level]),
                  })
                : t("cues.rows.map.hint");
    };

    return (
        <div
            ref={rootRef}
            role="img"
            aria-label={label}
            data-testid={`${testId}-map`}
            data-timeline-interactive=""
            data-rows={rows.map((row) => row.key).join("|")}
            data-levels={rows.map((row) => row.levels.join("")).join("|")}
            title={t("cues.rows.map.hint")}
            className="bg-bg-1 relative cursor-pointer touch-none overflow-hidden"
            style={{ width, height }}
            onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture?.(e.pointerId);
                moveViewTo(e.clientX);
            }}
            onPointerMove={(e) => {
                if (e.buttons === 1 || e.pointerType !== "mouse")
                    moveViewTo(e.clientX);
                else describe(e.clientX, e.clientY);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            <canvas
                ref={canvasRef}
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{ width, height }}
            />
            <div
                ref={boxRef}
                aria-hidden
                data-testid={`${testId}-map-view`}
                className="border-text/70 bg-text/5 rounded-4 pointer-events-none absolute inset-y-0 border"
            />
            <MapPlayhead
                testId={testId}
                toView={toView}
                end={end}
                width={width}
            />
        </div>
    );
});

/**
 * The playhead on the map: a tick. It reads the playhead itself and moves its own element, so
 * the map (and the lane's rows) aren't drawn again while the show plays or the playhead moves.
 */
function MapPlayhead({
    testId,
    toView,
    end,
    width,
}: {
    testId: string;
    toView: (spec: number) => number;
    end: number;
    width: number;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const paused = useTimelineSelectionStore(displayedBeat);
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const grid = useTimingObjects()?.countGrid;
    const place = (beat: number) => {
        if (!ref.current || end <= 0) return;
        const x = Math.min(Math.max(toView(beat) / end, 0), 1) * width;
        ref.current.style.transform = `translateX(${x}px)`;
    };
    useLayoutEffect(() => {
        if (!isPlaying) place(paused);
    });
    useEffect(() => {
        if (!isPlaying || !grid) return;
        let frame = 0;
        const tick = () => {
            place(grid.beatAtTime(getLivePlaybackPosition()));
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isPlaying, grid, end, width]);
    return (
        <div
            ref={ref}
            aria-hidden
            data-testid={`${testId}-map-playhead`}
            className="bg-text pointer-events-none absolute inset-y-0 left-0 w-[1px]"
        />
    );
}
