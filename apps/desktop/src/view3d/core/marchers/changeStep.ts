/**
 * One count changing move without a halt or a fade (om-pose `body.change`,
 * ported): from loop A's pose at a count boundary to loop B's pose a count
 * later. The foot planted on the count stays planted, turning from A's foot
 * to B's about whichever of its heel and ball is lower; the other foot
 * swings from A's track onto B's, lifted clear of the floor and routed round
 * the standing leg; the body blends from A carried on to B leading in, so
 * both ends keep their loop's speed as well as its pose.
 *
 * The planner falls back to this (through the 3D View's live changes,
 * `window/performers/marchers/liveChange.ts`) wherever no built clip covers
 * a change: drum crab angles, size changes, moves of a count or two, mark
 * time. It works on joint positions, as om-pose does; the window turns them
 * into bone rotations.
 *
 * Pure: no three.js, React or database.
 */

/** om-pose's joints (`skeleton.JOINTS`), in its order. */
export const JOINTS = [
    "pelvis",
    "spine",
    "neck",
    "head",
    "l_shoulder",
    "l_elbow",
    "l_wrist",
    "r_shoulder",
    "r_elbow",
    "r_wrist",
    "l_hip",
    "l_knee",
    "l_ankle",
    "l_heel",
    "l_toe",
    "r_hip",
    "r_knee",
    "r_ankle",
    "r_heel",
    "r_toe",
] as const;
export type Joint = (typeof JOINTS)[number];
export const NJ = JOINTS.length;
const J = Object.fromEntries(JOINTS.map((j, i) => [j, i])) as Record<
    Joint,
    number
>;
type Side = "l" | "r";
const jt = (side: Side, name: string) => J[`${side}_${name}` as Joint];

/** One pose: NJ joints, x y z each (body units, +x the performer's left, +y up, +z forward). */
export type Pose = Float64Array;
/** A loop or a change: poses in order. */
export type Frames = Pose[];

/** The skeleton's measures the step needs, from its rest pose. */
export interface Rest {
    /** The rest pose's joints. */
    pose: Pose;
    thigh: number;
    shin: number;
}

/** A rest from the rest pose's joints. */
export function restOf(pose: Pose): Rest {
    const d = (a: Joint, b: Joint) =>
        Math.hypot(
            pose[J[a] * 3] - pose[J[b] * 3],
            pose[J[a] * 3 + 1] - pose[J[b] * 3 + 1],
            pose[J[a] * 3 + 2] - pose[J[b] * 3 + 2],
        );
    return { pose, thigh: d("l_knee", "l_hip"), shin: d("l_ankle", "l_knee") };
}

/** A change's swinging foot this far off the floor mid-count, at least, where it travels (body units). */
export const SWING_LIFT = 0.006;
/** A moving foot to the standing foot and shin, at least (body units). */
export const FOOT_CLEAR = 0.045;

// ---- vectors ----------------------------------------------------------------

type V = [number, number, number];
const get = (p: Pose, j: number): V => [p[j * 3], p[j * 3 + 1], p[j * 3 + 2]];
const set = (p: Pose, j: number, v: V) => {
    p[j * 3] = v[0];
    p[j * 3 + 1] = v[1];
    p[j * 3 + 2] = v[2];
};
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => mul(a, 1 / norm(a));
const lerp = (a: V, b: V, t: number): V => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];
const clamp = (x: number, lo: number, hi: number) =>
    Math.min(Math.max(x, lo), hi);

// ---- rotations (quaternions x y z w) -----------------------------------------

type Q = [number, number, number, number];
const qMul = (a: Q, b: Q): Q => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qInv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const qApply = (q: Q, v: V): V => {
    const u: V = [q[0], q[1], q[2]];
    const t = mul(cross(u, v), 2);
    return add(add(v, mul(t, q[3])), cross(u, t));
};
const qRotY = (a: number): Q => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
/** A rotation from a 3x3 matrix given by its columns. */
function qFromCols(c0: V, c1: V, c2: V): Q {
    const [m00, m10, m20] = c0;
    const [m01, m11, m21] = c1;
    const [m02, m12, m22] = c2;
    const tr = m00 + m11 + m22;
    let q: Q;
    if (tr > 0) {
        const s = Math.sqrt(tr + 1) * 2;
        q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
    } else if (m00 > m11 && m00 > m22) {
        const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
        q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
    } else if (m11 > m22) {
        const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
        q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
    } else {
        const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
        q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
    }
    const n = Math.hypot(...q);
    return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}
function qSlerp(a: Q, b: Q, t: number): Q {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    let bb = b;
    if (d < 0) {
        d = -d;
        bb = [-b[0], -b[1], -b[2], -b[3]];
    }
    if (d > 0.9995) {
        const q: Q = [
            a[0] + (bb[0] - a[0]) * t,
            a[1] + (bb[1] - a[1]) * t,
            a[2] + (bb[2] - a[2]) * t,
            a[3] + (bb[3] - a[3]) * t,
        ];
        const n = Math.hypot(...q);
        return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
    }
    const th = Math.acos(d);
    const s = Math.sin(th);
    const wa = Math.sin((1 - t) * th) / s;
    const wb = Math.sin(t * th) / s;
    return [
        a[0] * wa + bb[0] * wb,
        a[1] * wa + bb[1] * wb,
        a[2] * wa + bb[2] * wb,
        a[3] * wa + bb[3] * wb,
    ];
}

