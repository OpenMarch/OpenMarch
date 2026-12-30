// cspell:ignore GLSL
/**
 * The compose step on the CPU (performer-behavior.md section 8.3): one
 * performer's final skinning matrices from its channel state. It is the
 * reference the GPU pass (`composer.ts`) is written to match, line for
 * line, and the fallback when the GPU can't render to a float texture.
 *
 * Per bone, by its channel:
 *
 * - **Feet**: the Feet row at the clock, lerped between samples and blended
 *   with a second clip at its weight (om-pose's step-size blend).
 * - **Body**: the Body row re-anchored to the waist the Feet move:
 *   `waistFeet · waistBody⁻¹ · bone`. With no Body row, the Feet.
 * - **Horn/Equipment** (the arms, neck and head): the Horn row re-anchored
 *   to the chest the Body (or Feet) moves: `chest · chestHorn⁻¹ · bone`. With no Horn row, the Body.
 *   The prop bone is a Horn bone; in body space (a toss) it skips the
 *   re-anchoring and plays its row's own matrix.
 *
 * Every bone off the Feet then moves by the slot's upper shift (a
 * drummer's chest gliding over the march's sway, `channelState.ts`).
 *
 * A Horn bone keeps its row's fourth matrix row whole through this: the
 * hands' shapes are there (`bakeFormat.ts`).
 *
 * Then the head turn (eyes front): the neck and head yawed from the chest
 * about a vertical line through the neck's base, the neck by
 * {@link NECK_SHARE} of it so the turn spreads up the neck. Then the leg
 * turn, per bone by its turn class, as om-pose's shader sums it per class
 * (LEG TURN in `instanced-marchers.js`). Pure: no three.js.
 */
import { STATE_TEXELS } from "./channelState";
import {
    boneElement,
    lerpBone,
    readTurnData,
    type BakeSource,
} from "./bakeFormat";

/** The bake's matrices on the CPU, all or an excerpt, read through `bakeFormat.ts`. */
export type AnimSource = BakeSource;

export const CHANNEL_FEET = 0;
export const CHANNEL_BODY = 1;
export const CHANNEL_HORN = 2;

/**
 * The neck and head: a hold sets them (the head tilted up to play), so they
 * ride the Horn/Equipment channel with the arms.
 */
export const HEAD_BONES: readonly string[] = ["DEF-spine004", "DEF-spine006"];

/** How much of the head turn the neck takes; the head takes all of it. */
export const NECK_SHARE = 0.5;

/** The neck and head bones the head turn yaws, and the neck's base at bind (metres). */
export interface HeadTurnSetup {
    neck: number;
    head: number;
    at: readonly [number, number, number];
}

export interface ComposeSetup {
    /** Bones per row and per composed performer, the prop bone included. */
    bones: number;
    /** Per bone: CHANNEL_FEET, CHANNEL_BODY or CHANNEL_HORN. */
    channel: ArrayLike<number>;
    /** Per bone: 1 turns with the legs, 2 the waist, 0 carried. */
    turnClass: ArrayLike<number>;
    /** The Body chain's anchor (DEF-spine.002, the waist). */
    anchorBody: number;
    /** The Horn chain's anchor (DEF-spine.003, the chest). */
    anchorHorn: number;
    propBone: number;
    /** The leg turn's data bone and hip/shoulder width ratio; null off a v4 skeleton. */
    turn: { root: number; waist: number } | null;
    /** The head turn's bones; absent or null, heads never turn from the chest. */
    headTurn?: HeadTurnSetup | null;
}

/** GLSL's mod: never negative for a positive divisor. */
export const glslMod = (x: number, y: number) => x - y * Math.floor(x / y);

/** out = a · b, column-major 4×4 at offsets. */
export function mul4(
    a: Float32Array,
    b: Float32Array,
    out: Float32Array,
): Float32Array {
    for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4],
            b1 = b[c * 4 + 1],
            b2 = b[c * 4 + 2],
            b3 = b[c * 4 + 3];
        out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
        out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
        out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
}

