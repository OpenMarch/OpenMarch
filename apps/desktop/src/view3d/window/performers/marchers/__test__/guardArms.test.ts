/**
 * What every guard move's and change of position's arms must pass, posed
 * on the real skeleton sample by sample as the bake poses them. A later
 * author who trips one of these: here is what they are.
 *
 * - No jump: no arm bone turns more than `MAX_TURN` (40 degrees) between
 *   two samples in a row. The worst honest case today is 34, a hand
 *   coming back to the flag's pole at the end of a drop spin; a rifle
 *   toss's prep is held under 32 (it is 30, the right hand going round the
 *   rifle up to the butt into the dip).
 * - Thickness: neither the forearm nor the hand is turned more than
 *   `MAX_TWIST` (100 degrees) about its length from the bone before it.
 *   The worst honest case today is 82.
 * - Thickness also forbids a turned upper arm, outright: its thumb side
 *   must lie on its bend plane's side at every sample. An arm rolls with
 *   its forearm and hand (`ArmTargets.handTurn`), never with `upperArm`,
 *   `halfTurn`, or a `palm` over a quarter turn from the bend plane, all
 *   of which turn the upper arm over.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    GUARD_FAMILIES,
    holdOf,
    type GuardFamily,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import type { GuardMove } from "@/view3d/core/guard/move";
import {
    moveSpan,
    playedLength,
    sampleChange,
    sampleMove,
    type MoveContext,
} from "@/view3d/core/guard/sample";
import type { Hold } from "@/view3d/core/instruments/holds";
import { SAMPLES_PER_COUNT } from "@/view3d/render/bakeLayout";
import { LEVEL } from "@/view3d/core/guard/__test__/fixtures";
import { shortPreps } from "@/view3d/core/guard/__test__/checkMove";
import { palmOf } from "@/view3d/core/guard/pose";
import { ARM_BONES, poseArms } from "../armPose";

const root = path.resolve(__dirname, "../../../../assets/om-pose");

async function skeletonOf(): Promise<THREE.Skeleton> {
    const b = fs.readFileSync(path.join(root, "bodies/neutral-average.glb"));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    const body = await new GLTFLoader().parseAsync(ab, "");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    return (mesh! as THREE.SkinnedMesh).skeleton;
}

const DEG = 180 / Math.PI;
/**
 * The most an arm bone may turn between two baked samples, degrees. The
 * fastest honest turn today is a hand coming back to the flag's pole at
 * the end of a drop spin, 34. A rifle toss's prep is under 32 by a test of
 * its own (30, the right hand going round the rifle up to the butt into the
 * dip). A bone whose roll jumps to the other way
 * round turns about 180, and the renderer, which blends neighboring
 * samples, draws the arm collapsed between them.
 */
const MAX_TURN = 40;
/**
 * The most a forearm may be turned about its length from its upper arm,
 * and a hand from its forearm, degrees. The skin between two bones wrings
 * thinner the further one is turned from the other and is flat at half a
 * turn. A hand turns at most half a turn from its bend plane and the
 * forearm takes half of it, a quarter turn at each joint; the rest is
 * the wrist's own bend, which this measure reads a little of as turn.
 */
const MAX_TWIST = 100;
/** The world rotation of each arm bone in `pose`: the pose applied to a copy of the rig. */
function posed(skeleton: THREE.Skeleton, pose: ReturnType<typeof poseArms>) {
    const bones = skeleton.bones.map((b) => b.clone(false));
    skeleton.bones.forEach((b, i) => {
        const p = b.parent
            ? skeleton.bones.indexOf(b.parent as THREE.Bone)
            : -1;
        if (p >= 0) bones[p].add(bones[i]);
    });
    for (const b of bones) {
        const q = pose.local.get(b.name);
        if (q) b.quaternion.copy(q);
    }
    bones.find((b) => !b.parent)!.updateMatrixWorld(true);
    return (name: string) => {
        const bone = bones.find((b) => b.name === name)!;
        return {
            q: bone.getWorldQuaternion(new THREE.Quaternion()),
            at: new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld),
        };
    };
}

