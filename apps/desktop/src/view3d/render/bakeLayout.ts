/**
 * Where each channel's rows go in the bake texture (performer-behavior.md
 * section 8.3, "Bake per channel"). Feet clips, Horn/Equipment rows (holds,
 * transitions, changes of guard position and guard moves) and Body rows
 * are laid out one channel after another, so rows add up across channels
 * instead of multiplying (clips × holds).
 *
 * A row is one sample of every bone's skinning matrix, stored as
 * `bakeFormat.ts` says. An entry of `frames` samples takes `frames + 1` rows:
 * the closing sample lets playback blend across a loop's seam. Rows wrap
 * into columns of `maxRows` (2048 to 4096, as tall as the device allows:
 * `bakeLimits`), each column a row of bones wide. Pure: no three.js.
 */
import { MAX_ROWS_PER_COLUMN, MAX_TEXTURE, rowTexels } from "./bakeFormat";

/** The channels that own bake rows. Facing has none: it turns the instance. */
export type BakeChannel = "feet" | "horn" | "body";

export const BAKE_CHANNELS: readonly BakeChannel[] = ["feet", "horn", "body"];

/** Samples per count, the clips' own rate. */
export const SAMPLES_PER_COUNT = 30;

export interface BakeEntry {
    name: string;
    channel: BakeChannel;
    /** Samples in the entry, not counting the closing one. */
    frames: number;
}

/** Where an entry's rows start, how many samples, and how many counts they span. */
export interface ChannelRow {
    row: number;
    frames: number;
    counts: number;
    channel: BakeChannel;
}

/**
 * Rows kept free at the end of a bake for built direction changes (fork
 * #1682, `livePool.ts`): `slots` of `slotRows` rows each, none crossing a
 * column, so each uploads as one rectangle.
 */
export interface PoolLayout {
    /** The first row after the channels' rows. */
    first: number;
    slotRows: number;
    /** Each slot's first row. */
    starts: Int32Array;
}

export interface BakeLayout {
    rows: Record<string, ChannelRow>;
    /** Rows in all, the pool's included. */
    total: number;
    /** The channels' rows: the pool starts here. */
    baked: number;
    /** The pool's slots, when asked for. */
    pool: PoolLayout | null;
    /** Each channel's first row and row count. */
    channels: Record<BakeChannel, { first: number; rows: number }>;
    bones: number;
    rowsPerColumn: number;
    columns: number;
    /** Texture width in texels: a row's texels (`rowTexels`) × columns. */
    width: number;
}

export interface BakeLayoutOptions {
    /** Bones per row (the skeleton's, plus any prop bones). */
    bones: number;
    samplesPerCount?: number;
    maxRows?: number;
    maxWidth?: number;
    /** Slots to keep free for built direction changes, after every channel. */
    pool?: { slots: number; slotRows: number };
}

/**
 * Where `slots` slots of `slotRows` rows go from row `first`, in columns of
 * `rowsPerColumn`: one after another, a slot that would cross into the next
 * column starting at its top instead. Returns each start and the rows used.
 */
export function poolSlots(
    first: number,
    slots: number,
    slotRows: number,
    rowsPerColumn: number,
): { starts: Int32Array; end: number } {
    const starts = new Int32Array(slots);
    let at = first;
    for (let i = 0; i < slots; i++) {
        const col = Math.floor(at / rowsPerColumn);
        if (Math.floor((at + slotRows - 1) / rowsPerColumn) !== col)
            at = (col + 1) * rowsPerColumn;
        starts[i] = at;
        at += slotRows;
    }
    return { starts, end: at };
}

export function bakeLayout(
    entries: readonly BakeEntry[],
    {
        bones,
        samplesPerCount = SAMPLES_PER_COUNT,
        maxRows = MAX_ROWS_PER_COLUMN,
        maxWidth = MAX_TEXTURE,
        pool,
    }: BakeLayoutOptions,
): BakeLayout {
    const rows: Record<string, ChannelRow> = {};
    const channels = {} as BakeLayout["channels"];
    let total = 0;
    for (const channel of BAKE_CHANNELS) {
        const first = total;
        for (const e of entries) {
            if (e.channel !== channel) continue;
            if (e.name in rows)
                throw new Error(`bakeLayout: row ${e.name} named twice`);
            rows[e.name] = {
                row: total,
                frames: e.frames,
                counts: e.frames / samplesPerCount,
                channel,
            };
            total += e.frames + 1;
        }
        channels[channel] = { first, rows: total - first };
    }
    const baked = total;
    let poolLayout: PoolLayout | null = null;
    if (pool && pool.slots > 0) {
        if (pool.slotRows > maxRows)
            throw new Error(
                `bakeLayout: a pool slot of ${pool.slotRows} rows is taller than a column`,
            );
        // one column when everything fits in one, else full columns
        const one = total + pool.slots * pool.slotRows;
        const column = one <= maxRows ? one : maxRows;
        const placed = poolSlots(total, pool.slots, pool.slotRows, column);
        poolLayout = {
            first: total,
            slotRows: pool.slotRows,
            starts: placed.starts,
        };
        total = placed.end;
    }
    const rowsPerColumn = Math.max(1, Math.min(total, maxRows));
    const columns = Math.max(1, Math.ceil(total / rowsPerColumn));
    const width = rowTexels(bones) * columns;
    if (width > maxWidth)
        throw new Error(
            `bakeLayout: ${total} rows need a texture ${width} texels wide, over ${maxWidth}`,
        );
    return {
        rows,
        total,
        baked,
        pool: poolLayout,
        channels,
        bones,
        rowsPerColumn,
        columns,
        width,
    };
}
