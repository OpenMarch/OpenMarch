// cspell:words glsl
/**
 * A `SilkSet`'s silks at a count (props-spec.md section 7): each one's
 * springs (`silkSprings.ts`) replayed from where its pole was over the last 2
 * to 3 seconds, and laid out for the shader (`silkNet.ts`) in one small float
 * texture.
 *
 * What a silk does at a count depends on the count alone: the past it reads
 * ({@link SilkHistory}) is the show's, at the moment asked for, not what was
 * last drawn.
 */
import * as THREE from "three";
import type { ChannelPlay, FeetPlay } from "@/view3d/render/channelState";
import {
    SILK_NET,
    SILK_NET_LOW,
    SILK_LIMBS,
    SILK_READ_ARMS,
    SILK_READ_CARRY,
    SILK_READ_FLOATS,
    SILK_SETTLE,
    SILK_SPRINGS,
    SilkSprings,
    type SilkCloth,
    type SilkReader,
    type SilkReplay,
} from "@/view3d/core/instruments/silkSprings";
import {
    silkNetLean,
    silkNetTexels,
    writeSilkNet,
    type SilkNetMore,
} from "@/view3d/core/instruments/silkNet";
import {
    carryBack,
    silkCarry,
    silkCarryAt,
    turnWith,
    writeSilkCarry,
} from "@/view3d/core/instruments/silkCarry";
import { silkFrameAt, silkSpace, silkSpaceAt, type SilkOf } from "./silkPole";
import type { BodyPose } from "@/view3d/core/marchers/postures";
import type { MarcherQuality } from "./marcherBodies";
import type { SilkBones } from "./silkSet";

/** Silks to a row of the texture: at 33 texels each, within the 2048 that WebGL2 guarantees. */
export const SILK_NETS_PER_ROW = 60;

/**
 * How much of the silks one frame of a live view works out (`SilkMotionFrame.spread`),
 * in steps of the replay, so it is the same silks on any machine. After a jump, or when many
 * flags are picked up at once, the rest wait for the next frames, those that have
 * waited longest first.
 */
export const SILK_SPREAD = {
    /** Steps a frame: about 10 silks from nothing. */
    steps: 1800,
    /** What of them is for the waiting silks however much the others take, so each gets its turn: about 3 from nothing. */
    waiting: 600,
    /** And how many go into hanging silks that wait, at most: those past it stay as they were drawn. */
    hanging: 600,
    /** How far its pole may lean from how it was before a waiting silk hangs anew: the cosine of the angle, 45 degrees. */
    leans: 0.7,
    /** A silk with no more than this to replay is never put off: playing on, even past a new start (71 at 4 frames a second), or scrubbing back a little. */
    least: 71,
} as const;

/** The net a quality's silks are worked out on. */
export const silkNetFor = (quality: MarcherQuality) =>
    quality === "low" ? SILK_NET_LOW : SILK_NET;

/** The show's past, for the silks: everything at any moment, whatever is drawn now. */
export interface SilkHistory {
    /** The count clock at show time `seconds`; the first or last count outside the show. */
    countAt(seconds: number): number;
    /** Slot `slot`'s heading (radians) and ground velocity in the world (x, z, m/s) at count clock `count`, into `out`. */
    motionAt(slot: number, count: number, out: Float64Array): void;
    /** What its Feet play then; undefined for what they play now. */
    feetAt?(slot: number, count: number): FeetPlay | undefined;
    /** What its Horn/Equipment channel plays then, its piece now held all along: null for nothing of its own, undefined for what it plays now. */
    hornAt?(slot: number, count: number): ChannelPlay | null | undefined;
    /** How far the move it plays then holds its silk in the plane the pole turns in, 0 to 1 (`GuardMove.silkInPlane`), and to 2 where it opens out there (`silkOpens`). */
    inPlaneAt?(slot: number, count: number): number;
    /** Where its lower body has the rest of it then (`silkCarry.ts`); null standing. */
    bodyAt?(slot: number, count: number): BodyPose | null;
    /** Changes when the slot's past is another one: a piece picked up, a podium stepped onto. */
    key?(slot: number): number;
    /** How often part of the slot's past has become another one so far: a direction change built, or let go (`liveSites.ts`). */
    changes?(slot: number): number;
    /** The earliest show time, s, from which that happened after the first `seen` times. */
    changedFrom?(slot: number, seen: number): number;
}

