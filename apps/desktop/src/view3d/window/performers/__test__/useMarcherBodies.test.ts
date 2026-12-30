import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, renderHook } from "@testing-library/react";
import type { AnimationClip, SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest } from "@/view3d/render/step-blend.js";
import {
    defaultPerformerBody,
    sectionUniform,
    type BodyType,
} from "@/view3d/core/marchers/looks";
import type { HoldState } from "@/view3d/core/instruments/holds";
import type { LoadedBody } from "../marchers/marcherAssets";
import {
    ClipSet,
    useMarcherBodies,
    type MarcherAssets,
    type WindowBakeOptions,
} from "../marchers/useMarcherBodies";
import { SILK_BONES } from "../marchers/silkNets";
import { BODY_WORK_CLIP, SWAY_CLIP } from "@/view3d/core/guard/bodyWork";
import { bakeJobData } from "../marchers/bakeClips";
import type { MarcherFlats } from "../marchers/useMarcherFlats";
import type { FlatsResources } from "../marchers/marcherBodies";
import * as flatsAtlas from "../marchers/flatsAtlas";
import type { BakeRequest } from "../marchers/motionProtocol";
import * as channelBake from "@/view3d/render/channelBake";
import type { BakedChannels } from "@/view3d/render/channelBake";
import { holdRowName } from "../marchers/hornRows";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";

const root = path.resolve(__dirname, "../../../assets/om-pose");

async function gltf(file: string) {
    const b = fs.readFileSync(path.join(root, file));
    // copy into this (jsdom) realm's ArrayBuffer: the loader rejects a Node one
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return new GLTFLoader().parseAsync(ab, "");
}

async function assets(): Promise<MarcherAssets> {
    const body = await gltf("bodies/neutral-average.glb");
    let mesh: SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
    });
    const clips = new Map<string, AnimationClip>();
    for (const c of restoreStillPose(
        (await gltf("clips/clips-h100.glb")).animations,
    ))
        clips.set(c.name, c);
    return {
        bodies: new Map([
            ["neutral-average", { scene: body.scene, mesh: mesh! }],
        ]) as Map<BodyType, LoadedBody>,
        manifest: JSON.parse(
            fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
        ) as Manifest,
        clips,
        classes: new Set([1 as const]),
        key: "1|",
    };
}

// the fixture loads one body, so pin the look to it
const looksIn = (hold: HoldState) => [
    {
        body: {
            ...defaultPerformerBody(1),
            bodyType: "neutral-average" as const,
        },
        uniform: sectionUniform("Trumpet", hold),
    },
];

describe("useMarcherBodies", () => {
    it("bakes again for new Horn rows and disposes the previous bake texture and bodies", async () => {
        const a = await assets();
        const { result, rerender } = renderHook(
            ({ hold }: { hold: HoldState }) =>
                useMarcherBodies(
                    a,
                    ["attention", "8to5"],
                    looksIn(hold),
                    "high",
                    "left",
                    undefined,
                    [holdRowName(`trumpet:${hold}`)],
                ),
            { initialProps: { hold: "up" } },
        );
        const first = result.current.bodies!;
        expect(Object.keys(first.bake.rows).sort()).toEqual([
            "8to5",
            "attention",
            "hold:trumpet:up",
        ]);
        const textureDispose = vi.spyOn(first.bake.texture, "dispose");
        const bodiesDispose = vi.spyOn(first, "dispose");

        rerender({ hold: "carry" });
        const second = result.current.bodies!;
        expect(second).not.toBe(first);
        expect(Object.keys(second.bake.rows).sort()).toEqual([
            "8to5",
            "attention",
            "hold:trumpet:carry",
        ]);
        expect(textureDispose).toHaveBeenCalledTimes(1);
        expect(bodiesDispose).toHaveBeenCalledTimes(1);
    });
});

