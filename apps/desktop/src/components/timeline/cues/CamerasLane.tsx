/**
 * The Cameras lane (ADR 0021; fork #1519): cuts between the 3D View's own cameras, in Preview's
 * timeline under the pages. Camera work happens in Preview, where the drill is locked; cuts are the
 * one thing Preview changes.
 *
 * - Each cut is a bar from its count to the next cut (or the show's end), named for its camera. A
 *   cut whose camera the venue no longer has reads "Missing camera"; the 3D View plays a wide shot
 *   there.
 * - **Cut to camera** in the lane's header lists the venue's cameras and cuts to one at the paused
 *   playhead's count.
 * - Drag a cut sideways to move it to another count, as a cue moves: whole counts, pulled to page
 *   lines, measures and the playhead (Alt drags free of them). Each drag is one undo step. It goes
 *   as far as the timeline draws; past the stored counts, the drop stores the counts up to it.
 * - Click a cut to pick it and select its counts. Right-click or long-press it for **Change
 *   camera** and **Delete cut**.
 * - A press on empty lane space is the timeline's, as on the cue lanes: it moves the playhead.
 */
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import {
    useEffect,
    useMemo,
    useRef,
    useState,
    type PointerEvent as ReactPointerEvent,
} from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
    CaretDownIcon,
    CaretRightIcon,
    VideoCameraIcon,
    WarningIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import {
    notifyManager,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import {
    LANE_LABEL_STICKY_CLASS,
    type TimelineBand,
    type TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    SUBMENU_TRIGGER_EVENTS,
    TIMELINE_MENU_CONTENT_CLASS,
} from "@/components/timeline/TimelineRangeMenu";
import {
    clamp,
    isPageSnapDisabled,
} from "@/components/timeline/TimelineGeometry";
import { snapEdgeBeat } from "@/components/timeline/timelineEdgeSnap";
import { fingerDragSlop } from "@/components/timeline/timelineGestures";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import {
    cameraCutsQueryOptions,
    editCameraCutsMutationOptions,
    type CameraCutEdit,
} from "@/hooks/queries/useCameraCuts";
import {
    CUT_TRANSITIONS,
    DEFAULT_TRANSITION_COUNTS,
    type CameraCut,
    type CutTransition,
} from "@/db-functions/cameraCuts";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import {
    useDirectorMode,
    useDirectorModeStore,
} from "@/cameraLane/directorModeStore";
import { playheadCueBeat } from "@/cues/useCueCommands";
import {
    useVenueCameraNames,
    type LaneCamera,
} from "@/cameraLane/useVenueCameraNames";
import {
    cameraLaneBars,
    withCutMoved,
    type CameraLaneBar,
} from "@/cameraLane/cameraLaneModel";
import {
    DRAG_SLOP_PX,
    EMPTY,
    HEADER,
    PAD,
    ROW,
    useLongPressMenu,
} from "./cueLaneParts";
import { useLaneBeats } from "./useLaneBeats";

/** Each transition's name. */
const TRANSITION_NAME = {
    cut: "cameraLane.transition.cut",
    smooth: "cameraLane.transition.smooth",
    crossfade: "cameraLane.transition.crossfade",
    dip: "cameraLane.transition.dip",
} as const satisfies Record<CutTransition, string>;

/** The lane's height: its header, then its row of cuts or the empty hint. */
export function camerasLaneHeight(cutCount: number): number {
    return HEADER + (cutCount === 0 ? EMPTY : ROW) + PAD;
}

/**
 * The Cameras lane as Preview's timeline `lanes` (camera work happens in Preview, where the drill
 * is locked), or undefined while it isn't shown.
 */
export function useCamerasLaneBand(): TimelineBand | undefined {
    // Director Mode shows it, unless hidden from its camera list
    const director = useDirectorMode();
    const laneShown = useDirectorModeStore((s) => s.shown.lane);
    const shown = director && laneShown;
    const ready = useDatabaseReady();
    const { data: cuts } = useQuery({
        ...cameraCutsQueryOptions(),
        enabled: ready && shown,
    });
    const beats = useTimingObjects()?.beats;
    const cutCount = cuts?.length ?? 0;
    return useMemo(
        () =>
            shown && beats
                ? {
                      height: camerasLaneHeight(cutCount),
                      takesPresses: true,
                      render: (geometry: TimelineBandGeometry) => (
                          <CamerasLaneView
                              geometry={geometry}
                              cuts={cuts ?? []}
                              beats={beats}
                          />
                      ),
                  }
                : undefined,
        [shown, beats, cuts, cutCount],
    );
}

type CutMenu = { x: number; y: number; cutId: number };
/**
 * A cut being dragged, and the spec beat it would land on (null while it would stay). A spec beat,
 * not an id: a drop past the stored counts gives the count there a stored id. `written` once the
 * drop is saved and the cuts are read again.
 */
type CutDrag = { cutId: number; to: number | null; written?: true };

export function CamerasLaneView({
    geometry,
    cuts,
    beats: storedBeats,
}: {
    geometry: TimelineBandGeometry;
    cuts: readonly CameraCut[];
    beats: readonly { id: number; duration: number; position: number }[];
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    // As cues: cuts don't move while the show plays
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const { mutate: edit, mutateAsync: editAsync } = useMutation(
        editCameraCutsMutationOptions(queryClient),
    );
    const venue = useVenueCameraNames(true);
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const [picked, setPicked] = useState<number | null>(null);
    // One pick across lanes: picking a cut lets go of a picked cue, so cue keys don't act on it
    const pickCut = (cutId: number) => {
        useCueSelectionStore.getState().pick(null);
        setPicked(cutId);
    };
    const [menu, setMenu] = useState<CutMenu | null>(null);
    const [drag, setDrag] = useState<CutDrag | null>(null);
    const [lengthDragState, setLengthDrag] = useState<{
        cutId: number;
        counts: number;
    } | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const ppb = geometry.pixelsPerBeat;
    // Past the stored counts too, to the end of what the timeline draws: that last line included,
    // and spec beats are one ahead of the timeline's
    const beats = useLaneBeats(storedBeats, geometry.beatCount + 2);
    const { axis, specOf } = useMemo(
        () => ({
            axis: createTimelineBeatAxis(beats),
            specOf: new Map(beats.map((b, i) => [b.id, i])),
        }),
        [beats],
    );
    const xOf = (spec: number) => axis.toView(spec) * ppb;
    const dragTo = drag?.to != null ? beats[drag.to] : undefined;
    const shownCuts =
        drag && dragTo ? withCutMoved(cuts, drag.cutId, dragTo.id) : cuts;
    // The counts a drop stores can be read after the cuts are: the cut stays drawn where it was
    // dropped until its count is there
    useEffect(() => {
        if (!drag?.written) return;
        const cut = cuts.find((c) => c.id === drag.cutId);
        if (!cut || specOf.has(cut.beatId)) setDrag(null);
    }, [drag, cuts, specOf]);
    const bars = cameraLaneBars({
        cuts: shownCuts,
        specOf,
        // The last cut's bar ends with the stored counts, or a count after one dragged past them
        beatCount: Math.max(
            storedBeats.length,
            drag?.to != null ? drag.to + 1 : 0,
        ),
        cameras: venue.cameras,
    });
    const barName = (bar: CameraLaneBar) =>
        bar.missing
            ? t("cameraLane.missingCamera")
            : (bar.name ?? bar.cameraId ?? "");
    const pausedReason = isPlaying ? t("cameraLane.reason.paused") : null;

    const run = (change: CameraCutEdit) => edit(change);

    /** A transition's length being dragged, in counts */
    const lengthDrag = lengthDragState;
    /**
     * Bar `i`'s transition on the lane, in spec beats: a fade before its count (never before the
     * cut before it), a move after (ending where the next cut's fade starts, as `timedCuts`), how
     * many counts it takes and the most it can. Null for a cut, or the first cut.
     */
    const spanOf = (i: number) => {
        const bar = bars[i]!;
        const cut = shownCuts.find((c) => c.id === bar.cutId);
        const kind = cut?.transition ?? "cut";
        const counts =
            lengthDrag?.cutId === bar.cutId
                ? lengthDrag.counts
                : (cut?.transitionCounts ?? 0);
        if (i === 0 || kind === "cut" || counts <= 0) return null;
        const fadeStart = (j: number) => {
            const into = shownCuts.find((c) => c.id === bars[j]!.cutId);
            const fades =
                into?.transition === "crossfade" || into?.transition === "dip";
            const intoCounts =
                lengthDrag?.cutId === bars[j]!.cutId
                    ? lengthDrag.counts
                    : (into?.transitionCounts ?? 0);
            return fades
                ? Math.max(bars[j - 1]!.from, bars[j]!.from - intoCounts)
                : bars[j]!.from;
        };
        if (kind === "smooth") {
            const end = Math.min(
                bar.to,
                i + 1 < bars.length ? fadeStart(i + 1) : Infinity,
            );
            return {
                kind,
                counts,
                from: bar.from,
                to: Math.min(end, bar.from + counts),
                max: Math.max(1, end - bar.from),
            };
        }
        return {
            kind,
            counts,
            from: fadeStart(i),
            to: bar.from,
            max: Math.max(1, bar.from - bars[i - 1]!.from),
        };
    };

    /**
     * Dragging a transition's far edge: whole counts, from 1 to as far as the next cut (a move) or
     * back to the cut before (a fade). The 3D View previews it at each length; letting go sets it,
     * one undo step.
     */
    const startLengthDrag = (
        e: ReactPointerEvent<HTMLElement>,
        bar: CameraLaneBar,
        span: NonNullable<ReturnType<typeof spanOf>>,
    ) => {
        if (isPlaying || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const start = span.counts;
        const sign = span.kind === "smooth" ? 1 : -1;
        let counts = start;
        const show = (next: number) => {
            counts = next;
            setLengthDrag({ cutId: bar.cutId, counts });
            useDirectorModeStore.getState().setPreview({
                cutId: bar.cutId,
                transition: span.kind,
                durationMs: transitionMs(
                    storedBeats,
                    bar.beatId,
                    span.kind,
                    counts,
                ),
            });
        };
        show(start);
        const onMove = (ev: PointerEvent) =>
            show(
                Math.min(
                    span.max,
                    Math.max(
                        1,
                        Math.round(
                            start + (sign * (ev.clientX - startX)) / ppb,
                        ),
                    ),
                ),
            );
        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            setLengthDrag(null);
            useDirectorModeStore.getState().setPreview(null);
            if (counts !== start)
                run({
                    kind: "setTransition",
                    cutId: bar.cutId,
                    transition: span.kind,
                    counts,
                });
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
    };

    /**
     * The keys on a transition's edge, as on a slider: arrows add or take a count (right and up
     * add), Page Up and Down four, Home and End the shortest and longest. Each press is one undo
     * step. Returns whether the key was one of these.
     */
    const lengthKey = (
        key: string,
        bar: CameraLaneBar,
        span: NonNullable<ReturnType<typeof spanOf>>,
    ): boolean => {
        const steps: Record<string, number> = {
            ArrowRight: 1,
            ArrowUp: 1,
            ArrowLeft: -1,
            ArrowDown: -1,
            PageUp: 4,
            PageDown: -4,
        };
        const wanted =
            key === "Home"
                ? 1
                : key === "End"
                  ? span.max
                  : steps[key] !== undefined
                    ? span.counts + steps[key]
                    : null;
        if (wanted === null) return false;
        const counts = Math.min(span.max, Math.max(1, wanted));
        if (counts !== span.counts)
            run({
                kind: "setTransition",
                cutId: bar.cutId,
                transition: span.kind,
                counts,
            });
        return true;
    };

    const openMenu = (cutId: number, clientX: number, clientY: number) => {
        const rect = rootRef.current?.getBoundingClientRect();
        if (!rect) return;
        pickCut(cutId);
        setMenu({ x: clientX - rect.left, y: clientY - rect.top, cutId });
    };

    /**
     * A press on a cut, as on a cue: past the slop it drags, pulled to page lines, measures and the
     * paused playhead (Alt: any count), and on release it moves the cut as one undo step. Short of
     * the slop it's a click: it picks the cut and selects its counts.
     */
    const startDrag = (
        e: ReactPointerEvent<HTMLElement>,
        bar: CameraLaneBar,
    ) => {
        if (isPlaying || e.button !== 0) return;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const startX = e.clientX;
        const slop = fingerDragSlop(e.pointerType, DRAG_SLOP_PX);
        const at = bar.from;
        const playhead = axis.toView(
            useTimelineSelectionStore.getState().playheadBeat,
        );
        let dragging = false;
        let landed = at;
        const landAt = (ev: PointerEvent) => {
            const view = axis.toView(at);
            const offset = (ev.clientX - startX) / ppb;
            const delta =
                snapEdgeBeat({
                    beat: view + offset,
                    pageBeats: geometry.pageBeats ?? geometry.snapBeats,
                    downbeats: geometry.downbeats ?? [],
                    playheadBeat: playhead,
                    pixelsPerBeat: ppb,
                    snapDisabled: isPageSnapDisabled(ev),
                    from: view,
                }) - view;
            // Home and the first count are one moment: a cut goes no earlier than count 1
            return at + clamp(delta, 1 - at, beats.length - 1 - at);
        };
        const onMove = (ev: PointerEvent) => {
            if (ev.pointerId !== e.pointerId) return;
            if (!dragging && Math.abs(ev.clientX - startX) < slop) return;
            dragging = true;
            landed = landAt(ev);
            setDrag({
                cutId: bar.cutId,
                to: landed === at ? null : landed,
            });
        };
        const done = (commit: boolean) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            if (commit && !dragging && !e.ctrlKey && !e.metaKey)
                geometry.onSelectRange?.({
                    startBeatIndex: axis.toView(bar.from),
                    endBeatIndex: axis.toView(bar.to),
                });
            if (!dragging || !commit || landed === at) {
                setDrag(null);
                return;
            }
            // The preview stays as dropped until the cuts reload. A drag begun since keeps its own
            const dropped: CutDrag = { cutId: bar.cutId, to: landed };
            setDrag(dropped);
            // In the queries' own queue, so the lane has the cuts read again by then
            const written = () =>
                notifyManager.schedule(() =>
                    setDrag((now) =>
                        now === dropped ? { ...dropped, written: true } : now,
                    ),
                );
            editAsync({
                kind: "move",
                cutId: bar.cutId,
                beatId: beats[landed]!.id,
            }).then(written, written);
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

    /** Where a cut is, for its menu's heading: its camera, then its page and count */
    const heading = (cutId: number) => {
        const bar = bars.find((b) => b.cutId === cutId);
        if (!bar) return "";
        const where = beatWhere(bar.from, pageBoxes);
        // At the show's start there's no page and count to name
        if (!where) return barName(bar);
        return t("cameraLane.menuHeading", {
            camera: barName(bar),
            where: translateTimelineText(where),
        });
    };

    const height = camerasLaneHeight(cuts.length);
    return (
        <div
            ref={rootRef}
            data-testid="cameras-lane"
            className="border-stroke absolute left-0 border-t"
            style={{ top: geometry.top, width: geometry.width, height }}
            // A press on empty lane space goes on to the timeline (it moves the playhead or
            // scrubs); the lane's name, buttons and menus keep theirs
            onPointerDown={(e) => {
                // The middle button pans the timeline, and changes nothing
                if (e.target === e.currentTarget && e.button !== 1)
                    setPicked(null);
                if (
                    !(e.target instanceof Node) ||
                    !e.currentTarget.contains(e.target) ||
                    (e.target instanceof Element &&
                        e.target.closest(
                            '[data-testid="cameras-lane-header"], button',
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
                data-testid="cameras-lane-header"
                className={clsx(
                    "text-micro text-text-subtitle z-10 flex w-fit items-center gap-4 px-4",
                    LANE_LABEL_STICKY_CLASS,
                )}
                style={{ height: HEADER }}
            >
                <span className="text-text pl-4 font-medium">
                    {t("cameraLane.name")}
                </span>
                <CutToCameraButton
                    cameras={venue.cameras}
                    pausedReason={pausedReason}
                    beats={beats}
                    onCut={(beatId, cameraId) =>
                        run({ kind: "add", beatId, cameraId })
                    }
                />
            </div>
            {cuts.length === 0 ? (
                <div
                    className={clsx(
                        "text-micro text-text-subtitle flex w-fit items-center px-24",
                        LANE_LABEL_STICKY_CLASS,
                    )}
                    style={{ height: EMPTY }}
                >
                    {t("cameraLane.empty")}
                </div>
            ) : (
                <div className="relative" style={{ height: ROW }}>
                    {bars.map((bar, i) => {
                        // A transition into the cut, hatched: a fade before its count, a move after
                        const span = spanOf(i);
                        if (!span) return null;
                        return (
                            <div
                                key={`transition-${bar.cutId}`}
                                aria-hidden
                                data-testid="cameras-lane-transition"
                                data-transition={span.kind}
                                className="border-accent/60 pointer-events-none absolute top-0 bottom-0 border-x bg-[repeating-linear-gradient(135deg,var(--color-accent)_0_2px,transparent_2px_6px)] opacity-50"
                                style={{
                                    left: xOf(span.from),
                                    width: Math.max(
                                        2,
                                        xOf(span.to) - xOf(span.from),
                                    ),
                                }}
                            />
                        );
                    })}
                    {bars.map((bar) => (
                        <CutBar
                            key={bar.cutId}
                            bar={bar}
                            name={barName(bar)}
                            left={xOf(bar.from)}
                            width={xOf(bar.to) - xOf(bar.from)}
                            picked={bar.cutId === picked}
                            dragging={drag?.cutId === bar.cutId}
                            lockedReason={pausedReason}
                            onPress={(e) => {
                                if (e.button === 0) pickCut(bar.cutId);
                                startDrag(e, bar);
                            }}
                            onMenu={(x, y) => openMenu(bar.cutId, x, y)}
                        />
                    ))}
                    {/* A transition's far edge: drag it to change how many counts it takes */}
                    {!isPlaying &&
                        bars.map((bar, i) => {
                            const span = spanOf(i);
                            if (!span) return null;
                            const edge =
                                span.kind === "smooth" ? span.to : span.from;
                            const dragging = lengthDrag?.cutId === bar.cutId;
                            const label = t("cameraLane.transition.length");
                            const valueText = t("cameraLane.transition.label", {
                                transition: t(TRANSITION_NAME[span.kind]),
                                counts: t("cameraLane.transition.counts", {
                                    count: span.counts,
                                }),
                            });
                            return (
                                <div
                                    key={`transition-edge-${bar.cutId}`}
                                    data-testid="cameras-lane-transition-edge"
                                    data-cut-id={bar.cutId}
                                    data-timeline-interactive=""
                                    // A slider for keys and screen readers: how many counts it takes
                                    role="slider"
                                    tabIndex={0}
                                    aria-label={label}
                                    aria-orientation="horizontal"
                                    aria-valuemin={1}
                                    aria-valuemax={span.max}
                                    aria-valuenow={span.counts}
                                    aria-valuetext={valueText}
                                    onPointerDown={(e) =>
                                        startLengthDrag(e, bar, span)
                                    }
                                    onKeyDown={(e) => {
                                        if (lengthKey(e.key, bar, span)) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                        }
                                    }}
                                    className="group touch:before:absolute touch:before:-inset-x-8 touch:before:inset-y-0 touch:before:content-[''] focus-visible:outline-accent rounded-4 absolute top-0 bottom-0 z-10 w-12 -translate-x-1/2 cursor-ew-resize touch-none outline-hidden focus-visible:outline-2"
                                    style={{ left: xOf(edge) }}
                                >
                                    <span
                                        className={clsx(
                                            "bg-accent absolute inset-y-4 left-1/2 w-2 -translate-x-1/2 rounded-full",
                                            dragging
                                                ? "opacity-100"
                                                : "opacity-60 group-hover:opacity-100 group-focus-visible:opacity-100",
                                        )}
                                    />
                                    {/* Which transition and how long: pointing at the edge, and while dragging */}
                                    <span
                                        data-testid="cameras-lane-transition-counts"
                                        className={clsx(
                                            "rounded-6 bg-bg-1 text-text text-sub shadow-modal pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 px-6 py-2 whitespace-nowrap",
                                            !dragging &&
                                                "hidden group-hover:block group-focus-visible:block",
                                        )}
                                    >
                                        {valueText}
                                    </span>
                                </div>
                            );
                        })}
                </div>
            )}
            {menu && (
                <CutMenuView
                    menu={menu}
                    heading={heading(menu.cutId)}
                    cameraId={
                        cuts.find((c) => c.id === menu.cutId)?.cameraId ?? null
                    }
                    cameras={venue.cameras}
                    pausedReason={pausedReason}
                    onChangeCamera={(cameraId) =>
                        run({ kind: "setCamera", cutId: menu.cutId, cameraId })
                    }
                    transition={
                        cuts.find((c) => c.id === menu.cutId)?.transition ??
                        "cut"
                    }
                    transitionReason={
                        pausedReason ??
                        (bars[0]?.cutId === menu.cutId
                            ? t("cameraLane.transition.firstCut")
                            : null)
                    }
                    onPreview={(transition, counts) => {
                        const cut = cuts.find((c) => c.id === menu.cutId);
                        useDirectorModeStore.getState().setPreview(
                            cut && transition
                                ? {
                                      cutId: cut.id,
                                      transition,
                                      durationMs: transitionMs(
                                          storedBeats,
                                          cut.beatId,
                                          transition,
                                          counts ??
                                              (transition === cut.transition
                                                  ? cut.transitionCounts
                                                  : null) ??
                                              (transition === "cut"
                                                  ? 0
                                                  : DEFAULT_TRANSITION_COUNTS[
                                                        transition
                                                    ]),
                                      ),
                                  }
                                : null,
                        );
                    }}
                    onSetTransition={(transition, counts) =>
                        run({
                            kind: "setTransition",
                            cutId: menu.cutId,
                            transition,
                            counts,
                        })
                    }
                    onDelete={() => {
                        run({ kind: "delete", cutId: menu.cutId });
                        setPicked(null);
                    }}
                    onClose={() => {
                        useDirectorModeStore.getState().setPreview(null);
                        setMenu(null);
                    }}
                />
            )}
        </div>
    );
}

/**
 * How long a transition of `counts` into the cut on `beatId` takes, in ms: the counts before it
 * for a fade, after it for a move, none for a cut. For the menu's preview (`previewLoop.ts`).
 */
function transitionMs(
    beats: readonly { id: number; duration: number }[],
    beatId: number,
    transition: CutTransition,
    counts: number,
): number {
    const at = beats.findIndex((b) => b.id === beatId);
    if (at < 0 || transition === "cut" || counts <= 0) return 0;
    const span =
        transition === "smooth"
            ? beats.slice(at, at + counts)
            : beats.slice(Math.max(0, at - counts), at);
    return span.reduce((ms, b) => ms + b.duration * 1000, 0);
}

/** Why the cameras can't be listed: they load, or the venue has none; null when they can. */
function useCamerasReason(cameras: readonly LaneCamera[] | null) {
    const { t } = useTranslate();
    if (cameras === null) return t("cameraLane.reason.loading");
    if (cameras.length === 0) return t("cameraLane.reason.noCameras");
    return null;
}

/** The venue's cameras as menu items, the current one checked. */
function CameraItems({
    cameras,
    current,
    reason,
    testIdPrefix,
    onPick,
}: {
    cameras: readonly LaneCamera[];
    current: string | null;
    reason: string | null;
    testIdPrefix: string;
    onPick: (cameraId: string) => void;
}) {
    return (
        <>
            {cameras.map((camera) => (
                <MenuItemWithReason
                    key={camera.id}
                    testId={`${testIdPrefix}-${camera.id}`}
                    reason={reason}
                    reasonTestId={`${testIdPrefix}-${camera.id}-reason`}
                    checked={camera.id === current || undefined}
                    onSelect={() => camera.id !== current && onPick(camera.id)}
                >
                    {camera.name}
                </MenuItemWithReason>
            ))}
        </>
    );
}

/**
 * **Cut to camera** in the lane's header: the venue's cameras; choosing one cuts to it at the
 * paused playhead's count. Greyed out with its reason while the show plays, the cameras load or
 * the venue has none.
 */
function CutToCameraButton({
    cameras,
    pausedReason,
    beats,
    onCut,
}: {
    cameras: readonly LaneCamera[] | null;
    pausedReason: string | null;
    beats: readonly { id: number }[];
    onCut: (beatId: number, cameraId: string) => void;
}) {
    const { t } = useTranslate();
    const listReason = useCamerasReason(cameras);
    // Only whether there is a count at the playhead, so playing doesn't draw this anew each frame
    const hasCount = useTimelineSelectionStore(
        (s) => playheadCueBeat(beats, s.playheadBeat) !== null,
    );
    const reason =
        pausedReason ?? (hasCount ? null : t("cameraLane.reason.noCount"));
    const label = t("cameraLane.cutToCamera");
    return (
        <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
                <button
                    type="button"
                    data-testid="cameras-lane-cut"
                    data-timeline-interactive=""
                    className="hover:text-text text-text-subtitle touch:before:absolute touch:before:-inset-y-12 touch:before:inset-x-0 touch:before:content-[''] relative flex h-16 items-center gap-2 rounded-full px-4"
                >
                    <VideoCameraIcon size={12} />
                    <span>{label}</span>
                    <CaretDownIcon size={10} />
                </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    data-testid="cameras-lane-cut-menu"
                    align="start"
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                        {t("cameraLane.atPlayhead")}
                    </DropdownMenu.Label>
                    {cameras && cameras.length > 0 ? (
                        <CameraItems
                            cameras={cameras}
                            current={null}
                            reason={reason}
                            testIdPrefix="cameras-lane-cut-to"
                            onPick={(cameraId) => {
                                const beat = playheadCueBeat(
                                    beats,
                                    useTimelineSelectionStore.getState()
                                        .playheadBeat,
                                );
                                if (beat) onCut(beat.id, cameraId);
                            }}
                        />
                    ) : (
                        <div
                            data-testid="cameras-lane-cut-none"
                            className="text-sub text-text-subtitle px-8 py-4"
                        >
                            {listReason}
                        </div>
                    )}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

/** One cut's bar: its camera's name, or "Missing camera" with a warning, dashed. */
function CutBar({
    bar,
    name,
    left,
    width,
    picked,
    dragging,
    lockedReason,
    onPress,
    onMenu,
}: {
    bar: CameraLaneBar;
    name: string;
    left: number;
    width: number;
    picked: boolean;
    dragging: boolean;
    /** Why it can't be dragged now (while playing), or null when it can */
    lockedReason: string | null;
    onPress: (e: ReactPointerEvent<HTMLElement>) => void;
    onMenu: (clientX: number, clientY: number) => void;
}) {
    const { t } = useTranslate();
    const longPress = useLongPressMenu(onMenu);
    return (
        // The name in full (a short bar cuts it off), or why it can't be dragged now
        <Tip
            label={
                lockedReason ??
                (bar.missing ? t("cameraLane.missingCameraHint") : name)
            }
            side="top"
            disabled={dragging}
        >
            <div
                data-testid="cameras-lane-cut-bar"
                data-cut-id={bar.cutId}
                data-camera-id={bar.cameraId ?? undefined}
                data-missing={bar.missing || undefined}
                data-timeline-interactive=""
                className={clsx(
                    "text-micro rounded-4 text-text absolute top-2 flex touch-none items-center gap-4 px-4 leading-none font-medium whitespace-nowrap",
                    bar.missing
                        ? "border-red/60 bg-red/10 border border-dashed"
                        : "bg-accent/30",
                    !lockedReason && "cursor-grab",
                    picked && "ring-accent ring-2",
                    dragging && "z-[6] cursor-grabbing opacity-90 shadow-lg",
                )}
                style={{ left, width: Math.max(width - 1, 4), height: ROW - 4 }}
                {...longPress.handlers}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    onPress(e);
                    longPress.start(e);
                }}
            >
                <span className="sticky left-0 flex min-w-0 items-center gap-4">
                    {bar.missing && (
                        <WarningIcon size={12} className="text-red shrink-0" />
                    )}
                    <span
                        data-testid="cameras-lane-cut-name"
                        className="min-w-0 truncate"
                    >
                        {name}
                    </span>
                </span>
            </div>
        </Tip>
    );
}

/** A cut's menu: Change camera ▸ the venue's cameras, then Delete cut. */
function CutMenuView({
    menu,
    heading,
    cameraId,
    cameras,
    pausedReason,
    onChangeCamera,
    transition,
    transitionReason,
    onPreview,
    onSetTransition,
    onDelete,
    onClose,
}: {
    menu: CutMenu;
    heading: string;
    cameraId: string | null;
    cameras: readonly LaneCamera[] | null;
    pausedReason: string | null;
    onChangeCamera: (cameraId: string) => void;
    transition: CutTransition;
    /** Why the transition can't change: paused, or the first cut has no camera before it */
    transitionReason: string | null;
    /** The pointer or keys are on a transition or length choice (to preview it), or left it */
    onPreview: (transition: CutTransition | null, counts?: number) => void;
    onSetTransition: (transition: CutTransition, counts?: number) => void;
    onDelete: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslate();
    const listReason = useCamerasReason(cameras);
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
                    data-testid="cut-menu"
                    align="start"
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    <DropdownMenu.Label
                        data-testid="cut-menu-heading"
                        className={MENU_LABEL_CLASS}
                    >
                        {heading}
                    </DropdownMenu.Label>
                    <DropdownMenu.Sub>
                        <DropdownMenu.SubTrigger
                            data-testid="cut-menu-change-camera"
                            {...SUBMENU_TRIGGER_EVENTS}
                            className={MENU_ITEM_CLASS}
                        >
                            {t("cameraLane.changeCamera")}
                            <CaretRightIcon size={12} className="ml-auto" />
                        </DropdownMenu.SubTrigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.SubContent
                                sideOffset={4}
                                collisionPadding={8}
                                {...KEEP_MENU_EVENTS}
                                className={TIMELINE_MENU_CONTENT_CLASS}
                            >
                                {cameras && cameras.length > 0 ? (
                                    <CameraItems
                                        cameras={cameras}
                                        current={cameraId}
                                        reason={pausedReason}
                                        testIdPrefix="cut-menu-camera"
                                        onPick={onChangeCamera}
                                    />
                                ) : (
                                    <div className="text-sub text-text-subtitle px-8 py-4">
                                        {listReason}
                                    </div>
                                )}
                            </DropdownMenu.SubContent>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Sub>
                    <DropdownMenu.Sub>
                        <DropdownMenu.SubTrigger
                            data-testid="cut-menu-transition"
                            {...SUBMENU_TRIGGER_EVENTS}
                            className={MENU_ITEM_CLASS}
                        >
                            {t("cameraLane.transition.menu")}
                            <span className="text-text-subtitle ml-auto pl-12">
                                {t(TRANSITION_NAME[transition])}
                            </span>
                            <CaretRightIcon size={12} />
                        </DropdownMenu.SubTrigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.SubContent
                                sideOffset={4}
                                collisionPadding={8}
                                {...KEEP_MENU_EVENTS}
                                className={TIMELINE_MENU_CONTENT_CLASS}
                            >
                                {CUT_TRANSITIONS.map((kind) => (
                                    <MenuItemWithReason
                                        key={kind}
                                        testId={`cut-menu-transition-${kind}`}
                                        reason={transitionReason}
                                        onHighlight={(on) =>
                                            transitionReason === null &&
                                            onPreview(on ? kind : null)
                                        }
                                        reasonTestId={`cut-menu-transition-${kind}-reason`}
                                        checked={
                                            kind === transition || undefined
                                        }
                                        onSelect={() =>
                                            kind !== transition &&
                                            onSetTransition(kind)
                                        }
                                    >
                                        {t(TRANSITION_NAME[kind])}
                                    </MenuItemWithReason>
                                ))}
                            </DropdownMenu.SubContent>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Sub>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    <MenuItemWithReason
                        testId="cut-menu-delete"
                        reason={pausedReason}
                        reasonTestId="cut-menu-delete-reason"
                        onSelect={onDelete}
                    >
                        {t("cameraLane.deleteCut")}
                    </MenuItemWithReason>
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}