// ---- om-pose body.py helpers --------------------------------------------------

/** Smootherstep of x clipped to [0, 1]. */
export function ease(x: number): number {
    const t = clamp(x, 0, 1);
    return t * t * t * (t * (6 * t - 15) + 10);
}

/** Columns: the foot's lateral, up and forward (heel to ball) axes. */
function footFrame(heel: V, ank: V, toe: V): [V, V, V] {
    const fwd = unit(sub(toe, heel));
    let up = sub(ank, heel);
    up = unit(sub(up, mul(fwd, dot(up, fwd))));
    return [cross(up, fwd), up, fwd];
}

/** The rotation taking the rest foot to the foot in pose f. */
function footRot(rest: Rest, f: Pose, s: Side): Q {
    const cur = footFrame(
        get(f, jt(s, "heel")),
        get(f, jt(s, "ankle")),
        get(f, jt(s, "toe")),
    );
    const r = rest.pose;
    const rst = footFrame(
        get(r, jt(s, "heel")),
        get(r, jt(s, "ankle")),
        get(r, jt(s, "toe")),
    );
    return qMul(qFromCols(...cur), qInv(qFromCols(...rst)));
}

interface Shape {
    heel: V;
    toe: V;
}

/** The foot's heel and ball offsets from its ankle in pose f, in rest axes. */
function footShape(f: Pose, s: Side, rot: Q): Shape {
    const a = get(f, jt(s, "ankle"));
    const inv = qInv(rot);
    return {
        heel: qApply(inv, sub(get(f, jt(s, "heel")), a)),
        toe: qApply(inv, sub(get(f, jt(s, "toe")), a)),
    };
}

function placeFoot(rot: Q, ankle: V, rel: Shape): [V, V] {
    return [
        add(ankle, qApply(rot, rel.heel)),
        add(ankle, qApply(rot, rel.toe)),
    ];
}

/** Which way each knee bends in pose f (om-pose `_bends`). */
function bends(f: Pose): Record<Side, V> {
    const out = {} as Record<Side, V>;
    for (const s of ["l", "r"] as Side[]) {
        const hip = get(f, jt(s, "hip"));
        const ank = get(f, jt(s, "ankle"));
        const toes = sub(get(f, jt(s, "toe")), get(f, jt(s, "heel")));
        const bend = sub(get(f, jt(s, "knee")), mul(add(hip, ank), 0.5));
        out[s] = add(
            bend,
            mul(unit(toes), 0.005 * Math.max(0, 1 - norm(bend) / 0.01)),
        );
    }
    return out;
}

/** Knee for a hip, knee, ankle chain reaching `target`, and the ankle it can reach. */
function twoBone(hip: V, target: V, hint: V, l1: number, l2: number): [V, V] {
    const axis = sub(target, hip);
    let D = norm(axis);
    const u = mul(axis, 1 / (D + 1e-9));
    D = clamp(D, Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-6);
    const a = (l1 * l1 + D * D - l2 * l2) / (2 * D);
    const r = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    let pole = sub(hint, hip);
    pole = sub(pole, mul(u, dot(pole, u)));
    pole = mul(pole, 1 / (norm(pole) + 1e-9));
    return [add(add(hip, mul(u, a)), mul(pole, r)), add(hip, mul(u, D))];
}

/** Knees by IK toward `bend` (om-pose `_solve_legs`); an ankle out of reach comes back onto it. */
function solveLegs(rest: Rest, f: Pose, bend: Record<Side, V>): Pose {
    for (const s of ["l", "r"] as Side[]) {
        const hip = get(f, jt(s, "hip"));
        const ank = get(f, jt(s, "ankle"));
        const hint = add(mul(add(hip, ank), 0.5), mul(unit(bend[s]), 0.3));
        const [knee, reach] = twoBone(hip, ank, hint, rest.thigh, rest.shin);
        const d = sub(reach, ank);
        for (const j of ["ankle", "heel", "toe"])
            set(f, jt(s, j), add(get(f, jt(s, j)), d));
        set(f, jt(s, "knee"), knee);
    }
    return f;
}

