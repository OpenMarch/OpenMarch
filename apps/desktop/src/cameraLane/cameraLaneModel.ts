/**
 * What the camera lane shows and plays (fork #1519), from the stored cuts: pure functions shared by
 * the timeline's Cameras lane, Director Mode and the 3D View following it.
 */
import type { CameraCut, CutTransition } from "@/db-functions/cameraCuts";
import type { LaneCamera } from "./useVenueCameraNames";
import { beatAtTime, type BeatTiming } from "@/timeline/timeMap";

/** One cut's bar: from its beat until the next cut, or the show's end. */
export interface CameraLaneBar {
    readonly cutId: number;
    readonly beatId: number;
    /** Spec beats (index in the show's beats) */
    readonly from: number;
    readonly to: number;
    readonly cameraId: string | null;
    /** The camera's name; null while the venue's cameras load, or when it is missing */
    readonly name: string | null;
    /** The venue's list has no camera of this id (removed, or another venue's) */
    readonly missing: boolean;
}

/**
 * The lane's bars, in show order. A cut whose beat isn't in `specOf` (a stale read) is left out.
 * `cameras` null means the venue's cameras are still loading: no bar is missing yet.
 */
export function cameraLaneBars({
    cuts,
    specOf,
    beatCount,
    cameras,
}: {
    cuts: readonly CameraCut[];
    specOf: ReadonlyMap<number, number>;
    beatCount: number;
    cameras: readonly Pick<LaneCamera, "id" | "name">[] | null;
}): CameraLaneBar[] {
    const placed = cuts
        .map((cut) => ({ cut, at: specOf.get(cut.beatId) }))
        .filter((p): p is { cut: CameraCut; at: number } => p.at !== undefined)
        .sort((a, b) => a.at - b.at || a.cut.id - b.cut.id);
    return placed.map(({ cut, at }, i) => {
        const camera =
            cut.cameraId === null
                ? undefined
                : cameras?.find((c) => c.id === cut.cameraId);
        return {
            cutId: cut.id,
            beatId: cut.beatId,
            from: at,
            to: placed[i + 1]?.at ?? beatCount,
            cameraId: cut.cameraId,
            name: camera?.name ?? null,
            missing: cameras !== null && !camera,
        };
    });
}

/**
 * The cuts as a move of cut `cutId` to `beatId` would leave them: the one moved wins where it
 * lands, as `moveCameraCut` writes it. For the drag's preview.
 */
export function withCutMoved(
    cuts: readonly CameraCut[],
    cutId: number,
    beatId: number,
): CameraCut[] {
    return cuts
        .filter((c) => c.id === cutId || c.beatId !== beatId)
        .map((c) => (c.id === cutId ? { ...c, beatId } : c));
}

/** A cut as the 3D View plays it: its show time, camera, and how it changes camera. */
export interface TimedCut {
    readonly cutId: number;
    readonly startMs: number;
    readonly cameraId: string | null;
    /** How it changes camera; a plain cut when left out */
    readonly transition?: CutTransition;
    /**
     * The show time its transition runs over: before `startMs` for a fade (it is fully on the new
     * camera on its count), from `startMs` for a smooth move (it starts on its count). Equal for a
     * plain cut.
     */
    readonly fromMs?: number;
    readonly toMs?: number;
}

/**
 * The cuts in show time, in order, from each beat's time (seconds). Cuts on unknown beats drop.
 * `beats` in show order. A transition's counts are measured from its cut's beat; one never
 * reaches past the cut before (a fade) or the cut after (a move), and a move ends where the next
 * cut's fade starts.
 */