/** The arms' bones, and where their joints are in those bones' bind pose. */
export interface SilkArms {
    /** Upper arm and hand, the left's first. */
    bones: readonly number[];
    /** Shoulder and elbow (the upper arm's), wrist and the hand's middle (the hand's): 12 floats an arm. */
    joints: readonly number[];
}

/**
 * The bones a silk is worked out from, by their names in a bake: the two its
 * pole rides (the right hand's prop bone, or a hand), and the arms'. A bake
 * that keeps an excerpt on the CPU has to keep these
 * (`ChannelBakeOptions.keep`).
 */
export const SILK_BONES: readonly string[] = [
    "prop",
    ...["L", "R"].flatMap((s) => [`DEF-upper_arm${s}`, `DEF-hand${s}`]),
];

/** {@link SilkArms} of `skeleton`; null if it has none. */
export function silkArmsOf(
    skeleton: THREE.Skeleton,
    height: number,
): SilkArms | null {
    const bones: number[] = [];
    const joints: number[] = [];
    for (const s of ["L", "R"]) {
        const [upper, fore, hand] = ["upper_arm", "forearm", "hand"].map((n) =>
            skeleton.bones.findIndex((b) => b.name === `DEF-${n}${s}`),
        );
        if (upper < 0 || fore < 0 || hand < 0) return null;
        bones.push(upper, hand);
        const m = new THREE.Matrix4();
        const at = (i: number, up = 0) =>
            new THREE.Vector3(0, up, 0).applyMatrix4(
                m.copy(skeleton.boneInverses[i]).invert(),
            );
        for (const p of [
            at(upper),
            at(fore),
            at(hand),
            at(hand, SILK_LIMBS.hand * height),
        ])
            joints.push(p.x, p.y, p.z);
    }
    return { bones, joints };
}

interface Kept {
    replay: SilkReplay;
    cloth: SilkCloth;
    key: number;
    /** How many of the past's changes ({@link SilkHistory.changes}) it has taken in. */
    seen: number;
    /** The frame it was last written in ({@link SilkNets.begin} counts them); -1 for none, or none as its past is now. */
    drawn: number;
    /** How many frames it has waited for its turn, the last one it was written in included, and the steps it wanted then. */
    waited: number;
    steps: number;
    /** Whether this frame is its turn. */
    turn: boolean;
}

export class SilkNets {
    readonly springs: SilkSprings;
    /** The silks as the shader reads them (`writeSilkNet`). */
    readonly data: Float32Array;
    readonly texture: THREE.DataTexture;
    readonly floats: number;
    private readonly kept: Kept[];
    private readonly ends: Float64Array;
    private history: SilkHistory | null = null;
    private frames = 0;
    /** Steps this frame has left for silks that haven't waited ({@link SILK_SPREAD}). */
    private room = Infinity;
    /** Steps this frame's other silks took: those with too little to replay to wait, and what hangs. */
    private others = 0;
    /** Steps this frame has left to hang waiting silks with. */
    private hanging = 0;
    /** A waiting silk's pole as it is now. */
    private readonly pole = new Float64Array(SILK_READ_FLOATS);
    /** How many of this frame's silks were put off: not written as they are at its count. */
    left = 0;
    /** The silk's bone, then the arms'. */
    private readonly bone = new Float32Array(16 * 5);
    private readonly wanted: number[];
    private readonly frame = new Float32Array(16);
    /** The silk's frame at the moment solved for. */
    private readonly now = new Float32Array(16);
    private readonly motion = new Float64Array(3);
    /** Where the performer's legs have the rest of them, and what that makes of the body. */
    private readonly carry = silkCarry();
    private readonly body = new Float64Array(3);
    private readonly ways = new Float64Array(6);
    /** The performer as that frame has them. */
    private readonly space = silkSpace();
    private readonly more: SilkNetMore & {
        body: number[];
        side: number[];
        down: number[];
        arms: Float64Array;
    } = {
        body: [0, 0, 0, 0],
        side: [1, 0, 0],
        down: [0, -1, 0],
        ground: this.space,
        air: 0,
        wavePhase: 0,
        arms: new Float64Array(24),
        free: [-1, -1],
        sides: new Float64Array(6),
    };