const yawOf = (v: V) => Math.atan2(v[0], v[2]);
const wrapPi = (x: number) =>
    ((((x + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Heading a fraction t of the way from a to b, the way past `front` when both are about as long. */
function yawBlend(a: number, b: number, t: number, front = 0): number {
    let d = wrapPi(b - a);
    const ways = [d, d - 2 * Math.PI, d + 2 * Math.PI].filter(
        (x) => Math.abs(x) < 1.2 * Math.PI,
    );
    const key = (x: number): [number, number] => [
        Math.abs(x) > Math.abs(d) + 0.35 * Math.PI ? 1 : 0,
        Math.abs(wrapPi(a + x / 2 - front)),
    ];
    d = ways.reduce((best, x) => {
        const [k0, k1] = key(x);
        const [b0, b1] = key(best);
        return k0 < b0 || (k0 === b0 && k1 < b1) ? x : best;
    });
    return a + d * t;
}

/** A vector a fraction t of the way from va to vb: heading by yawBlend, length and height blended. */
function turnBlend(va: V, vb: V, t: number, front = 0): V {
    const ra = Math.hypot(va[0], va[2]);
    const rb = Math.hypot(vb[0], vb[2]);
    const flat = lerp(va, vb, t);
    const a = clamp((Math.min(ra, rb) - 0.005) / 0.01, 0, 1);
    if (a === 0) return flat;
    const ang = yawBlend(yawOf(va), yawOf(vb), t, front);
    const r = ra * (1 - t) + rb * t;
    return add(
        mul([r * Math.sin(ang), flat[1], r * Math.cos(ang)], a),
        mul(flat, 1 - a),
    );
}

/** The lower of the heel and ball of side s: the point the foot pivots on. */
const lower = (f: Pose, s: Side) =>
    f[jt(s, "heel") * 3 + 1] <= f[jt(s, "toe") * 3 + 1] ? "heel" : "toe";

/** The swinging foot's x-z path round the corner level with `standing` on its own line (`corner`). */
function cornered(
    xz: [number, number][],
    standing: [number, number],
    travel: [number, number],
    w: number[],
) {
    const tl = Math.max(Math.hypot(travel[0], travel[1]), 1e-9);
    const d: [number, number] = [travel[0] / tl, travel[1] / tl];
    const p0 = xz[0];
    const p1 = xz[xz.length - 1];
    const along = (standing[0] - p0[0]) * d[0] + (standing[1] - p0[1]) * d[1];
    if (along <= 1e-3) return xz;
    const c: [number, number] = [p0[0] + d[0] * along, p0[1] + d[1] * along];
    const N = 801;
    const curve: [number, number][] = [];
    for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        const a = (1 - u) ** 3;
        const b = 3 * (1 - u) * u; // both handles on the corner
        const e = u ** 3;
        curve.push([
            a * p0[0] + b * c[0] + e * p1[0],
            a * p0[1] + b * c[1] + e * p1[1],
        ]);
    }
    const s = [0];
    for (let i = 1; i < N; i++)
        s.push(
            s[i - 1] +
                Math.hypot(
                    curve[i][0] - curve[i - 1][0],
                    curve[i][1] - curve[i - 1][1],
                ),
        );
    const total = s[N - 1];
    return w.map((wk): [number, number] => {
        const at = wk * total;
        let i = 1;
        while (i < N - 1 && s[i] < at) i++;
        const f =
            s[i] > s[i - 1]
                ? clamp((at - s[i - 1]) / (s[i] - s[i - 1]), 0, 1)
                : 0;
        return [
            curve[i - 1][0] + (curve[i][0] - curve[i - 1][0]) * f,
            curve[i - 1][1] + (curve[i][1] - curve[i - 1][1]) * f,
        ];
    });
}

/** Smallest gap between the `close` foot and the `plant` foot and shin over frames [nStart, len - nEnd). */
function clearance(
    f: Frames,
    close: Side,
    plant: Side,
    nEnd: number,
    nStart: number,
): number {
    const segs = (p: V, q: V) =>
        Array.from({ length: 12 }, (_, i) => lerp(p, q, i / 11));
    let best = Infinity;
    for (let k = nStart; k < f.length - nEnd; k++) {
        const g = f[k];
        const c = (x: string) => get(g, jt(close, x));
        const p = (x: string) => get(g, jt(plant, x));
        const pairs: [V, V, V, V][] = [
            [c("heel"), c("toe"), p("heel"), p("toe")],
            [c("ankle"), c("toe"), p("knee"), p("ankle")],
            [c("heel"), c("ankle"), p("knee"), p("ankle")],
        ];
        for (const [a0, a1, b0, b1] of pairs) {
            const sa = segs(a0, a1);
            const sb = segs(b0, b1);
            for (const x of sa)
                for (const y of sb) best = Math.min(best, norm(sub(x, y)));
        }
    }
    return best;
}

const UPPER: number[] = [
    "pelvis",
    "spine",
    "neck",
    "head",
    "l_shoulder",
    "l_elbow",
    "l_wrist",
    "r_shoulder",
    "r_elbow",
    "r_wrist",
    "l_hip",
    "r_hip",
].map((n) => J[n as Joint]);

/** Going straight across, the hips sink no lower than this part of the standing leg's blended reach while the leg can still straighten. */
export const HIPS_LOW = 0.85;
/** A change whose body ends within this of where it starts keeps it there (body units). */
export const STRAIGHT_MIN = 0.05;
/**
 * A planted foot let go before the count ends reaches at most this many
 * times its distance per count-part left. 3 is the most that never backs
 * up, but arriving that fast bows the foot out sideways where the new move
 * heads another way (16 cm on a 4-to-5 crab change); under 1 keeps it
 * within 4 cm of the short way.
 */
export const RELEASE_PACE = 0.75;
/**
 * That foot keeps the loops' tracks unless they take it more than this many
 * times the straight distance, and this much (body units), on the way.
 */
export const RELEASE_ROUND = 1.15;
export const RELEASE_SLACK = 0.03;

export interface ChangeOptions {
    /** Samples in the count (om-pose's 30). */
    samples: number;
    /** The swinging foot's least lift mid-count, where neither loop lifts it (body units). */
    lift?: number;
    /**
     * Round the corner: the swinging foot goes up its own line along this
     * travel (A's, x z) to level with the standing foot, then out.
     */
    corner?: [number, number] | null;
    /**
     * The body goes straight from its place at the start to its place at
     * the end while the feet keep their spots, instead of following the two
     * moves' lines round the corner: it keeps the blend's pace along that
     * line and drops what is off it. A change that ends where it starts (a
     * reversal) keeps the body there. A number goes that part of the way
     * from the round path to the line (docs/3d/technique.md, "Foot on the dot";
     * om-pose `body.change`'s `straight`).
     */
    straight?: boolean | number;
    /**
     * The swinging foot takes the shortest way from where it is to where it
     * lands, whatever `corner` says: no kick up the old line (owner,
     * 2026-12-02).
     */
    shortFoot?: boolean;
    /**
     * A planted foot let go before the count ends keeps the two loops'
     * tracks even where they take it out of its way (`RELEASE_ROUND`): for
     * a change whose legs can't pass the shorter way. A number goes that
     * part of the way from the shorter way to the tracks.
     */
    tracks?: boolean | number;
}

export interface Change {
    /** samples + 1 poses with the pelvis at x = z = 0. */
    frames: Frames;
    /** The pelvis's travel (x, z) at each. */
    root: [number, number][];
}

/**
 * One count from loop A's count-`fromCount` pose (1: its time 0, the left
 * foot planted; 2: its time 1 count, the right) to loop B's pose a count
 * later. `travelA`/`travelB`: the loops' travel per count (x, z body units;
 * zero for mark time). The loops are in place, `2 * samples` poses each.
 */
export function changeStep(
    rest: Rest,
    marchA: Frames,
    marchB: Frames,
    travelA: [number, number],
    travelB: [number, number],
    fromCount: 1 | 2,
    opts: ChangeOptions,
): Change {
    const n = opts.samples;
    const lift = opts.lift ?? 0.04;
    const T = marchA.length;
    const TB = marchB.length;
    const s = fromCount === 1 ? 0 : n;
    const eB = (s + n) % TB;
    const stay: Side = fromCount === 1 ? "l" : "r";
    const move: Side = stay === "l" ? "r" : "l";
    const ta: V = [travelA[0], 0, travelA[1]];
    const tb: V = [travelB[0], 0, travelB[1]];
    const shifted = (p: Pose, d: V) => {
        const out = new Float64Array(p);
        for (let j = 0; j < NJ; j++) {
            out[j * 3] += d[0];
            out[j * 3 + 1] += d[1];
            out[j * 3 + 2] += d[2];
        }
        return out;
    };
    const idx = Array.from({ length: n + 1 }, (_, i) => i);
    const pa = idx.map((i) => shifted(marchA[(s + i) % T], mul(ta, i / n)));
    let pb = idx.map((i) =>
        shifted(marchB[(((eB - n + i) % TB) + TB) % TB], mul(tb, (i - n) / n)),
    );
    const t = idx.map((i) => i / n);
    const w = t.map(ease);

    const heading: Record<Side, [number, number, number][]> = { l: [], r: [] };
    const blendFoot = (side: Side) => {
        const rot: Q[] = [];
        const rel: Shape[] = [];
        const yaws: [number, number, number][] = [];
        for (let k = 0; k <= n; k++) {
            const ra = footRot(rest, pa[k], side);
            const rb = footRot(rest, pb[k], side);
            const ya = yawOf(qApply(ra, [0, 0, 1]));
            const yb = yawOf(qApply(rb, [0, 0, 1]));
            const la = qMul(qRotY(-ya), ra);
            const lb = qMul(qRotY(-yb), rb);
            const y = yawBlend(ya, yb, w[k]);
            yaws.push([ya, yb, y]);
            rot.push(qMul(qRotY(y), qSlerp(la, lb, w[k])));
            const sa = footShape(pa[k], side, ra);
            const sb = footShape(pb[k], side, rb);
            rel.push({
                heel: lerp(sa.heel, sb.heel, w[k]),
                toe: lerp(sa.toe, sb.toe, w[k]),
            });
        }
        heading[side] = yaws;
        return { rot, rel };
    };

    const { rot: stayRot, rel: stayRel } = blendFoot(stay);
    const off = idx.map((k) => ({
        heel: qApply(stayRot[k], stayRel[k].heel),
        toe: qApply(stayRot[k], stayRel[k].toe),
    }));
    // the rolling contact, starting on A's lower point
    let cur: "heel" | "toe" = lower(pa[0], stay);
    let spot: [number, number] = [
        pa[0][jt(stay, cur) * 3],
        pa[0][jt(stay, cur) * 3 + 2],
    ];
    const contact: ["heel" | "toe", [number, number]][] = [];
    for (let k = 0; k <= n; k++) {
        const low = off[k].heel[1] <= off[k].toe[1] ? "heel" : "toe";
        if (low !== cur) {
            spot = [
                spot[0] + off[k][low][0] - off[k][cur][0],
                spot[1] + off[k][low][2] - off[k][cur][2],
            ];
            cur = low;
        }
        contact.push([cur, [spot[0], spot[1]]]);
    }
    const lowY = (g: Pose) =>
        Math.min(g[jt(stay, "heel") * 3 + 1], g[jt(stay, "toe") * 3 + 1]);
    const down = pb.map((g) => lowY(g) <= 0.003);
    let k0 = n;
    if (!down[n]) {
        k0 = 0;
        for (let k = 0; k <= n; k++) if (down[k]) k0 = k;
    }
    const released = k0 < n;
    let shift: V = [0, 0, 0];
    if (t[k0] < 0.5) {
        shift = [(ta[0] + tb[0]) / 2, 0, (ta[2] + tb[2]) / 2];
    } else {
        const [lm0, sp0] = contact[k0];
        const at = get(pb[k0], jt(stay, lm0));
        shift = [sp0[0] - at[0], 0, sp0[1] - at[2]];
    }
    pb = pb.map((p) => shifted(p, shift));
    const y0 = lowY(pa[0]);
    const y1 = lowY(pb[k0]);
    const pinned: V[] = idx.map((k) => {
        const [lm, sp] = contact[k];
        const v = Math.min(t[k] / Math.max(t[k0], 1e-9), 1);
        return sub(
            [sp[0], y0 + (y1 - y0) * v * v * (3 - 2 * v), sp[1]],
            off[k][lm],
        );
    });
    let stayAnk = pinned;
    let stayUp = idx.map(() => 0);
    const us = t.map((x) =>
        released ? clamp((x - t[k0]) / Math.max(1 - t[k0], 1e-9), 0, 1) : 0,
    );
    if (released) {
        const trk = idx.map((k) =>
            lerp(
                get(pa[k], jt(stay, "ankle")),
                get(pb[k], jt(stay, "ankle")),
                w[k],
            ),
        );
        const tracked = idx.map((k) => {
            const u = us[k];
            return add(
                trk[k],
                mul(sub(pinned[k0], trk[k0]), 1 - u * u * (3 - 2 * u)),
            );
        });
        // Following the two loops' tracks can take it back out behind the
        // body before it comes in (20 cm on a crab reversal at 4-to-5),
        // which reads as the planted foot taking the step (owner,
        // 2026-12-02). Then it goes the shortest way from its spot to where
        // B has it at the end, from rest up to B's pace there.
        const span = Math.max(n - k0, 1);
        const d = sub(trk[n], pinned[k0]);
        const far = Math.hypot(d[0], d[2]);
        let went = 0;
        for (let k = k0 + 1; k <= n; k++)
            went += Math.hypot(
                tracked[k][0] - tracked[k - 1][0],
                tracked[k][2] - tracked[k - 1][2],
            );
        let v1 = mul(sub(trk[n], trk[n - 1]), span);
        const pace = Math.hypot(v1[0], v1[2]);
        // no faster at the end than gets it there without backing up
        if (pace > RELEASE_PACE * far)
            v1 = mul(v1, (RELEASE_PACE * far) / Math.max(pace, 1e-9));
        const onTracks = opts.tracks === true ? 1 : opts.tracks || 0;
        const free =
            onTracks >= 1 || went <= far * RELEASE_ROUND + RELEASE_SLACK
                ? tracked
                : idx.map((k): V => {
                      const u = us[k];
                      const h = u * u * (3 - 2 * u);
                      const g = u * u * (u - 1);
                      const x = pinned[k0][0] + d[0] * h + v1[0] * g;
                      const z = pinned[k0][2] + d[2] * h + v1[2] * g;
                      return [
                          x + (tracked[k][0] - x) * onTracks,
                          tracked[k][1],
                          z + (tracked[k][2] - z) * onTracks,
                      ];
                  });
        stayAnk = idx.map((k) => (k <= k0 ? pinned[k] : free[k]));
        const up = us.map((u) => Math.sin(Math.PI * u) ** 2);
        const fLow = idx.map((k) =>
            Math.min(
                add(stayAnk[k], off[k].heel)[1],
                add(stayAnk[k], off[k].toe)[1],
            ),
        );
        const gap = sub(pinned[k0], trk[k0]);
        const need =
            (lift / 2) * Math.min(1, Math.hypot(gap[0], gap[2]) / 0.05);
        let m = 0;
        let any = false;
        for (let k = 0; k <= n; k++)
            if (us[k] > 0.25 && us[k] < 0.75) {
                any = true;
                m = Math.max(m, (need - fLow[k]) / up[k]);
            }
        if (any) stayUp = up.map((x) => Math.max(0, m) * x);
    }

    const { rot: moveRot, rel: moveRel } = blendFoot(move);
    let mAnk = idx.map((k) =>
        lerp(
            get(pa[k], jt(move, "ankle")),
            get(pb[k], jt(move, "ankle")),
            w[k],
        ),
    );
    if (opts.shortFoot) {
        // the shortest way from where it is to where it lands: no kick up the old line
        const [x0, , z0] = mAnk[0];
        const [x1, , z1] = mAnk[n];
        mAnk = mAnk.map((v, k) => [
            x0 + w[k] * (x1 - x0),
            v[1],
            z0 + w[k] * (z1 - z0),
        ]);
    } else if (opts.corner) {
        const xz = cornered(
            mAnk.map((v): [number, number] => [v[0], v[2]]),
            [stayAnk[0][0], stayAnk[0][2]],
            opts.corner,
            w,
        );
        mAnk = mAnk.map((v, k) => [xz[k][0], v[1], xz[k][1]]);
    }
    const bump = t.map((x) => Math.sin(Math.PI * x) ** 2);
    {
        const mLow = idx.map((k) =>
            Math.min(
                add(mAnk[k], qApply(moveRot[k], moveRel[k].heel))[1],
                add(mAnk[k], qApply(moveRot[k], moveRel[k].toe))[1],
            ),
        );
        let m = 0;
        for (let k = 0; k <= n; k++)
            if (t[k] > 0.25 && t[k] < 0.75)
                m = Math.max(m, (lift - mLow[k]) / bump[k]);
        mAnk = mAnk.map((v, k) => [
            v[0],
            v[1] + Math.max(0, m) * bump[k],
            v[2],
        ]);
    }
    const ba = pa.map(bends);
    const bb = pb.map(bends);
    const bend = (k: number, q: Side): V => {
        const [ya, yb, y] = heading[q][k];
        const rel = add(
            mul(qApply(qRotY(-ya), ba[k][q]), 1 - w[k]),
            mul(qApply(qRotY(-yb), bb[k][q]), w[k]),
        );
        return qApply(qRotY(y), rel);
    };
    const bendsAt = idx.map((k) => ({ l: bend(k, "l"), r: bend(k, "r") }));

    const hips = (k: number, f: Pose) => {
        for (const [side, out] of [
            ["l", Math.PI / 2],
            ["r", -Math.PI / 2],
        ] as [Side, number][]) {
            const oa = sub(get(pa[k], jt(side, "hip")), get(pa[k], J.pelvis));
            const ob = sub(get(pb[k], jt(side, "hip")), get(pb[k], J.pelvis));
            set(
                f,
                jt(side, "hip"),
                add(get(f, J.pelvis), turnBlend(oa, ob, w[k], out)),
            );
        }
    };
    const leg = (p: Pose, side: Side) =>
        norm(sub(get(p, jt(side, "hip")), get(p, jt(side, "ankle"))));
    const full = rest.thigh + rest.shin - 1e-4;
    const reach = idx.map((k) =>
        Math.min(leg(pa[k], stay) * (1 - w[k]) + leg(pb[k], stay) * w[k], full),
    );
    const mReach = idx.map((k) =>
        Math.min(leg(pa[k], move) * (1 - w[k]) + leg(pb[k], move) * w[k], full),
    );
    const mFloor = idx.map((k) =>
        Math.min(
            0,
            ...[pa[k], pb[k]].map((p) =>
                Math.min(
                    p[jt(move, "heel") * 3 + 1],
                    p[jt(move, "toe") * 3 + 1],
                ),
            ),
        ),
    );

    type Via = [[number, number], number] | null;
    const make0 = (via: Via, up?: number[], upStay?: number[]): Frames => {
        const out: Frames = [];
        for (let k = 0; k <= n; k++) {
            const f = new Float64Array(NJ * 3);
            for (let i = 0; i < NJ * 3; i++)
                f[i] = pa[k][i] * (1 - w[k]) + pb[k][i] * w[k];
            const sAnk: V = stayAnk[k];
            if (opts.straight) {
                const part = opts.straight === true ? 1 : opts.straight;
                // onto the line from the start to the end, as far along it as the blend is
                const p = J.pelvis * 3;
                const cx = pb[n][p] - pa[0][p];
                const cz = pb[n][p + 2] - pa[0][p + 2];
                const len2 = cx * cx + cz * cz;
                // ending where it starts (a reversal): it stays there
                const along =
                    len2 > STRAIGHT_MIN * STRAIGHT_MIN
                        ? Math.min(
                              Math.max(
                                  ((f[p] - pa[0][p]) * cx +
                                      (f[p + 2] - pa[0][p + 2]) * cz) /
                                      len2,
                                  0,
                              ),
                              1,
                          )
                        : w[k];
                const dx = (pa[0][p] + along * cx - f[p]) * part;
                const dz = (pa[0][p + 2] + along * cz - f[p + 2]) * part;
                for (let j = 0; j < NJ; j++) {
                    f[j * 3] += dx;
                    f[j * 3 + 2] += dz;
                }
            }
            hips(k, f);
            let ank: V = [...mAnk[k]];
            if (via) {
                const [o, peak] = via;
                const g =
                    Math.sin(
                        Math.PI * t[k] ** (Math.log(0.5) / Math.log(peak)),
                    ) ** 2;
                ank = [ank[0] + o[0] * g, ank[1], ank[2] + o[1] * g];
            }
            // the hips ride at the height that gives the standing leg its blended reach
            const d = sub(get(f, jt(stay, "hip")), sAnk);
            const away2 = d[0] ** 2 + d[2] ** 2;
            let hipY = Math.sqrt(Math.max(reach[k] ** 2 - away2, 0));
            if (opts.straight)
                // straight across, the body is further from the planted foot than either
                // loop has it: the leg straightens before the hips sink
                hipY = Math.max(
                    hipY,
                    Math.min(
                        HIPS_LOW * reach[k],
                        Math.sqrt(Math.max(full ** 2 - away2, 0)),
                    ),
                );
            const dy = hipY - d[1];
            for (const j of UPPER) f[j * 3 + 1] += dy;
            const a: V = [
                sAnk[0],
                sAnk[1] + stayUp[k] + (upStay ? upStay[k] : 0),
                sAnk[2],
            ];
            const [heel, toe] = placeFoot(stayRot[k], a, stayRel[k]);
            set(f, jt(stay, "ankle"), a);
            set(f, jt(stay, "heel"), heel);
            set(f, jt(stay, "toe"), toe);
            // the swinging leg keeps its blended reach too
            const hip = get(f, jt(move, "hip"));
            ank = add(hip, mul(sub(ank, hip), mReach[k] / norm(sub(ank, hip))));
            let [mh, mt] = placeFoot(moveRot[k], ank, moveRel[k]);
            ank[1] += Math.max(0, mFloor[k] - Math.min(mh[1], mt[1]));
            if (up) ank[1] += up[k];
            [mh, mt] = placeFoot(moveRot[k], ank, moveRel[k]);
            set(f, jt(move, "ankle"), ank);
            set(f, jt(move, "heel"), mh);
            set(f, jt(move, "toe"), mt);
            out.push(solveLegs(rest, f, bendsAt[k]));
        }
        // ease out the knees' re-solve so the ends are the loops' poses exactly
        const keep = new Set(["ankle", "heel", "toe"].map((j) => jt(stay, j)));
        const d0 = new Float64Array(NJ * 3);
        const d1 = new Float64Array(NJ * 3);
        for (let j = 0; j < NJ; j++) {
            if (keep.has(j)) continue;
            for (let c = 0; c < 3; c++) {
                d0[j * 3 + c] = pa[0][j * 3 + c] - out[0][j * 3 + c];
                d1[j * 3 + c] = pb[n][j * 3 + c] - out[n][j * 3 + c];
            }
        }
        for (let k = 0; k <= n; k++)
            for (let i = 0; i < NJ * 3; i++)
                out[k][i] += (1 - w[k]) * d0[i] + w[k] * d1[i];
        return out;
    };

    // the swinging foot clears the floor mid-count, on a plateau over the middle three fifths
    const plateau = t.map((x) => ease(x / 0.2) * ease((1 - x) / 0.2));
    const plateauS = released
        ? us.map((u) => ease(u / 0.2) * ease((1 - u) / 0.2))
        : idx.map(() => 0);
    const need = (g: Frames, side: Side, mask: boolean[]) => {
        let m = 0;
        for (let k = 0; k <= n; k++) {
            const low = Math.min(
                g[k][jt(side, "heel") * 3 + 1],
                g[k][jt(side, "toe") * 3 + 1],
            );
            const a = get(g[k], jt(side, "ankle"));
            const b = k < n ? get(g[k + 1], jt(side, "ankle")) : a;
            const spd = Math.hypot(b[0] - a[0], b[2] - a[2]);
            if (mask[k] && spd > 0.001) m = Math.max(m, SWING_LIFT - low);
        }
        return m;
    };
    const make = (via: Via): Frames => {
        const g = make0(via);
        const a = need(
            g,
            move,
            t.map((x) => x >= 0.2 && x <= 0.8),
        );
        const b = released
            ? need(
                  g,
                  stay,
                  idx.map((k) => us[k] >= 0.2 && us[k] <= 0.8 && t[k] > t[k0]),
              )
            : 0;
        return a <= 0 && b <= 0
            ? g
            : make0(
                  via,
                  plateau.map((p) => a * p),
                  plateauS.map((p) => b * p),
              );
    };
    let frames = make(null);
    const gap = (g: Frames) => clearance(g, move, stay, 3, 3);
    let best: [number, Frames] = [gap(frames), frames];
    if (best[0] < FOOT_CLEAR) {
        const pm = sub(
            get(pb[n], jt(move, "ankle")),
            get(pa[0], jt(move, "ankle")),
        );
        let path: [number, number] = [pm[0], pm[2]];
        if (Math.hypot(...path) <= 1e-3) path = [0, 1];
        const pl = Math.hypot(...path);
        const side: [number, number] = [-path[1] / pl, path[0] / pl];
        const feet = ["l_heel", "l_toe", "r_heel", "r_toe"].map(
            (x) => J[x as Joint],
        );
        for (let mag = 0.02; mag <= 0.401; mag += 0.02) {
            for (const peak of [0.5, 0.4, 0.6, 0.3, 0.7])
                for (const sg of [1, -1]) {
                    const g = make([
                        [sg * mag * side[0], sg * mag * side[1]],
                        peak,
                    ]);
                    let floor = Infinity;
                    for (const p of g)
                        for (const j of feet)
                            floor = Math.min(floor, p[j * 3 + 1]);
                    if (floor < -1e-6) continue;
                    const c = gap(g);
                    if (c > best[0]) best = [c, g];
                }
            if (best[0] >= FOOT_CLEAR) break;
        }
    }
    frames = best[1];
    // in place: the pelvis at x = z = 0, its travel apart
    const root = frames.map((f): [number, number] => [
        f[J.pelvis * 3],
        f[J.pelvis * 3 + 2],
    ]);
    const inPlace = frames.map((f, k) => {
        const g = new Float64Array(f);
        for (let j = 0; j < NJ; j++) {
            g[j * 3] -= root[k][0];
            g[j * 3 + 2] -= root[k][1];
        }
        return g;
    });
    return { frames: inPlace, root };
}

/** The legs' joints. */
export const LEG_JOINTS: readonly number[] = (["l", "r"] as Side[]).flatMap(
    (s) => ["hip", "knee", "ankle", "heel", "toe"].map((x) => jt(s, x)),
);
export { J as JOINT_INDEX };

/** How a change holds up against its loops (`changeQuality`). */
export interface ChangeQuality {
    /** The most a foot moves across the floor while it's down, in the change (body units). */
    slide: number;
    /** The same over a count of either loop: what a loop's own roll reads as. */
    loopSlide: number;
    /** The biggest joint move in a frame, over the loops' biggest (a pop reads well over 1). */
    jump: number;
    /** The closest the knees come in the change, and in the loops (body units). */
    knees: number;
    loopKnees: number;
}

/**
 * A change stitched between its loops (a count of A before, a count of B
 * after), measured as om-pose's sweeps do: a foot sliding while it's down,
 * a pop at the seams or inside, knees passing through each other.
 */
export function changeQuality(
    change: Change,
    marchA: Frames,
    marchB: Frames,
    travelA: [number, number],
    travelB: [number, number],
    fromCount: 1 | 2,
    samples: number,
): ChangeQuality {
    const n = samples;
    const s = fromCount === 1 ? 0 : n;
    const T = marchA.length;
    const TB = marchB.length;
    const eB = (s + n) % TB;
    const place = (p: Pose, x: number, z: number) => {
        const g = new Float64Array(p);
        for (let j = 0; j < NJ; j++) {
            g[j * 3] += x;
            g[j * 3 + 2] += z;
        }
        return g;
    };
    const world: Frames = [];
    for (let i = -n; i < 0; i++)
        world.push(
            place(
                marchA[(((s + i) % T) + T) % T],
                (travelA[0] * i) / n,
                (travelA[1] * i) / n,
            ),
        );
    const lo = world.length;
    change.frames.forEach((f, k) =>
        world.push(place(f, change.root[k][0], change.root[k][1])),
    );
    const hi = world.length;
    const end = change.root[n];
    for (let i = 1; i <= n; i++)
        world.push(
            place(
                marchB[(eB + i) % TB],
                end[0] + (travelB[0] * i) / n,
                end[1] + (travelB[1] * i) / n,
            ),
        );
    const slideOf = (f: Frames, a: number, b: number) => {
        let worst = 0;
        for (const side of ["l", "r"] as Side[])
            for (const lm of ["toe", "heel"]) {
                const j = jt(side, lm);
                let run: number[] = [];
                const flush = () => {
                    if (
                        run.length > 2 &&
                        run[run.length - 1] >= a &&
                        run[0] <= b
                    ) {
                        let x0 = Infinity,
                            x1 = -Infinity,
                            z0 = Infinity,
                            z1 = -Infinity;
                        for (const k of run) {
                            x0 = Math.min(x0, f[k][j * 3]);
                            x1 = Math.max(x1, f[k][j * 3]);
                            z0 = Math.min(z0, f[k][j * 3 + 2]);
                            z1 = Math.max(z1, f[k][j * 3 + 2]);
                        }
                        worst = Math.max(worst, x1 - x0, z1 - z0);
                    }
                    run = [];
                };
                for (let k = 0; k < f.length; k++)
                    if (f[k][j * 3 + 1] < 0.003) run.push(k);
                    else flush();
                flush();
            }
        return worst;
    };
    const jumpOf = (f: Frames, a: number, b: number) => {
        let m = 0;
        for (let k = Math.max(a, 1); k < Math.min(b, f.length); k++)
            for (let j = 0; j < NJ; j++)
                m = Math.max(
                    m,
                    Math.hypot(
                        f[k][j * 3] - f[k - 1][j * 3],
                        f[k][j * 3 + 1] - f[k - 1][j * 3 + 1],
                        f[k][j * 3 + 2] - f[k - 1][j * 3 + 2],
                    ),
                );
        return m;
    };
    const kneesOf = (f: Frames, a: number, b: number) => {
        let m = Infinity;
        for (let k = a; k < b; k++)
            m = Math.min(
                m,
                Math.hypot(
                    f[k][J.l_knee * 3] - f[k][J.r_knee * 3],
                    f[k][J.l_knee * 3 + 1] - f[k][J.r_knee * 3 + 1],
                    f[k][J.l_knee * 3 + 2] - f[k][J.r_knee * 3 + 2],
                ),
            );
        return m;
    };
    const loopWorld = (m: Frames, t: [number, number]) =>
        Array.from({ length: 2 * n + 1 }, (_, i) =>
            place(m[i % m.length], (t[0] * i) / n, (t[1] * i) / n),
        );
    const la = loopWorld(marchA, travelA);
    const lb = loopWorld(marchB, travelB);
    const loopJump = Math.max(
        jumpOf(la, 1, la.length),
        jumpOf(lb, 1, lb.length),
        1e-6,
    );
    return {
        slide: slideOf(world, lo, hi),
        loopSlide: Math.max(
            slideOf(la, 0, la.length),
            slideOf(lb, 0, lb.length),
        ),
        jump: jumpOf(world, lo, hi + 1) / loopJump,
        knees: kneesOf(world, lo, hi),
        loopKnees: Math.min(
            kneesOf(la, 0, la.length),
            kneesOf(lb, 0, lb.length),
        ),
    };
}

/** Whether a change holds up: no planted foot sliding past its loops' own, no pop, no knees through each other. */
export function changeHoldsUp(q: ChangeQuality, knees = KNEES_MIN): boolean {
    return (
        q.slide <= q.loopSlide + SLIDE_PAST &&
        q.jump <= POP &&
        q.knees >= Math.min(q.loopKnees, knees)
    );
}

/**
 * A change's planted foot may slide this much further than its loops' own
 * feet do (body units). 2 cm refused two changes on the test show for 2.5 and
 * 3.1 cm, and what played in their place was a fade: the legs switching,
 * which reads far worse than a centimeter of slide (fork #1406).
 */
export const SLIDE_PAST = 0.035;
/** A change's fastest joint may move this many times as far in a frame as in either loop (om-pose crab_reverse `POP`). */
export const POP = 1.6;
/** Knees closer than this (and closer than the loops') pass through each other (body units). */
export const KNEES_MIN = 0.06;
/**
 * The knees' least distance for a straight change taken as the last resort
 * before rounding the corner: knees that brush for a few frames read better
 * than a body taken out to the dot and back (a crab reversal at 4-to-5 went
 * 57 cm along its line).
 */
export const KNEES_TIGHT = 0.04;
