// @vitest-environment node
/**
 * What the motion worker sends is what the render thread makes: the bake's
 * texels, a built change's rows and its travel, float for float, from assets
 * each of them loaded on its own.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { AnimationClip } from "three";
import {
    BakeRowWriter,
    finishBake,
    type ChannelBake,
} from "@/view3d/render/channelBake";
import { bakeLimits } from "@/view3d/render/bakeFormat";
import { LivePool } from "@/view3d/render/livePool";
import {
    mirrorRow,
    plainRow,
    type LiveChangeRequest,
} from "@/view3d/core/marchers/planner";
import { classSuffix, type HeightClass } from "@/view3d/core/marchers/looks";
import {
    HOLD_STATES,
    holdId,
    PIT_PLAYING,
    type HoldFamily,
} from "@/view3d/core/instruments/holds";
import { PLAYING_CLIP, playingSource } from "@/view3d/core/pit/pitPlayers";
import { PODIUM_CLIP } from "@/view3d/core/props/platformLift";
import { holdClip, poseArms } from "../marchers/armPose";
import {
    bakeForBodies,
    clipsToLoad,
    liveRowClip,
    type BakeJob,
} from "../marchers/bakeClips";
import type { AssetSpec, MarcherAssets } from "../marchers/clipSet";
import {
    holdRowName,
    hornRowSpec,
    transitionRowName,
} from "../marchers/hornRows";
import { LIVE_ROWS, liveName } from "../marchers/liveChange";
import { MotionJobs } from "../marchers/motionJobs";
import { platformRig, prepBase } from "../marchers/platformClip";
import { shippedAssets } from "./shippedAssets";

const CLASSES: HeightClass[] = [0.95, 1, 1.1];
const SPEC: AssetSpec = {
    body: "neutral-average",
    classes: CLASSES,
    crab: true,
    turns: true,
    full: true,
};

/** Loops, holds, step sizes, step-offs, halts, backward (platform) and crab, in every class loaded. */
const FEET = CLASSES.flatMap((h) =>
    [
        "attention",
        PLAYING_CLIP,
        PODIUM_CLIP,
        "marktime",
        "8to5",
        "6to5",
        "stepoff_8to5",
        "back8to5",
        "crabL090_8to5",
        "crabR090_8to5",
        "halt_crabR090_8to5",
        "hold_crabL090_8to5",
    ].map((c) => `${c}${classSuffix(h)}`),
).concat(mirrorRow("8to5"), mirrorRow("crabR090_8to5"));
/** Every instrument and guard piece, in every hold, and the moves between two. */
const FAMILIES: HoldFamily[] = [
    ...(["trumpet", "mellophone", "baritone", "euphonium"] as const),
    ...(["trombone", "bassTrombone", "contra", "sousaphone"] as const),
    ...(["flute", "piccolo", "clarinet", "bassClarinet"] as const),
    ...(["sax", "bariSax", "snare", "tenors", "bass", "cymbals"] as const),
    ...(["flag", "swingFlag", "doubleSwingFlag", "rifle", "sabre"] as const),
];
const HORN = FAMILIES.flatMap((f) => [
    ...HOLD_STATES.map((s) => holdRowName(holdId(f, s))),
    transitionRowName(f, "carry", "up"),
    transitionRowName(f, "up", "trail"),
]);

const change = (
    a: string,
    b: string,
    more: Partial<LiveChangeRequest> = {},
): string =>
    liveName({
        a,
        a2: null,
        wa: 0,
        b,
        b2: null,
        wb: 0,
        yawA: 0,
        yawB: 0,
        fromCount: 1,
        corner: false,
        ...more,
    });
/** Blends, leg turns, corners, crabs, a right-foot row and one that can't be built. */
const ROWS = [
    change("8to5", "crabL090_8to5"),
    change("8to5", "back8to5", { fromCount: 2 }),
    change("8to5", "slideL8to5", { a2: "6to5", wa: 0.5, corner: true }),
    change("6to5-h110", "slideR8to5-h110", { yawA: 0.3, yawB: -0.4 }),
    mirrorRow(change("8to5", "slideL8to5", { yawB: 0.35 })),
    change("8to5", "no such loop"),
];

const job = (options: BakeJob["options"], foot: BakeJob["foot"]): BakeJob => {
    const names = clipsToLoad(FEET, foot);
    return {
        namesKey: names.sort().join(","),
        rowsKey: [...FEET].sort().join("|"),
        hornKey: [...HORN].sort().join("|"),
        foot,
        options,
    };
};

const same = (a: Float32Array, b: Float32Array) =>
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
        Buffer.from(b.buffer, b.byteOffset, b.byteLength),
    );

