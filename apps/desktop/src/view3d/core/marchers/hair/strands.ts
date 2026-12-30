/**
 * How the hair that hangs moves: a ponytail, a braid or loose hair is a
 * strand, a chain of a few links from where it is tied on the head. It lags
 * the head, swings on and settles, and lies on the head, the neck and the
 * back instead of passing through them.
 *
 * It keeps silk's rule (`silkSprings.ts`): how it hangs at a moment is worked
 * out from where the head and chest were over the last 1.5 to 2.5 seconds of
 * the show, never from what was last drawn, so a count gives the same hair
 * played, scrubbed, jumped to or exported. The steps fall on fixed moments of
 * show time, and so do the starts of the replays, a second apart: a frame is a
 * blend of the replays from two starts. What is kept is a cache of that.
 *
 * Space: the performer's own, in meters (class 1.00), moving with them but
 * turned the way the field is, so hair lags a performer who turns. Pure: no
 * three.js.
 */
import type { Vec3 } from "../../instruments/mesh";
import { ROUND_HEAD, headReach } from "./head";

/** First takes, tuned by eye. */
export const HAIR_PHYSICS = {
    /** A step, s; how many at least a replay takes; and how many its start stays put. */
    step: 0.02,
    steps: 75,
    stay: 50,
    /** Steps of falling still into place before a replay starts. */
    settle: 40,
    gravity: 9.81,
    /** How much of the performer's own speeding up and stopping the hair feels, of all of it. */
    inertia: 0.7,
    /** How fast the air stops a swing, per second, and the share of the performer's travel it blows with. */
    air: 2.6,
    travelAir: 0.35,
    /** Rounds of putting the links right a step. */
    passes: 3,
    /** How much of its sliding hair lying on something loses a step. */
    grip: 0.12,
    /** The fastest it goes past the head, m/s. */
    fastest: 7,
    /** The hair between the scalp and what lies on it, m. */
    scalp: 0.008,
} as const;

/** Links in a strand; its nodes are the root and each link's end. */
export const STRAND_SEGMENTS = 5;
export const STRAND_NODES = STRAND_SEGMENTS + 1;

/** One strand of a style. */
export interface StrandSpec {
    /** Where its nodes are as it was tied, the root first, on the head at bind (m). */
    rest: readonly Vec3[];
    length: number;
    /** Half as wide as it is at each node (m): how far it is kept off the body. */
    radius: readonly number[];
    /** How firmly each node keeps to where it was tied, 0 to 1. */
    stiff: readonly number[];
    /** Where its nodes come to hang on someone standing still ({@link HairStrands.hung}); as it was tied without. */
    hang?: readonly Vec3[];
}

/** How far a body's back reaches behind its upright, by height (m, class 1.00 at bind). */
export interface Back {
    y: readonly number[];
    reach: readonly number[];
}
/** `neutral-average`'s; `backOf` measures the others. */
export const PLAIN_BACK: Back = {
    y: [1.2, 1.29, 1.378, 1.43, 1.472],
    reach: [0.087, 0.1, 0.099, 0.082, 0.057],
};

/**
 * Floats in one read of a performer: the head's and the chest's matrices (each
 * three columns and where it is, 3 floats each), as the performer stood then,
 * turned the way the field is; and their travel over the ground (x, z), m/s.
 */
export const HAIR_READ_FLOATS = 26;
const CHEST = 12;
const TRAVEL = 24;
/** Writes the performer as they were at show time `seconds` into `out` from `o`. */
export type HairReader = (
    seconds: number,
    out: Float64Array,
    o: number,
) => void;

/** The longest hair remembers, s. */
export const HAIR_MEMORY_S =
    (HAIR_PHYSICS.steps + HAIR_PHYSICS.stay + 2) * HAIR_PHYSICS.step;

const READS = HAIR_PHYSICS.steps + HAIR_PHYSICS.stay + 3;
/** Floats a node: where it is and its speed; then where it is on the head, this step and the one before. */
const NODE = 12;