/** General 4×4 inverse, column-major (three's Matrix4.invert). */
// eslint-disable-next-line max-lines-per-function -- one formula
export function invert4(m: Float32Array, out: Float32Array): Float32Array {
    // (one by one: this runs for every past count a silk reads, and a
    // destructured list is a list made)
    const n11 = m[0],
        n21 = m[1],
        n31 = m[2],
        n41 = m[3];
    const n12 = m[4],
        n22 = m[5],
        n32 = m[6],
        n42 = m[7];
    const n13 = m[8],
        n23 = m[9],
        n33 = m[10],
        n43 = m[11];
    const n14 = m[12],
        n24 = m[13],
        n34 = m[14],
        n44 = m[15];
    const t11 =
        n23 * n34 * n42 -
        n24 * n33 * n42 +
        n24 * n32 * n43 -
        n22 * n34 * n43 -
        n23 * n32 * n44 +
        n22 * n33 * n44;
    const t12 =
        n14 * n33 * n42 -
        n13 * n34 * n42 -
        n14 * n32 * n43 +
        n12 * n34 * n43 +
        n13 * n32 * n44 -
        n12 * n33 * n44;
    const t13 =
        n13 * n24 * n42 -
        n14 * n23 * n42 +
        n14 * n22 * n43 -
        n12 * n24 * n43 -
        n13 * n22 * n44 +
        n12 * n23 * n44;
    const t14 =
        n14 * n23 * n32 -
        n13 * n24 * n32 -
        n14 * n22 * n33 +
        n12 * n24 * n33 +
        n13 * n22 * n34 -
        n12 * n23 * n34;
    const det = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (det === 0) return out.fill(0);
    const d = 1 / det;
    out[0] = t11 * d;
    out[1] =
        (n24 * n33 * n41 -
            n23 * n34 * n41 -
            n24 * n31 * n43 +
            n21 * n34 * n43 +
            n23 * n31 * n44 -
            n21 * n33 * n44) *
        d;
    out[2] =
        (n22 * n34 * n41 -
            n24 * n32 * n41 +
            n24 * n31 * n42 -
            n21 * n34 * n42 -
            n22 * n31 * n44 +
            n21 * n32 * n44) *
        d;
    out[3] =
        (n23 * n32 * n41 -
            n22 * n33 * n41 -
            n23 * n31 * n42 +
            n21 * n33 * n42 +
            n22 * n31 * n43 -
            n21 * n32 * n43) *
        d;
    out[4] = t12 * d;
    out[5] =
        (n13 * n34 * n41 -
            n14 * n33 * n41 +
            n14 * n31 * n43 -
            n11 * n34 * n43 -
            n13 * n31 * n44 +
            n11 * n33 * n44) *
        d;
    out[6] =
        (n14 * n32 * n41 -
            n12 * n34 * n41 -
            n14 * n31 * n42 +
            n11 * n34 * n42 +
            n12 * n31 * n44 -
            n11 * n32 * n44) *
        d;
    out[7] =
        (n12 * n33 * n41 -
            n13 * n32 * n41 +
            n13 * n31 * n42 -
            n11 * n33 * n42 -
            n12 * n31 * n43 +
            n11 * n32 * n43) *
        d;
    out[8] = t13 * d;
    out[9] =
        (n14 * n23 * n41 -
            n13 * n24 * n41 -
            n14 * n21 * n43 +
            n11 * n24 * n43 +
            n13 * n21 * n44 -
            n11 * n23 * n44) *
        d;
    out[10] =
        (n12 * n24 * n41 -
            n14 * n22 * n41 +
            n14 * n21 * n42 -
            n11 * n24 * n42 -
            n12 * n21 * n44 +
            n11 * n22 * n44) *
        d;
    out[11] =
        (n13 * n22 * n41 -
            n12 * n23 * n41 -
            n13 * n21 * n42 +
            n11 * n23 * n42 +
            n12 * n21 * n43 -
            n11 * n22 * n43) *
        d;
    out[12] = t14 * d;
    out[13] =
        (n13 * n24 * n31 -
            n14 * n23 * n31 +
            n14 * n21 * n33 -
            n11 * n24 * n33 -
            n13 * n21 * n34 +
            n11 * n23 * n34) *
        d;
    out[14] =
        (n14 * n22 * n31 -
            n12 * n24 * n31 -
            n14 * n21 * n32 +
            n11 * n24 * n32 +
            n12 * n21 * n34 -
            n11 * n22 * n34) *
        d;
    out[15] =
        (n12 * n23 * n31 -
            n13 * n22 * n31 +
            n13 * n21 * n32 -
            n11 * n23 * n32 -
            n12 * n21 * n33 +
            n11 * n22 * n33) *
        d;
    return out;
}

/** Column-major yaw about +Y, as the shader's `yawMatrix`. */
function setYaw(out: Float32Array, t: number) {
    const c = Math.cos(t),
        s = Math.sin(t);
    out.fill(0);
    out[0] = c;
    out[2] = -s;
    out[5] = 1;
    out[8] = s;
    out[10] = c;
    out[15] = 1;
}

