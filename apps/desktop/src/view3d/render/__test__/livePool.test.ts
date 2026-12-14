// @vitest-environment node
/**
 * The bake's pool of rows for built direction changes (fork #1682): how many
 * slots a bake gets, and a change written into a slot, which must be the
 * rows a full bake gives it, float for float, on the CPU's copy (all texels
 * or the excerpt) and in the one rectangle uploaded.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import type { BodyType } from "@/view3d/core/marchers/looks";
import type { LiveChangeRequest } from "@/view3d/core/marchers/planner";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";
import {
    LIVE_ROWS,
    LiveChanges,
    liveName,
} from "@/view3d/window/performers/marchers/liveChange";
import { ClipSet } from "@/view3d/window/performers/marchers/useMarcherBodies";
import type { LoadedBody } from "@/view3d/window/performers/marchers/marcherAssets";
import { bakeForBodies } from "@/view3d/window/performers/marchers/marcherBodies";
import { BakeRowWriter } from "../channelBake";
import {
    BASE_LIMITS,
    BONE_FLOATS,
    TEXEL_FLOATS,
    boneOffset,
    rowTexels,
    type BakeExcerpt,
    type BakeLimits,
} from "../bakeFormat";
import { LivePool, poolSlotCount, type PoolRect } from "../livePool";

const ASSETS = path.resolve(__dirname, "../../assets/om-pose");

const parse = (file: string) =>
    new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
            const b = fs.readFileSync(path.join(ASSETS, file));
            new GLTFLoader().parse(
                b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
                "",
                resolve as never,
                reject,
            );
        },
    );

const request = (b: string, yawA = 0): LiveChangeRequest => ({
    a: "8to5",
    a2: null,
    wa: 0,
    b,
    b2: null,
    wb: 0,
    yawA,
    yawB: 0,
    fromCount: 1,
    corner: false,
});

describe("how many slots a bake's pool gets", () => {
    const limits: BakeLimits = {
        rowsPerColumn: 2048,
        maxWidth: 4096,
        maxBytes: Infinity,
    };
    const slotBytes = LIVE_ROWS * rowTexels(25) * TEXEL_FLOATS * 4;
    const req = { slotRows: LIVE_ROWS, changes: 1000, need: 0, bytes: 0 };

    it("takes as many as its memory pays for, at most one per change", () => {
        expect(
            poolSlotCount({ ...req, bytes: slotBytes * 100 }, 25, 0, limits),
        ).toBe(100);
        expect(
            poolSlotCount(
                { ...req, changes: 40, bytes: slotBytes * 100 },
                25,
                0,
                limits,
            ),
        ).toBe(40);
    });

    it("holds at least what one export frame needs", () => {
        expect(
            poolSlotCount(
                { ...req, need: 300, bytes: slotBytes },
                25,
                0,
                limits,
            ),
        ).toBe(300);
    });

    it("fits whole slots under the memory budget, none across a column", () => {
        // two columns' worth of budget, the bake's rows filling most of the first
        const budget: BakeLimits = {
            ...limits,
            maxBytes: 2 * 2048 * rowTexels(25) * TEXEL_FLOATS * 4,
        };
        const n = poolSlotCount({ ...req, bytes: Infinity }, 25, 2000, budget);
        // 48 rows left in the first column: one slot; the second column: 66
        expect(n).toBe(1 + Math.floor(2048 / LIVE_ROWS));
        expect(
            poolSlotCount({ ...req, bytes: Infinity }, 25, 5000, budget),
        ).toBe(0);
        expect(poolSlotCount({ ...req, changes: 0 }, 25, 0, BASE_LIMITS)).toBe(
            0,
        );
    });

    it("still holds one export frame's changes when the show's rows fill the budget, if the texture is wide enough", () => {
        const budget: BakeLimits = {
            ...limits,
            maxBytes: 2 * 2048 * rowTexels(25) * TEXEL_FLOATS * 4,
        };
        // the rows alone are over the budget: the frame's 20 changes go past it
        expect(
            poolSlotCount(
                { ...req, need: 20, bytes: Infinity },
                25,
                5000,
                budget,
            ),
        ).toBe(20);
        // but never wider than the device allows
        const narrow: BakeLimits = {
            ...budget,
            maxWidth: 3 * rowTexels(25),
        };
        expect(
            poolSlotCount(
                { ...req, need: 20, bytes: Infinity },
                25,
                3 * 2048,
                narrow,
            ),
        ).toBe(0);
    });
});

async function setup() {
    const body = await parse("bodies/neutral-average.glb");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh)
            mesh = o as THREE.SkinnedMesh;
    });
    const all = [
        ...restoreStillPose((await parse("clips/clips-h100.glb")).animations),
        ...restoreStillPose((await parse("crab/clips-h100.glb")).animations),
    ];
    const read = (f: string) =>
        (
            JSON.parse(fs.readFileSync(path.join(ASSETS, f), "utf8")) as {
                clips: ManifestClip[];
            }
        ).clips;
    const manifest: Manifest = {
        clips: [...read("manifest.json"), ...read("crab/manifest.json")],
    };
    const set = new ClipSet(all, manifest);
    const live = new LiveChanges(body.scene, set, manifest);
    set.resolve = live.clipFor;
    const changes = [
        liveName(request("crabL090_8to5")),
        liveName(request("crabL045_8to5", 0.2)),
    ];
    const clips: Record<string, THREE.AnimationClip> = {
        attention: set.get("attention")!,
        "8to5": set.get("8to5")!,
        crabL090_8to5: set.get("crabL090_8to5")!,
    };
    for (const c of changes) clips[c] = set.get(c)!;
    const bodies = new Map([
        ["neutral-average", { scene: body.scene, mesh: mesh! }],
    ]) as Map<BodyType, LoadedBody>;
    const base = Object.fromEntries(
        Object.entries(clips).filter(([n]) => !changes.includes(n)),
    );
    const pool = {
        slotRows: LIVE_ROWS,
        changes: 2,
        need: 0,
        bytes: Infinity,
    };
    const limits = { ...BASE_LIMITS, rowsPerColumn: 200 };
    return {
        body,
        clips,
        changes,
        // every change baked with the show, as before the pool
        full: bakeForBodies(bodies, clips, "left", [], undefined, { limits }),
        // the show's rows and a pool, every texel kept / an excerpt kept
        pooled: bakeForBodies(bodies, base, "left", [], undefined, {
            limits,
            pool,
        }),
        excerpt: bakeForBodies(bodies, base, "left", [], undefined, {
            limits,
            cpuCopy: "excerpt",
            pool,
        }),
    };
}

describe("a change written into the pool", async () => {
    const { body, clips, changes, full, pooled, excerpt } = await setup();
    const bones = full.bones;
    const rowFloats = rowTexels(bones) * TEXEL_FLOATS;
    const rowOf = (img: { data: Float32Array }, at: number, b = full) =>
        Array.from(
            img.data.subarray(
                boneOffset(b.image!, bones, at, 0),
                boneOffset(b.image!, bones, at, 0) + rowFloats,
            ),
        );

    it("keeps slots after the bake's own rows, none across a column", () => {
        const pool = pooled.layout.pool!;
        expect(pool.starts.length).toBe(2);
        expect(pool.first).toBe(pooled.layout.baked);
        for (const s of pool.starts) {
            expect(s).toBeGreaterThanOrEqual(pool.first);
            expect(Math.floor(s / 200)).toBe(
                Math.floor((s + LIVE_ROWS - 1) / 200),
            );
        }
    });

    it("is the full bake's rows, float for float, uploaded as one rectangle", () => {
        const uploads: [THREE.Box2, THREE.Vector2][] = [];
        const pool = new LivePool(pooled, new BakeRowWriter(body.scene), {
            copyTextureToTexture: (_src, dst, region, at) => {
                expect(dst).toBe(pooled.texture);
                uploads.push([region!.clone(), at!.clone()]);
            },
        });
        expect(pool.put(changes[0], clips[changes[0]])).toBe(true);
        const r = pooled.rows[changes[0]];
        const f = full.rows[changes[0]];
        expect(r.frames).toBe(f.frames);
        for (let i = 0; i <= f.frames; i++)
            expect(rowOf(pooled.image!, r.row + i, pooled)).toEqual(
                rowOf(full.image!, f.row + i),
            );
        // the slot's rectangle alone: a row's texels wide, the change's rows tall
        const rect: PoolRect = pool.rectOf(0, f.frames + 1);
        expect(uploads).toHaveLength(1);
        expect(uploads[0][0].max.x - uploads[0][0].min.x).toBe(rect.width);
        expect(uploads[0][0].max.y - uploads[0][0].min.y).toBe(f.frames + 1);
        expect([uploads[0][1].x, uploads[0][1].y]).toEqual([rect.x, rect.y]);
        expect(rect.width).toBe(rowTexels(bones));
        expect(rect.y + rect.height).toBeLessThanOrEqual(200);
    });

    it("is the full bake's rows in the excerpt", () => {
        const pool = new LivePool(excerpt, new BakeRowWriter(body.scene), null);
        expect(pool.put(changes[1], clips[changes[1]])).toBe(true);
        const r = excerpt.rows[changes[1]];
        const f = full.rows[changes[1]];
        const cpu = excerpt.cpu as BakeExcerpt;
        for (let b = 0; b < bones; b++) {
            const s = cpu.slot[b];
            if (s < 0) continue;
            for (let i = 0; i <= f.frames; i++) {
                const o = ((r.row + i) * cpu.kept + s) * BONE_FLOATS;
                const fo = boneOffset(full.image!, bones, f.row + i, b);
                expect(
                    Array.from(cpu.data.subarray(o, o + BONE_FLOATS)),
                ).toEqual(
                    Array.from(full.image!.data.subarray(fo, fo + BONE_FLOATS)),
                );
            }
        }
    });

    it("frees a slot to reuse, and says no when full", () => {
        const pool = new LivePool(pooled, new BakeRowWriter(body.scene), null);
        expect(pool.put(changes[0], clips[changes[0]])).toBe(true);
        expect(pool.put(changes[1], clips[changes[1]])).toBe(true);
        expect(pool.full).toBe(true);
        expect(pool.put("another", clips[changes[0]])).toBe(false);
        const v = pool.version;
        const at = pooled.rows[changes[0]].row;
        expect(pool.drop(changes[0])).toBe(true);
        expect(pool.version).toBe(v + 1);
        expect(pooled.rows[changes[0]]).toBeUndefined();
        expect(pool.has(changes[0])).toBe(false);
        expect(pool.put("another", clips[changes[0]])).toBe(true);
        expect(pooled.rows.another.row).toBe(at);
        // a clip longer than a slot doesn't fit
        pool.drop("another");
        expect(pool.put("loop", clips["8to5"])).toBe(false);
    });

    it("gives the slot back and resets the writer when a write throws", () => {
        class FailingWriter extends BakeRowWriter {
            failNext = true;
            released = 0;
            override writeClip(
                ...args: Parameters<BakeRowWriter["writeClip"]>
            ) {
                if (this.failNext) {
                    this.failNext = false;
                    throw new Error("bad clip");
                }
                return super.writeClip(...args);
            }
            override release() {
                this.released++;
                return super.release();
            }
        }
        const writer = new FailingWriter(body.scene);
        const pool = new LivePool(pooled, writer, null);
        expect(() => pool.put(changes[0], clips[changes[0]])).toThrow(
            "bad clip",
        );
        expect(writer.released).toBe(1);
        expect(pool.has(changes[0])).toBe(false);
        expect(pooled.rows[changes[0]]).toBeUndefined();
        // both slots are still there
        expect(pool.put(changes[0], clips[changes[0]])).toBe(true);
        expect(pool.put(changes[1], clips[changes[1]])).toBe(true);
        expect(pool.full).toBe(true);
    });
});