/** One performer's strands and the replays kept of them. */
export interface HairReplay {
    strands: readonly StrandSpec[];
    back: Back;
    /** The step both replays are at; NaN for none. */
    at: number;
    older: Float64Array;
    newer: Float64Array;
    reads: Float64Array;
    readAt: Float64Array;
    /** Both replays as they were every {@link MARK_EVERY} steps, so a scrub back doesn't start over. */
    marks: Float64Array;
    /** The step each mark is of, the older replay's marks first; NaN for none. */
    markAt: Float64Array;
}
/** Steps between marks, and how many are kept of a replay: those of this start and the one before. */
const MARK_EVERY = 10;
const MARKS = (2 * HAIR_PHYSICS.stay) / MARK_EVERY;

/** Where the mark of step `i` (a multiple of {@link MARK_EVERY}) of a replay is kept. */
const markOf = (i: number, which: 0 | 1) =>
    which * MARKS + ((((i / MARK_EVERY) % MARKS) + MARKS) % MARKS);

const P: Vec3 = [0, 0, 0];

/** Takes `P` through the matrix at `m[o]`. */
function out3(m: ArrayLike<number>, o: number): void {
    const [x, y, z] = P;
    for (let r = 0; r < 3; r++)
        P[r] =
            m[o + r] * x + m[o + 3 + r] * y + m[o + 6 + r] * z + m[o + 9 + r];
}
/** Takes `P` back through it (a turn and a move, no stretch). */
function in3(m: ArrayLike<number>, o: number): void {
    const x = P[0] - m[o + 9];
    const y = P[1] - m[o + 10];
    const z = P[2] - m[o + 11];
    for (let c = 0; c < 3; c++)
        P[c] = m[o + c * 3] * x + m[o + c * 3 + 1] * y + m[o + c * 3 + 2] * z;
}

/** How far behind the upright `back` reaches at height `y`, `x` to a side. */
function reachAt(back: Back, x: number, y: number): number {
    const n = back.y.length;
    let i = 0;
    while (i < n - 2 && y > back.y[i + 1]) i++;
    const t = Math.min(
        Math.max((y - back.y[i]) / (back.y[i + 1] - back.y[i]), 0),
        1,
    );
    const deep = back.reach[i] + t * (back.reach[i + 1] - back.reach[i]);
    // flat between the shoulder blades, then around to the sides
    return deep - 0.34 * Math.max(Math.abs(x) - 0.045, 0);
}

/** How far up the neck's axis starts in the chest and ends in the head, how far back it stands, and how thick it is (m). */
const NECK = { from: 1.46, to: 1.575, z: -0.006, r: 0.051 };

