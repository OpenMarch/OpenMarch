/**
 * What the tests and sheets of the flags' silks measure, frame by frame at 60
 * a second, on a silk read back as it is drawn (`silkStage.ts`). Everything
 * is in the performer's space: feet at y = 0, X across the shoulders, +Z the
 * way they face.
 */
import * as THREE from "three";
import { SILK_LIMBS } from "@/view3d/core/instruments/silkSprings";
import { SILK_BODY } from "@/view3d/core/instruments/silkSheet";
import type { SilkStage, StageSilk } from "./silkStage";

/** Counts a frame, 60 a second at 120 bpm. */
export const FRAME = 1 / 30;
const DEG = 180 / Math.PI;

/** Points from the bottom of the silk up, nine strips of nine by default. */
export type Grid = THREE.Vector3[][];
export const gridOf = (silk: StageSilk, fly = 8, header = fly): Grid =>
    Array.from({ length: header + 1 }, (_, j) =>
        Array.from({ length: fly + 1 }, (_, i) =>
            silk.point(i / fly, j / header),
        ),
    );

/**
 * How far inside the performer's trunk, legs (`SILK_BODY`) or head
 * (`SILK_LIMBS`) a point is, m, along the way out from its upright: less than
 * 0 outside.
 */
export function inBody(p: THREE.Vector3, height: number): number {
    const B = SILK_BODY;
    const t = Math.min(Math.max(p.y, 0), B.shoulders * height);
    const k = Math.min(
        Math.max(
            (t - B.hips[0] * height) / ((B.hips[1] - B.hips[0]) * height),
            0,
        ),
        1,
    );
    const blend = k * k * (3 - 2 * k);
    const across = (B.legs[0] + (B.trunk[0] - B.legs[0]) * blend) * height;
    const deep = (B.legs[1] + (B.trunk[1] - B.legs[1]) * blend) * height;
    const far = Math.hypot(p.x, p.y - t, p.z);
    const size = Math.hypot(p.x / across, (p.y - t) / deep, p.z / deep);
    const column = size > 1e-6 ? far * (1 / size - 1) : deep;
    // the drawn head, up to its crown and carried a little back
    const L = SILK_LIMBS;
    const up = Math.min(Math.max(p.y, B.head * height), L.crown * height);
    const head =
        L.headSize * height -
        Math.hypot(p.x, p.y - up, p.z + L.headBack * height);
    return Math.max(column, head);
}

/** A 6 ft pole, m. */
const POLE = 1.83;

const BONE = new THREE.Ray();
/** How near its pole a hand holds it, m. */
const HOLDS = 0.12;

/**
 * Whether an arm goes through the cloth `g` of `silk`: one of its bones does,
 * farther than 15 cm out from the sleeve. A hand on the pole is left out.
 */
export function armIn(g: Grid, silk: StageSilk): boolean {
    const header = g.length - 1;
    const fly = g[0].length - 1;
    const top = g[header][0];
    const way = g[0][0].clone().sub(top).normalize();
    return silk.arms.some((arm) =>
        [0, 1, 2].some((k) => {
            const a = arm[k];
            const b = arm[k + 1];
            if (k === 2) {
                const d = b.clone().sub(top);
                const at = Math.min(Math.max(d.dot(way), 0), POLE);
                if (d.addScaledVector(way, -at).length() < HOLDS) return false;
            }
            const long = a.distanceTo(b);
            BONE.origin.copy(a);
            BONE.direction.copy(b).sub(a).normalize();
            const hits = (
                p: THREE.Vector3,
                q: THREE.Vector3,
                r: THREE.Vector3,
            ) =>
                BONE.intersectTriangle(p, q, r, false, HIT) !== null &&
                HIT.distanceTo(a) < long;
            // Match the diagonal of each cell in silkGrid.
            for (let j = 0; j < header; j++)
                for (let i = Math.ceil((0.15 / silk.fly) * fly); i < fly; i++)
                    if (
                        hits(g[j][i], g[j][i + 1], g[j + 1][i + 1]) ||
                        hits(g[j][i], g[j + 1][i + 1], g[j + 1][i])
                    )
                        return true;
            return false;
        }),
    );
}