/** The bake as the window made it before there was a worker. */
function direct(assets: MarcherAssets, j: BakeJob): ChannelBake {
    const { skeleton } = assets.bodies.values().next().value!.mesh;
    const clips: Record<string, AnimationClip> = {};
    for (const n of j.namesKey.split(",")) {
        const legs = playingSource(n);
        clips[n] =
            legs !== null
                ? holdClip(
                      assets.clips.get(legs)!,
                      poseArms(skeleton, PIT_PLAYING),
                      n,
                  )
                : assets.clips.get(prepBase(plainRow(n).row))!;
    }
    return bakeForBodies(
        assets.bodies,
        clips,
        j.foot,
        j.hornKey
            .split("|")
            .map((n) => hornRowSpec(n, skeleton))
            .filter((r) => r !== null),
        new Set(j.rowsKey!.split("|")),
        j.options,
    );
}

const POOL = { slotRows: LIVE_ROWS, changes: 8, need: 8, bytes: 1e8 };

describe("the motion worker's bake", () => {
    let window: MarcherAssets;
    let jobs: MotionJobs;
    beforeAll(async () => {
        window = await shippedAssets(SPEC);
        jobs = new MotionJobs(shippedAssets);
    }, 60_000);

    it.each([
        ["excerpt", "left"],
        ["excerpt", "right"],
        ["full", "left"],
    ] as const)(
        "is the render thread's, float for float (%s copy, %s foot)",
        async (cpuCopy, foot) => {
            const j = job(
                { limits: bakeLimits(4096, "desktop"), cpuCopy, pool: POOL },
                foot,
            );
            const here = direct(window, j);
            const there = await jobs.bake({ spec: SPEC, job: j });
            expect(Object.keys(there.layout.rows).length).toBe(
                FEET.length + HORN.length,
            );
            expect(there.layout).toEqual(here.layout);
            expect(same(there.data, here.texture.image.data as never)).toBe(
                true,
            );
            const first = window.bodies.values().next().value!;
            const made = finishBake(there, new BakeRowWriter(first.scene));
            expect(same(made.cpu.data, here.cpu.data)).toBe(true);
            const plain = (b: ChannelBake) => ({
                ...b,
                texture: null,
                image: null,
                cpu: null,
            });
            expect(plain(made)).toEqual(plain(here));
        },
        60_000,
    );

    it("builds direction changes the render thread's way, travel included", async () => {
        const first = window.bodies.values().next().value!;
        const platform = platformRig(first.mesh.skeleton);
        const j = job({ cpuCopy: "full", pool: POOL }, "left");
        const pools = await Promise.all(
            [0, 1].map(async () => {
                const bake = finishBake(
                    await jobs.bake({ spec: SPEC, job: j }),
                    new BakeRowWriter(first.scene),
                );
                const writer = new BakeRowWriter(first.scene);
                return { bake, pool: new LivePool(bake, writer, null) };
            }),
        );
        const [here, there] = pools;
        const entriesOf = (a: MarcherAssets, name: string) =>
            a.live.entry(name);
        // what the window's plans read: only what came with the replies
        const planned = await shippedAssets(SPEC);
        for (const row of ROWS) {
            const clip = liveRowClip(window, row, { platform });
            const reply = await jobs.row({
                spec: SPEC,
                row,
                slotRows: LIVE_ROWS,
            });
            expect(reply.rows === null, row).toBe(clip === null);
            for (const e of reply.entries) planned.live.adopt(e);
            const name = plainRow(row).row;
            expect(entriesOf(planned, name)).toEqual(entriesOf(window, name));
            if (!clip || !reply.rows) continue;
            expect(here.pool.put(row, clip)).toBe(true);
            expect(
                there.pool.putRows(row, reply.rows.frames, reply.rows.rows),
            ).toBe(true);
            expect(there.bake.rows[row]).toEqual(here.bake.rows[row]);
        }
        expect(here.pool.size).toBe(ROWS.length - 1);
        expect(same(there.bake.image!.data, here.bake.image!.data)).toBe(true);
    }, 60_000);

    it("keeps two sets of assets, and loads one again after it failed", async () => {
        const load = vi.fn(shippedAssets);
        load.mockRejectedValueOnce(new Error("offline"));
        const some = new MotionJobs(load);
        const ask = (spec: AssetSpec) =>
            some.row({ spec, row: ROWS[5], slotRows: LIVE_ROWS });
        const small: AssetSpec = {
            ...SPEC,
            classes: [1],
            crab: false,
            turns: false,
        };
        await expect(ask(small)).rejects.toThrow("offline");
        await ask(small);
        await ask({ ...small, full: false });
        await ask(small);
        expect(load).toHaveBeenCalledTimes(3);
        await ask({ ...small, body: "feminine-slim" });
        await ask({ ...small, full: false });
        expect(load).toHaveBeenCalledTimes(5);
    }, 60_000);
});
