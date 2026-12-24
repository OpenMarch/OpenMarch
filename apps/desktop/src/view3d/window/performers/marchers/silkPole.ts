/** Where a silk's frame is, from its bone, and where its performer is in that frame. */

/** A silk's frame in its bone's bind pose: the rows of a 3 × 4 affine. */
export interface SilkBind {
    aFrame0: ArrayLike<number>;
    aFrame1: ArrayLike<number>;
    aFrame2: ArrayLike<number>;
}

/** What a silk is, as `SilkSet` has it. */
export interface SilkOf {
    slot: number;
    /** The bare pole below it, m. */
    bare: number;
    /** Whether its sleeve rolls over on its pole (`SilkSpec.loose`). */
    loose?: boolean;
    /** Its ripple's phase seed, radians (`silkSeed`). */
    seed: number;
    /** `aSilk`: (fly, header, mirror, bone index); and its frame. */
    values: SilkBind & { aSilk: ArrayLike<number> };
}

/**
 * The silk frame in its performer's space: `bone` (the bone's composed
 * matrix, column-major) times the silk's bind frame, into `out`.
 */
export function silkFrameAt(
    bone: Float32Array,
    { aFrame0, aFrame1, aFrame2 }: SilkBind,
    out: Float32Array,
): void {
    for (let c = 0; c < 4; c++)
        for (let r = 0; r < 4; r++)
            out[c * 4 + r] =
                bone[r] * aFrame0[c] +
                bone[4 + r] * aFrame1[c] +
                bone[8 + r] * aFrame2[c] +
                (c === 3 ? bone[12 + r] : 0);
}

/** A performer, seen from a silk's frame. */
export interface SilkSpace {
    /** What takes a way in the performer's space into the silk's frame, row by row. */
    into: number[];
    /** Where their feet stand, the way across their shoulders and the way to the ground (unit vectors). */
    feet: number[];
    side: number[];
    down: number[];
}

export const silkSpace = (): SilkSpace => ({
    into: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    feet: [0, 0, 0],
    side: [1, 0, 0],
    down: [0, -1, 0],
});

/** The performer seen from the silk frame `m` ({@link silkFrameAt}), into `out`. */
export function silkSpaceAt(m: Float32Array, out: SilkSpace): void {
    // the inverse of the frame's linear part
    const a = m[0],
        b = m[4],
        c = m[8];
    const d = m[1],
        e = m[5],
        f = m[9];
    const g = m[2],
        h = m[6],
        i = m[10];
    const A = e * i - f * h;
    const B = f * g - d * i;
    const C = d * h - e * g;
    const det = a * A + b * B + c * C || 1;
    const { into, feet, side, down } = out;
    into[0] = A / det;
    into[1] = (c * h - b * i) / det;
    into[2] = (b * f - c * e) / det;
    into[3] = B / det;
    into[4] = (a * i - c * g) / det;
    into[5] = (c * d - a * f) / det;
    into[6] = C / det;
    into[7] = (b * g - a * h) / det;
    into[8] = (a * e - b * d) / det;
    for (let r = 0; r < 3; r++) {
        feet[r] =
            -into[r * 3] * m[12] -
            into[r * 3 + 1] * m[13] -
            into[r * 3 + 2] * m[14];
        side[r] = into[r * 3];
        down[r] = -into[r * 3 + 1];
    }
    for (const v of [side, down]) {
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        for (let r = 0; r < 3; r++) v[r] /= l;
    }
}