const SHAFT = new THREE.Ray();
const HIT = new THREE.Vector3();

/** Whether the pole below the sleeve goes through the cloth `g`: `pole` is its way up. */
function shaftIn(g: Grid, pole: THREE.Vector3, header: number): boolean {
    const gap = 0.05;
    SHAFT.origin.copy(g[0][0]).addScaledVector(pole, -gap);
    SHAFT.direction.copy(pole).negate();
    const long = POLE - header - gap;
    const hits = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) =>
        SHAFT.intersectTriangle(a, b, c, false, HIT) !== null &&
        HIT.distanceTo(SHAFT.origin) < long;
    for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++)
            if (
                hits(g[j][i], g[j][i + 1], g[j + 1][i]) ||
                hits(g[j + 1][i + 1], g[j + 1][i], g[j][i + 1])
            )
                return true;
    return false;
}

/** How far apart sleeve and fly must be for the way between them to count, in flies. */
const OPEN = 0.4;

export interface Measures {
    /** The most the line from sleeve to fly turns in a frame, degrees, and where, while they are {@link OPEN} apart. */
    turn: number;
    turnAt: number;
    /** The farthest a fly corner goes in a frame, m. */
    step: number;
    stepAt: number;
    /** Points more than 5 mm in the body, frames with any, the deepest (m), and how many of them hang from a hoist point that is itself in it. */
    inside: number;
    insideFrames: number;
    deepest: number;
    deepestAt: number;
    rooted: number;
    /** The lowest point of the cloth, m above the ground. */
    lowest: number;
    /** The least the fly edge's middle stands off its pole (tip to butt), in flies, and where. */
    width: number;
    widthAt: number;
    /** Frames in which an arm goes through the cloth, and the first. */
    arm: number;
    armAt: number;
    /** Frames in which the cloth lies through the bare pole below its sleeve. */
    through: number;
    /** Frames in which the middle strip's first quarter goes across the pole's line from one side of it to the other, rather than around. */
    flips: number;
    /** The longest a strip is drawn, in flies. */
    longest: number;
    /** The least of the cloth's area shown from the front. */
    front: number;
    /** The cloth's least total area. */
    area: number;
    /** The widest angle between neighbors of nine strips, degrees. */
    twist: number;
}