/** Puts `P` off the back, the neck and the head, `r` clear of each: whether it had to. */
function clear(
    read: ArrayLike<number>,
    o: number,
    back: Back,
    r: number,
): boolean {
    let hit = false;
    // the back and the shoulders' tops, seen from the chest
    in3(read, o + CHEST);
    if (P[1] < 1.475 - 0.14 * Math.max(Math.abs(P[0]) - 0.05, 0) + r) {
        const z = -(reachAt(back, P[0], P[1]) + r);
        if (P[2] > z && P[2] < 0.07) {
            P[2] = z;
            hit = true;
        }
    }
    out3(read, o + CHEST);
    // the neck, from one to the other
    const m = read;
    const c = o + CHEST;
    let ax = m[c + 3] * NECK.from + m[c + 6] * NECK.z + m[c + 9];
    let ay = m[c + 4] * NECK.from + m[c + 7] * NECK.z + m[c + 10];
    let az = m[c + 5] * NECK.from + m[c + 8] * NECK.z + m[c + 11];
    const ux = m[o + 3] * NECK.to + m[o + 6] * NECK.z + m[o + 9] - ax;
    const uy = m[o + 4] * NECK.to + m[o + 7] * NECK.z + m[o + 10] - ay;
    const uz = m[o + 5] * NECK.to + m[o + 8] * NECK.z + m[o + 11] - az;
    const t = Math.min(
        Math.max(
            ((P[0] - ax) * ux + (P[1] - ay) * uy + (P[2] - az) * uz) /
                (ux * ux + uy * uy + uz * uz),
            0,
        ),
        1,
    );
    ax = P[0] - ax - t * ux;
    ay = P[1] - ay - t * uy;
    az = P[2] - az - t * uz;
    const d = Math.sqrt(ax * ax + ay * ay + az * az);
    if (d < NECK.r + r && d > 1e-6) {
        const by = (NECK.r + r) / d - 1;
        P[0] += ax * by;
        P[1] += ay * by;
        P[2] += az * by;
        hit = true;
    }
    // the head and the hair on it
    in3(read, o);
    const flat = Math.sqrt(P[0] * P[0] + P[2] * P[2]);
    if (P[1] > 1.56 && P[1] < 1.79 && flat < 0.17 && flat > 1e-6) {
        const surface = flat / headReach(ROUND_HEAD, P[0], P[1], P[2]);
        const need = surface + HAIR_PHYSICS.scalp + r;
        if (flat < need) {
            P[0] *= need / flat;
            P[2] *= need / flat;
            hit = true;
        }
    }
    out3(read, o);
    return hit;
}

/** Works out performers' strands. Its scratch is shared: one performer at a time. */
export class HairStrands {
    /** How many steps have been worked out. */
    stepped = 0;
    private readonly still = new Float64Array(HAIR_READ_FLOATS);
    private readonly was = new Float64Array(STRAND_NODES * 3);
    private readonly hit = new Uint8Array(STRAND_NODES);

    constructor() {
        // someone standing as at bind
        for (const o of [0, CHEST])
            this.still[o] = this.still[o + 4] = this.still[o + 8] = 1;
    }

    /**
     * `strands` as they hang on someone who stands still with this `back`,
     * `length` and `volume` of the style's own.
     */
    hung(
        strands: readonly StrandSpec[],
        back: Back,
        length: number,
        volume: number,
    ): StrandSpec[] {
        const own = strands.map((s) => {
            const [root] = s.rest;
            return {
                ...s,
                length: s.length * length,
                radius: s.radius.map((r) => r * volume),
                rest: s.rest.map(
                    (p) =>
                        p.map(
                            (x, a) => root[a] + (x - root[a]) * length,
                        ) as Vec3,
                ),
            };
        });
        const state = new Float64Array(this.floats(own));
        this.lay(own, this.still, 0, state);
        this.rest(own, back, this.still, 0, state, 400);
        return own.map((s, k) => ({
            ...s,
            hang: s.rest.map((p, i) => {
                const n = (k * STRAND_NODES + i) * NODE;
                return i ? [state[n], state[n + 1], state[n + 2]] : p;
            }),
        }));
    }

    /** Room for the replays of `strands`, as {@link hung} has them, on `back`. */
    replay(strands: readonly StrandSpec[], back: Back): HairReplay {
        const n = this.floats(strands);
        return {
            strands,
            back,
            at: NaN,
            older: new Float64Array(n),
            newer: new Float64Array(n),
            reads: new Float64Array(READS * HAIR_READ_FLOATS),
            readAt: new Float64Array(READS).fill(NaN),
            marks: new Float64Array(n * MARKS * 2),
            markAt: new Float64Array(MARKS * 2).fill(NaN),
        };
    }

    private floats(strands: readonly StrandSpec[]): number {
        return strands.length * STRAND_NODES * NODE;
    }

    static forget(r: HairReplay): void {
        r.at = NaN;
        r.readAt.fill(NaN);
        r.markAt.fill(NaN);
    }

