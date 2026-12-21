/**
 * A silk whose pole has been held where it is all along, its performer
 * standing or traveling at a steady pace: what the tests of holds and models
 * lay out, with no bones and no show. `silkStage.ts` plays the real thing.
 */
import type { SilkSpec } from "../model";
import {
    SILK_NET,
    SILK_READ_FLOATS,
    SilkSprings,
    type SilkReader,
} from "../silkSprings";
import { silkNetPoint, silkNetTexels, writeSilkNet } from "../silkNet";
import { silkCutProfile } from "../silkSheet";
import { silkShape } from "../../sizes/silkShapes";

type Vec3 = [number, number, number];

/** How tall their performer stands, m. */
const TALL = 1.758;

type Held = Pick<SilkSpec, "fly" | "header" | "mirror" | "bare" | "cut">;

/**
 * The silk's points and normals at any (u, v), in its own frame, with that
 * frame placed in the performer's space (feet at y = 0) by `place`: no arms
 * to go around, and `travel` m/s of the performer's own, (x, z).
 */
export function heldSilkAt(
    { fly, header, mirror, bare = 0, cut }: Held,
    place: (p: Vec3) => Vec3,
    travel: readonly [number, number] = [0, 0],
): (u: number, v: number) => { p: Vec3; n: Vec3 } {
    const top = place([0, 0, 0]);
    const axes = (
        [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ] as Vec3[]
    ).map((a) => place(a).map((x, k) => x - top[k]));
    const [x, y] = axes;
    const read: SilkReader = (_, out, o) => {
        out.fill(0, o, o + SILK_READ_FLOATS);
        for (let k = 0; k < 3; k++) {
            out[o + k] = top[k];
            out[o + 3 + k] = y[k];
            out[o + 6 + k] = x[k];
        }
        out[o + 9] = 1;
        out[o + 11] = travel[0];
        out[o + 12] = travel[1];
    };
    const springs = new SilkSprings(SILK_NET);
    const ends = new Float64Array(springs.nodes * 3);
    const cloth = { fly, header, bare, body: TALL, arms: false };
    springs.solve(cloth, 10, 0, read, springs.replay(), ends);
    /** From the performer's space into the silk's frame. */
    const into = (v: ArrayLike<number>) =>
        axes.map((a) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]);
    for (let o = 0; o < ends.length; o += 3)
        ends.set(into([0, 1, 2].map((k) => ends[o + k] - top[k])), o);
    const data = new Float32Array(silkNetTexels(SILK_NET) * 4);
    writeSilkNet(data, 0, SILK_NET, ends, {
        body: [...into(top.map((v) => -v)), TALL],
        side: into([1, 0, 0]),
        down: into([0, -1, 0]),
        air: springs.air,
        wavePhase: 1,
        arms: new Float64Array(24),
        free: [-1, -1],
        sides: new Float64Array(6),
    });
    const size = {
        fly,
        header,
        mirror,
        cut: cut ? silkCutProfile(silkShape(cut).path) : undefined,
    };
    return (u, v) => {
        const p: Vec3 = [0, 0, 0];
        const n: Vec3 = [0, 0, 0];
        silkNetPoint(u, v, size, data, 0, SILK_NET, p, n);
        return { p, n };
    };
}

/** {@link heldSilkAt}'s points over a grid, 6 cells by 4. */
export function heldSilk(...silk: Parameters<typeof heldSilkAt>): Vec3[] {
    const at = heldSilkAt(...silk);
    const out: Vec3[] = [];
    for (let i = 0; i <= 6; i++)
        for (let j = 0; j <= 4; j++) out.push(at(i / 6, j / 4).p);
    return out;
}
