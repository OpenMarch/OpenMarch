/**
 * The bake's pool of rows for built direction changes (fork #1682): a fixed
 * number of slots at the end of the bake texture (`bakeLayout`'s `pool`),
 * each the rows of one change. Building a change writes its rows into a
 * free slot, on the CPU and then into the texture's slot alone (a partial
 * upload); dropping it frees the slot. The rest of the texture is never
 * uploaded again.
 *
 * A slot's rows are written by the same writer a full bake uses
 * (`BakeRowWriter`), so they are the full bake's, float for float. Where the
 * CPU keeps every texel (`cpuCopy: "full"`, the CPU compose fallback) the
 * rows go there too; otherwise into the bake's excerpt of the bones CPU
 * readers read (`bakeExcerpt`).
 */
import * as THREE from "three";
import {
    BONE_FLOATS,
    TEXEL_FLOATS,
    bakeCapacity,
    boneOffset,
    newBakeData,
    readBone,
    rowTexel,
    rowTexels,
    type BakeExcerpt,
    type BakeImage,
    type BakeLimits,
} from "./bakeFormat";
import { SAMPLES_PER_COUNT, poolSlots } from "./bakeLayout";
import type { BakeRowWriter, ChannelBake } from "./channelBake";

const MiB = 1024 * 1024;

/** A clip's samples in rows, as a bake takes them (`clipFrames`): clips keep a 120 bpm clock. */
const framesOf = (clip: THREE.AnimationClip) =>
    Math.round((clip.duration / 0.5) * SAMPLES_PER_COUNT);

/**
 * What the pool may take of the texture on each platform when a show has
 * more direction changes than that: enough for every change within half a
 * minute of busy drill on a 200-performer show. A single export frame's
 * changes always get room, past the memory budget if
 * need be, within the device's texture (`poolSlotCount`).
 */
export const POOL_BYTES = {
    desktop: 32 * MiB,
    web: 16 * MiB,
} as const;

/** What a pool may be, before the texture's limits: `ChannelBakeOptions.pool`. */
export interface PoolRequest {
    /** Rows a slot holds: one change's, its last sample included. */
    slotRows: number;
    /** Every change the plans name: more slots than these are never used. */
    changes: number;
    /** The most changes one export frame needs at once: the pool holds at least these. */
    need: number;
    /** The memory the pool may take ({@link POOL_BYTES}). */
    bytes: number;
}

/**
 * How many slots a bake with `bones` bones a row and `baked` rows of its
 * own gives its pool: as many as {@link PoolRequest.bytes} pays for, at
 * least {@link PoolRequest.need}, at most one per change, and no more than
 * the texture's room under the memory budget (`bakeCapacity`) leaves. When
 * the show's own rows leave the budget less than one export frame's
 * changes, the pool still gets those ({@link PoolRequest.need}) if the
 * texture is wide enough: going a little over the budget beats an export
 * whose performers snap.
 */
export function poolSlotCount(
    req: PoolRequest,
    bones: number,
    baked: number,
    limits: BakeLimits,
): number {
    if (req.changes <= 0 || req.slotRows <= 0) return 0;
    if (Math.floor(limits.rowsPerColumn / req.slotRows) <= 0) return 0;
    const slotBytes =
        req.slotRows *
        rowTexels(bones) *
        TEXEL_FLOATS *
        Float32Array.BYTES_PER_ELEMENT;
    const want = Math.min(
        req.changes,
        Math.max(req.need, Math.floor(req.bytes / slotBytes)),
    );
    const fit = slotsWithin(
        req,
        baked,
        want,
        bakeCapacity(bones, limits),
        limits,
    );
    const need = Math.min(req.changes, req.need);
    if (fit >= need) return fit;
    // the budget has too little left: one frame's changes, as the texture's width allows
    const wide = bakeCapacity(bones, { ...limits, maxBytes: Infinity });
    return Math.max(fit, slotsWithin(req, baked, need, wide, limits));
}