/**
 * Where in its row a Feet clip of `frames` samples over `counts` counts is
 * at count clock `count`, as a fractional sample: clip time
 * `count × rate + phase`, looping.
 */
function feetSample(
    frames: number,
    counts: number,
    rate: number,
    phase: number,
    count: number,
): number {
    return frames > 0 && counts > 0
        ? (glslMod(count * rate + phase, counts) / counts) * frames
        : 0;
}

/** What a slot's Feet play, as `writeFeetState` stores it. */
export interface FeetRows {
    row: number;
    frames: number;
    counts: number;
    phase: number;
    rate: number;
    /** The second size's row, blended in at `weight`, or null. */
    row2: number | null;
    weight: number;
}

/**
 * Where `play` puts bone `bone`'s origin at count clock `count` (metres, the
 * skeleton's space), sampled as {@link composeSlot} samples the Feet: before
 * any Body channel, turn or shift.
 */
export function feetBoneOrigin(
    anim: AnimSource,
    bones: number,
    play: FeetRows,
    count: number,
    bone: number,
    out: [number, number, number],
): [number, number, number] {
    const u = feetSample(
        play.frames,
        play.counts,
        play.rate,
        play.phase,
        count,
    );
    const r0 = Math.floor(u),
        fr = u - r0;
    const w = play.row2 === null ? 0 : Math.min(Math.max(play.weight, 0), 1);
    // the origin is the matrix's fourth column: entries 12 to 14
    const read = (row: number, k: number) =>
        (1 - fr) * boneElement(anim, bones, row + r0, bone, 12 + k) +
        fr * boneElement(anim, bones, row + r0 + 1, bone, 12 + k);
    for (let k = 0; k < 3; k++) {
        const first = read(w >= 1 ? play.row2! : play.row, k);
        out[k] =
            w > 0 && w < 1 ? (1 - w) * first + w * read(play.row2!, k) : first;
    }
    return out;
}

/** Two sample rows and the lerp between them. */
interface At {
    a: number;
    b: number;
    f: number;
}

const scratch = () => new Float32Array(16);
const S = {
    t: scratch(),
    t2: scratch(),
    waist: scratch(),
    spBody: scratch(),
    chest: scratch(),
    spHorn: scratch(),
    m: scratch(),
    yaw: scratch(),
    tw: scratch(),
    neck: scratch(),
    hy: scratch(),
    head: scratch(),
};

/**
 * Composes slot `slot`'s bones at count clock `count` into `out` from
 * `outOffset`: `setup.bones` column-major matrices, one after another.
 * With `only`, just those bones are written, each where it goes or, `packed`,
 * one after another, and only
 * what they need is read: an excerpt holding {@link excerptBones} composes
 * the neck and head.
 */
