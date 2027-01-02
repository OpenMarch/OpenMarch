/**
 * Which direction changes to build, and when (fork #1682). The plans name
 * every change a performer makes with no shipped clip, built or not
 * (`MarcherPlan.sites`); these are built near the playhead, a few at a time
 * between frames, into the bake's pool (`render/livePool.ts`). Playback
 * plays a change once it's in the pool, and its stand-in, the swap, until
 * then (`MarcherMotion`).
 *
 * - **Nearest first.** While playing, only the changes still ahead of the
 *   performers are worth building (one they're already in keeps its swap to
 *   its end), up to {@link AHEAD_PLAYING} counts ahead. Paused, those around
 *   the playhead, more ahead than behind.
 * - **Then the rest.** Paused with nothing left to build there, the rest of
 *   the show's changes are built while the pool has room (`stepRest`), so
 *   playing right after a jump finds them built.
 * - **Full pool.** The change whose next use is furthest away, or that the
 *   playhead has passed, goes to make room; never one nearer than the
 *   change being built, nor one a performer is playing.
 * - **Export.** Every change a frame and the next few counts play is built
 *   before the frame is drawn (`ensure`), so a video comes out the same on
 *   every machine (fork #1666).
 */
import type { AnimationClip } from "three";
import type { MarcherPlan } from "@/view3d/core/marchers/planner";
import type { LiveProgress } from "../liveProgressStore";

/** What `window.view3dLiveChanges` reads: the pool and the changes, for scripted measures. */
export interface LiveChangesProbe {
    /** The pool, the builds and how the changes performers started went (`MotionStats`). */
    stats: () => Record<string, unknown>;
    /** Changes meeting plan counts [`lo`, `hi`) from the playhead still to build. */
    waiting: (lo: number, hi: number) => number;
    /** Starts the performers' counts of built and snapped changes again. */
    resetStats: () => void;
}

declare global {
    // eslint-disable-next-line no-unused-vars
    interface Window {
        /** The 3D View's built direction changes, for scripted measures (`Performers.tsx`). */
        view3dLiveChanges?: LiveChangesProbe;
    }
}

/** While playing, build the changes this many counts ahead of the performers. */
export const AHEAD_PLAYING = 32;
/** Paused, build the changes this many counts ahead of the playhead… */
export const AHEAD_PAUSED = 16;
/** …and this many behind it. */
export const BEHIND_PAUSED = 8;
/** A change behind the playhead counts as this many times further than one ahead. */
export const BEHIND_WEIGHT = 2;
/** An export frame waits for the changes up to this many counts after it. */
export const EXPORT_AHEAD = 4;
/** How far before a change's end `LiveSiteIndex.peak` starts a window (counts). */
const PEAK_EPSILON = 1e-6;

/** One performer's change: where it plays in its plan (count clock). */
export interface SiteRef {
    slot: number;
    /** Its index in the slot's `MarcherPlan.sites`. */
    site: number;
    /** The bake row it plays (`LiveSite.row`). */
    row: string;
    from: number;
    to: number;
}

/** Every performer's changes, by where they start and by the row they play. */
export class LiveSiteIndex {
    /** Sorted by `from`. */
    readonly refs: readonly SiteRef[];
    readonly byRow = new Map<string, SiteRef[]>();
    private readonly starts: Float64Array;
    /** The longest a change's span is, in counts. */
    private readonly longest: number;

    constructor(plans: readonly (MarcherPlan | null)[]) {
        const refs: SiteRef[] = [];
        plans.forEach((plan, slot) =>
            plan?.sites?.forEach((s, site) =>
                refs.push({ slot, site, row: s.row, from: s.from, to: s.to }),
            ),
        );
        refs.sort((a, b) => a.from - b.from);
        this.refs = refs;
        this.starts = Float64Array.from(refs, (r) => r.from);
        let longest = 0;
        for (const r of refs) {
            longest = Math.max(longest, r.to - r.from);
            let list = this.byRow.get(r.row);
            if (!list) this.byRow.set(r.row, (list = []));
            list.push(r);
        }
        this.longest = longest;
    }

    /** Distinct rows the changes play. */
    get rows(): number {
        return this.byRow.size;
    }

