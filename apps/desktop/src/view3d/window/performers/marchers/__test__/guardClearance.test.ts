/**
 * How near the flag's pole comes to the performer's head and neck on its
 * way out of the overhead flat and into it: the pole's line against the
 * skin of the real body, its head posed as the hold has it. `checkMove`
 * only keeps the pole out of a ball and a box.
 *
 * Measured 2026-12-15, in inches from the skin. The overhead flat itself
 * is 6.5 off the forehead. Straight ways passed the pole in front of the
 * face and neck, never through them, at 4.8 to 5.1; carried round the
 * front of the head they never come under 6.1. A cue too short for a way,
 * a plain change of position and a toss's prep still go straight: 4.5 at
 * worst, the change to carry.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { GUARD_FAMILIES, holdOf, type HoldRef } from "@/view3d/core/guard";
import { shortPreps } from "@/view3d/core/guard/__test__/checkMove";
import type { GuardMove } from "@/view3d/core/guard/move";
import {
    sampleChange,
    sampleMove,
    wholeLoopCounts,
    type MoveContext,
} from "@/view3d/core/guard/sample";
import type { Hold } from "@/view3d/core/instruments/holds";
import { poseArms } from "../armPose";

const BODY = path.resolve(
    __dirname,
    "../../../../assets/om-pose/bodies/neutral-average.glb",
);
/** The pole's two ends, meters up it from its origin. */
const [CAP, TIP] = [-0.6, 1.23];
const OVERHEAD: HoldRef = "flag.overheadFlat";
const { positions, moves } = GUARD_FAMILIES.flag;
const REFS: HoldRef[] = ["up", ...(Object.keys(positions) as HoldRef[])];
/** The least a way may come, and the least anything else may, meters. */
const WAY_GAP = 0.15;
const ANY_GAP = 0.11;

let mesh: THREE.SkinnedMesh;
/** The head's and neck's points, by how the hold tips the head. */
const posed = new Map<string, THREE.Vector3[]>();

beforeAll(async () => {
    const b = fs.readFileSync(BODY);
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    const body = await new GLTFLoader().parseAsync(ab, "");
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
});

function headSkin(hold: Hold): THREE.Vector3[] {
    const key = JSON.stringify(hold.head ?? null);
    const known = posed.get(key);
    if (known) return known;
    const { skeleton, geometry } = mesh;
    const { local } = poseArms(skeleton, hold);
    const bind = skeleton.bones.map((bone) => bone.quaternion.clone());
    for (const bone of skeleton.bones) {
        const q = local.get(bone.name);
        if (q) bone.quaternion.copy(q);
    }
    let root: THREE.Object3D = mesh;
    while (root.parent) root = root.parent;
    root.updateMatrixWorld(true);
    skeleton.update();
    const { skinIndex, skinWeight, position, _part } = geometry.attributes;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
        // the parts from 7 up are hats, which a guard performer does not wear
        if (_part.getX(i) > 6) continue;
        let share = 0;
        for (let k = 0; k < 4; k++)
            if (
                /spine00[456]/.test(
                    skeleton.bones[skinIndex.getComponent(i, k)].name,
                )
            )
                share += skinWeight.getComponent(i, k);
        if (share <= 0.5) continue;
        const p = new THREE.Vector3().fromBufferAttribute(position, i);
        mesh.applyBoneTransform(i, p);
        points.push(p.applyMatrix4(mesh.matrixWorld));
    }
    skeleton.bones.forEach((bone, i) => bone.quaternion.copy(bind[i]));
    posed.set(key, points);
    return points;
}

/** How far the pole's line is from the nearest of the head's and neck's skin, meters. */
function gap(hold: Hold): number {
    const o = new THREE.Vector3(...hold.instrument.origin);
    const z = new THREE.Vector3(...hold.instrument.bellAxis).normalize();
    const d = new THREE.Vector3();
    let least = Infinity;
    for (const p of headSkin(hold)) {
        const on = Math.min(TIP, Math.max(CAP, d.copy(p).sub(o).dot(z)));
        least = Math.min(least, d.addScaledVector(z, -on).length());
    }
    return least;
}

