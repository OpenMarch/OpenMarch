/**
 * The piece's frame as an origin and a rotation, and the little vector and
 * quaternion math the move sampler needs to turn and blend it. Quaternions
 * are [x, y, z, w]. Pure: no three.js.
 */
import { add, dot, mul, sub, unit } from "../instruments/arm";
import type { Hold } from "../instruments/holds";
import type { Vec3 } from "../instruments/mesh";

export type Quat = [number, number, number, number];
/** A piece's placement: its origin and the rotation that takes its own axes to the body's. */
export interface Frame {
    o: Vec3;
    q: Quat;
}

export const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
export const lerp = (a: Vec3, b: Vec3, u: number): Vec3 =>
    add(mul(a, 1 - u), mul(b, u));
/** The direction `u` of the way from `a` to `b`; `a` when they point opposite ways. */
export function directionBetween(a: Vec3, b: Vec3, u: number): Vec3 {
    const v = lerp(a, b, u);
    return Math.hypot(...v) < 1e-9 ? a : unit(v);
}
/** `v` with its part along unit `axis` taken out. */
export const across = (v: Vec3, axis: Vec3): Vec3 =>
    sub(v, mul(axis, dot(v, axis)));

const normalized = (q: Quat): Quat => {
    const l = Math.hypot(...q) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
/** The rotation `a` after `b`. */
export const compose = (a: Quat, b: Quat): Quat => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** A right-handed turn of `angle` radians about unit `axis`. */
export const axisAngle = (axis: Vec3, angle: number): Quat => {
    const s = Math.sin(angle / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
};
export function rotate(q: Quat, v: Vec3): Vec3 {
    const u: Vec3 = [q[0], q[1], q[2]];
    const c = cross(u, v);
    return add(v, mul(add(mul(c, q[3]), cross(u, c)), 2));
}
/** From `a` to `b` the short way round, `u` of the way. */
export function slerp(a: Quat, b: Quat, u: number): Quat {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const sign = d < 0 ? -1 : 1;
    d *= sign;
    // nearly the same rotation: the straight blend is exact enough and never divides by zero
    const theta = d > 0.9995 ? 0 : Math.acos(d);
    const wa = theta ? Math.sin((1 - u) * theta) / Math.sin(theta) : 1 - u;
    const wb = (theta ? Math.sin(u * theta) / Math.sin(theta) : u) * sign;
    return normalized([
        a[0] * wa + b[0] * wb,
        a[1] * wa + b[1] * wb,
        a[2] * wa + b[2] * wb,
        a[3] * wa + b[3] * wb,
    ]);
}
/** How far `q` turns about unit `axis`, radians in (-π, π], right-handed. */
export function twist(q: Quat, axis: Vec3): number {
    const along = q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2];
    const angle = 2 * Math.atan2(along, q[3]);
    if (angle > Math.PI) return angle - 2 * Math.PI;
    return angle <= -Math.PI ? angle + 2 * Math.PI : angle;
}
/** The angle between two rotations, radians from 0 to π. */
export function angleBetween(a: Quat, b: Quat): number {
    const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
    return 2 * Math.acos(Math.min(1, d));
}

/** The rotation whose columns are the unit axes `x`, `y`, `z`. */
function quatOfBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
    const trace = x[0] + y[1] + z[2];
    if (trace > 0) {
        const s = 2 * Math.sqrt(trace + 1);
        return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
    }
    if (x[0] > y[1] && x[0] > z[2]) {
        const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]);
        return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
    }
    if (y[1] > z[2]) {
        const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]);
        return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
    }
    const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]);
    return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}

/** A hold's instrument placement as a frame: +Z the bell axis, +Y the caps axis squared to it. */
export function frameOf(inst: Hold["instrument"]): Frame {
    const z = unit(inst.bellAxis);
    const y = unit(across(inst.capsAxis, z));
    return { o: inst.origin, q: normalized(quatOfBasis(cross(y, z), y, z)) };
}
export const instrumentOf = (f: Frame): Hold["instrument"] => ({
    origin: f.o,
    bellAxis: rotate(f.q, [0, 0, 1]),
    capsAxis: rotate(f.q, [0, 1, 0]),
});
/** A point in the piece's frame, in the body's. */
export const toBody = (f: Frame, p: Vec3): Vec3 => add(f.o, rotate(f.q, p));
/** A body point in the piece's frame. */
export const toFrame = (f: Frame, p: Vec3): Vec3 =>
    rotate(conj(f.q), sub(p, f.o));
/** The frame `u` of the way from `a` to `b`: the origin on the straight line, the axes turned the short way. */
export const frameBetween = (a: Frame, b: Frame, u: number): Frame => ({
    o: lerp(a.o, b.o, u),
    q: slerp(a.q, b.q, u),
});