export function timedCuts(
    cuts: readonly CameraCut[],
    beats: readonly { id: number; timestamp: number }[],
): TimedCut[] {
    const indexOf = new Map(beats.map((b, i) => [b.id, i]));
    const msAt = (i: number) =>
        (beats[Math.min(beats.length - 1, Math.max(0, i))]?.timestamp ?? 0) *
        1000;
    const placed = cuts
        .flatMap((cut) => {
            const index = indexOf.get(cut.beatId);
            return index === undefined
                ? []
                : [{ cut, index, startMs: msAt(index) }];
        })
        .sort((a, b) => a.startMs - b.startMs || a.cut.id - b.cut.id);
    const timed = placed.map(({ cut, index, startMs }, i) => {
        const transition = cut.transition ?? "cut";
        const counts = cut.transitionCounts ?? 0;
        const previous = placed[i - 1]?.startMs;
        const next = placed[i + 1]?.startMs;
        let fromMs = startMs;
        let toMs = startMs;
        if (transition === "smooth" && counts > 0)
            toMs = Math.min(msAt(index + counts), next ?? Infinity);
        else if (transition !== "cut" && counts > 0)
            fromMs = Math.max(msAt(index - counts), previous ?? -Infinity);
        return {
            cutId: cut.id,
            startMs,
            cameraId: cut.cameraId,
            transition,
            fromMs,
            toMs,
        };
    });
    // A move and the next cut's fade never overlap: the move ends where the fade starts
    return timed.map((cut, i) => {
        const next = timed[i + 1];
        return cut.transition === "smooth" && next && next.fromMs < cut.toMs
            ? { ...cut, toMs: Math.max(cut.startMs, next.fromMs) }
            : cut;
    });
}

/** A transition running at a show time: from one cut's camera to the next, `t` of the way. */
export interface TransitionNow {
    readonly transition: Exclude<CutTransition, "cut">;
    readonly from: TimedCut;
    readonly to: TimedCut;
    /** 0 to 1 */
    readonly t: number;
}

/**
 * The transition running at show time `ms`, or null. Only between two cuts: the first cut has no
 * camera to come from, so it plays as a plain cut.
 */
export function transitionAt(
    cuts: readonly TimedCut[],
    ms: number,
): TransitionNow | null {
    for (let i = 1; i < cuts.length; i++) {
        const to = cuts[i]!;
        const transition = to.transition ?? "cut";
        if (transition === "cut") continue;
        const fromMs = to.fromMs ?? to.startMs;
        const toMs = to.toMs ?? to.startMs;
        if (toMs <= fromMs || ms < fromMs || ms >= toMs) continue;
        return {
            transition,
            from: cuts[i - 1]!,
            to,
            t: (ms - fromMs) / (toMs - fromMs),
        };
    }
    return null;
}

/** How many cuts show each camera, by camera id. */
export function cutsPerCamera(
    cuts: readonly { cameraId: string | null }[],
): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const cut of cuts)
        if (cut.cameraId !== null)
            counts.set(cut.cameraId, (counts.get(cut.cameraId) ?? 0) + 1);
    return counts;
}

/**
 * How many cuts would lose their camera if the venue's list went from `before` to `after`: cuts on
 * a camera that is in `before` and not in `after`. Cuts already missing theirs don't count.
 */
export function cutsLosingCamera(
    cuts: readonly { cameraId: string | null }[],
    before: readonly { id: string }[],
    after: readonly { id: string }[],
): number {
    const had = new Set(before.map((c) => c.id));
    const kept = new Set(after.map((c) => c.id));
    return cuts.filter(
        (c) =>
            c.cameraId !== null && had.has(c.cameraId) && !kept.has(c.cameraId),
    ).length;
}

/**
 * The camera on air at show time `ms`: the last cut at or before it. Before the first cut, the
 * first cut's camera, as the 3D View shows it there. Null with no cuts.
 */
export function cameraOnAir(
    cuts: readonly TimedCut[],
    ms: number,
): string | null {
    let onAir = cuts[0]?.cameraId ?? null;
    for (const cut of cuts) {
        if (cut.startMs > ms) break;
        onAir = cut.cameraId;
    }
    return onAir;
}

/**
 * The count a cut made while the show plays lands on: the nearest count to show time `seconds`,
 * never the show's start (index 0, where no cue goes either). Null with no counts.
 */
export function liveCutBeat<B extends BeatTiming & { readonly id: number }>(
    beats: readonly B[],
    seconds: number,
): B | null {
    if (beats.length < 2) return null;
    const index = Math.round(beatAtTime(beats, seconds));
    return beats[Math.min(beats.length - 1, Math.max(1, index))] ?? null;
}