    /** The first ref starting at or after `c`. */
    private lowerBound(c: number): number {
        let lo = 0;
        let hi = this.starts.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (this.starts[mid] < c) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    /** Calls `visit` for every change whose span meets [lo, hi). */
    touching(lo: number, hi: number, visit: (ref: SiteRef) => void): void {
        for (
            let i = this.lowerBound(lo - this.longest);
            i < this.refs.length && this.refs[i].from < hi;
            i++
        ) {
            const r = this.refs[i];
            if (r.to > lo) visit(r);
        }
    }

    /** The rows the changes meeting [lo, hi) play. */
    rowsTouching(lo: number, hi: number): Set<string> {
        const out = new Set<string>();
        this.touching(lo, hi, (r) => out.add(r.row));
        return out;
    }

    /**
     * The most distinct rows the changes meeting any window of `span` counts
     * play: what an export frame may need in the pool at once.
     */
    peak(span: number): number {
        if (this.refs.length === 0) return 0;
        // As a window [s, s + span) slides on, a change leaves it once s
        // reaches its end, so the most it meets is just before one leaves:
        // windows starting a hair before each change's end cover every
        // maximum.
        const byTo = [...this.refs].sort((a, b) => a.to - b.to);
        const inWindow = new Map<string, number>();
        let most = 0;
        let i = 0;
        let j = 0;
        for (const ref of byTo) {
            const s = ref.to - PEAK_EPSILON;
            for (; i < this.refs.length && this.refs[i].from < s + span; i++) {
                const row = this.refs[i].row;
                inWindow.set(row, (inWindow.get(row) ?? 0) + 1);
            }
            for (; j < byTo.length && byTo[j].to <= s; j++) {
                const row = byTo[j].row;
                const n = (inWindow.get(row) ?? 0) - 1;
                if (n <= 0) inWindow.delete(row);
                else inWindow.set(row, n);
            }
            most = Math.max(most, inWindow.size);
        }
        return most;
    }
}

/**
 * How far a change is from plan count `planC`, for building it: while
 * playing, how far ahead it starts, Infinity once performers are in it or
 * past it (it keeps its swap to its end, `MarcherMotion`); paused, ahead or
 * behind, behind counting {@link BEHIND_WEIGHT} times.
 */
export function siteDistance(
    ref: Pick<SiteRef, "from" | "to">,
    planC: number,
    playing: boolean,
): number {
    if (playing) return ref.from > planC + 1 ? ref.from - planC : Infinity;
    if (ref.to <= planC) return (planC - ref.to + 1) * BEHIND_WEIGHT;
    return Math.max(0, ref.from - planC);
}

/** What the scheduler builds into: the bake's pool (`LivePool`). */
export interface LivePoolLike {
    readonly slots: number;
    readonly full: boolean;
    has(row: string): boolean;
    put(row: string, clip: AnimationClip): boolean;
    /** As `put`, with the row's samples made on another thread. */
    putRows(row: string, frames: number, rows: Float32Array): boolean;
    drop(row: string): boolean;
    resident(): IterableIterator<string>;
}

/**
 * A pool with no slots, for a bake whose own rows leave no room under the
 * memory budget: every change is refused for room, and its performers swap.
 */
export const NO_POOL: LivePoolLike = {
    slots: 0,
    full: true,
    has: () => false,
    put: () => false,
    putRows: () => false,
    drop: () => false,
    resident: () => [][Symbol.iterator](),
};

/**
 * Where a row stands that is built on another thread: its samples are here
 * (`ready`, given once), it's being built (`pending`), it doesn't hold up
 * (`failed`), or it's to be built on this thread after all (`here`).
 */
export type RemoteBuild =
    | { state: "ready"; frames: number; rows: Float32Array }
    | { state: "pending" | "failed" | "here" };

export interface LiveSchedulerDeps {
    index: LiveSiteIndex;
    pool: LivePoolLike;
    /** Row `row`'s clip, built if need be (about 25 ms): null when it can't be built. */
    clipFor: (row: string) => AnimationClip | null;
    /**
     * Lets go of a row nothing may play any more, the playhead at plan count
     * `planC`: false while a performer plays it or is about to.
     */
    release: (row: string, planC: number) => boolean;
    /**
     * Builds a row on another thread (`liveBuilder.ts`), asking for it if
     * nobody has. Without it, and for an export's frames (`ensure`), rows are
     * built on this thread with `clipFor`.
     */
    remote?: (row: string) => RemoteBuild;
}

/** Builds the changes near the playhead into the pool, nearest first. */
export class LiveScheduler {
    /** Rows that can't be built: their performers keep the swap. */
    readonly failed = new Set<string>();
    /** Rows refused for want of room, with the plan count they were last refused at. */
    private readonly noRoom = new Map<string, number>();
    /** Rows put in the pool so far, again ones included. */
    built = 0;
    /** Rows dropped to make room. */
    dropped = 0;
    /**
     * Set once a video export builds its frames (`ensure`): from then on only
     * the export decides what's in the pool, so the same changes have room
     * on every machine. A scheduler serves one scene; an export has its own.
     */
    private exporting = false;