/** The most slots, up to `want`, whose rows end within `capacity` (whole slots, none crossing a column). */
function slotsWithin(
    req: PoolRequest,
    baked: number,
    want: number,
    capacity: number,
    limits: BakeLimits,
): number {
    if (capacity <= baked) return 0;
    let fit = 0;
    let lo = 0;
    let hi = want;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const { end } = poolSlots(
            baked,
            mid,
            req.slotRows,
            limits.rowsPerColumn,
        );
        if (end <= capacity) {
            fit = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return fit;
}

/** The texture's rectangle a slot's rows upload to. */
export interface PoolRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** What uploads into the texture: the renderer (`WebGLRenderer.copyTextureToTexture`). */
export interface PoolUploader {
    copyTextureToTexture(
        src: THREE.Texture,
        dst: THREE.Texture,
        srcRegion?: THREE.Box2 | null,
        dstPosition?: THREE.Vector2 | null,
    ): void;
}

/** A bake's pool: which change is in which slot, and the writes into them. */
export class LivePool {
    readonly slots: number;
    readonly slotRows: number;
    private readonly starts: Int32Array;
    private readonly names: (string | null)[];
    private readonly slotOf = new Map<string, number>();
    private readonly free: number[];
    /** One slot's rows, written here first. */
    private readonly staging: BakeImage;
    private readonly stagingTexture: THREE.DataTexture;
    private readonly region = new THREE.Box2();
    private readonly at = new THREE.Vector2();
    /** Bumped on every put and drop: what a frame drew from may have moved. */
    version = 0;
    /** Rects uploaded so far, newest last, for tests and measures. */
    readonly uploads: PoolRect[] = [];
    /** Keep the last this many rects in {@link uploads}. */
    private static readonly KEEP_UPLOADS = 64;

    constructor(
        private readonly bake: ChannelBake,
        private readonly writer: BakeRowWriter,
        private readonly uploader: PoolUploader | null,
    ) {
        const pool = bake.layout.pool;
        this.slots = pool?.starts.length ?? 0;
        this.slotRows = pool?.slotRows ?? 0;
        this.starts = pool?.starts ?? new Int32Array(0);
        this.names = new Array<string | null>(this.slots).fill(null);
        // the lowest slot first
        this.free = Array.from({ length: this.slots }, (_, i) => i).reverse();
        const width = rowTexels(bake.bones);
        const height = Math.max(this.slotRows, 1);
        this.staging = {
            data: newBakeData(width, height),
            width,
            rowsPerColumn: height,
        };
        // never drawn with, so the renderer uploads from its texels
        this.stagingTexture = new THREE.DataTexture(
            this.staging.data,
            width,
            height,
            THREE.RGBAFormat,
            THREE.FloatType,
        );
    }

    /** Bytes of the bake's texture, the pool's included. */
    get bakeBytes(): number {
        return this.bake.bytes;
    }

    /** Bytes the CPU keeps of the bake. */
    get cpuBytes(): number {
        return this.bake.cpuBytes;
    }

    get size(): number {
        return this.slotOf.size;
    }

    get full(): boolean {
        return this.free.length === 0;
    }

    has(name: string): boolean {
        return this.slotOf.has(name);
    }

    /** The changes in the pool. */
    resident(): IterableIterator<string> {
        return this.slotOf.keys();
    }

    /** Where slot `slot`'s first `rows` rows go in the texture. */
    rectOf(slot: number, rows = this.slotRows): PoolRect {
        const [x, y] = rowTexel(this.bake, this.starts[slot], 0);
        return { x, y, width: rowTexels(this.bake.bones), height: rows };
    }

    /**
     * Writes `clip`'s rows into a free slot as row `name` (`bake.rows`):
     * false when the pool is full or the clip is longer than a slot.
     */
    put(name: string, clip: THREE.AnimationClip): boolean {
        const frames = framesOf(clip);
        return this.commit(name, frames, () => {
            const { writer, staging } = this;
            try {
                writer.writeClip(staging, 0, frames, clip);
            } finally {
                // a throw mid-write mustn't leave its action blending into the next change
                writer.release();
            }
            writer.writeTurns(staging, 0, frames + 1);
        });
    }

    /**
     * As `put`, with the rows already sampled elsewhere (the motion worker,
     * `stageClipRows`): `rows` is a slot's staging image, `frames + 1` rows of
     * it filled, leg-turn data included.
     */
    putRows(name: string, frames: number, rows: Float32Array): boolean {
        // sampled for another bake's slots
        if (rows.length !== this.staging.data.length) return false;
        return this.commit(name, frames, () => this.staging.data.set(rows));
    }

    /** Takes a free slot for `name`, fills the staging rows with `fill`, and copies them in. */
    private commit(name: string, frames: number, fill: () => void): boolean {
        if (this.slotOf.has(name)) return true;
        if (frames + 1 > this.slotRows || this.free.length === 0) return false;
        const slot = this.free.pop()!;
        const { bake } = this;
        const start = this.starts[slot];
        try {
            fill();
            this.copyToCpu(start, frames + 1);
            this.upload(slot, frames + 1);
        } catch (error) {
            // nothing plays the slot yet: give it back, or the pool shrinks for good
            this.free.push(slot);
            throw error;
        }
        this.names[slot] = name;
        this.slotOf.set(name, slot);
        bake.rows[name] = {
            row: start,
            frames,
            counts: Math.max(1, Math.round(frames / SAMPLES_PER_COUNT)),
            channel: "feet",
        };
        this.version++;
        return true;
    }

    /** Frees `name`'s slot: nothing may play its rows any more. */
    drop(name: string): boolean {
        const slot = this.slotOf.get(name);
        if (slot === undefined) return false;
        this.slotOf.delete(name);
        this.names[slot] = null;
        this.free.push(slot);
        delete this.bake.rows[name];
        this.version++;
        return true;
    }

    /** The staged rows into the CPU's copy: every texel, or the excerpt's bones. */
    private copyToCpu(start: number, rows: number): void {
        const { bake, staging } = this;
        const bones = bake.bones;
        const rowFloats = rowTexels(bones) * TEXEL_FLOATS;
        if (bake.image) {
            for (let r = 0; r < rows; r++) {
                const from = boneOffset(staging, bones, r, 0);
                bake.image.data.set(
                    staging.data.subarray(from, from + rowFloats),
                    boneOffset(bake.image, bones, start + r, 0),
                );
            }
            return;
        }
        const excerpt = bake.cpu as BakeExcerpt;
        if (!excerpt.slot) return;
        for (let b = 0; b < bones; b++) {
            const s = excerpt.slot[b];
            if (s < 0) continue;
            for (let r = 0; r < rows; r++)
                excerpt.data.set(
                    readBone(staging, bones, r, b),
                    ((start + r) * excerpt.kept + s) * BONE_FLOATS,
                );
        }
    }

    /** The staged rows into the texture's slot alone. */
    private upload(slot: number, rows: number): void {
        const rect = this.rectOf(slot, rows);
        this.uploads.push(rect);
        if (this.uploads.length > LivePool.KEEP_UPLOADS)
            this.uploads.splice(0, this.uploads.length - LivePool.KEEP_UPLOADS);
        if (!this.uploader) return;
        this.region.min.set(0, 0);
        this.region.max.set(rect.width, rect.height);
        this.at.set(rect.x, rect.y);
        this.uploader.copyTextureToTexture(
            this.stagingTexture,
            this.bake.texture,
            this.region,
            this.at,
        );
    }

    dispose(): void {
        this.writer.release();
        this.stagingTexture.dispose();
    }
}

/**
 * `clip`'s rows as a pool slot's staging image (`LivePool.putRows`), sampled
 * on `writer`: `slotRows` rows of it, the first `frames + 1` filled. What the
 * motion worker sends back for a built change, float for float what `put`
 * writes.
 */
export function stageClipRows(
    writer: BakeRowWriter,
    clip: THREE.AnimationClip,
    slotRows: number,
): { frames: number; rows: Float32Array } | null {
    const frames = framesOf(clip);
    if (frames + 1 > slotRows) return null;
    const width = rowTexels(writer.stride);
    const height = Math.max(slotRows, 1);
    const staging: BakeImage = {
        data: newBakeData(width, height),
        width,
        rowsPerColumn: height,
    };
    try {
        writer.writeClip(staging, 0, frames, clip);
    } finally {
        writer.release();
    }
    writer.writeTurns(staging, 0, frames + 1);
    return { frames, rows: staging.data };
}