    /** Forgets what `r` read from show time `seconds` on: the performer did something else from there. */
    static forgetFrom(r: HairReplay, seconds: number, stagger: number): void {
        const first = Math.floor(seconds / HAIR_PHYSICS.step + stagger);
        if (r.at >= first) r.at = NaN;
        for (let i = 0; i < READS; i++)
            if (r.readAt[i] >= first) r.readAt[i] = NaN;
        for (let i = 0; i < MARKS * 2; i++)
            if (r.markAt[i] >= first) r.markAt[i] = NaN;
    }

    /**
     * Where the strands' nodes are at show time `seconds`, on the head at
     * bind, into `out`: 3 floats a node, strand by strand from the root.
     * `stagger` (steps, 0 or more) shifts the performer's steps, so a line's
     * replays don't all start in one frame.
     */
    solve(
        seconds: number,
        stagger: number,
        read: HairReader,
        r: HairReplay,
        out: Float64Array,
    ): void {
        const { step, steps, stay } = HAIR_PHYSICS;
        const g = seconds / step + stagger;
        const before = Math.floor(g);
        const part = g - before;
        // the steps either side of the moment, and the hair between them
        const m = before + 1;
        const at = (i: number): number => {
            const slot = ((i % READS) + READS) % READS;
            const o = slot * HAIR_READ_FLOATS;
            if (r.readAt[slot] !== i) {
                read((i - stagger) * step, r.reads, o);
                r.readAt[slot] = i;
            }
            return o;
        };
        const start = Math.floor(m / stay) * stay - steps;
        this.catchUp(r, m, start, at);
        const x = (g + 1 - start - steps) / stay;
        const late = x * x * (3 - 2 * x);
        const n = r.strands.length * STRAND_NODES;
        for (let i = 0; i < n; i++)
            for (let a = 0; a < 3; a++) {
                const k = i * NODE + 6 + a;
                const older =
                    r.older[k + 3] + part * (r.older[k] - r.older[k + 3]);
                const newer =
                    r.newer[k + 3] + part * (r.newer[k] - r.newer[k + 3]);
                out[i * 3 + a] = older + late * (newer - older);
            }
    }

    private catchUp(
        r: HairReplay,
        m: number,
        start: number,
        at: (i: number) => number,
    ): void {
        const { steps, stay } = HAIR_PHYSICS;
        if (r.at === m) return;
        const was = Math.floor(r.at / stay) * stay - steps;
        const base = start + steps;
        // `which`: 0 the older replay, 1 the newer
        const on = (after: number, which: 0 | 1) => {
            const state = which ? r.newer : r.older;
            for (let i = after + 1; i <= m; i++) {
                this.advance(
                    r.strands,
                    r.back,
                    r.reads,
                    at(i - 1),
                    at(i),
                    state,
                );
                if (i < base || i % MARK_EVERY !== 0) continue;
                const k = markOf(i, which);
                r.marks.set(state, k * state.length);
                r.markAt[k] = i;
            }
        };
        const from = (first: number, which: 0 | 1) => {
            const state = which ? r.newer : r.older;
            const o = at(first);
            this.lay(r.strands, r.reads, o, state);
            this.rest(
                r.strands,
                r.back,
                r.reads,
                o,
                state,
                HAIR_PHYSICS.settle,
            );
            on(first, which);
        };
        const mark = Math.floor(m / MARK_EVERY) * MARK_EVERY;
        const marked =
            mark >= base &&
            r.markAt[markOf(mark, 0)] === mark &&
            r.markAt[markOf(mark, 1)] === mark;
        if (r.at < m && was === start) {
            on(r.at, 0);
            on(r.at, 1);
        } else if (marked) {
            for (const which of [0, 1] as const) {
                const state = which ? r.newer : r.older;
                const o = markOf(mark, which) * state.length;
                state.set(r.marks.subarray(o, o + state.length));
                on(mark, which);
            }
        } else if (r.at < m && was === start - stay) {
            const spare = r.older;
            r.older = r.newer;
            r.newer = spare;
            on(r.at, 0);
            from(start + stay, 1);
        } else {
            from(start, 0);
            from(start + stay, 1);
        }
        r.at = m;
    }

