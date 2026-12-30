// @vitest-environment node
/**
 * The hands of the performers who handle guard equipment, on the shipped
 * body: closed while they have the piece and flat while they don't, round
 * the piece and not through it, and nobody else's changed.
 */
import { PLAYING_CLOSE } from "../handSet";
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import {
    GUARD_FAMILIES,
    guardMoveById,
    holdOf,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { poseOfHold } from "@/view3d/core/guard/pose";
import { moveSpan, sampleMove } from "@/view3d/core/guard/sample";
import { sectionOf } from "@/view3d/core/guard/section";
import {
    bendHand,
    handMesh,
    type HandShape,
} from "@/view3d/core/marchers/hand";
import {
    PART,
    defaultPerformerBody,
    sectionUniform,
    type UniformLook,
} from "@/view3d/core/marchers/looks";
import { bakeImage, readBone } from "@/view3d/render/bakeFormat";
import { SAMPLES_PER_COUNT } from "@/view3d/render/bakeLayout";
import { bakeChannels, type HornRowSpec } from "@/view3d/render/channelBake";
import { composeSetupOf, composeSlot } from "@/view3d/render/composeMath";
import {
    emptyState,
    writeChannelState,
    writeFeetState,
} from "@/view3d/render/channelState";
import { MarcherBodies, bakeForBodies, visibleIndex } from "../marcherBodies";
import type { MarcherAssets } from "../clipSet";
import { heldHands } from "../handGrip";
import { armHoldOf, hornRowSpec, workRowName } from "../hornRows";
import { poseArms } from "../armPose";
import { shippedAssets } from "../../__test__/shippedAssets";

const BODY = "neutral-average" as const;
const SIDES = ["right", "left"] as const;
let assets: MarcherAssets;
let skeleton: THREE.Skeleton;
beforeAll(async () => {
    assets = await shippedAssets({
        body: BODY,
        classes: [1],
        full: false,
        turns: false,
        crab: false,
    });
    skeleton = assets.bodies.get(BODY)!.mesh.skeleton;
}, 60000);

const closes = (spec: HornRowSpec, i: number) => {
    const { hands } = spec.at!(i / spec.frames!);
    return { right: hands!.right[0], left: hands!.left[0] };
};

describe("a hand closes with the piece and opens without it", () => {
    it.each([
        ["flag", "flag.toss", "flag.flatRight", 2, 1],
        ["rifle", "rifle.toss", "up", 2, 2],
        ["sabre", "sabre.toss", "up", 2, 2],
        ["flag", "flag.dropSpin", "up", 4, undefined],
        ["rifle", "rifle.dropSpin", "up", 4, undefined],
        ["sabre", "sabre.flourish", "up", 4, undefined],
    ] as [GuardFamilyId, string, HoldRef, number, number | undefined][])(
        "%s: %s",
        (family, id, to, length, turns) => {
            const move = guardMoveById(id)!;
            const row = hornRowSpec(
                workRowName(family, id, "up", to, length, 0, turns),
                skeleton,
            )!;
            const { lead } = moveSpan(move, length);
            const ctx = {
                length,
                nudge: 0,
                turns,
                from: holdOf(family, "up"),
                to: holdOf(family, to),
            };
            const on = Array.from(
                { length: row.frames! + 1 },
                (_, i) =>
                    sampleMove(move, ctx, i / SAMPLES_PER_COUNT - lead).on,
            );
            let [held, flat] = [0, 0];
            let last = closes(row, 0);
            on.forEach((now, i) => {
                const close = closes(row, i);
                for (const side of SIDES) {
                    const near = on.slice(Math.max(0, i - 5), i + 6);
                    if (now[side]) {
                        held++;
                        // loosest as the hand changes to the other way round
                        expect(close[side], `${side} ${i}`).toBeGreaterThan(
                            0.2,
                        );
                    } else if (near.every((s) => !s[side])) {
                        flat++;
                        expect(close[side], `${side} ${i}`).toBe(0);
                    }
                    // never snaps
                    expect(
                        Math.abs(close[side] - last[side]),
                        `${side} ${i}`,
                    ).toBeLessThan(0.36);
                }
                last = close;
            });
            expect(held).toBeGreaterThan(30);
            expect(flat).toBeGreaterThan(10);
        },
    );

    it("starts and ends each move as the positions there have the hands", () => {
        for (const family of Object.keys(GUARD_FAMILIES) as GuardFamilyId[])
            for (const [id, move] of Object.entries(
                GUARD_FAMILIES[family].moves,
            )) {
                const to = (move.ends ?? "up") as HoldRef;
                const turns = move.air?.turns === "setting" ? 2 : undefined;
                const row = hornRowSpec(
                    workRowName(family, id, "up", to, 4, 0, turns),
                    skeleton,
                );
                if (!row) continue;
                const want = [holdOf(family, "up"), holdOf(family, to)].map(
                    (h) => armHoldOf(skeleton, h).hands!,
                );
                [row.from.hands!, row.at!(1).hands!].forEach((got, k) => {
                    for (const side of SIDES)
                        got[side].forEach((v, j) =>
                            expect(v, `${id} ${side} ${j}`).toBeCloseTo(
                                want[k][side][j],
                                3,
                            ),
                        );
                });
            }
    });
});

describe("the grip is on the piece", () => {
    const mesh = handMesh();
    const vertices = Array.from(
        { length: mesh.positions.length / 3 },
        (_, i) => ({
            p: mesh.positions.slice(i * 3, i * 3 + 3),
            bend: mesh.bends.slice(i * 4, i * 4 + 4),
            hinge: mesh.hinges.slice(i * 4, i * 4 + 4),
        }),
    );
    type Args = Parameters<typeof bendHand>;
    const bent = (shape: HandShape, side: 1 | -1) =>
        vertices.map(
            ({ p, bend, hinge }) =>
                new THREE.Vector3(
                    ...bendHand(
                        p as Args[0],
                        bend as Args[1],
                        hinge as Args[2],
                        shape,
                        side,
                    ),
                ),
        );

    /**
     * How deep in the piece a hand's surface may be, meters, and how much of
     * the way round it may be open, degrees. A rifle's is a box here, which
     * its round edges lie inside, and its butt is too tall for a hand to
     * reach round.
     */
    const MOST: Record<GuardFamilyId, [number, number]> = {
        flag: [0.002, 70],
        sabre: [0.007, 125],
        swingFlag: [0.007, 40],
        doubleSwingFlag: [0.007, 40],
        rifle: [0.012, 215],
    };

    it("in every position, round it and not through it", () => {
        let grips = 0;
        for (const family of Object.keys(GUARD_FAMILIES) as GuardFamilyId[])
            for (const ref of [
                "up",
                ...Object.keys(GUARD_FAMILIES[family].positions),
            ] as HoldRef[]) {
                const hold = holdOf(family, ref);
                const pose = poseArms(skeleton, hold);
                const { on } = poseOfHold(hold);
                const hands = heldHands({ hold, on, pose });
                const { origin, bellAxis, capsAxis } = hold.instrument;
                const z = new THREE.Vector3(...bellAxis).normalize();
                const y = new THREE.Vector3(...capsAxis);
                y.addScaledVector(z, -y.dot(z)).normalize();
                const x = new THREE.Vector3().crossVectors(y, z);
                for (const side of SIDES) {
                    // a butt rests on a hand that is nearly flat; a pair's left hand has its own flag
                    if (!on[side] || hands[side][0] < 0.5) continue;
                    if (family === "doubleSwingFlag" && side === "left")
                        continue;
                    grips++;
                    const m = side === "right" ? pose.handR : pose.handL;
                    let deepest = 0;
                    const about: number[] = [];
                    for (const v of bent(
                        hands[side],
                        side === "right" ? 1 : -1,
                    )) {
                        const d = v
                            .applyMatrix4(m)
                            .sub(new THREE.Vector3(...origin));
                        const s = sectionOf(family)!(d.dot(z));
                        const [px, py] = [d.dot(x), d.dot(y)];
                        const deep =
                            family === "rifle"
                                ? Math.min(
                                      s.top - py,
                                      py - s.bottom,
                                      s.half - Math.abs(px),
                                  )
                                : s.half - Math.hypot(px, py);
                        deepest = Math.max(deepest, deep);
                        if (deep > -0.025)
                            about.push(
                                Math.atan2(py - (s.top + s.bottom) / 2, px),
                            );
                    }
                    about.sort((a, b) => a - b);
                    const gap = about.reduce(
                        (g, a, i) =>
                            Math.max(
                                g,
                                (about[i + 1] ?? about[0] + 2 * Math.PI) - a,
                            ),
                        0,
                    );
                    const what = `${ref} ${family} ${side}`;
                    const [depth, open] = MOST[family];
                    expect(deepest, what).toBeLessThan(depth);
                    expect((gap * 180) / Math.PI, what).toBeLessThan(open);
                }
            }
        expect(grips).toBeGreaterThan(20);
    });
});

describe("everyone else", () => {
    const FLAT = [0, 0, 0, 1];
    const lanes = (m: ArrayLike<number>, o = 0) =>
        [3, 7, 11, 15].map((k) => m[o + k]);

    it("bakes no hand shapes for a band family, and the guard's through the compose", () => {
        const spec = (name: string) => hornRowSpec(name, skeleton)!;
        expect(spec("hold:trumpet:up").from.hands).toBeUndefined();
        const bake = bakeChannels(assets.bodies.get(BODY)!.scene, {
            feet: { attention: assets.clips.get("attention")! },
            horn: [spec("hold:trumpet:up"), spec("hold:flag:up")],
        });
        const hand = bake.boneNames.indexOf("DEF-handR");
        const row = (name: string) =>
            lanes(
                readBone(
                    bakeImage(bake),
                    bake.bones,
                    bake.rows[name].row,
                    hand,
                ),
            );
        expect(row("hold:trumpet:up")).toEqual(FLAT);
        const [close, roll, tilt, lift] =
            spec("hold:flag:up").from.hands!.right;
        const shaped = [close, roll, tilt, 1 + lift];
        expect(close).toBe(1);
        row("hold:flag:up").forEach((v, k) =>
            expect(v).toBeCloseTo(shaped[k], 6),
        );
        // composed over the feet, the row is still there and the rest is a matrix without it
        const state = emptyState(1);
        writeFeetState(state, 0, { row: bake.rows.attention });
        const composed = (name: string) => {
            writeChannelState(state, 0, "horn", {
                ...bake.rows[name],
                phase: 0,
                rate: 0,
                once: false,
            });
            const out = new Float32Array(bake.bones * 16);
            composeSlot(
                {
                    data: bake.texture.image.data as Float32Array,
                    width: bake.layout.width,
                    rowsPerColumn: bake.rowsPerColumn,
                },
                composeSetupOf(bake.boneNames, bake.turn),
                state,
                0,
                0,
                out,
                0,
            );
            return lanes(out, hand * 16);
        };
        composed("hold:flag:up").forEach((v, k) =>
            expect(v).toBeCloseTo(shaped[k], 6),
        );
        expect(composed("hold:trumpet:up")).toEqual(FLAT);
    });

    it("keeps its body mesh: only a guard has a hands mesh, and only its body leaves the mitts out", () => {
        const build = (
            uniform: UniformLook,
            quality: "high" | "low" = "high",
        ) => {
            const family = uniform.options.carry!.family;
            const bake = bakeForBodies(
                assets.bodies,
                { attention: assets.clips.get("attention")! },
                "left",
                [hornRowSpec(`hold:${family}:up`, skeleton)!],
            );
            const body = { ...defaultPerformerBody(1), bodyType: BODY };
            const bodies = new MarcherBodies(
                assets.bodies,
                bake,
                [{ body, uniform }],
                quality,
            );
            const meshes = bodies.group.children as THREE.Mesh[];
            const drawn = meshes.find((m) =>
                m.name.startsWith("view3d-marchers-"),
            )!.geometry;
            const parts = new Set<number>();
            for (let i = 0; i < drawn.index!.count; i++)
                parts.add(drawn.attributes._part.getX(drawn.index!.getX(i)));
            const got = {
                hands: meshes.filter((m) => m.name === "view3d-hands").length,
                body: drawn.index!.count,
                gloves: parts.has(5),
            };
            bodies.dispose();
            return got;
        };
        const source = assets.bodies.get(BODY)!.mesh.geometry;
        const whole = (u: UniformLook) =>
            visibleIndex(source, u, [PART.plume])!.count;
        const [trumpet, flag] = [
            sectionUniform("Trumpet"),
            sectionUniform("Color Guard"),
        ];
        expect(flag.options.carry!.family).toBe("flag");
        expect(build(trumpet)).toEqual({
            hands: 0,
            body: whole(trumpet),
            gloves: true,
        });
        const guard = build(flag);
        expect(guard.hands).toBe(1);
        expect(guard.body).toBeLessThan(whole(flag));
        // what joins the hand to the sleeve is the sleeve's color, not points of skin up it
        expect(guard.gloves).toBe(false);
        // the block bodies keep their box hands
        expect(build(flag, "low").hands).toBe(0);
    });

    it("closes the fingers of a performer who swaps a horn for a flag only while they hold the horn", () => {
        const [trumpet, flag] = [
            sectionUniform("Trumpet"),
            sectionUniform("Color Guard"),
        ];
        const bake = bakeForBodies(
            assets.bodies,
            { attention: assets.clips.get("attention")! },
            "left",
            ["hold:trumpet:up", "hold:flag:up"].map(
                (n) => hornRowSpec(n, skeleton)!,
            ),
        );
        const body = { ...defaultPerformerBody(1), bodyType: BODY };
        const bodies = new MarcherBodies(
            assets.bodies,
            bake,
            [
                { body, uniform: flag },
                { body, uniform: trumpet, held: [trumpet, flag] },
            ],
            "high",
        );
        const hands = (bodies.group.children as THREE.InstancedMesh[]).find(
            (m) => m.name === "view3d-hands",
        )!;
        const closed = (held: number) => {
            bodies.setHeld(1, held);
            bodies.writeFrame(
                new Float32Array(4),
                new Float32Array(2),
                Uint8Array.from([1, 1]),
                0,
            );
            expect(hands.count).toBe(2);
            return [...hands.geometry.attributes.aClose.array];
        };
        expect(closed(0)).toEqual([0, PLAYING_CLOSE]);
        expect(closed(1)).toEqual([0, 0]);
        expect(closed(0)).toEqual([0, PLAYING_CLOSE]);
        bodies.dispose();
    });
});