// eslint-disable-next-line max-lines-per-function -- mirrors the GPU pass's one function
export function composeSlot(
    anim: AnimSource,
    setup: ComposeSetup,
    state: Float32Array,
    slot: number,
    count: number,
    out: Float32Array,
    outOffset: number,
    only?: readonly number[],
    packed = false,
): void {
    const nb = setup.bones;
    const sample = (bone: number, p: At, into: Float32Array) =>
        lerpBone(anim, nb, p.a, p.b, p.f, bone, into);
    const st = state;
    const o = slot * STATE_TEXELS * 4;

    // Feet, as om-pose's shader plays an instance
    const frames = st[o + 1],
        counts = st[o + 2];
    const rate = st[o + 4],
        row2 = st[o + 5],
        bw = st[o + 6];
    const u = feetSample(frames, counts, rate, st[o + 3], count);
    const r0 = Math.floor(u),
        fr = u - r0;
    const first = bw >= 1 ? row2 : st[o];
    const blend = bw > 0 && bw < 1;
    const feetAt: At = { a: first + r0, b: first + r0 + 1, f: fr };
    const blendAt: At = { a: row2 + r0, b: row2 + r0 + 1, f: fr };
    const feet = (bone: number, into: Float32Array) => {
        sample(bone, feetAt, into);
        if (blend) {
            sample(bone, blendAt, S.t2);
            for (let k = 0; k < 16; k++)
                into[k] = (1 - bw) * into[k] + bw * S.t2[k];
        }
        return into;
    };
    /** A Body (texel 3) or Horn (texel 5) row at the clock, or null. */
    const channelAt = (texel: number): At | null => {
        const k = o + texel * 4;
        const row = st[k];
        if (row < 0) return null;
        const cf = st[k + 1],
            cc = st[k + 2];
        let t = count * st[k + 4] + st[k + 3];
        t = st[k + 5] > 0 ? Math.min(Math.max(t, 0), cc) : glslMod(t, cc);
        const cu = (t / cc) * cf;
        const c0 = Math.min(Math.floor(cu), cf - 1);
        return { a: row + c0, b: row + c0 + 1, f: cu - c0 };
    };
    const body = channelAt(3);
    const horn = channelAt(5);
    const propInBody = st[o + 6 * 4 + 2] > 0;

    // the anchors, once per performer
    if (body) {
        feet(setup.anchorBody, S.waist);
        invert4(sample(setup.anchorBody, body, S.t), S.t2);
        mul4(S.waist, S.t2, S.spBody);
    }
    const bodyBone = (bone: number, into: Float32Array) =>
        body ? mul4(S.spBody, sample(bone, body, S.t), into) : feet(bone, into);
    if (horn) {
        bodyBone(setup.anchorHorn, S.chest);
        invert4(sample(setup.anchorHorn, horn, S.t), S.t2);
        mul4(S.chest, S.t2, S.spHorn);
    }
    /** A bone by its channel, before any turn and the upper shift. */
    const beforeShift = (bone: number, into: Float32Array) => {
        const ch = setup.channel[bone];
        if (ch === CHANNEL_FEET) return feet(bone, into);
        if (ch === CHANNEL_BODY || !horn) return bodyBone(bone, into);
        if (bone === setup.propBone && propInBody)
            return sample(bone, horn, into);
        sample(bone, horn, S.t);
        // the fourth row rides along beside the matrix, which multiplies without it
        const w0 = S.t[3],
            w1 = S.t[7],
            w2 = S.t[11],
            w3 = S.t[15];
        S.t[3] = S.t[7] = S.t[11] = 0;
        S.t[15] = 1;
        mul4(S.spHorn, S.t, into);
        into[3] = w0;
        into[7] = w1;
        into[11] = w2;
        into[15] = w3;
        return into;
    };
    // the upper shift: everything above the Feet glides with it (a drummer's chest)
    const sx = st[o + 7 * 4 + 1],
        sy = st[o + 7 * 4 + 2],
        sz = st[o + 7 * 4 + 3];
    const shifted = sx !== 0 || sy !== 0 || sz !== 0;
    /** A bone by its channel, before any turn. */
    const channelBone = (bone: number, into: Float32Array) => {
        const m = beforeShift(bone, into);
        if (shifted && setup.channel[bone] !== CHANNEL_FEET) {
            m[12] += sx;
            m[13] += sy;
            m[14] += sz;
        }
        return m;
    };

    // the head turn: about the neck's base where the neck is now
    const head = setup.headTurn;
    const headYaw = head ? st[o + 7 * 4] : 0;
    let px = 0,
        pz = 0;
    if (head && headYaw !== 0) {
        const n = channelBone(head.neck, S.neck);
        const [ax, ay, az] = head.at;
        px = n[0] * ax + n[4] * ay + n[8] * az + n[12];
        pz = n[2] * ax + n[6] * ay + n[10] * az + n[14];
    }

    // the leg turn
    const turn = setup.turn;
    const y0 = st[o + 8],
        y1 = st[o + 9],
        tu0 = st[o + 10],
        tu1 = st[o + 11];
    const te = Math.min(
        Math.max(
            (frames > 0 ? u / frames - tu0 : 0) / Math.max(tu1 - tu0, 1e-6),
            0,
        ),
        1,
    );
    const turnT =
        y0 === y1
            ? y0
            : y0 + (y1 - y0) * te * te * te * (te * (te * 6 - 15) + 10);
    const turned = !!turn && turnT !== 0;
    let hx = 0,
        hz = 0,
        thx = 0,
        thz = 0,
        waistT = 0;
    if (turned) {
        const td = (k: number) => {
            const v = (p: At) =>
                (1 - p.f) * readTurnData(anim, nb, p.a, turn.root, k) +
                p.f * readTurnData(anim, nb, p.b, turn.root, k);
            const x = v(feetAt);
            return blend ? (1 - bw) * x + bw * v(blendAt) : x;
        };
        hx = td(0);
        hz = td(1);
        const a = td(2),
            r = turn.waist;
        const c = Math.cos(turnT),
            sn = Math.sin(turnT);
        thx = c * hx + sn * hz;
        thz = -sn * hx + c * hz;
        waistT =
            Math.atan2(r * Math.sin(a + turnT), 1 + r * Math.cos(a + turnT)) -
            Math.atan2(r * Math.sin(a), 1 + r * Math.cos(a));
        setYaw(S.yaw, turnT);
        setYaw(S.tw, waistT);
    }

    for (let i = 0, n = only ? only.length : nb; i < n; i++) {
        const bone = only ? only[i] : i;
        let res: Float32Array = channelBone(bone, S.m);
        if (
            head &&
            headYaw !== 0 &&
            (bone === head.neck || bone === head.head)
        ) {
            const t = bone === head.neck ? headYaw * NECK_SHARE : headYaw;
            setYaw(S.hy, t);
            mul4(S.hy, res, S.head);
            const c = Math.cos(t),
                sn = Math.sin(t);
            S.head[12] += px - (c * px + sn * pz);
            S.head[14] += pz - (-sn * px + c * pz);
            res = S.head;
        }
        if (turned) {
            const cls = setup.turnClass[bone];
            if (cls === 1) res = mul4(S.yaw, res, S.t2);
            else if (cls === 2) {
                mul4(S.tw, res, S.t2);
                const c = Math.cos(waistT),
                    sn = Math.sin(waistT);
                S.t2[12] += thx - (c * hx + sn * hz);
                S.t2[14] += thz - (-sn * hx + c * hz);
                res = S.t2;
            } else {
                res[12] += thx - hx;
                res[14] += thz - hz;
            }
        }
        out.set(res, outOffset + (packed ? i : bone) * 16);
    }
}