    /** Lays the strands as they hang on the head read at `o`, still. */
    private lay(
        strands: readonly StrandSpec[],
        reads: Float64Array,
        o: number,
        state: Float64Array,
    ): void {
        state.fill(0);
        strands.forEach((s, k) =>
            (s.hang ?? s.rest).forEach((p, i) => {
                const n = (k * STRAND_NODES + i) * NODE;
                for (let a = 0; a < 3; a++) P[a] = p[a];
                out3(reads, o);
                for (let a = 0; a < 3; a++) {
                    state[n + a] = P[a];
                    state[n + 6 + a] = state[n + 9 + a] = p[a];
                }
            }),
        );
    }

    /** Lets them fall still for `count` steps under the performer read at `o`. */
    private rest(
        strands: readonly StrandSpec[],
        back: Back,
        reads: Float64Array,
        o: number,
        state: Float64Array,
        count: number,
    ): void {
        const stop = () => {
            for (let n = 0; n < state.length; n += NODE)
                state[n + 3] = state[n + 4] = state[n + 5] = 0;
        };
        for (let k = 0; k < count; k++) {
            this.advance(strands, back, reads, o, o, state);
            stop();
        }
    }

    /** One step of every strand, the performer going from the read at `oA` to the one at `oB`. */
    private advance(
        strands: readonly StrandSpec[],
        back: Back,
        reads: Float64Array,
        oA: number,
        oB: number,
        state: Float64Array,
    ): void {
        this.stepped++;
        for (let k = 0; k < strands.length; k++)
            this.strand(
                strands[k],
                back,
                reads,
                oA,
                oB,
                state,
                k * STRAND_NODES * NODE,
            );
    }

    private strand(
        s: StrandSpec,
        back: Back,
        reads: Float64Array,
        oA: number,
        oB: number,
        state: Float64Array,
        at: number,
    ): void {
        const H = HAIR_PHYSICS;
        const h = H.step;
        const { was, hit } = this;
        const tx = reads[oB + TRAVEL];
        const tz = reads[oB + TRAVEL + 1];
        const jx = (tx - reads[oA + TRAVEL]) * H.inertia;
        const jz = (tz - reads[oA + TRAVEL + 1]) * H.inertia;
        const air = 1 - Math.exp(-H.air * h);
        // thrown on by its own speed, its weight and the air
        for (let i = 0; i < STRAND_NODES; i++) {
            const n = at + i * NODE;
            for (let a = 0; a < 3; a++) was[i * 3 + a] = state[n + a];
            hit[i] = 0;
            for (let a = 0; a < 3; a++) P[a] = s.rest[i][a];
            out3(reads, oB);
            if (i === 0) {
                for (let a = 0; a < 3; a++) state[n + a] = P[a];
                continue;
            }
            const vx = state[n + 3] - jx;
            const vy = state[n + 4] - H.gravity * h;
            const vz = state[n + 5] - jz;
            state[n] += (vx + (-tx * H.travelAir - vx) * air) * h;
            state[n + 1] += (vy - vy * air) * h;
            state[n + 2] += (vz + (-tz * H.travelAir - vz) * air) * h;
            // and held to how it was tied
            const k = s.stiff[i];
            for (let a = 0; a < 3; a++)
                state[n + a] += k * (P[a] - state[n + a]);
        }
        const link = s.length / STRAND_SEGMENTS;
        for (let pass = 0; pass < H.passes; pass++) {
            const last = pass === H.passes - 1;
            for (let i = 1; i < STRAND_NODES; i++) {
                const n = at + i * NODE;
                const b = n - NODE;
                // between nodes too: a link lies on what is under its middle
                for (let a = 0; a < 3; a++)
                    P[a] = (state[n + a] + state[b + a]) / 2;
                const [mx, my, mz] = P;
                if (
                    i > 1 &&
                    clear(reads, oB, back, (s.radius[i] + s.radius[i - 1]) / 2)
                ) {
                    state[n] += P[0] - mx;
                    state[n + 1] += P[1] - my;
                    state[n + 2] += P[2] - mz;
                    hit[i] = 1;
                }
                for (let a = 0; a < 3; a++) P[a] = state[n + a];
                if (clear(reads, oB, back, s.radius[i])) hit[i] = 1;
                const dx = P[0] - state[b];
                const dy = P[1] - state[b + 1];
                const dz = P[2] - state[b + 2];
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
                const off = link / d - 1;
                // the nodes above give a little, but not at the end: every link keeps its length
                const up = i === 1 || last ? 0 : 0.35;
                state[b] -= dx * off * up;
                state[b + 1] -= dy * off * up;
                state[b + 2] -= dz * off * up;
                state[n] = P[0] + dx * off * (1 - up);
                state[n + 1] = P[1] + dy * off * (1 - up);
                state[n + 2] = P[2] + dz * off * (1 - up);
            }
        }
        for (let i = 0; i < STRAND_NODES; i++) {
            const n = at + i * NODE;
            const keep = hit[i] ? 1 - H.grip : 1;
            let v = 0;
            for (let a = 0; a < 3; a++) {
                const x = ((state[n + a] - was[i * 3 + a]) / h) * keep;
                state[n + 3 + a] = x;
                v += x * x;
                state[n + 9 + a] = state[n + 6 + a];
                P[a] = state[n + a];
            }
            v = Math.sqrt(v);
            if (v > H.fastest)
                for (let a = 3; a < 6; a++) state[n + a] *= H.fastest / v;
            in3(reads, oB);
            for (let a = 0; a < 3; a++) state[n + 6 + a] = P[a];
        }
    }
}