    constructor(
        silks: readonly SilkOf[],
        quality: MarcherQuality,
        /** How tall a performer stands in their own space, m: what the silks go around. */
        body: number,
        private readonly arms: SilkArms | null = null,
    ) {
        this.wanted = [0, ...(arms?.bones ?? [])];

        const net = silkNetFor(quality);
        this.springs = new SilkSprings(net);
        if (arms) {
            this.more.free = this.springs.free;
            this.more.sides = this.springs.sides;
        }
        const texels = silkNetTexels(net);
        this.floats = texels * 4;
        const rows = Math.max(1, Math.ceil(silks.length / SILK_NETS_PER_ROW));
        this.data = new Float32Array(SILK_NETS_PER_ROW * rows * this.floats);
        this.texture = new THREE.DataTexture(
            this.data,
            SILK_NETS_PER_ROW * texels,
            rows,
            THREE.RGBAFormat,
            THREE.FloatType,
        );
        this.ends = new Float64Array(this.springs.nodes * 3);
        // out flat until they are written
        silks.forEach(({ values: { aSilk } }, i) => {
            const { ends } = this;
            for (let r = 0, o = 0; r < net.rows; r++)
                for (let s = 1; s <= net.segments; s++, o += 3) {
                    ends[o] = (aSilk[0] * s) / net.segments;
                    ends[o + 1] = (-aSilk[1] * r) / (net.rows - 1);
                }
            writeSilkNet(this.data, i * this.floats, net, ends, this.more);
        });
        this.texture.needsUpdate = true;
        this.kept = silks.map(({ bare, loose, values: { aSilk } }) => ({
            replay: this.springs.replay(),
            cloth: {
                fly: aSilk[0],
                header: aSilk[1],
                bare,
                loose,
                body,
                arms: arms !== null,
            },
            key: NaN,
            seen: 0,
            drawn: -1,
            waited: 0,
            steps: 0,
            turn: false,
        }));
    }

    /**
     * Starts a frame: takes the show's past from `history`: another one
     * forgets every silk's. Without one the poles have always been where they
     * are. With `spread` the frame does only so much ({@link SILK_SPREAD}),
     * and says how many silks it put off ({@link left}).
     */
    begin(history: SilkHistory | null, spread = false): void {
        this.share(spread);
        this.left = 0;
        if (history === this.history && history) return;
        this.history = history;
        for (const k of this.kept) {
            SilkSprings.forget(k.replay);
            k.seen = 0;
        }
    }

    /** Shares out the new frame's steps: whose turn it is, and what is left for the others. */
    private share(spread: boolean): void {
        const last = this.frames++;
        const { steps, waiting } = SILK_SPREAD;
        // (the others take about what they took in the last frame)
        this.room = spread ? Math.max(steps - this.others, waiting) : Infinity;
        this.others = 0;
        this.hanging = SILK_SPREAD.hanging;
        const queue: Kept[] = [];
        for (const k of this.kept) {
            k.turn = false;
            if (k.waited > 0 && k.drawn === last) queue.push(k);
            else k.waited = 0;
        }
        if (!spread) return;
        queue.sort((a, b) => b.waited - a.waited);
        for (const k of queue) {
            if (k.steps > this.room) {
                // nobody goes before one who waits
                this.room = 0;
                break;
            }
            k.turn = true;
            this.room -= k.steps;
        }
    }