/**
 * The bones a bake keeps on the CPU when the GPU composes (`bakeExcerpt`),
 * from its bone names (dots dropped): all {@link composeSlot} reads to
 * compose the neck and head (the performer's-eye camera, `eyeInto`), which
 * are the neck and head themselves, the chest (also the upper body's sway,
 * `feetBoneOrigin`), the waist when the bake has Body rows, and the bone
 * carrying the leg turn's data; and `more`, by name (`ChannelBakeOptions.keep`).
 * Names a skeleton lacks are skipped.
 */
export function excerptBones(
    boneNames: readonly string[],
    turnRoot: number | null,
    withBody: boolean,
    more: readonly string[] = [],
): number[] {
    const names = [...HEAD_BONES, "DEF-spine003", ...more];
    if (withBody) names.push("DEF-spine002");
    const keep = new Set(names.map((n) => boneNames.indexOf(n)));
    if (turnRoot !== null) keep.add(turnRoot);
    keep.delete(-1);
    return [...keep].sort((a, b) => a - b);
}

/**
 * The compose setup of a v4 skeleton from its bone names (dots dropped,
 * the prop bone last): Body owns DEF-spine.003 and up, Horn/Equipment the
 * shoulders, arms, hands and the prop bone, Feet the rest. The prop bone
 * turns as the right hand does. `neckAt`, the neck's base at bind, lets heads
 * turn from the chest (eyes front); without it they never do.
 */
export function composeSetupOf(
    boneNames: readonly string[],
    turn: { classes: readonly number[]; root: number; waist: number } | null,
    neckAt: readonly [number, number, number] | null = null,
): ComposeSetup {
    const find = (n: string) => {
        const i = boneNames.indexOf(n);
        if (i < 0) throw new Error(`composeSetupOf: no ${n} bone`);
        return i;
    };
    const propBone = find("prop");
    const handR = find("DEF-handR");
    const channel = boneNames.map((n) =>
        n === "prop" ||
        /^DEF-(shoulder|upper_arm|forearm|hand)[LR]$/.test(n) ||
        HEAD_BONES.includes(n)
            ? CHANNEL_HORN
            : /^DEF-spine00[3-9]$/.test(n)
              ? CHANNEL_BODY
              : CHANNEL_FEET,
    );
    const turnClass = boneNames.map((_, i) =>
        !turn
            ? 0
            : i === propBone
              ? (turn.classes[handR] ?? 0)
              : (turn.classes[i] ?? 0),
    );
    return {
        bones: boneNames.length,
        channel,
        turnClass,
        anchorBody: find("DEF-spine002"),
        anchorHorn: find("DEF-spine003"),
        propBone,
        turn: turn ? { root: turn.root, waist: turn.waist } : null,
        headTurn: neckAt
            ? {
                  neck: find(HEAD_BONES[0]),
                  head: find(HEAD_BONES[1]),
                  at: neckAt,
              }
            : null,
    };
}