/** Degrees `child` is turned about its own length (+Y) from `parent`. */
function twist(parent: THREE.Quaternion, child: THREE.Quaternion): number {
    const q = parent.clone().invert().multiply(child);
    return (Math.abs(2 * Math.atan2(q.y, q.w) * DEG + 540) % 360) - 180;
}

/** What is wrong with the arms of `hold`, or null: a wrung joint, an upper arm off its bend plane, a bone that isn't a rotation. */
function wrung(skeleton: THREE.Skeleton, hold: Hold): string | null {
    const pose = poseArms(skeleton, hold);
    const bone = posed(skeleton, pose);
    for (const side of ["L", "R"] as const) {
        const [upper, fore, hand] = ["upper_arm", "forearm", "hand"].map((n) =>
            bone(`DEF-${n}${side}`),
        );
        for (const { q } of [upper, fore, hand])
            if (!(Math.abs(q.length() - 1) < 1e-6))
                return `an arm bone's rotation isn't one (${side})`;
        // the upper arm's thumb side is on its bend plane's side, as in every guard hold
        // (an arm as good as straight, like the flag's left at present, has no bend plane to be off)
        const normal = fore.at
            .clone()
            .sub(upper.at)
            .cross(hand.at.clone().sub(fore.at));
        const thumbSide = new THREE.Vector3(0, 0, 1).applyQuaternion(upper.q);
        if (normal.length() > 1e-4 && thumbSide.dot(normal.normalize()) < 0.99)
            return `the ${side} upper arm is turned off its bend plane`;
        for (const [name, a, b] of [
            ["forearm", upper, fore],
            ["hand", fore, hand],
        ] as const) {
            const turn = Math.abs(twist(a.q, b.q));
            if (turn > MAX_TWIST)
                return `the ${side} ${name} is turned ${turn.toFixed(0)} degrees about its length`;
        }
    }
    return null;
}

/** The first of `holds` whose arms are wrung, and what is wrong with it. */
function firstWrung(skeleton: THREE.Skeleton, holds: Hold[]) {
    for (let i = 0; i < holds.length; i++) {
        const wrong = wrung(skeleton, holds[i]);
        if (wrong) return `${wrong} at sample ${i}`;
    }
    return null;
}

/** The largest turn of any arm bone between two samples of `holds` in a row, and where. */
function worstTurn(skeleton: THREE.Skeleton, holds: Hold[]) {
    let worst = { turn: 0, bone: "", sample: 0 };
    let before: Map<string, THREE.Quaternion> | null = null;
    holds.forEach((hold, i) => {
        const { local } = poseArms(skeleton, hold);
        if (before)
            for (const bone of ARM_BONES) {
                const turn = before.get(bone)!.angleTo(local.get(bone)!) * DEG;
                if (turn > worst.turn) worst = { turn, bone, sample: i };
            }
        before = local;
    });
    return worst;
}

/** `move` out of `ref` and into `into` as it bakes, and its name: at a length, and for a toss a number and a prep. */
function moveRow(
    family: GuardFamilyId,
    move: GuardMove,
    [ref, into]: [HoldRef, HoldRef],
    asked: number,
    turns?: number,
    prep?: number,
): { name: string; holds: Hold[] } {
    const length = playedLength(move, asked);
    const ctx: MoveContext = {
        length,
        from: holdOf(family, ref),
        to: holdOf(family, into),
    };
    if (turns !== undefined) ctx.turns = turns;
    if (prep !== undefined) ctx.prep = prep;
    const { lead, total } = moveSpan(move, length, prep);
    // whole samples, as the row bakes (`workRowSpec`): the last is at or past the move's end
    const frames = Math.ceil(total * SAMPLES_PER_COUNT - 1e-6);
    const holds: Hold[] = [];
    for (let i = 0; i <= frames; i++)
        holds.push(sampleMove(move, ctx, i / SAMPLES_PER_COUNT - lead).hold);
    const toss =
        (turns === undefined ? "" : `, a ${turns}`) +
        (prep === undefined ? "" : `, ${prep} counts of prep`);
    return {
        name: `${move.id} from ${ref} into ${into}, ${length} counts${toss} (sample 0 is count ${-lead})`,
        holds,
    };
}