    /**
     * Writes silk `i`, `silk`, as it is at show time `seconds` and count
     * clock `count`; `heading` and `scale` are its slot's now. Its seed is its
     * own, so a band's silks don't all start their replays in one frame.
     */
    write(
        i: number,
        silk: SilkOf,
        seconds: number,
        count: number,
        wavePhase: number,
        bones: SilkBones,
        heading: number,
        scale: number,
    ): void {
        const { slot, seed, values } = silk;
        const { history, motion, frame, now, more } = this;
        const k = this.kept[i];
        const key = history?.key?.(slot) ?? 0;
        if (key !== k.key) {
            SilkSprings.forget(k.replay);
            k.key = key;
            k.drawn = -1;
        }
        const stagger = (seed / (2 * Math.PI)) * SILK_SPRINGS.stay;
        const changes = history?.changes?.(slot) ?? 0;
        if (changes !== k.seen) {
            const from = history?.changedFrom?.(slot, k.seen) ?? -Infinity;
            SilkSprings.forgetFrom(k.replay, from, stagger);
            k.seen = changes;
        }
        this.wanted[0] = values.aSilk[3];
        const read = (t: number, out: Float64Array, o: number) => {
            const here = t === seconds;
            const c = here ? count : (history?.countAt(t) ?? count);
            this.bonesAt(bones, slot, c);
            silkFrameAt(this.bone, values, frame);
            if (here) now.set(frame);
            motion[0] = heading;
            motion[1] = motion[2] = 0;
            history?.motionAt(slot, c, motion);
            for (let a = 0; a < 3; a++) {
                out[o + a] = frame[12 + a];
                out[o + 3 + a] = frame[4 + a];
                out[o + 6 + a] = frame[a];
            }
            out[o + 9] = Math.cos(motion[0]);
            out[o + 10] = Math.sin(motion[0]);
            out[o + 11] = motion[1] / scale;
            out[o + 12] = motion[2] / scale;
            out[o + 13] = history?.inPlaneAt?.(slot, c) ?? 0;
            const arms = o + SILK_READ_ARMS;
            const carry = o + SILK_READ_CARRY;
            if (this.arms) this.armsInto(this.arms, out, arms);
            else out.fill(0, arms, carry);
            writeSilkCarry(history?.bodyAt?.(slot, c) ?? null, out, carry);
            if (here) {
                more.arms.set(out.subarray(arms, carry));
                silkCarryAt(out, carry, this.carry);
            }
        };
        const steps = SilkSprings.behind(k.replay, seconds, stagger);
        // (one that wasn't has nothing to keep: it hangs, whatever that takes)
        const onScreen = k.drawn === this.frames - 1;
        k.drawn = this.frames;
        if (this.takes(k, steps)) {
            this.springs.solve(
                k.cloth,
                seconds,
                stagger,
                read,
                k.replay,
                this.ends,
            );
        } else {
            if (onScreen && !this.hangsAnew(i, read, seconds)) return;
            this.hang(k.cloth, seconds, read);
        }
        this.toSilk(k.cloth.body);
        more.air = this.springs.air;
        more.wavePhase = wavePhase;
        writeSilkNet(
            this.data,
            i * this.floats,
            this.springs.net,
            this.ends,
            more,
        );
    }

    /** Whether this frame works out `k`, with `steps` to replay; else it waits for a later one. */
    private takes(k: Kept, steps: number): boolean {
        const little = steps <= SILK_SPREAD.least;
        if (little || k.turn || steps <= this.room) {
            if (little) this.others += steps;
            else if (!k.turn) this.room -= steps;
            k.waited = 0;
            return true;
        }
        this.left++;
        k.waited++;
        k.steps = steps;
        return false;
    }

    /** Hangs a waiting silk of `cloth` still from its pole, into {@link ends}. */
    private hang(cloth: SilkCloth, seconds: number, read: SilkReader): void {
        this.others += SILK_SETTLE;
        this.room -= SILK_SETTLE;
        this.hanging -= SILK_SETTLE;
        this.springs.hung(cloth, seconds, read, this.ends);
    }

    /**
     * Whether silk `i`, drawn in the last frame and waiting, is to hang from
     * its pole. Else it stays as it was drawn, going along with its pole: it
     * comes into its turn from there, not by way of a hang. But not once the
     * pole leans another way: that cloth would stand up against its weight.
     */
    private hangsAnew(i: number, read: SilkReader, seconds: number): boolean {
        if (this.hanging < SILK_SETTLE) return false;
        read(seconds, this.pole, 0);
        silkSpaceAt(this.now, this.space);
        const { down } = this.space;
        const same = silkNetLean(
            this.data,
            i * this.floats,
            this.springs.net,
            down,
        );
        return same < SILK_SPREAD.leans;
    }

