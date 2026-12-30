// @vitest-environment node
/**
 * The bake's bytes and what the compose step makes of them, pinned: real
 * shipped clips baked as the window bakes them (`bakeForBodies`), composed
 * on the CPU (`composeMath.ts` through `Composer`), each hashed against the
 * snapshot. Written before the row format moved into `bakeFormat.ts`, so a
 * refactor of where the format lives must leave every hash alone.
 *
 * Covered: loops, a step-size blend, a crab, a backward march (platform),
 * a right-foot mirrored row, a live direction change, Horn/Equipment holds
 * and a transition, a prop toss, a Body row, the leg turn (held and eased),
 * the head turn and the upper shift, rows wrapping into several columns,
 * and the GPU compose pass's shader text.
 *
 * A change to the format itself (a new layout, half floats) changes these
 * hashes on purpose: update the snapshot in that change, and say so.
 *
 * Columns as tall as the device allows (`bakeLimits`) move rows to new
 * texels but compose the same bones; and a bake that keeps only an excerpt
 * on the CPU composes the neck and head, and samples the chest, float for
 * float as one that keeps every texel.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import type { BodyType } from "@/view3d/core/marchers/looks";
import type { LiveChangeRequest } from "@/view3d/core/marchers/planner";
import { mirrorRow } from "@/view3d/core/marchers/planner";
import { holdId } from "@/view3d/core/instruments/holds";
import { SILK_BONES } from "@/view3d/window/performers/marchers/silkNets";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";
import {
    LiveChanges,
    liveName,
} from "@/view3d/window/performers/marchers/liveChange";
import { ClipSet } from "@/view3d/window/performers/marchers/useMarcherBodies";
import type { LoadedBody } from "@/view3d/window/performers/marchers/marcherAssets";
import { bakeForBodies } from "@/view3d/window/performers/marchers/marcherBodies";
import {
    holdRowName,
    hornRowSpec,
    transitionRowName,
} from "@/view3d/window/performers/marchers/hornRows";
import { bakeChannels, type ChannelBake } from "../channelBake";
import { Composer, PASS_FRAG } from "../composer";
import { feetBoneOrigin } from "../composeMath";
import {
    bakeImage,
    bakeLimits,
    lerpBone,
    readBone,
    type BakeExcerpt,
} from "../bakeFormat";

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

const hash = (a: ArrayBufferView | string) =>
    createHash("sha256")
        .update(
            typeof a === "string"
                ? a
                : new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
        )
        .digest("hex");

const LIVE: LiveChangeRequest = {
    a: "8to5",
    a2: null,
    wa: 0,
    b: "crabL090_8to5",
    b2: null,
    wb: 0,
    yawA: 0,
    yawB: 0,
    fromCount: 1,
    corner: false,
};

// right-foot rows: a crab to the right, mirrored from the left one (no
// right crab loop ships), and a forward march on the other foot
const MIRRORED = mirrorRow("crabR090_8to5");
const MIRRORED_8TO5 = mirrorRow("8to5");
const FEET = [
    "attention",
    "marktime",
    "8to5",
    "6to5",
    "stepoff_8to5",
    "back8to5",
    "crabL090_8to5",
];
const HORN = [
    holdRowName(holdId("trumpet", "carry")),
    holdRowName(holdId("trumpet", "up")),
    transitionRowName("trumpet", "carry", "up"),
    holdRowName(holdId("baritone", "up")),
];

async function setup() {
    const body = await parse("bodies/neutral-average.glb");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh)
            mesh = o as THREE.SkinnedMesh;
    });
    const skinned = mesh! as THREE.SkinnedMesh;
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
    const byName = new Map(all.map((c) => [c.name, c]));
    const clips: Record<string, THREE.AnimationClip> = {};
    for (const n of FEET) clips[n] = byName.get(n)!;
    // a mirrored row bakes from its partner (`clipForBake`)
    clips[MIRRORED] = clips.crabL090_8to5;
    clips[MIRRORED_8TO5] = clips["8to5"];
    const liveRow = liveName(LIVE);
    const liveClip = live.clipFor(liveRow);
    if (!liveClip) throw new Error("the live change wasn't built");
    clips[liveRow] = liveClip;
    for (const n of Object.keys(clips))
        if (!clips[n]) throw new Error(`no clip ${n}`);

    const horn = HORN.map((n) => hornRowSpec(n, skinned.skeleton)!);
    // a toss: the prop leaves the hand along its own path in body space
    horn.push({
        name: "toss",
        from: horn[0].from,
        frames: 12,
        propPath: (u) =>
            new THREE.Matrix4()
                .makeRotationX(u * Math.PI * 2)
                .setPosition(0.2, 1.4 + 2 * u * (1 - u), 0.3),
    });
    const bodies = new Map([
        ["neutral-average", { scene: body.scene, mesh: skinned }],
    ]) as Map<BodyType, LoadedBody>;
    const bake = bakeForBodies(bodies, clips, "left", horn);
    // the same, as the 3D View bakes it on a 4096 GPU: taller columns, and
    // only an excerpt kept on the CPU
    const device = bakeForBodies(bodies, clips, "left", horn, undefined, {
        limits: bakeLimits(4096, "desktop"),
        cpuCopy: "excerpt",
    });

    // a second bake with a Body row, its rows wrapping into many columns
    const wrappedSpec = {
        feet: { "8to5": clips["8to5"], crabL090_8to5: clips.crabL090_8to5 },
        horn: [horn[0], horn[2]],
        body: { marktime: clips.marktime },
    };
    const wrapped = bakeChannels(body.scene, wrappedSpec, {
        limits: { rowsPerColumn: 37 },
    });
    // and in taller columns, keeping only an excerpt
    const tall = bakeChannels(body.scene, wrappedSpec, {
        limits: { rowsPerColumn: 90 },
        cpuCopy: "excerpt",
    });
    const tallFull = bakeChannels(body.scene, wrappedSpec, {
        limits: { rowsPerColumn: 90 },
    });
    return { bake, device, wrapped, tall, tallFull, liveRow };
}

const COUNTS = [0, 0.37, 1, 1.5, 2.25, 3.99, 7.125, 13.6];
const NECK_AT = [0, 1.46, 0.015] as const;

/**
 * Every slot of `composer` composed at each count, one after another; with
 * `only`, just those bones (the rest stay 0).
 */
