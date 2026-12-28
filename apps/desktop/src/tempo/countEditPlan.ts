/**
 * Tempo mode: planning adding and removing counts, shared by Edit music's add/remove box
 * (`TempoBand.tsx` `askAdd`, `askRemove`) and the agent commands (`insert_counts`,
 * `delete_counts`), so both make the same writes for the same answer.
 */
import { db } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { keepInPlaceLengths, newCountLength, startsOf } from "./tempoMath";
import {
    hiddenSetsIn,
    type deleteCounts,
    type HiddenSet,
    type insertCounts,
    type MoveSpan,
} from "./tempoWrites";
import type { CountChoice } from "./tempoUi";
import type { TempoData, TempoMeasure } from "./useTempoData";

type Span = { readonly a: number; readonly e: number };
type MusicData = Pick<TempoData, "durations" | "holds" | "measures">;
type InsertCountsArgs = Parameters<typeof insertCounts>[0];
type DeleteCountsArgs = Parameters<typeof deleteCounts>[0];

/** "Keep everything else in place": the measure it re-divides and its tempo before and after */
export interface KeepTempoInfo {
    readonly span: Span;
    readonly fromCount: number;
    readonly toCount: number;
    readonly bpmFrom: number;
    readonly bpmTo: number;
}

export interface AddCountsPlan {
    readonly at: number;
    readonly count: number;
    readonly duration: number;
    readonly asMeasure: boolean;
    readonly keepRespaced?: { from: number; lengths: number[] };
    readonly keepTempo?: KeepTempoInfo;
    /** Moves lengthened by adding counts here */
    readonly grows: readonly MoveSpan[];
    /** Moves that end a count early instead ("Hold the drill here instead") */
    readonly breath: readonly MoveSpan[];
    /** True when adding 1 count right at a page or move end */
    readonly boundary: boolean;
}

export interface RemoveCountsPlan {
    readonly from: number;
    readonly to: number;
    readonly removed: number;
    readonly keepRespaced?: { from: number; lengths: number[] };
    readonly keepTempo?: KeepTempoInfo;
    /** Rehearsal marks that go with the removed counts */
    readonly lostMarks: readonly TempoMeasure[];
    /** Moves overlapping `[from, to)` */
    readonly losing: readonly MoveSpan[];
    /** Sets the removal would hide */
    readonly hidden: readonly HiddenSet[];
    /** True when a hidden inner move has fewer than 2 counts, so it can't end early */
    readonly tooShort: boolean;
}

/** The stretch "keep everything else in place" re-divides: the measure holding `beat` */
function keepSpan(measures: readonly TempoMeasure[], beat: number): Span {
    let m = measures[0];
    for (const x of measures) if (x.start <= beat) m = x;
    return { a: m?.start ?? 1, e: (m?.start ?? beat) + (m?.counts ?? 1) };
}

function keepOf(
    data: MusicData,
    span: Span,
    toCount: number,
    edit: Parameters<typeof keepInPlaceLengths>[3],
) {
    const starts = startsOf(data.durations);
    const total = starts[span.e]! - starts[span.a]!;
    const fromCount = span.e - span.a;
    return {
        keepRespaced: keepInPlaceLengths(
            data.durations,
            data.holds,
            span,
            edit,
        ),
        keepTempo: {
            span,
            fromCount,
            toCount,
            bpmFrom: (fromCount * 60) / total,
            bpmTo: (toCount * 60) / total,
        },
    };
}