    constructor(private readonly deps: LiveSchedulerDeps) {}

    private distance(row: string, planC: number, playing: boolean): number {
        let d = Infinity;
        for (const r of this.deps.index.byRow.get(row) ?? [])
            d = Math.min(d, siteDistance(r, planC, playing));
        return d;
    }

    /** The rows still to build near `planC`, nearest first, with their distance. */
    wanted(planC: number, playing: boolean): { row: string; d: number }[] {
        const { index, pool } = this.deps;
        const lo = playing ? planC + 1 : planC - BEHIND_PAUSED;
        const hi = planC + (playing ? AHEAD_PLAYING : AHEAD_PAUSED);
        const best = new Map<string, number>();
        const at = Math.floor(planC);
        index.touching(lo, hi, (r) => {
            if (pool.has(r.row) || this.failed.has(r.row)) return;
            if (this.noRoom.get(r.row) === at) return;
            const d = siteDistance(r, planC, playing);
            if (d === Infinity) return;
            const was = best.get(r.row);
            if (was === undefined || d < was) best.set(r.row, d);
        });
        return [...best]
            .map(([row, d]) => ({ row, d }))
            .sort((a, b) => a.d - b.d || (a.row < b.row ? -1 : 1));
    }

    /** A change nearer than this may find room (`place`): Infinity while a slot is free. */
    private roomWithin(planC: number, playing: boolean): number {
        const { pool } = this.deps;
        if (!pool.full) return Infinity;
        let far = -Infinity;
        for (const r of pool.resident())
            far = Math.max(far, this.distance(r, planC, playing));
        return far;
    }

    /**
     * Puts `row` in the pool, making room by dropping the row used furthest
     * away when that's further than `d` and not `kept`. "failed" when the
     * row can't be built.
     */
    private place(
        row: string,
        d: number,
        planC: number,
        playing: boolean,
        kept: ReadonlySet<string> | null,
        /** Puts the row's samples in, once there's room: false when it can't be built. */
        fill: () => boolean = () => {
            const clip = this.deps.clipFor(row);
            return !!clip && this.deps.pool.put(row, clip);
        },
    ): "in" | "failed" | "noRoom" {
        const { pool, release } = this.deps;
        if (pool.has(row)) return "in";
        if (pool.slots === 0) return "noRoom";
        if (pool.full) {
            // a row a performer is playing refuses to go: try the next furthest
            const refused = new Set<string>();
            for (;;) {
                let victim: string | null = null;
                let far = d;
                for (const r of pool.resident()) {
                    if (kept?.has(r) || refused.has(r)) continue;
                    const rd = this.distance(r, planC, playing);
                    if (rd > far) {
                        far = rd;
                        victim = r;
                    }
                }
                if (victim === null) return "noRoom";
                if (release(victim, planC)) {
                    pool.drop(victim);
                    this.dropped++;
                    break;
                }
                refused.add(victim);
            }
        }
        let placed = false;
        try {
            placed = fill();
        } catch (e) {
            // one change that won't build mustn't stop the rest: it swaps
            // eslint-disable-next-line no-console -- say why it swaps
            console.warn(`3D View: direction change ${row} failed`, e);
        }
        if (!placed) {
            this.failed.add(row);
            this.noRoom.delete(row);
            return "failed";
        }
        this.built++;
        this.noRoom.delete(row);
        return "in";
    }

    /**
     * Builds the nearest change still to build around plan count `planC`:
     * false when there's none left (or no room for them), and always once an
     * export builds its own (`ensure`). With `remote`, puts in the nearest
     * one that's back from the other thread, and is false while none is.
     */
    step(planC: number, playing: boolean): boolean {
        if (this.exporting) return false;
        const room = this.deps.remote ? this.roomWithin(planC, playing) : 0;
        for (const { row, d } of this.wanted(planC, playing)) {
            // built elsewhere only if it may have room (`place` refuses it below)
            const got = this.build(row, d, planC, playing, d < room);
            // the next nearest may be back already
            if (got === "pending") continue;
            if (got === "noRoom") {
                // nothing further to make room from: the rest are further still
                this.noRoom.set(row, Math.floor(planC));
                return false;
            }
            return true;
        }
        return false;
    }