/**
 * Where a point of hair on a strand is: `x` across it, `y` toward the face,
 * `t` down it, its nodes `STRAND_NODES` × 3 floats of `nodes` from `o`. The
 * shader's `strandPoint` (`hairSet.ts`) is this, line for line.
 */
export function strandPoint(
    nodes: ArrayLike<number>,
    o: number,
    x: number,
    y: number,
    t: number,
): Vec3 {
    const u = Math.min(Math.max(t, 0), 1) * STRAND_SEGMENTS;
    const i = Math.min(Math.floor(u), STRAND_SEGMENTS - 1);
    const f = u - i;
    const node = (j: number): Vec3 => [
        nodes[o + j * 3],
        nodes[o + j * 3 + 1],
        nodes[o + j * 3 + 2],
    ];
    const p1 = node(i);
    const p2 = node(i + 1);
    const p0 = i > 0 ? node(i - 1) : (p1.map((v, a) => 2 * v - p2[a]) as Vec3);
    const p3 =
        i < STRAND_SEGMENTS - 1
            ? node(i + 2)
            : (p2.map((v, a) => 2 * v - p1[a]) as Vec3);
    const c: Vec3 = [0, 0, 0];
    const d: Vec3 = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
        const k1 = p2[a] - p0[a];
        const k2 = 2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a];
        const k3 = 3 * p1[a] - p0[a] - 3 * p2[a] + p3[a];
        c[a] = p1[a] + 0.5 * f * (k1 + f * (k2 + f * k3));
        d[a] = 0.5 * (k1 + f * (2 * k2 + 3 * f * k3));
    }
    const l = Math.hypot(...d) || 1;
    const T = d.map((v) => v / l);
    // across it is the head's own side to side, as square to the strand as it can be
    const S = [1 - T[0] * T[0], -T[0] * T[1], -T[0] * T[2]];
    const q = Math.max(Math.hypot(S[0], S[1], S[2]), 0.15);
    for (let a = 0; a < 3; a++) S[a] /= q;
    const N = [
        T[1] * S[2] - T[2] * S[1],
        T[2] * S[0] - T[0] * S[2],
        T[0] * S[1] - T[1] * S[0],
    ];
    return [0, 1, 2].map((a) => c[a] + S[a] * x + N[a] * y) as Vec3;
}