/** Plan adding `count` counts before spec beat `at` (as a new measure with `asMeasure`) */
export function planAddCounts({
    data,
    at,
    count,
    asMeasure = false,
    moves,
    isPageStart,
}: {
    data: MusicData;
    at: number;
    count: number;
    asMeasure?: boolean;
    moves: readonly MoveSpan[];
    isPageStart: (beat: number) => boolean;
}): AddCountsPlan {
    const duration = newCountLength(data.durations, data.holds, at);
    // Several counts have no single measure to fit into: they can only shift what's after
    const span =
        count > 1 ? null : keepSpan(data.measures, at === 1 ? 1 : at - 1);
    const keep = span
        ? keepOf(data, span, span.e - span.a + count, {
              kind: "insert",
              at,
              count,
              len: duration,
          })
        : {};
    // The moves the new counts lengthen: one running over the spot, or a page's own move
    // ending at a page boundary (the page before takes the count)
    const grows = moves.filter(
        (m) =>
            m.start < at && (m.end > at || (m.end === at && isPageStart(at))),
    );
    // The breath instead: the move over the spot ends a count early, no count added
    const breath =
        count === 1 && !asMeasure
            ? moves.filter(
                  (m) => m.start < at && m.end >= at && m.end - m.start >= 2,
              )
            : [];
    const boundary =
        count === 1 && (isPageStart(at) || moves.some((m) => m.end === at));
    return { at, count, duration, asMeasure, ...keep, grows, breath, boundary };
}

/** `insertCounts` arguments for an answer, or null when "keep" isn't offered here */
export function insertArgsFor(
    plan: AddCountsPlan,
    choice: CountChoice,
): InsertCountsArgs | null {
    if (choice === "keep" && !plan.keepRespaced) return null;
    const { at, count, duration, asMeasure: measure } = plan;
    return choice === "keep"
        ? {
              at,
              count,
              duration,
              measure,
              drill: "keep",
              respaced: plan.keepRespaced,
          }
        : { at, count, duration, measure, drill: "adjust" };
}

/**
 * Rehearsal marks that removing `[from, to)` drops (as `carriedFacts` in `tempoWrites.ts` does):
 * the measure left on `to` keeps its own mark and takes the first one of the measures that go
 * only when it has none.
 */
function lostMarksForRemove(
    measures: readonly TempoMeasure[],
    from: number,
    to: number,
): TempoMeasure[] {
    const onSurvivor = measures.find((m) => m.start === to);
    const moving = measures.filter((m) => m.start >= from && m.start < to);
    const holder = onSurvivor ?? moving[0];
    const goneMarked = moving.filter((m) => m !== holder && m.mark);
    return holder?.mark ? goneMarked : goneMarked.slice(1);
}

/** The most counts from `from` that hide no set: the largest `k` in `(from, to)`, or null */
export async function findFewerSafeEnd(
    from: number,
    to: number,
    conn: DbConnection | DbTransaction = db,
): Promise<number | null> {
    for (let k = to - 1; k > from; k--) {
        // A failed read counts as still hiding a set
        const still = await hiddenSetsIn(conn, from, k).catch(() => null);
        if (still && !still.length) return k;
    }
    return null;
}

/** Plan removing spec beats `[from, to)` */
export function planRemoveCounts({
    data,
    from,
    to,
    moves,
    hidden,
}: {
    data: MusicData;
    from: number;
    to: number;
    moves: readonly MoveSpan[];
    hidden: readonly HiddenSet[];
}): RemoveCountsPlan {
    const removed = to - from;
    const span = removed > 1 ? null : keepSpan(data.measures, from);
    const keep =
        span && span.e - span.a > removed
            ? keepOf(data, span, span.e - span.a - removed, {
                  kind: "delete",
                  from,
                  to,
              })
            : {};
    return {
        from,
        to,
        removed,
        ...keep,
        lostMarks: lostMarksForRemove(data.measures, from, to),
        losing: moves.filter((m) => m.start < to && m.end > from),
        hidden,
        tooShort: hidden.some((h) => h.counts < 2),
    };
}

/** `deleteCounts` arguments for an answer, or null when "keep" isn't offered here */
export function deleteArgsFor(
    plan: RemoveCountsPlan,
    choice: CountChoice,
    endEarly = false,
): DeleteCountsArgs | null {
    if (choice === "keep" && !plan.keepRespaced) return null;
    const { from, to } = plan;
    return choice === "keep"
        ? { from, to, endEarly, drill: "keep", respaced: plan.keepRespaced }
        : { from, to, endEarly, drill: "adjust" };
}