describe("useMarcherBodies with a motion worker", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    interface Props {
        hold: HoldState;
        keep: string;
        art?: MarcherFlats;
    }

    /** The hook with a worker that answers when told to. */
    async function setup(
        initial: Partial<Props> = {},
        options?: WindowBakeOptions,
    ) {
        const a: MarcherAssets = {
            ...(await assets()),
            spec: {
                body: "neutral-average",
                classes: [1],
                crab: false,
                turns: false,
                full: true,
            },
        };
        const asked: {
            req: BakeRequest;
            resolve: (b: BakedChannels) => void;
            reject: (e: Error) => void;
            cancel: ReturnType<typeof vi.fn>;
        }[] = [];
        const motion = {
            bake: (req: BakeRequest) => {
                const cancel = vi.fn();
                const reply = new Promise<BakedChannels>((resolve, reject) =>
                    asked.push({ req, resolve, reject, cancel }),
                );
                return { reply, cancel };
            },
        };
        const hook = renderHook(
            ({ hold, keep, art }: Props) =>
                useMarcherBodies(
                    a,
                    ["attention", "8to5"],
                    looksIn(hold),
                    "high",
                    "left",
                    undefined,
                    [holdRowName(`trumpet:${hold}`)],
                    art,
                    undefined,
                    options,
                    { motion, keep },
                ),
            { initialProps: { hold: "up", keep: "one", ...initial } as Props },
        );
        const answer = (i: number) =>
            act(async () => asked[i].resolve(bakeJobData(a, asked[i].req.job)));
        return { ...hook, asked, answer };
    }

    it("makes the first bake here, at once", async () => {
        const { result, asked } = await setup();
        expect(asked).toHaveLength(0);
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:up",
        ]);
    });

    it("keeps the bodies as they are while the next bake is made, then changes them at once", async () => {
        const { result, rerender, asked, answer } = await setup();
        const first = result.current.bodies!;
        const dispose = vi.spyOn(first.bake.texture, "dispose");
        rerender({ hold: "carry", keep: "one" });
        expect(asked).toHaveLength(1);
        expect(result.current).toEqual({ bodies: first, waiting: true });
        expect(dispose).not.toHaveBeenCalled();
        await answer(0);
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:carry",
        ]);
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("keeps the silks' bones on the CPU from either thread", async () => {
        const { result, rerender, answer } = await setup(
            {},
            { cpuCopy: "excerpt", keep: SILK_BONES },
        );
        const keptBones = () => {
            const { cpu, boneNames } = result.current.bodies!.bake;
            if (!("slot" in cpu)) throw new Error("not an excerpt");
            return SILK_BONES.map(
                (name) => cpu.slot[boneNames.indexOf(name)] >= 0,
            );
        };
        expect(keptBones()).toEqual(SILK_BONES.map(() => true));
        rerender({ hold: "carry", keep: "one" });
        await answer(0);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:carry",
        ]);
        expect(keptBones()).toEqual(SILK_BONES.map(() => true));
    });

    it("lets a bake go that a newer one replaced", async () => {
        const { result, rerender, asked, answer } = await setup();
        const first = result.current.bodies;
        rerender({ hold: "carry", keep: "one" });
        rerender({ hold: "trail", keep: "one" });
        expect(asked[0].cancel).toHaveBeenCalled();
        await answer(0);
        expect(result.current).toEqual({ bodies: first, waiting: true });
        await answer(1);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:trail",
        ]);
    });

    /** Art under a name no look asks for: what matters here is which set is drawn. */
    const artOf = (name: string): FlatsResources =>
        new Map([[name, { atlas: { name } } as never]]);

    it("stays in the art it wears until the next bake and the next art are both in", async () => {
        const held = new Set<unknown>();
        vi.spyOn(flatsAtlas, "holdFlats").mockImplementation((atlas) => {
            held.add(atlas);
            return () => held.delete(atlas);
        });
        const worn = artOf("worn");
        const next = artOf("next");
        const none: FlatsResources = new Map();
        const { result, rerender, answer } = await setup({
            art: { flats: worn, composing: false },
        });
        const first = result.current.bodies;
        const atlasOf = (art: FlatsResources) => [...art.values()][0].atlas;

        // another quality: new motion, and new art that isn't composed yet
        rerender({
            hold: "carry",
            keep: "one",
            art: { flats: none, composing: true },
        });
        expect(result.current).toEqual({ bodies: first, waiting: true });
        // what it wears is kept, though `useMarcherFlats` lets go of it
        expect(held.has(atlasOf(worn))).toBe(true);
        await answer(0);
        // the motion is in; without its art these would be bare
        expect(result.current).toEqual({ bodies: first, waiting: true });
        rerender({
            hold: "carry",
            keep: "one",
            art: { flats: next, composing: false },
        });
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies).not.toBe(first);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:carry",
        ]);
        expect([...held]).toEqual([atlasOf(next)]);
    });

    it("stays in its art when the next art is in before the next bake", async () => {
        const worn = { flats: artOf("worn"), composing: false };
        const next = { flats: artOf("next"), composing: false };
        const { result, rerender, answer } = await setup({ art: worn });
        const first = result.current.bodies;
        rerender({ hold: "carry", keep: "one", art: next });
        expect(result.current).toEqual({ bodies: first, waiting: true });
        await answer(0);
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies).not.toBe(first);
    });

    it("doesn't wait for art that won't come, nor for a first one", async () => {
        const none: FlatsResources = new Map();
        const { result, rerender, answer } = await setup({
            art: { flats: none, composing: true },
        });
        // as it opens: the palette, until its art is composed
        expect(result.current.bodies).not.toBeNull();
        expect(result.current.waiting).toBe(false);
        rerender({
            hold: "up",
            keep: "one",
            art: { flats: artOf("worn"), composing: false },
        });
        rerender({
            hold: "carry",
            keep: "one",
            art: { flats: none, composing: true },
        });
        await answer(0);
        expect(result.current.waiting).toBe(true);
        // composing failed
        rerender({
            hold: "carry",
            keep: "one",
            art: { flats: none, composing: false },
        });
        expect(result.current.waiting).toBe(false);
    });

    /** The textures of every bake finished since, and how often each was let go of. */
    const watchTextures = () => {
        const made: { rows: string[]; disposed: () => number }[] = [];
        const finish = channelBake.finishBake;
        vi.spyOn(channelBake, "finishBake").mockImplementation((...args) => {
            const bake = finish(...args);
            const dispose = vi.spyOn(bake.texture, "dispose");
            made.push({
                rows: Object.keys(bake.rows),
                disposed: () => dispose.mock.calls.length,
            });
            return bake;
        });
        return made;
    };
    const none: FlatsResources = new Map();
    const composing = { flats: none, composing: true };

    it("lets go of a bake that waited for its art when a newer one replaces it", async () => {
        const made = watchTextures();
        const { result, rerender, answer, unmount } = await setup({
            art: { flats: artOf("worn"), composing: false },
        });
        rerender({ hold: "carry", keep: "one", art: composing });
        await answer(0);
        expect(made).toHaveLength(2);
        expect(made.map((m) => m.disposed())).toEqual([0, 0]);
        rerender({ hold: "trail", keep: "one", art: composing });
        // never drawn; the first still is
        expect(made.map((m) => m.disposed())).toEqual([0, 1]);
        await answer(1);
        rerender({
            hold: "trail",
            keep: "one",
            art: { flats: artOf("next"), composing: false },
        });
        expect(result.current.waiting).toBe(false);
        expect(made.map((m) => m.disposed())).toEqual([1, 1, 0]);
        unmount();
        expect(made.map((m) => m.disposed())).toEqual([1, 1, 1]);
    });

    it("lets go of it when the view closes first, and of one made here too", async () => {
        vi.spyOn(console, "warn").mockReturnValue();
        const made = watchTextures();
        const { rerender, answer, asked, unmount } = await setup({
            art: { flats: artOf("worn"), composing: false },
        });
        rerender({ hold: "carry", keep: "one", art: composing });
        await act(async () => asked[0].reject(new Error("crashed")));
        expect(made).toHaveLength(2);
        rerender({ hold: "trail", keep: "one", art: composing });
        expect(made.map((m) => m.disposed())).toEqual([0, 1]);
        await answer(1);
        unmount();
        expect(made.map((m) => m.disposed())).toEqual([1, 1, 1]);
    });

    it("bakes here when the worker can't", async () => {
        const warn = vi.spyOn(console, "warn").mockReturnValue();
        const { result, rerender, asked } = await setup();
        rerender({ hold: "carry", keep: "one" });
        await act(async () => asked[0].reject(new Error("crashed")));
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:carry",
        ]);
        expect(warn).toHaveBeenCalledTimes(1);
        rerender({ hold: "carry", keep: "two" });
        expect(asked).toHaveLength(1);
    });

    it("bakes here at once when the last bodies can't stand in", async () => {
        // other performers, or a WebGL context that came back blank
        const { result, rerender, asked } = await setup();
        rerender({ hold: "carry", keep: "two" });
        expect(result.current.waiting).toBe(false);
        expect(result.current.bodies!.bake.rows).toHaveProperty([
            "hold:trumpet:carry",
        ]);
        expect(asked).toHaveLength(0);
        // and those can stand in for the next
        const second = result.current.bodies;
        rerender({ hold: "up", keep: "two" });
        expect(result.current).toEqual({ bodies: second, waiting: true });
    });

    it("bakes here when they stop being able to while the worker is at it", async () => {
        const { result, rerender, answer } = await setup();
        rerender({ hold: "carry", keep: "one" });
        rerender({ hold: "carry", keep: "two" });
        expect(result.current.waiting).toBe(false);
        const made = result.current.bodies;
        await answer(0);
        expect(result.current.bodies).toBe(made);
    });
});