    /**
     * `place`s `row`, built on the other thread if `elsewhere` and there is
     * one: "pending" while it's still being built there.
     */
    private build(
        row: string,
        d: number,
        planC: number,
        playing: boolean,
        elsewhere: boolean,
    ): "in" | "failed" | "noRoom" | "pending" {
        const { remote, pool } = this.deps;
        const build = remote && elsewhere ? remote(row) : null;
        if (build?.state === "pending") return "pending";
        if (build?.state === "failed") {
            this.failed.add(row);
            this.noRoom.delete(row);
            return "failed";
        }
        return this.place(
            row,
            d,
            planC,
            playing,
            null,
            build?.state === "ready"
                ? () => pool.putRows(row, build.frames, build.rows)
                : undefined,
        );
    }

    /**
     * Builds the change nearest plan count `planC` still to build anywhere
     * in the show, for a paused scene with nothing left to `step`: false
     * when there's none left, no room, or an export builds its own. It only
     * makes room from rows no change plays any more (an edit took them out).
     * With `remote`, as `step`: false while none is back.
     */
    stepRest(planC: number): boolean {
        if (this.exporting) return false;
        const { index, pool } = this.deps;
        // paused, only a row no change plays is infinitely far
        if (this.roomWithin(planC, false) !== Infinity) return false;
        const at = Math.floor(planC);
        const left = [...index.byRow.keys()]
            .filter(
                (row) =>
                    !pool.has(row) &&
                    !this.failed.has(row) &&
                    this.noRoom.get(row) !== at,
            )
            .map((row) => ({ row, d: this.distance(row, planC, false) }))
            .sort((a, b) => a.d - b.d);
        for (const { row } of left) {
            // further than any change the show plays: only unused rows make room
            const d = Number.MAX_VALUE;
            const got = this.build(row, d, planC, false, true);
            if (got === "pending") continue;
            if (got === "noRoom") {
                this.noRoom.set(row, at);
                return false;
            }
            return true;
        }
        return false;
    }

    /**
     * Every row the changes meeting [`lo`, `hi`) play, in the pool or known
     * not to build, for an export frame: builds up to `budgetMs` and returns
     * how many are left (0 when done). Rows meeting the window are never
     * dropped for one another; those that don't fit are listed in `noRoom`.
     */
    ensure(
        lo: number,
        hi: number,
        planC: number,
        budgetMs = Infinity,
    ): { left: number; noRoom: string[] } {
        this.exporting = true;
        const need = this.deps.index.rowsTouching(lo, hi);
        const start = performance.now();
        const noRoom: string[] = [];
        let left = 0;
        for (const row of [...need].sort()) {
            if (this.deps.pool.has(row) || this.failed.has(row)) continue;
            if (performance.now() - start > budgetMs) {
                left++;
                continue;
            }
            if (this.place(row, 0, planC, true, need) === "noRoom") {
                this.noRoom.set(row, Math.floor(planC));
                noRoom.push(row);
            }
        }
        return { left, noRoom };
    }

    /**
     * The changes around `planC` for the overlay: the window the scheduler
     * builds in, by row. While playing, that's the changes still ahead of
     * the performers (`wanted`): one they're in keeps its swap to its end. A
     * change counts as having no room while its last refusal is this count
     * or the one before; after that the scheduler tries it again.
     */
    progress(planC: number, playing: boolean): LiveProgress {
        const { index, pool } = this.deps;
        const lo = playing ? planC + 1 : planC - BEHIND_PAUSED;
        const hi = planC + (playing ? AHEAD_PLAYING : AHEAD_PAUSED);
        const at = Math.floor(planC);
        const out = { built: 0, waiting: 0, failed: 0, noRoom: 0 };
        const rows = new Set<string>();
        index.touching(lo, hi, (r) => {
            if (siteDistance(r, planC, playing) !== Infinity) rows.add(r.row);
        });
        for (const row of rows) {
            if (pool.has(row)) out.built++;
            else if (this.failed.has(row)) out.failed++;
            else if (pool.slots === 0 || this.refusedNear(row, at))
                out.noRoom++;
            else out.waiting++;
        }
        return out;
    }

    /** Whether `row` was refused for room at count `at` or the one before. */
    private refusedNear(row: string, at: number): boolean {
        const when = this.noRoom.get(row);
        return when !== undefined && Math.abs(at - when) <= 1;
    }
}
