/**
 * The arm the holds are built for: its joints at bind, its bone lengths,
 * and how a wrist target becomes an arm's targets (`armTo`). Shared by
 * `holds.ts` and the guard families (`view3d/core/guard`), which `holds.ts`
 * draws on, so it lives apart from both. `holds.ts` re-exports the arm.
 *
 * Frame: meters, +X the performer's left, +Y up, +Z forward, as in
 * `holds.ts`. Pure: no three.js.
 */
import type { ArmTargets } from "./holds";
import type { Vec3 } from "./mesh";

/**
 * Every performer plays with the head up 15 degrees (owner, 2026-11-10).
 * Here rather than in `holds.ts`, which re-exports it, so the guard's pose
 * code can use it without importing `holds.ts`, which imports the guard.
 */
export const HEAD_UP = { pitch: 15, roll: 0 } as const;

export const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
};
export const add = (a: Vec3, b: Vec3): Vec3 => [
    a[0] + b[0],
    a[1] + b[1],
    a[2] + b[2],
];
export const sub = (a: Vec3, b: Vec3): Vec3 => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const round3 = (v: Vec3): Vec3 => [
    Math.round(v[0] * 1000) / 1000,
    Math.round(v[1] * 1000) / 1000,
    Math.round(v[2] * 1000) / 1000,
];

/** The arm's joints at bind (class 1.00) and its bone lengths. */
export const SHOULDER_L: Vec3 = [0.185, 1.397, -0.005];
export const SHOULDER_R: Vec3 = [-0.185, 1.397, -0.005];
export const UPPER_ARM = 0.205;
export const FOREARM = 0.264;
/**
 * How high the elbow is with the upper arm hanging, 3 ft 11 in: the
 * shoulder less the upper arm. The same on every body (they differ in
 * width, not in their bones), and a performer of another height is drawn
 * to scale with what they hold. `elbowHeight.test.ts` checks it against
 * the bodies.
 */
export const ELBOW_HEIGHT = SHOULDER_L[1] - UPPER_ARM;

/**
 * The elbow for a wrist target: the point the upper arm's length from the
 * shoulder and the forearm's from the wrist, on the side `out` points to.
 * A wrist out of reach gets the elbow on the straight line to it.
 */
export function elbowFor(shoulder: Vec3, wrist: Vec3, out: Vec3): Vec3 {
    const sw = sub(wrist, shoulder);
    const d = Math.hypot(...sw);
    const n = mul(sw, 1 / d);
    if (d >= UPPER_ARM + FOREARM - 1e-6)
        return round3(add(shoulder, mul(n, UPPER_ARM)));
    const a = (UPPER_ARM ** 2 - FOREARM ** 2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, UPPER_ARM ** 2 - a * a));
    const o = unit(sub(out, mul(n, dot(out, n))));
    return round3(add(add(shoulder, mul(n, a)), mul(o, h)));
}

/** An arm reaching to `wrist` with the fingers along `fingers`, the elbow toward `out`. */
export function armTo(
    side: "left" | "right",
    wrist: Vec3,
    fingers: Vec3,
    out: Vec3,
): ArmTargets {
    const shoulder = side === "left" ? SHOULDER_L : SHOULDER_R;
    return {
        elbow: elbowFor(shoulder, wrist, out),
        wrist: round3(wrist),
        fingers: unit(fingers),
    };
}