describe("ClipSet", () => {
    const crab = async () => {
        const manifest = JSON.parse(
            fs.readFileSync(path.join(root, "crab/manifest.json"), "utf8"),
        ) as Manifest;
        const clips = restoreStillPose(
            (await gltf("crab/clips-h100.glb")).animations,
        );
        return { set: new ClipSet(clips, manifest), clips };
    };
    const track = (clip: AnimationClip, name: string) =>
        clip.tracks.find((t) => t.name === name)!;

    it("makes crab right's loop from crab left's: mirrored, a count on", async () => {
        const { set, clips } = await crab();
        expect(clips.some((c) => c.name === "crabR090_8to5")).toBe(false);
        const right = set.get("crabR090_8to5")!;
        const left = set.get("crabL090_8to5")!;
        expect(right.duration).toBe(left.duration);
        // the right thigh at the start is the left thigh a count on, reflected
        const r = track(right, "DEF-thighR.quaternion").values;
        const l = track(left, "DEF-thighL.quaternion").values;
        const half = ((l.length / 4 - 1) / 2) * 4;
        expect(r[0]).toBeCloseTo(l[half], 6);
        expect(r[1]).toBeCloseTo(-l[half + 1], 6);
        expect(r[2]).toBeCloseTo(-l[half + 2], 6);
        expect(r[3]).toBeCloseTo(l[half + 3], 6);
    });

    it("makes crab right's halts from the other halt, in time", async () => {
        const { set } = await crab();
        const halt = set.get("halt_crabR090_8to5")!;
        const source = set.get("halt2_crabL090_8to5")!;
        const r = track(halt, "DEF-thighR.quaternion").values;
        const l = track(source, "DEF-thighL.quaternion").values;
        expect(r[0]).toBeCloseTo(l[0], 6);
        expect(r[1]).toBeCloseTo(-l[1], 6);
    });

    it("holds a stop's last pose for a stop-and-go's still count", async () => {
        const { set } = await crab();
        const stop = set.get("stop_crabL090_8to5")!;
        const hold = set.get("hold_crabL090_8to5")!;
        expect(hold.duration).toBe(stop.duration);
        const s = track(stop, "DEF-thighL.quaternion").values;
        const h = track(hold, "DEF-thighL.quaternion").values;
        expect(Array.from(h)).toEqual([
            ...Array.from(s.slice(-4)),
            ...Array.from(s.slice(-4)),
        ]);
    });

    it("makes the weight-on-the-right stop from the other side's, mirrored", async () => {
        const { set } = await crab();
        const stop2 = set.get("stop2_crabL090_8to5")!;
        const source = set.get("stop_crabR090_8to5")!;
        const r = track(stop2, "DEF-thighR.quaternion").values;
        const l = track(source, "DEF-thighL.quaternion").values;
        expect(r[0]).toBeCloseTo(l[0], 6);
        expect(r[1]).toBeCloseTo(-l[1], 6);
        // and its still count holds that
        expect(set.get("hold2_crabL090_8to5")).toBeDefined();
    });

    it("keeps what it made, serves stored clips as they are, and has nothing else", async () => {
        const { set, clips } = await crab();
        expect(set.get("crabR090_8to5")).toBe(set.get("crabR090_8to5"));
        const stored = clips.find((c) => c.name === "stepoff_crabR090_8to5")!;
        expect(set.get(stored.name)).toBe(stored);
        expect(set.get("crabR999_8to5")).toBeUndefined();
    });

    it("has every clip the crab manifest lists", async () => {
        const { set } = await crab();
        const manifest = JSON.parse(
            fs.readFileSync(path.join(root, "crab/manifest.json"), "utf8"),
        ) as { clips: { name: string; height: number }[] };
        const missing = manifest.clips
            .filter((c) => c.height === 1)
            .filter((c) => !set.get(c.name));
        expect(missing).toEqual([]);
    });
});

it("bakes a guard's body work from the standing clip, bent", async () => {
    const a = await assets();
    const names = ["attention", BODY_WORK_CLIP, SWAY_CLIP];
    const { layout } = bakeJobData(a, {
        foot: "left",
        namesKey: names.join(","),
        hornKey: "",
        rowsKey: null,
        options: {},
    });
    // each its own row, through all it does and not one still pose
    const at = names.map((n) => layout.rows[n]);
    expect(new Set(at.map((r) => r.row)).size).toBe(3);
    for (const r of at.slice(1)) expect(r.frames).toBeGreaterThan(8);
});