function composeAll(composer: Composer, only?: readonly number[]) {
    const per = composer.setup.bones * 16;
    const out = new Float32Array(per * composer.n * COUNTS.length);
    COUNTS.forEach((count, c) => {
        const one = new Float32Array(per);
        for (let slot = 0; slot < composer.n; slot++) {
            composer.composeSlotCpu(slot, count, one, only);
            out.set(one, (c * composer.n + slot) * per);
        }
    });
    return out;
}

/** `all` with every bone but `bones` zeroed, as `composeAll(…, bones)` leaves it. */
function onlyBones(
    all: Float32Array,
    perSlot: number,
    bones: readonly number[],
) {
    const out = new Float32Array(all.length);
    for (let s = 0; s < all.length; s += perSlot)
        for (const b of bones)
            out.set(all.subarray(s + b * 16, s + b * 16 + 16), s + b * 16);
    return out;
}

function shape(bake: ChannelBake) {
    const img = bake.texture.image as { width: number; height: number };
    return {
        width: img.width,
        height: img.height,
        bones: bake.bones,
        rowsPerColumn: bake.rowsPerColumn,
        columns: bake.layout.columns,
        total: bake.layout.total,
        bytes: bake.bytes,
        rows: Object.fromEntries(
            Object.entries(bake.rows)
                .sort(([a], [b]) => (a < b ? -1 : 1))
                .map(([n, r]) => [n, [r.row, r.frames, r.channel]]),
        ),
    };
}