    /** Reads {@link wanted}'s bones of slot `slot` at count clock `c` into {@link bone}, as the show's past has it played then. */
    private bonesAt(bones: SilkBones, slot: number, c: number): void {
        const { history, wanted, bone } = this;
        const horn = history?.hornAt?.(slot, c);
        const feet = history?.feetAt?.(slot, c);
        if (bones.bonesInto) bones.bonesInto(slot, c, wanted, bone, horn, feet);
        else
            for (let b = 0; b < wanted.length; b++)
                bones.boneInto(
                    slot,
                    c,
                    wanted[b],
                    bone.subarray(b * 16, b * 16 + 16),
                    horn,
                    feet,
                );
    }

    /** Writes the arms' joints as {@link bone} has their bones into `out` from `o`. */
    private armsInto(arms: SilkArms, out: Float64Array, o: number): void {
        const { bone } = this;
        const { joints } = arms;
        for (let j = 0; j < 8; j++) {
            const m = 16 * (1 + (j >> 1));
            const x = joints[j * 3];
            const y = joints[j * 3 + 1];
            const z = joints[j * 3 + 2];
            for (let a = 0; a < 3; a++)
                out[o + j * 3 + a] =
                    bone[m + a] * x +
                    bone[m + 4 + a] * y +
                    bone[m + 8 + a] * z +
                    bone[m + 12 + a];
        }
    }

    /** Takes the springs' ends, the performer's body and their arms from the performer's space into the silk's frame as it is now. */
    private toSilk(body: number): void {
        const { now: m, ends, more, space } = this;
        silkSpaceAt(m, space);
        const inv = space.into;
        // (points from the frame's place; ways as they are)
        const into = (v: Float64Array, at: number) => {
            for (let o = 0; o < v.length; o += 3) {
                const x = v[o] - at * m[12];
                const y = v[o + 1] - at * m[13];
                const z = v[o + 2] - at * m[14];
                for (let r = 0; r < 3; r++)
                    v[o + r] =
                        inv[r * 3] * x +
                        inv[r * 3 + 1] * y +
                        inv[r * 3 + 2] * z;
            }
        };
        into(ends, 1);
        for (let r = 0; r < 3; r++) {
            more.body[r] = space.feet[r];
            more.side[r] = space.side[r];
            more.down[r] = space.down[r];
        }
        if (this.carry.on) this.carried(into);
        if (this.arms) {
            into(more.arms, 1);
            into(this.springs.sides, 0);
        }
        more.body[3] = body;
    }

    /** The body where the performer's legs have carried it, in place of the one over the dot; `into` takes points and ways to the silk's frame. */
    private carried(into: (v: Float64Array, at: number) => void): void {
        const { carry, more, body, ways } = this;
        const across = { x: 1, y: 0, z: 0 };
        const down = { x: 0, y: -1, z: 0 };
        turnWith(carry, across);
        turnWith(carry, down);
        const foot = { x: 0, y: 0, z: 0 };
        carryBack(carry, foot);
        body[0] = foot.x;
        body[1] = foot.y;
        body[2] = foot.z;
        into(body, 1);
        ways.set([across.x, across.y, across.z, down.x, down.y, down.z]);
        into(ways, 0);
        for (let o = 0; o < 6; o += 3) {
            const l = Math.hypot(ways[o], ways[o + 1], ways[o + 2]) || 1;
            const way = o === 0 ? more.side : more.down;
            for (let r = 0; r < 3; r++) way[r] = ways[o + r] / l;
        }
        for (let r = 0; r < 3; r++) more.body[r] = body[r];
    }

    /** Call once a frame's silks are written. */
    end(): void {
        this.texture.needsUpdate = true;
    }

    dispose(): void {
        this.texture.dispose();
    }
}