/** The least gap of `move` played as `ctx` from count `from` to `to`, 60 samples a count. */
function leastGap(
    move: GuardMove,
    ctx: MoveContext,
    [from, to]: [number, number],
): number {
    let least = Infinity;
    for (let i = Math.round(from * 60); i <= Math.round(to * 60); i++)
        least = Math.min(least, gap(sampleMove(move, ctx, i / 60).hold));
    return least;
}

describe("the flag's pole past the head and neck, out of the overhead flat and into it", () => {
    it("measures the skin: the overhead flat is 6 to 7 in off the head, and a pole through the neck has no gap", () => {
        const over = holdOf("flag", OVERHEAD);
        expect(headSkin(over).length).toBeGreaterThan(300);
        expect(gap(over)).toBeGreaterThan(0.152);
        expect(gap(over)).toBeLessThan(0.178);
        expect(
            gap({
                ...over,
                instrument: { ...over.instrument, origin: [0, 1.56, 0.06] },
            }),
        ).toBeLessThan(0.03);
    });

    const spins = Object.values(moves).filter((m) => m.kind === "spin");
    const tosses = Object.values(moves).filter((m) => m.kind === "toss");

    it.each(spins.map((m) => [m.id, m] as const))(
        "%s goes round the front of the head, 6 in off it, at every whole length, in the count next to the overhead flat (half the cue in a one-count cue, whose other half is the other position)",
        (_, move) => {
            const over = holdOf("flag", OVERHEAD);
            for (const ref of REFS) {
                const other = holdOf("flag", ref);
                for (const more of [0, 1]) {
                    const whole = (from: Hold, to: Hold) =>
                        Math.ceil(wholeLoopCounts(move, { from, to })) + more;
                    const out = { length: 0, from: over, to: other };
                    out.length = whole(over, other);
                    const near = Math.min(1, out.length / 2);
                    expect(
                        leastGap(move, out, [0, near]),
                        `out into ${ref}, ${out.length} counts`,
                    ).toBeGreaterThan(WAY_GAP);
                    const into = { length: 0, from: other, to: over };
                    into.length = whole(other, over);
                    const last = Math.min(1, into.length / 2);
                    expect(
                        leastGap(move, into, [into.length - last, into.length]),
                        `out of ${ref}, ${into.length} counts`,
                    ).toBeGreaterThan(WAY_GAP);
                }
            }
        },
    );

    it("a spin too short for its way keeps 4 in off", () => {
        const over = holdOf("flag", OVERHEAD);
        for (const move of spins)
            for (const ref of REFS)
                for (const length of [0.5, 1]) {
                    const other = holdOf("flag", ref);
                    const half = length / 2;
                    expect(
                        leastGap(move, { length, from: over, to: other }, [
                            0,
                            half,
                        ]),
                        `${move.id} into ${ref}, ${length} counts`,
                    ).toBeGreaterThan(ANY_GAP);
                    expect(
                        leastGap(move, { length, from: other, to: over }, [
                            half,
                            length,
                        ]),
                        `${move.id} out of ${ref}, ${length} counts`,
                    ).toBeGreaterThan(ANY_GAP);
                }
    });

    it("every toss's prep out of it, and the parallel toss into it, keep 4 in off", () => {
        for (const move of tosses) {
            const into = move.ends as HoldRef;
            for (const ref of into === OVERHEAD ? REFS : [OVERHEAD])
                for (const prep of shortPreps(move)) {
                    const ctx: MoveContext = {
                        length: 1,
                        turns: 1,
                        from: holdOf("flag", ref),
                        to: holdOf("flag", into),
                    };
                    if (prep !== undefined) ctx.prep = prep;
                    expect(
                        leastGap(move, ctx, [
                            -(prep ?? move.lead),
                            into === OVERHEAD ? 1 : 0,
                        ]),
                        `${move.id} out of ${ref}, ${prep} counts of prep`,
                    ).toBeGreaterThan(ANY_GAP);
                }
        }
    });

    it("so does every change of position out of it and into it", () => {
        const over = holdOf("flag", OVERHEAD);
        for (const ref of REFS) {
            if (ref === OVERHEAD) continue;
            for (let i = 0; i <= 60; i++)
                for (const [a, b] of [
                    [over, holdOf("flag", ref)],
                    [holdOf("flag", ref), over],
                ])
                    expect(
                        gap(sampleChange(a, b, i / 60)),
                        `${a.state} to ${b.state}`,
                    ).toBeGreaterThan(ANY_GAP);
        }
    });
});
