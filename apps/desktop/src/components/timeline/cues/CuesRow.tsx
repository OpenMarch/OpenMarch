/**
 * The Cues row (docs/timeline/ui.md, UI-28): what Write's timeline shows of the show's cues, where
 * Animate has the cue lanes. One thin row with a small mark per cue at its count, colored by its
 * lane; no names, nothing to drag. A click or tap shows Animate with the playhead on the clicked
 * count, where the cue lanes take its place. A show with no cues has no row.
 */
import { useMemo, type MouseEvent as ReactMouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import type {
    TimelineBand,
    TimelineBandGeometry,
} from "@/components/timeline/TimelineBand";
import { Tip } from "@/components/ui/Tip";
import {
    cuesRowBeatAt,
    cuesRowMarks,
    cuesRowPath,
    type CuesRowKind,
    type CuesRowMarks,
} from "@/cues/cuesRow";
import { countToSpecBeat } from "@/cues/kindRows";
import { cueCounts } from "@/cues/showCues";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { runAction } from "@/shortcuts/registry";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { createTimelineBeatAxis } from "@/timeline/timelineViewModel";

/** The row's height, in px; a finger's row is taller, and its target reaches 44 px */
const HEIGHT = 24;
const TOUCH_HEIGHT = 32;
/** A mark's height and the room between two kinds' marks, in px */
const MARK_HEIGHT = 5;
const MARK_GAP = 2;

/**
 * Each kind's marks in its lane's color: Position's red, Posture's gray, Facing's accent,
 * Equipment's yellow, Visible's green
 */
const FILL: Readonly<Record<CuesRowKind, string>> = {
    position: "fill-red",
    posture: "fill-text-subtitle",
    facing: "fill-accent",
    equipment: "fill-yellow",
    visible: "fill-green",
};

/** The room the stacked marks leave above and below them in the row, in px */
const ROW_MARGIN = 2;

/** The show's cues as the row's marks, on the timeline's view axis; none until they load */
function useCuesRowMarks(): readonly CuesRowMarks[] {
    const ready = useDatabaseReady();
    const cuesQuery = useQuery({ ...allCuesQueryOptions(), enabled: ready });
    const cues = cuesQuery.isError ? undefined : cuesQuery.data;
    const beats = useTimingObjects()?.beats;
    return useMemo(() => {
        if (!cues || cues.length === 0 || !beats) return [];
        const { beatIds, countOfBeat } = cueCounts(beats);
        const axis = createTimelineBeatAxis(beats);
        const specOf = new Map(beats.map((b, i) => [b.id, i]));
        return cuesRowMarks({ cues, countOfBeat }, (count) =>
            axis.toView(countToSpecBeat(count, beatIds, specOf)),
        );
    }, [cues, beats]);
}

/**
 * The Cues row as the timeline's `lanes` in Write, or undefined while the show has no cues (then
 * nothing is drawn where the cue lanes would be).
 */
export function useCuesRowBand(): TimelineBand | undefined {
    const marks = useCuesRowMarks();
    const height = useIsTouchMode() ? TOUCH_HEIGHT : HEIGHT;
    return useMemo(
        () =>
            marks.length === 0
                ? undefined
                : {
                      height,
                      // The row takes its own presses: the playhead is grabbed above it
                      takesPresses: true,
                      render: (geometry) => (
                          <CuesRow
                              geometry={geometry}
                              marks={marks}
                              height={height}
                          />
                      ),
                  },
        [marks, height],
    );
}

export function CuesRow({
    geometry,
    marks,
    height,
}: {
    geometry: TimelineBandGeometry;
    marks: readonly CuesRowMarks[];
    height: number;
}) {
    const { t } = useTranslate();
    const { pixelsPerBeat, onSeek } = geometry;
    // The kinds' marks stacked in lane order, centered in the row
    const paths = useMemo(() => {
        // More kinds than the row holds at full size: thinner marks, closer together
        const kinds = marks.length;
        const fits =
            kinds * MARK_HEIGHT + (kinds - 1) * MARK_GAP <=
            height - 2 * ROW_MARGIN;
        const gap = fits ? MARK_GAP : 1;
        const mark = fits
            ? MARK_HEIGHT
            : Math.max(
                  2,
                  Math.floor(
                      (height - 2 * ROW_MARGIN - (kinds - 1) * gap) / kinds,
                  ),
              );
        const stack = kinds * mark + (kinds - 1) * gap;
        const first = (height - stack) / 2;
        return marks.map(({ kind, beats }, i) => ({
            kind,
            d: cuesRowPath(beats, {
                pixelsPerBeat,
                top: first + i * (mark + gap),
                height: mark,
            }),
        }));
    }, [marks, pixelsPerBeat, height]);

    const open = (e: ReactMouseEvent<HTMLButtonElement>) => {
        // The mode's own action, as the workspace switch runs
        // (docs/conventions/tablet-parity.md)
        if (!runAction("showAnimateMode")) return;
        // A keyboard click (Enter, Space) is at no count, and neither is one on the row's
        // name, which sits before the first count: the playhead stays
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        if (e.detail === 0 || x < 0) return;
        onSeek?.(cuesRowBeatAt(x, pixelsPerBeat, marks));
    };

    const label = t("cues.row.open");
    return (
        <button
            type="button"
            data-testid="cues-row"
            aria-label={label}
            className="group border-stroke hover:bg-fg-2 focus-visible:bg-fg-2 touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-6 touch:before:content-[''] absolute left-0 flex cursor-pointer items-center border-t outline-hidden transition-colors duration-150"
            style={{ top: geometry.top, width: geometry.width, height }}
            // The row's press is its own: the timeline neither seeks nor scrubs under it
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onClick={open}
        >
            <svg
                aria-hidden
                className="pointer-events-none absolute top-0 left-0"
                width={geometry.width}
                height={height}
            >
                {paths.map(({ kind, d }) => (
                    <path
                        key={kind}
                        data-testid={`cues-row-${kind}`}
                        d={d}
                        className={FILL[kind]}
                    />
                ))}
            </svg>
            {/* The row's name, in the home page's column before the first count, where the
                cue lanes have their Lanes button: a cue on the first count stays in view. It
                keeps to the visible left edge as the timeline scrolls. The tooltip is the
                name's: the row is as wide as the show, so one on the row would open far from
                the pointer */}
            <Tip label={label} action="showAnimateMode">
                <span
                    className="bg-bg-1/80 text-micro text-text group-hover:text-accent sticky left-0 z-[1] flex w-fit items-center rounded-full px-6 font-medium backdrop-blur-sm"
                    style={{ marginLeft: -geometry.leadingInset }}
                >
                    {t("cues.row.label")}
                </span>
            </Tip>
        </button>
    );
}