/**
 * Every registered move and every change of position, sampled as they
 * bake. A move that ends in a position of its own (a toss, caught in it)
 * plays out of every position into that one: at three lengths, the
 * shortest included, for a 1 and a 6, and at one length with the shorter
 * preps a move right behind another has (two thirds, a third and a sixth
 * of its lead, and none; no shorter than its declared least,
 * `shortPreps`). A move without one plays over
 * every position at three lengths, and from every position into every
 * other (it settles into a position that arrives as it ends) at one.
 */
function* everyRow(): Generator<{ name: string; holds: Hold[] }> {
    for (const [family, { positions, moves }] of Object.entries(
        GUARD_FAMILIES,
    ) as [GuardFamilyId, GuardFamily][]) {
        const refs: HoldRef[] = [
            "up",
            ...(Object.keys(positions) as HoldRef[]),
        ];
        for (const move of Object.values(moves))
            for (const ref of refs) {
                if (move.ends !== undefined) {
                    const ends: [HoldRef, HoldRef] = [
                        ref,
                        move.ends as HoldRef,
                    ];
                    const numbers =
                        move.air?.turns === "setting" ? [1, 6] : [undefined];
                    for (const turns of numbers) {
                        for (const asked of [1, 2, 4])
                            yield moveRow(family, move, ends, asked, turns);
                        for (const prep of shortPreps(move))
                            if (prep !== undefined)
                                yield moveRow(
                                    family,
                                    move,
                                    ends,
                                    2,
                                    turns,
                                    prep,
                                );
                    }
                    continue;
                }
                for (const into of refs)
                    for (const asked of ref === into ? [2, 3, 4] : [2])
                        yield moveRow(family, move, [ref, into], asked);
            }
        for (const from of refs)
            for (const to of refs) {
                if (from === to) continue;
                const [a, b] = [holdOf(family, from), holdOf(family, to)];
                const holds: Hold[] = [];
                for (let i = 0; i <= SAMPLES_PER_COUNT; i++)
                    holds.push(sampleChange(a, b, i / SAMPLES_PER_COUNT));
                yield { name: `${family}: ${from} to ${to}`, holds };
            }
    }
}

