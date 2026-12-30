/**
 * Per-performer channel state (performer-behavior.md section 8.3): what each
 * channel plays, in a small float texture the compose pass reads per
 * performer slot. Written only when a channel's segment changes (and every
 * frame of a Feet crossfade), never per frame otherwise. Pure: no three.js.
 *
 * Eight RGBA texels per slot:
 *
 * | Texel | x            | y             | z               | w        |
 * | ----- | ------------ | ------------- | --------------- | -------- |
 * | 0     | Feet row     | samples       | counts          | phase    |
 * | 1     | Feet rate    | blend row     | blend weight    |          |
 * | 2     | leg yaw from | leg yaw to    | ease start      | ease end |
 * | 3     | Body row     | samples       | counts          | phase    |
 * | 4     | Body rate    | once          |                 |          |
 * | 5     | Horn row     | samples       | counts          | phase    |
 * | 6     | Horn rate    | once          | prop in body    |          |
 * | 7     | head yaw     | upper shift x | upper shift y   | upper shift z |
 *
 * A Body or Horn row of -1 means the channel has nothing of its own: its
 * bones follow the channel under it (Horn follows Body, Body follows Feet).
 * A row plays clip time `count × rate + phase`, looping, or clamped to its
 * end when `once` (a transition).
 *
 * The head yaw (radians, the heading's sense) turns the neck and head from the
 * chest: eyes front (`eyesFrontYaw`). It follows the performer's heading, so it
 * is written whenever that changes, which is every frame of a Facing turn.
 *
 * The upper shift (metres, the skeleton's space) moves every bone that isn't
 * the Feet's (the chest up, the arms, the head and the prop) by that much:
 * a drummer's upper body glides over the march's sway
 * (`upperBodySway.ts`). It changes every frame while the performer moves.
 */

export const STATE_TEXELS = 8;
/** Slots per texture row: 4096 texels wide. */
export const STATE_PER_ROW = 512;

/** The texture's size for `n` slots. */
export function stateSize(n: number): { width: number; height: number } {
    return {
        width: STATE_PER_ROW * STATE_TEXELS,
        height: Math.max(1, Math.ceil(n / STATE_PER_ROW)),
    };
}

/** Floats in the state array for `n` slots. */
export const stateFloats = (n: number) => {
    const { width, height } = stateSize(n);
    return width * height * 4;
};

/** The first float of slot `slot`'s texels. */
export const stateOffset = (slot: number) => slot * STATE_TEXELS * 4;

interface Rows {
    row: number;
    frames: number;
    counts: number;
}

/** What a slot's Feet play: a clip, maybe blended with a second, and the leg turn. */
export interface FeetPlay {
    row: Rows;
    row2?: Rows | null;
    weight?: number;
    /** Phase in counts: clip time is count × rate + phase. */
    phase?: number;
    rate?: number;
    /** Radians, or [from, to, u0, u1] eased over the clip. */
    legYaw?: number | readonly [number, number, number, number];
}

/** What a Body or Horn/Equipment channel plays. */
export interface ChannelPlay {
    row: number;
    frames: number;
    counts: number;
    phase: number;
    rate: number;
    /** Play once and hold the last sample (a transition), instead of looping. */
    once: boolean;
    /** The prop bone follows the row's own path in body space (a toss), not the hand. */
    propInBody?: boolean;
}

export function writeFeetState(
    state: Float32Array,
    slot: number,
    play: FeetPlay,
): void {
    const { row, row2, phase = 0, rate = 1 } = play;
    if (row2 && row2.frames !== row.frames)
        throw new Error(
            `writeFeetState: blended rows differ in length (${row.frames} and ${row2.frames} samples)`,
        );
    const w = row2 ? Math.min(Math.max(play.weight ?? 0, 0), 1) : 0;
    const yaw = play.legYaw ?? 0;
    const o = stateOffset(slot);
    state[o] = row.row;
    state[o + 1] = row.frames;
    state[o + 2] = row.counts;
    state[o + 3] = phase;
    state[o + 4] = rate;
    state[o + 5] = row2 ? row2.row : 0;
    state[o + 6] = w;
    state[o + 7] = 0;
    const plain = typeof yaw === "number";
    state[o + 8] = plain ? yaw : yaw[0];
    state[o + 9] = plain ? yaw : yaw[1];
    state[o + 10] = plain ? 0 : yaw[2];
    state[o + 11] = plain ? 1 : yaw[3];
}

const CHANNEL_TEXEL = { body: 3, horn: 5 } as const;

export function writeChannelState(
    state: Float32Array,
    slot: number,
    channel: "body" | "horn",
    play: ChannelPlay | null,
): void {
    const o = stateOffset(slot) + CHANNEL_TEXEL[channel] * 4;
    if (!play) {
        state[o] = -1;
        for (let k = 1; k < 8; k++) state[o + k] = 0;
        return;
    }
    state[o] = play.row;
    state[o + 1] = play.frames;
    state[o + 2] = play.counts;
    state[o + 3] = play.phase;
    state[o + 4] = play.rate;
    state[o + 5] = play.once ? 1 : 0;
    state[o + 6] = play.propInBody ? 1 : 0;
    state[o + 7] = 0;
}

/** The head yaw's float in a slot's state. */
const HEAD_YAW = 7 * 4;

/**
 * Sets slot `slot`'s head yaw (radians); false when it already had that one, so
 * the caller needn't upload the state again.
 */
export function writeHeadYaw(
    state: Float32Array,
    slot: number,
    yaw: number,
): boolean {
    const o = stateOffset(slot) + HEAD_YAW;
    if (Math.abs(state[o] - yaw) < 1e-5) return false;
    state[o] = yaw;
    return true;
}

/** The upper shift's first float in a slot's state. */
const UPPER_SHIFT = 7 * 4 + 1;

/**
 * Sets slot `slot`'s upper shift (metres, x, y, z); false when it already had
 * that one, so the caller needn't upload the state again.
 */
export function writeUpperShift(
    state: Float32Array,
    slot: number,
    x: number,
    y: number,
    z: number,
): boolean {
    const o = stateOffset(slot) + UPPER_SHIFT;
    if (
        Math.abs(state[o] - x) < 1e-6 &&
        Math.abs(state[o + 1] - y) < 1e-6 &&
        Math.abs(state[o + 2] - z) < 1e-6
    )
        return false;
    state[o] = x;
    state[o + 1] = y;
    state[o + 2] = z;
    return true;
}

/** A fresh state array for `n` slots: every Body and Horn channel off. */
export function emptyState(n: number): Float32Array {
    const state = new Float32Array(stateFloats(n));
    for (let i = 0; i < n; i++) {
        writeChannelState(state, i, "body", null);
        writeChannelState(state, i, "horn", null);
    }
    return state;
}