/** Measures silk `i` of `stage` from count clock `from` to `to`. */
// eslint-disable-next-line max-lines-per-function -- one pass over the frames, so a sweep stays quick
export function measure(
    stage: SilkStage,
    from: number,
    to: number,
    { i = 0, height = 1.75, body = true, every = FRAME } = {},
): Measures {
    const m: Measures = {
        turn: 0,
        turnAt: from,
        step: 0,
        stepAt: from,
        inside: 0,
        insideFrames: 0,
        deepest: 0,
        deepestAt: from,
        rooted: 0,
        lowest: Infinity,
        width: Infinity,
        widthAt: from,
        through: 0,
        arm: 0,
        armAt: from,
        flips: 0,
        longest: 0,
        front: Infinity,
        area: Infinity,
        twist: 0,
    };
    const last: ({ dir: THREE.Vector3; frame: number } | null)[] = [
        null,
        null,
        null,
    ];
    let corners: THREE.Vector3[] | null = null;
    let outBefore: THREE.Vector3 | null = null;
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    let frame = 0;
    for (let c = from; c <= to + 1e-9; c += every, frame++) {
        stage.set(c);
        const silk = stage.silk(i);
        const g = gridOf(silk);
        for (let k = 0; k < 3; k++) {
            const strip = g[k * 4];
            const dir = strip[8].clone().sub(strip[0]);
            // (folded over on itself, the line from sleeve to fly says nothing)
            if (dir.length() < OPEN * silk.fly) continue;
            dir.normalize();
            const was = last[k];
            if (was) {
                const t = (was.dir.angleTo(dir) * DEG) / (frame - was.frame);
                if (t > m.turn) {
                    m.turn = t;
                    m.turnAt = c;
                }
            }
            last[k] = { dir, frame };
        }
        const now = [g[0][8], g[8][8]];
        const were = corners;
        if (were)
            now.forEach((p, k) => {
                const d = p.distanceTo(were[k]);
                if (d > m.step) {
                    m.step = d;
                    m.stepAt = c;
                }
            });
        corners = now;
        let any = false;
        let before: THREE.Vector3 | null = null;
        for (const strip of g) {
            const rooted = body && inBody(strip[0], height) > 0.005;
            for (const p of strip) {
                m.lowest = Math.min(m.lowest, p.y);
                if (!body) continue;
                const d = inBody(p, height);
                if (d > 0.005) {
                    m.inside++;
                    any = true;
                    if (rooted) m.rooted++;
                }
                if (d > m.deepest) {
                    m.deepest = d;
                    m.deepestAt = c;
                }
            }
            let long = 0;
            for (let a = 1; a < 9; a++)
                long += strip[a].distanceTo(strip[a - 1]);
            m.longest = Math.max(m.longest, long / silk.fly);
            const along = strip[8].clone().sub(strip[0]);
            if (along.length() < 0.2 * silk.fly) {
                before = null;
                continue;
            }
            along.normalize();
            if (before)
                m.twist = Math.max(m.twist, before.angleTo(along) * DEG);
            before = along;
        }
        if (any) m.insideFrames++;
        const pole = g[8][0].clone().sub(g[0][0]).normalize();
        const off = (p: THREE.Vector3) => {
            const o = p.clone().sub(g[8][0]);
            return o.sub(pole.clone().multiplyScalar(o.dot(pole)));
        };
        // (a silk streaming out past the tip isn't closed on it)
        const up = g[4][8].clone().sub(g[8][0]).dot(pole);
        const beyond = Math.max(up, -up - POLE, 0);
        const w = Math.hypot(off(g[4][8]).length(), beyond) / silk.fly;
        if (w < m.width) {
            m.width = w;
            m.widthAt = c;
        }
        // (near the pole's own line, around it is no way at all)
        const near = off(g[4][2]);
        if (
            outBefore &&
            outBefore.dot(near) < 0 &&
            outBefore.distanceTo(near) > 0.15 * silk.fly
        )
            m.flips++;
        outBefore = near;
        if (shaftIn(g, pole, silk.header)) m.through++;
        if (body && armIn(g, silk) && m.arm++ === 0) m.armAt = c;
        let front = 0;
        let all = 0;
        for (let j = 0; j < 8; j++)
            for (let k = 0; k < 8; k++)
                for (const [a, b, d] of [
                    [g[j][k], g[j][k + 1], g[j + 1][k]],
                    [g[j + 1][k + 1], g[j + 1][k], g[j][k + 1]],
                ]) {
                    e1.subVectors(b, a).cross(e2.subVectors(d, a));
                    front += Math.abs(e1.z) / 2;
                    all += e1.length() / 2;
                }
        const cloth = silk.fly * silk.header;
        m.front = Math.min(m.front, front / cloth);
        m.area = Math.min(m.area, all / cloth);
    }
    return m;
}

/** The way the silk's fly lies from its hoist, at mid height. */
export const flyWay = (silk: StageSilk, v = 0.5) =>
    silk.point(1, v).sub(silk.point(0, v)).normalize();

/**
 * How a silk comes to rest after its pole stops at count clock `stop`: how far it
 * swings past where it ends up, degrees, along the way it came in, and the
 * seconds until it stays within `still` degrees of it.
 */
export function settle(
    stage: SilkStage,
    stop: number,
    { still = 4, seconds = 2, i = 0, v = 0.5 } = {},
) {
    const ways: THREE.Vector3[] = [];
    const frames = seconds * 60;
    for (let f = 0; f <= frames; f++) {
        stage.set(stop + f * FRAME);
        ways.push(flyWay(stage.silk(i), v));
    }
    const rest = ways[frames];
    const side = ways[0].clone().addScaledVector(rest, -ways[0].dot(rest));
    side.normalize();
    const off = ways.map((w) => Math.atan2(w.dot(side), w.dot(rest)) * DEG);
    let settled = 0;
    ways.forEach((w, f) => {
        if (w.angleTo(rest) * DEG > still) settled = (f + 1) / 60;
    });
    return { past: Math.max(0, -Math.min(...off)), settled, off };
}