describe("the arms through guard moves and changes of position", () => {
    it("never jump between baked samples", async () => {
        const skeleton = await skeletonOf();
        let runs = 0;
        for (const { name, holds } of everyRow()) {
            const worst = worstTurn(skeleton, holds);
            expect(
                worst.turn,
                `${name}: ${worst.bone} at sample ${worst.sample}`,
            ).toBeLessThan(MAX_TURN);
            runs++;
        }
        expect(runs).toBeGreaterThan(8);
    });

    it("leave real room under the limit through a rifle toss's prep: under 32 degrees a sample", async () => {
        // the dip and the hands going round the rifle are the arms' fastest work; a later
        // change to a key should not find them a degree from the limit
        const skeleton = await skeletonOf();
        const toss = GUARD_FAMILIES.rifle.moves["rifle.toss"];
        let rows = 0;
        for (const ref of [
            "up",
            "rifle.leftFlat",
            "rifle.vertical",
        ] as HoldRef[])
            for (const prep of [undefined, 1, 0.5, 0.25]) {
                const { name, holds } = moveRow(
                    "rifle",
                    toss,
                    [ref, "rifle.rightFlat"],
                    2,
                    1,
                    prep,
                );
                // the samples up to the release
                const counts = prep ?? toss.lead;
                const worst = worstTurn(
                    skeleton,
                    holds.slice(0, Math.round(counts * SAMPLES_PER_COUNT) + 1),
                );
                expect(
                    worst.turn,
                    `${name}: ${worst.bone} at sample ${worst.sample}`,
                ).toBeLessThan(32);
                rows++;
            }
        expect(rows).toBe(12);
    });

    it("keep their thickness: no joint wrung about its length at any sample", async () => {
        const skeleton = await skeletonOf();
        for (const { name, holds } of everyRow())
            expect(firstWrung(skeleton, holds), name).toBeNull();
    });

    it("tells a wrung arm from a sound one", async () => {
        const skeleton = await skeletonOf();
        const up = holdOf("rifle", "up");
        expect(wrung(skeleton, up)).toBeNull();
        // the way a palm used to turn the upper arm mid-toss: its thumb side off the bend plane's
        const { handTurn: _, ...left } = up.left;
        expect(
            wrung(skeleton, {
                ...up,
                left: { ...left, halfTurn: true },
            }),
        ).toMatch(/upper arm/);
    });

    /** `h` with each palm written out, turned `right` and `left` degrees from its bend plane, and no hand turn. */
    const palmWritten = (h: Hold, right: number, left: number): Hold => {
        const { handTurn: _r, ...r } = h.right;
        const { handTurn: _l, ...l } = h.left;
        return {
            ...h,
            right: { ...r, palm: palmOf("right", { ...r, handTurn: right }) },
            left: { ...l, palm: palmOf("left", { ...l, handTurn: left }) },
        };
    };

    it("a move over a palm-written position starts and ends without a jump", async () => {
        const skeleton = await skeletonOf();
        // a level rifle with its wrists on the line, as the rifle's up was before right flat: a
        // palm on a hand bent back at the wrist, as right flat's are, the arm reads another way
        const under = palmWritten(LEVEL, 40, -30);
        const move = GUARD_FAMILIES.rifle.moves["rifle.toss"];
        const ctx = { length: 2, from: under, to: under };
        const { lead, total } = moveSpan(move, 2);
        const holds: Hold[] = [];
        for (let i = 0; i <= Math.ceil(total * SAMPLES_PER_COUNT); i++)
            holds.push(
                sampleMove(move, ctx, i / SAMPLES_PER_COUNT - lead).hold,
            );
        // sample 0 is the position as written, with its palms
        expect(holds[0].right.palm).toBeDefined();
        expect(holds[1].right.palm).toBeUndefined();
        expect(firstWrung(skeleton, holds)).toBeNull();
        expect(worstTurn(skeleton, holds).turn).toBeLessThan(MAX_TURN);
        // the first step out of it is small, and so is the last into it: the catch, where
        // the arms have been on its grips for a quarter count
        const last = holds.length - 1;
        expect(worstTurn(skeleton, holds.slice(0, 2)).turn).toBeLessThan(10);
        expect(holds[last].right.palm).toBeDefined();
        expect(worstTurn(skeleton, holds.slice(last - 1)).turn).toBeLessThan(
            10,
        );
    });

    it("a change between two palm-written positions turns the hands steadily, not all at once halfway", async () => {
        const skeleton = await skeletonOf();
        const from = palmWritten(LEVEL, 40, -30);
        const to = palmWritten(holdOf("rifle", "rifle.vertical"), -50, 60);
        const holds: Hold[] = [];
        for (let i = 0; i <= SAMPLES_PER_COUNT; i++)
            holds.push(sampleChange(from, to, i / SAMPLES_PER_COUNT));
        expect(firstWrung(skeleton, holds)).toBeNull();
        expect(worstTurn(skeleton, holds).turn).toBeLessThan(MAX_TURN);
        // halfway the hands are halfway round
        const mid = holds[SAMPLES_PER_COUNT / 2];
        expect(mid.right.handTurn).toBeCloseTo(-5, 0);
        expect(mid.left.handTurn).toBeCloseTo(15, 0);
    });
});