describe("the bake and its composition, bit for bit", async () => {
    const { bake, device, wrapped, tall, tallFull, liveRow } = await setup();
    const r = bake.rows;
    const play = (name: string) => ({
        row: r[name].row,
        frames: r[name].frames,
        counts: r[name].counts,
    });
    const horn = (name: string, once = false, propInBody = false) => ({
        row: r[name].row,
        frames: r[name].frames,
        counts: r[name].counts,
        phase: once ? -1 : 0,
        rate: once ? r[name].counts / 2 : 1,
        once,
        propInBody,
    });

    it("bakes the same texture", () => {
        expect(bake.turn).not.toBeNull();
        expect(shape(bake)).toMatchSnapshot();
        expect(hash(bake.texture.image.data as Float32Array)).toMatchSnapshot();
    });

    it("bakes the same wrapped texture with a Body row", () => {
        expect(wrapped.layout.columns).toBeGreaterThan(3);
        expect(shape(wrapped)).toMatchSnapshot();
        expect(
            hash(wrapped.texture.image.data as Float32Array),
        ).toMatchSnapshot();
    });

    /** The 12 slots the main bake's composition is pinned on. */
    const mainComposer = (b: ChannelBake) => {
        const composer = new Composer(b, 12, NECK_AT);
        // loops, a blend, a crab turned, a backward march, a mirrored row, a live change
        composer.writeFeet(0, { row: play("8to5") });
        composer.writeFeet(1, {
            row: play("8to5"),
            row2: play("6to5"),
            weight: 0.4,
            phase: 0.3,
            rate: 1.1,
        });
        composer.writeFeet(2, { row: play("crabL090_8to5"), legYaw: 0.35 });
        composer.writeFeet(3, {
            row: play("back8to5"),
            legYaw: [0, 1.2, 0.2, 0.8],
        });
        composer.writeFeet(4, { row: play(MIRRORED), phase: -0.5 });
        composer.writeFeet(5, { row: play(liveRow), legYaw: -0.6 });
        composer.writeFeet(6, {
            row: play("8to5"),
            row2: play(MIRRORED_8TO5),
            weight: 0.5,
            rate: 0.9,
        });
        // holds, a transition, a toss, the head turn and the upper shift
        composer.writeFeet(7, { row: play("8to5"), legYaw: 0.5 });
        composer.writeChannel(7, "horn", horn(HORN[0]));
        composer.writeHeadYaw(7, 0.4);
        composer.writeFeet(8, { row: play("marktime") });
        composer.writeChannel(8, "horn", horn(HORN[2], true));
        composer.writeUpperShift(8, 0.01, -0.02, 0.005);
        composer.writeFeet(9, { row: play("attention") });
        composer.writeChannel(9, "horn", horn("toss", true, true));
        composer.writeFeet(10, {
            row: play("crabL090_8to5"),
            row2: play("8to5"),
            weight: 1,
            legYaw: [0.2, -0.4, 0, 1],
        });
        composer.writeChannel(10, "horn", horn(HORN[3]));
        composer.writeHeadYaw(10, -0.7);
        composer.writeFeet(11, { row: play("stepoff_8to5"), phase: 1.25 });
        composer.writeChannel(11, "horn", horn(HORN[1]));
        composer.writeUpperShift(11, -0.03, 0, 0.02);
        return composer;
    };

    it("composes the same bones", () => {
        const composer = mainComposer(bake);
        expect(hash(composeAll(composer))).toMatchSnapshot();

        // the whole composed texture, laid out as the GPU pass writes it
        const all = new Float32Array(composer.width * composer.height * 4);
        composer.composeCpu(2.6, all);
        expect(hash(all)).toMatchSnapshot();
    });

    /** The 3 slots the wrapped bake's composition is pinned on. */
    const wrappedComposer = (b: ChannelBake) => {
        const w = b.rows;
        const composer = new Composer(b, 3, NECK_AT);
        const p = (n: string) => ({
            row: w[n].row,
            frames: w[n].frames,
            counts: w[n].counts,
        });
        const body = {
            ...p("marktime"),
            phase: 0.2,
            rate: 1,
            once: false,
        };
        composer.writeFeet(0, { row: p("8to5"), legYaw: 0.3 });
        composer.writeChannel(0, "body", body);
        composer.writeFeet(1, { row: p("crabL090_8to5") });
        composer.writeChannel(1, "body", body);
        composer.writeChannel(1, "horn", {
            ...p(HORN[0]),
            phase: 0,
            rate: 1,
            once: false,
        });
        composer.writeFeet(2, { row: p("8to5") });
        composer.writeChannel(2, "horn", {
            ...p(HORN[2]),
            phase: -0.5,
            rate: 0.5,
            once: true,
        });
        composer.writeHeadYaw(2, 0.25);
        return composer;
    };

    it("composes the same bones from a Body row on a wrapped bake", () => {
        const composer = wrappedComposer(wrapped);
        expect(hash(composeAll(composer))).toMatchSnapshot();
    });

    it("samples the same bone origins for the upper body's sway", () => {
        const composer = new Composer(bake, 1);
        const anim = composer.animSource();
        const out: [number, number, number] = [0, 0, 0];
        const got: number[] = [];
        const feet = [
            { ...play("8to5"), phase: 0, rate: 1, row2: null, weight: 0 },
            {
                ...play("8to5"),
                phase: 0.4,
                rate: 1,
                row2: r["6to5"].row,
                weight: 0.3,
            },
            {
                ...play("crabL090_8to5"),
                phase: 0,
                rate: 1.2,
                row2: null,
                weight: 0,
            },
        ];
        for (const f of feet)
            for (const count of COUNTS)
                for (const bone of [0, 3, 7, 20])
                    got.push(
                        ...feetBoneOrigin(
                            anim,
                            bake.bones,
                            f,
                            count,
                            bone,
                            out,
                        ),
                    );
        expect(hash(new Float64Array(got))).toMatchSnapshot();
    });

    it("composes the same bones from taller columns", () => {
        // the rows sit at new texels: the bytes differ, on purpose
        expect(tall.rowsPerColumn).toBe(90);
        expect(tall.layout.columns).toBeLessThan(wrapped.layout.columns);
        expect(tall.layout.total).toBe(wrapped.layout.total);
        expect(shape(tallFull)).toMatchSnapshot();
        expect(
            hash(tallFull.texture.image.data as Float32Array),
        ).toMatchSnapshot();
        // every row's bones, float for float, wherever they sit
        const per = wrapped.bones * 16;
        const short = wrappedComposer(wrapped).animSource();
        const taller = wrappedComposer(tallFull).animSource();
        const a = new Float32Array(16),
            b = new Float32Array(16);
        for (let row = 0; row < wrapped.layout.total - 1; row++)
            for (let bone = 0; bone < wrapped.bones; bone += 5) {
                lerpBone(short, wrapped.bones, row, row + 1, 0, bone, a);
                lerpBone(taller, wrapped.bones, row, row + 1, 0, bone, b);
                expect(b).toEqual(a);
            }
        const want = composeAll(wrappedComposer(wrapped));
        expect(composeAll(wrappedComposer(tallFull))).toEqual(want);
        // and the neck and head, from the taller bake's excerpt
        const fromExcerpt = wrappedComposer(tall);
        const heads = fromExcerpt.cpuBones!;
        expect(heads).toHaveLength(2);
        expect(composeAll(fromExcerpt, heads)).toEqual(
            onlyBones(want, per, heads),
        );
    });

    it("composes the neck and head, and samples the chest, from the excerpt", () => {
        expect(device.cpuCopy).toBe("excerpt");
        expect(device.limits.rowsPerColumn).toBe(4096);
        // the texture holds the same bytes until it's uploaded
        expect(hash(device.texture.image.data as Float32Array)).toBe(
            hash(bake.texture.image.data as Float32Array),
        );
        // what the CPU keeps: the neck, head, chest and turn data's bone
        expect(device.cpuBytes).toBeLessThan(device.bytes / 5);
        // and what it leaves out of them: a fourth row of 0, 0, 0, 1, but for
        // the turn data (and a hand's shape, which none of these bones has)
        const kept = device.cpu as BakeExcerpt;
        expect(kept.turnBone).toBe(device.turn!.root);
        const odd = new Set<string>();
        for (let row = 0; row < bake.layout.total; row++)
            kept.slot.forEach((s, bone) => {
                if (s < 0) return;
                const m = readBone(bake.image!, bake.bones, row, bone);
                const turn = bone === kept.turnBone;
                if (m[15] !== 1 || (!turn && (m[3] || m[7] || m[11])))
                    odd.add(`${bone} in row ${row}`);
            });
        expect([...odd]).toEqual([]);
        const full = mainComposer(bake);
        const ex = mainComposer(device);
        const heads = ex.cpuBones!;
        expect(heads.map((b) => device.boneNames[b])).toEqual([
            "DEF-spine004",
            "DEF-spine006",
        ]);
        expect(composeAll(ex, heads)).toEqual(
            onlyBones(composeAll(full), bake.bones * 16, heads),
        );
        // the bones the CPU didn't keep can't be read
        expect(() => composeAll(ex)).toThrow(/isn't kept/);
        // the chest, as the upper body's sway samples it
        const chest = full.setup.anchorHorn;
        const out: [number, number, number] = [0, 0, 0];
        const at = (anim: ReturnType<Composer["animSource"]>) => {
            const got: number[] = [];
            for (const name of ["8to5", "crabL090_8to5", liveRow])
                for (const count of COUNTS)
                    got.push(
                        ...feetBoneOrigin(
                            anim,
                            bake.bones,
                            {
                                ...play(name),
                                phase: 0.25,
                                rate: 1.1,
                                row2: r["6to5"].row,
                                weight: 0.4,
                            },
                            count,
                            chest,
                            out,
                        ),
                    );
            return got;
        };
        expect(at(ex.animSource())).toEqual(at(full.animSource()));
    });

    it("gives a silk plain matrices of the hands, from the excerpt as from every texel", async () => {
        const body = await parse("bodies/neutral-average.glb");
        let skeleton: THREE.Skeleton | null = null;
        body.scene.traverse((o) => {
            skeleton ??= (o as THREE.SkinnedMesh).skeleton ?? null;
        });
        const clips = restoreStillPose(
            (await parse("clips/clips-h100.glb")).animations,
        );
        const name = holdRowName(holdId("flag", "flag.flatRight"));
        const spec = {
            feet: { marktime: clips.find((c) => c.name === "marktime")! },
            horn: [hornRowSpec(name, skeleton!)!],
        };
        const full = bakeChannels(body.scene, spec);
        const kept = bakeChannels(body.scene, spec, {
            cpuCopy: "excerpt",
            keep: SILK_BONES,
        });
        const bones = SILK_BONES.map((n) =>
            n === "prop" ? full.propBone : full.boneNames.indexOf(n),
        );
        const hand = full.boneNames.indexOf("DEF-handR");
        const shaped = (m: Float32Array) => [m[3], m[7], m[11], m[15]];
        // (the texture has the hand's shape, in either bake)
        for (const b of [full, kept])
            expect(
                shaped(readBone(bakeImage(b), b.bones, b.rows[name].row, hand)),
            ).not.toEqual([0, 0, 0, 1]);
        const from = (b: ChannelBake) => {
            const composer = new Composer(b, 1, NECK_AT);
            const at = (n: string) => ({
                row: b.rows[n].row,
                frames: b.rows[n].frames,
                counts: b.rows[n].counts,
            });
            composer.writeFeet(0, { row: at("marktime") });
            composer.writeChannel(0, "horn", {
                ...at(name),
                phase: 0,
                rate: 1,
                once: false,
            });
            return COUNTS.map((count) => {
                const out = new Float32Array(bones.length * 16);
                composer.bonesInto(0, count, bones, out);
                return out;
            });
        };
        const got = from(kept);
        expect(got).toEqual(from(full));
        for (const out of got)
            for (let i = 0; i < bones.length; i++)
                expect(shaped(out.subarray(i * 16, i * 16 + 16))).toEqual([
                    0, 0, 0, 1,
                ]);
    });

    it("runs the same GPU compose pass", () => {
        expect(hash(PASS_FRAG)).toMatchSnapshot();
    });
});
