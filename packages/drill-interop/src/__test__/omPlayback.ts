/**
 * Test only: plays a written `.om` show back at each source count with the
 * schema's own reader, and measures it against where the source puts each performer.
 */
import {
    createExactPathReader,
    exactPointAt,
    TICKS_PER_BEAT,
    type OpenMarchShowData,
    type XY,
} from "@openmarch/schema";
import { xUnitsToSteps, yUnitsToStepsFromCenter } from "../coords";
import { drillPathToExactPath } from "../motion/exactPath";
import type { DrillOmExtras } from "../om/writeOm";
import type { DrillPoint, DrillShow } from "../types";

/**
 * Where the written show puts a marcher at source count `count` (tick `(count + 1) × 480`), in
 * the show's steps: the exact path's answer when a path covers that page, else the straight even
 * walk between the page's start and end coordinates.
 */
export function omPlayer(
    show: OpenMarchShowData,
): (marcherId: string, count: number) => XY {
    const reader = createExactPathReader(show);
    const totalBeats = show.tempoSections.reduce(
        (n, s) => n + s.numberOfBeats,
        0,
    );
    const pages = [...show.pages].sort(
        (a, b) => a.startBeatIndex - b.startBeatIndex,
    );
    const coordinate = new Map<string, XY>();
    for (const c of show.coordinates) {
        coordinate.set(`${c.marcherId}|${c.pageId}`, [c.xSteps, c.ySteps]);
    }
    const at = (marcherId: string, pageIndex: number): XY =>
        coordinate.get(`${marcherId}|${pages[pageIndex]!.id}`)!;
    return (marcherId, count) => {
        const tick = (count + 1) * TICKS_PER_BEAT;
        const exact = reader.positionAt(marcherId, tick);
        if (exact) return exact;
        const beat = count + 1;
        let p = 0;
        while (p + 1 < pages.length && pages[p + 1]!.startBeatIndex <= beat) {
            p++;
        }
        if (p === 0) return at(marcherId, 0);
        const start = pages[p]!.startBeatIndex;
        const end = pages[p + 1]?.startBeatIndex ?? totalBeats;
        const t = end > start ? (beat - start) / (end - start) : 1;
        const a = at(marcherId, p - 1);
        const b = at(marcherId, p);
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
}

/** A source point in `.om` steps: y flipped to point up-field. */
export function toOmSteps(drill: DrillShow, p: DrillPoint): XY {
    return [
        xUnitsToSteps(p.x, drill.grid),
        -yUnitsToStepsFromCenter(p.y, drill.grid),
    ];
}

/**
 * Where the source puts performer `id` at count `count`, in source units, or null when it has
 * no position there. From the per-count tracks when the source has them; else from the sets,
 * walking each move's drawn path (played by the schema's player, in source axes) or straight.
 */
export function sourcePointAt(
    drill: DrillShow,
    id: string,
    count: number,
): DrillPoint | null {
    if (drill.tracks) return drill.tracks[id]?.[count] ?? null;
    const sets = drill.sets;
    if (count <= sets[0]!.startCount) return sets[0]!.coordinates[id] ?? null;
    for (let i = 1; i < sets.length; i++) {
        const set = sets[i]!;
        const prev = sets[i - 1]!;
        if (set.counts <= 0 || count > set.startCount) continue;
        const into = count - prev.startCount;
        const path = set.paths?.[id];
        if (path) {
            const exact = drillPathToExactPath(path, set.counts, (p) => [
                p.x,
                p.y,
            ]);
            if (!exact) return path.from;
            const [x, y] = exactPointAt(exact, into * TICKS_PER_BEAT);
            return { x, y };
        }
        const a = prev.coordinates[id];
        const b = set.coordinates[id];
        if (!a || !b) return null;
        const t = into / set.counts;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    return sets.at(-1)!.coordinates[id] ?? null;
}

/** The last count the written show plays: its last beat ends on tick `(count + 1) × 480`. */
export function lastOmCount(show: OpenMarchShowData): number {
    const beats = show.tempoSections.reduce((n, s) => n + s.numberOfBeats, 0);
    return beats - 1;
}

/**
 * The worst distance, in steps, between the written show's playback and the source at any
 * count the show plays, over every written performer. `byMarcher` gets each marcher's own worst
 * and `compared` how many counts were compared for them (0 when the source never places them).
 * Counts the source has past the show's end (frames after the last set) are not compared.
 * `throughCount`, when given, stops the comparison at that count (e.g. the last set's, to leave
 * out a closing hold).
 */
export function worstOmGap(
    drill: DrillShow,
    show: OpenMarchShowData,
    extras: DrillOmExtras,
    byMarcher?: Record<string, number>,
    compared?: Record<string, number>,
    throughCount?: number,
): number {
    const play = omPlayer(show);
    let worst = 0;
    const last = Math.min(lastOmCount(show), throughCount ?? Infinity);
    for (const [marcherId, sourceId] of Object.entries(extras.sourceIds)) {
        let own = 0;
        let counts = 0;
        for (let k = 0; k <= last; k++) {
            const p = sourcePointAt(drill, sourceId, k);
            if (!p) continue;
            counts++;
            const want = toOmSteps(drill, p);
            const got = play(marcherId, k);
            own = Math.max(own, Math.hypot(got[0] - want[0], got[1] - want[1]));
        }
        if (byMarcher) byMarcher[marcherId] = own;
        if (compared) compared[marcherId] = counts;
        worst = Math.max(worst, own);
    }
    return worst;
}
