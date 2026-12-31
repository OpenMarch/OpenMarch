/**
 * Where a performer's lower body has taken the rest of them, for the silks
 * that go around it (`silkSprings.ts`, `silkNet.ts`): a lunge or a kneel
 * (`core/marchers/postures.ts`) moves the trunk and the head off the upright
 * column over the dot that a silk otherwise keeps off, and a bar lunge leans
 * them. Each read of a silk's past has it as five numbers: how far the
 * pelvis has gone (3), and how far the body leans to its left and ahead,
 * radians. All 0 is standing. Pure: no three.js.
 */
import { LEGS, leanTurn, type BodyPose } from "../marchers/postures";

/** Floats a read has of it. */
export const SILK_CARRY_FLOATS = 5;

/** A body moved by `x`, `y`, `z` and turned by `m` (row by row) about the pelvis. */
export interface SilkCarry {
    on: boolean;
    x: number;
    y: number;
    z: number;
    m: Float64Array;
}

export const silkCarry = (): SilkCarry => ({
    on: false,
    x: 0,
    y: 0,
    z: 0,
    m: new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
});

const [PX, PY, PZ] = LEGS.pelvis;

/** Writes `pose` (null for standing) into a read, from `o`. */
export function writeSilkCarry(
    pose: BodyPose | null,
    out: Float64Array,
    o: number,
): void {
    for (let a = 0; a < 3; a++) out[o + a] = pose ? pose.hips[a] : 0;
    out[o + 3] = pose ? pose.lean[0] : 0;
    out[o + 4] = pose ? pose.lean[1] : 0;
}

/** The carry a read has from `o`, into `out`. */
export function silkCarryAt(
    read: ArrayLike<number>,
    o: number,
    out: SilkCarry,
): void {
    out.x = read[o];
    out.y = read[o + 1];
    out.z = read[o + 2];
    const left = read[o + 3];
    const ahead = read[o + 4];
    const leans = left !== 0 || ahead !== 0;
    out.on = leans || out.x !== 0 || out.y !== 0 || out.z !== 0;
    const { m } = out;
    if (!leans) {
        m.fill(0);
        m[0] = m[4] = m[8] = 1;
        return;
    }
    const { axis, angle } = leanTurn([left, ahead]);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const [a, , b] = axis;
    m[0] = c + a * a * (1 - c);
    m[1] = -b * s;
    m[2] = a * b * (1 - c);
    m[3] = b * s;
    m[4] = c;
    m[5] = -a * s;
    m[6] = m[2];
    m[7] = a * s;
    m[8] = c + b * b * (1 - c);
}

interface Point {
    x: number;
    y: number;
    z: number;
}

/** Turns the way `p` as the body leans. */
export function turnWith({ m }: SilkCarry, p: Point): void {
    const { x, y, z } = p;
    p.x = m[0] * x + m[1] * y + m[2] * z;
    p.y = m[3] * x + m[4] * y + m[5] * z;
    p.z = m[6] * x + m[7] * y + m[8] * z;
}

/** Takes `p` from where the carried body is to where it is on one standing on the dot. */
export function standUp(carry: SilkCarry, p: Point): void {
    const { m } = carry;
    const x = p.x - carry.x - PX;
    const y = p.y - carry.y - PY;
    const z = p.z - carry.z - PZ;
    p.x = m[0] * x + m[3] * y + m[6] * z + PX;
    p.y = m[1] * x + m[4] * y + m[7] * z + PY;
    p.z = m[2] * x + m[5] * y + m[8] * z + PZ;
}

/** {@link standUp}, undone. */
export function carryBack(carry: SilkCarry, p: Point): void {
    p.x -= PX;
    p.y -= PY;
    p.z -= PZ;
    turnWith(carry, p);
    p.x += carry.x + PX;
    p.y += carry.y + PY;
    p.z += carry.z + PZ;
}
