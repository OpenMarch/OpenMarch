/**
 * The Cues row (docs/timeline/ui.md, Animate mode): what Write's timeline shows of the show's
 * cues, in place of the cue lanes. One thin row, one small mark per cue at its count, colored by
 * its lane, with no names and nothing to drag. A click shows Animate at the clicked count. The
 * marks of a kind are one path, so a show with hundreds of cues draws one element per kind.
 */
import type { DatabaseCue } from "@/db-functions/cues";

/** The cue kinds with a lane, in the order the timeline draws their lanes */
export const CUES_ROW_KINDS = [
    "position",
    "posture",
    "facing",
    "equipment",
    "visible",
] as const;
export type CuesRowKind = (typeof CUES_ROW_KINDS)[number];

/** A kind's marks: the view beats its cues start on, each once, in order */
export interface CuesRowMarks {
    readonly kind: CuesRowKind;
    readonly beats: readonly number[];
}

/** A mark's width, in px */
export const CUES_ROW_MARK = 4;
/** How far from a mark a click still lands on its cue's count, in px */
const CLICK_SLOP_PX = 6;

/**
 * Each lane kind's marks from the show's cues. `viewBeatOf` places a compile count on the
 * timeline's view axis. A kind with no cues is left out, and a show with none gives nothing (the
 * row isn't shown). A cue on a beat with no count draws nothing, as in its lane.
 */
export function cuesRowMarks(
    show: {
        readonly cues: readonly Pick<DatabaseCue, "type" | "beatId">[];
        readonly countOfBeat: ReadonlyMap<number, number>;
    },
    viewBeatOf: (count: number) => number,
): CuesRowMarks[] {
    const byKind = new Map<string, Set<number>>(
        CUES_ROW_KINDS.map((kind) => [kind, new Set<number>()]),
    );
    for (const cue of show.cues) {
        const count = show.countOfBeat.get(cue.beatId);
        if (count !== undefined) byKind.get(cue.type)?.add(viewBeatOf(count));
    }
    return CUES_ROW_KINDS.flatMap((kind) => {
        const beats = [...byKind.get(kind)!].sort((a, b) => a - b);
        return beats.length > 0 ? [{ kind, beats }] : [];
    });
}

/** A kind's marks as one SVG path: a `CUES_ROW_MARK` wide box at each beat, `height` tall */
export function cuesRowPath(
    beats: readonly number[],
    {
        pixelsPerBeat,
        top,
        height,
    }: { pixelsPerBeat: number; top: number; height: number },
): string {
    return beats
        .map((beat) => {
            const x = Math.round(beat * pixelsPerBeat * 10) / 10;
            return `M${x} ${top}h${CUES_ROW_MARK}v${height}h-${CUES_ROW_MARK}z`;
        })
        .join("");
}

/**
 * The view beat a click `x` px along the row lands on: the count of the nearest mark within reach
 * (a mark is small, so a click beside it counts), otherwise the nearest whole count.
 */
export function cuesRowBeatAt(
    x: number,
    pixelsPerBeat: number,
    marks: readonly CuesRowMarks[],
): number {
    let nearest: number | null = null;
    let reach = CLICK_SLOP_PX;
    for (const { beats } of marks)
        for (const beat of beats) {
            // From the mark's middle
            const away = Math.abs(beat * pixelsPerBeat + CUES_ROW_MARK / 2 - x);
            if (away <= reach) {
                reach = away;
                nearest = beat;
            }
        }
    return nearest ?? Math.max(0, Math.round(x / pixelsPerBeat));
}
