// cspell:words gpos
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { bakeChannels } from "@/view3d/render/channelBake";
import { SAMPLES_PER_COUNT } from "@/view3d/render/bakeLayout";
import { composeSetupOf, composeSlot } from "@/view3d/render/composeMath";
import {
    emptyState,
    writeChannelState,
    writeFeetState,
} from "@/view3d/render/channelState";
import {
    GUARD_FAMILIES,
    guardMoveById,
    holdOf,
    type GuardFamily,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { holdId } from "@/view3d/core/instruments/holds";
import { frameOf, toFrame } from "@/view3d/core/guard/frame";
import { PALM } from "@/view3d/core/guard/pose";
import {
    moveSpan,
    naturalCounts,
    playedLength,
    sampleMove,
} from "@/view3d/core/guard/sample";
import { loweredEvents } from "@/view3d/core/guard/lowered";
import { familyHornEvents } from "@/view3d/core/marchers/equipmentSpans";
import {
    planHornChannel,
    type HornEvent,
} from "@/view3d/core/marchers/hornChannel";
import {
    armHold,
    changeRowName,
    holdRowName,
    hornPlay,
    hornRowSpec,
    hornRowsOf,
    silkInPlaneAt,
    workRowName,
} from "../hornRows";
import { restoreStillPose } from "../stillPose";

const root = path.resolve(__dirname, "../../../../assets/om-pose");

async function gltf(file: string) {
    const b = fs.readFileSync(path.join(root, file));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return new GLTFLoader().parseAsync(ab, "");
}

async function fixture() {
    const body = await gltf("bodies/neutral-average.glb");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    const clips = new Map<string, THREE.AnimationClip>();
    for (const c of restoreStillPose(
        (await gltf("clips/clips-h100.glb")).animations,
    ))
        clips.set(c.name, c);
    return { scene: body.scene, mesh: mesh! as THREE.SkinnedMesh, clips };
}

const TOSS = "work:rifle:rifle.toss:rifle.vertical>rifle.rightFlat:L2:h0:n2";
/** The row of `toss()`: a 2 in the air 2 counts and 1 s, out of the rifle's "up" and caught in it. */
const TOSS_UP = "work:rifle:rifle.toss:up>up:L2:h0:n2";
const SPIN = "work:flag:flag.dropSpin:up>up:L4:h0";

/** A rifle 2 released on count 5 and caught on 7, out of the rifle's "up" and into it (right flat). */
const toss = (over: Partial<HornEvent> = {}): HornEvent => ({
    from: 3.5,
    to: 7,
    state: "up",
    fromState: "up",
    work: {
        move: "rifle.toss",
        release: 5,
        length: 2,
        nudge: 0,
        turns: 2,
    },
    ...over,
});

describe("row names", () => {
    it("names and parses work, gpos and position hold rows", async () => {
        const { skeleton } = (await fixture()).mesh;
        expect(
            workRowName(
                "rifle",
                "rifle.toss",
                "rifle.vertical",
                "rifle.rightFlat",
                2,
                0,
                2,
            ),
        ).toBe(TOSS);
        // the prep a move right behind another has time for is in the name; a spin has neither
        expect(workRowName("rifle", "rifle.toss", "up", "up", 4, 0, 6, 0)).toBe(
            "work:rifle:rifle.toss:up>up:L4:h0:n6:p0",
        );
        expect(
            workRowName("rifle", "rifle.toss", "up", "up", 1, 0, 1, 0.375),
        ).toBe("work:rifle:rifle.toss:up>up:L1:h0:n1:p0.375");
        expect(workRowName("flag", "flag.dropSpin", "up", "up", 4, 0)).toBe(
            SPIN,
        );
        expect(
            changeRowName("rifle", "rifle.rightFlat", "rifle.vertical"),
        ).toBe("gpos:rifle:rifle.rightFlat>rifle.vertical");
        const work = hornRowSpec(TOSS, skeleton);
        // from its prep to its catch: a count and a half and two counts
        const { total } = moveSpan(guardMoveById("rifle.toss")!, 2);
        expect(total).toBe(3.5);
        expect(work?.frames).toBe(Math.ceil(total * SAMPLES_PER_COUNT));
        expect(work?.at).toBeTypeOf("function");
        // with no prep the row is the air alone
        expect(
            hornRowSpec("work:rifle:rifle.toss:up>up:L2:h0:n2:p0", skeleton)
                ?.frames,
        ).toBe(2 * SAMPLES_PER_COUNT);
        expect(
            hornRowSpec("work:rifle:rifle.toss:up>up:L2:h0:n2:p0.5", skeleton)
                ?.frames,
        ).toBe(2.5 * SAMPLES_PER_COUNT);
        expect(hornRowSpec(SPIN, skeleton)?.frames).toBe(5 * SAMPLES_PER_COUNT);
        const change = hornRowSpec(
            "gpos:rifle:rifle.rightFlat>rifle.vertical",
            skeleton,
        );
        expect(change?.at).toBeTypeOf("function");
        expect(change?.frames).toBeUndefined();
        const position = hornRowSpec("hold:rifle:rifle.vertical", skeleton);
        expect(position).not.toBeNull();
        expect(position?.at).toBeUndefined();
        // a horn-state transition is still two holds slerped
        const trans = hornRowSpec("trans:rifle:up>carry", skeleton);
        expect(trans?.to).toBeDefined();
        expect(trans?.at).toBeUndefined();
        for (const bad of [
            "work:rifle:rifle.toss:up>up:L2", // no air time
            "work:rifle:rifle.toss:up>up:Lx:h0",
            "work:rifle:rifle.toss:up:L2:h0", // one position
            "work:rifle:rifle.nope:up>up:L2:h0", // no such move
            "work:flag:rifle.toss:up>up:L2:h0", // a rifle's move on a flag
            "work:swingFlag:flag.dropSpin:up>up:L4:h0",
            "work:rifle:rifle.toss:up>up:L0:h0",
            "work:rifle:rifle.toss:up>up:L2:h0:nx", // a number that isn't one
            "work:rifle:rifle.toss:up>up:L2:h0:n2.5",
            "work:rifle:rifle.toss:up>up:L2:h0:p0:n2", // the prep before the number
            "gpos:rifle:rifle.vertical",
            "gpos:rifle:>rifle.vertical",
            "nope:rifle:up",
        ])
            expect(hornRowSpec(bad, skeleton), bad).toBeNull();
    });

    it("has a bake row for every registered position and move", async () => {
        const { skeleton } = (await fixture()).mesh;
        let rows = 0;
        const baked = (name: string) => {
            rows++;
            expect(hornRowSpec(name, skeleton), name).not.toBeNull();
        };
        for (const [family, { positions, moves }] of Object.entries(
            GUARD_FAMILIES,
        ) as [GuardFamilyId, GuardFamily][]) {
            const refs: HoldRef[] = [
                "up",
                ...(Object.keys(positions) as HoldRef[]),
            ];
            for (const ref of refs) {
                baked(holdRowName(holdId(family, ref)));
                baked(changeRowName(family, "up", ref));
                baked(changeRowName(family, ref, "up"));
            }
            for (const [id, move] of Object.entries(moves)) {
                expect(move.id, id).toBe(id);
                const length = playedLength(move, 4);
                // a toss thrown by its number at several, and with the preps a move behind another has
                const numbered = move.air?.turns === "setting";
                const numbers = numbered ? [1, 4, 10] : [undefined];
                const preps =
                    move.lead > 0 ? [undefined, move.lead / 2, 0] : [undefined];
                for (const ref of refs)
                    for (const turns of numbers)
                        for (const prep of preps) {
                            const to = (move.ends ?? ref) as HoldRef;
                            const name = workRowName(
                                family,
                                id,
                                ref,
                                to,
                                length,
                                0,
                                turns,
                                prep,
                            );
                            baked(name);
                            // and it is the move's row, at the length, number and prep asked for
                            const spec = hornRowSpec(name, skeleton)!;
                            expect(spec.frames, name).toBe(
                                Math.ceil(
                                    moveSpan(move, length, prep).total *
                                        SAMPLES_PER_COUNT -
                                        1e-6,
                                ),
                            );
                            // the name round-trips: its first and last samples are the two positions
                            expect(spec.from.grip.elements, name).toEqual(
                                armHold(skeleton, family, ref).grip.elements,
                            );
                            const last = spec.at!(1).grip.elements;
                            armHold(skeleton, family, to).grip.elements.forEach(
                                (v, i) =>
                                    expect(last[i], name).toBeCloseTo(v, 6),
                            );
                        }
            }
        }
        expect(rows).toBeGreaterThan(10);
    });

    it("parses ids with more dots, hyphens and underscores", async () => {
        const { skeleton } = (await fixture()).mesh;
        // an unknown position poses as the family's "up", so a name that
        // parses gives a spec and one that doesn't gives null
        for (const ref of [
            "rifle.right.shoulder",
            "rifle.flat-left_2",
        ] as HoldRef[])
            for (const name of [
                holdRowName(holdId("rifle", ref)),
                changeRowName("rifle", "up", ref),
                workRowName("rifle", "rifle.toss", ref, "up", 2, 1),
                workRowName("rifle", "rifle.toss", ref, "up", 2, 1, 3, 0.25),
            ])
                expect(hornRowSpec(name, skeleton), name).not.toBeNull();
        // ":" and ">" split the names, so an id can't hold them
        expect(hornRowSpec("hold:rifle:rifle.pre:sent", skeleton)).toBeNull();
        expect(hornRowSpec("hold:rifle:rifle.pre>sent", skeleton)).toBeNull();
    });

    it("names a move's row and the hold under it, a gpos row for a change of position, a trans row between horn states", () => {
        expect(hornRowsOf([toss()], "rifle").sort()).toEqual([
            "hold:rifle:up",
            TOSS_UP,
        ]);
        // a toss out of another position than the one it is caught in: one row from the one to the other
        expect(
            hornRowsOf([toss({ fromState: "rifle.vertical" })], "rifle").sort(),
        ).toEqual([
            "hold:rifle:rifle.vertical",
            "hold:rifle:up",
            "work:rifle:rifle.toss:rifle.vertical>up:L2:h0:n2",
        ]);
        // two tosses of one length and another number, or another prep, are two rows
        const six = { ...toss().work!, turns: 6 };
        const behind = { ...toss().work!, prep: 0 };
        expect(
            hornRowsOf(
                [toss(), toss({ work: six }), toss({ from: 5, work: behind })],
                "rifle",
            ).sort(),
        ).toEqual([
            "hold:rifle:up",
            TOSS_UP,
            "work:rifle:rifle.toss:up>up:L2:h0:n2:p0",
            "work:rifle:rifle.toss:up>up:L2:h0:n6",
        ]);
        expect(
            hornRowsOf(
                [
                    {
                        from: 3,
                        to: 4,
                        state: "rifle.vertical",
                        fromState: "up",
                    },
                    {
                        from: 7,
                        to: 8,
                        state: "up",
                        fromState: "rifle.vertical",
                    },
                    { from: 9, to: 10, state: "carry", fromState: "up" },
                ],
                "rifle",
            ).sort(),
        ).toEqual([
            "gpos:rifle:rifle.vertical>up",
            "gpos:rifle:up>rifle.vertical",
            "hold:rifle:carry",
            "hold:rifle:rifle.vertical",
            "hold:rifle:up",
            "trans:rifle:up>carry",
        ]);
    });
});

describe("work rows over tempos (the height's nudge is in the name, not the seconds)", () => {
    const TEMPOS = Array.from({ length: 13 }, (_, i) => 80 + 10 * i);
    const toss = guardMoveById("rifle.toss")!;
    const rightFlat = holdOf("rifle", "rifle.rightFlat");
    /** The work event the planner makes of a toss of `turns` for `length` counts (its natural length when absent) at `bpm`. */
    const workAt = (turns: number, bpm: number, length?: number) => {
        const spc = 60 / bpm;
        const counts =
            length ??
            naturalCounts(toss, { from: rightFlat, to: rightFlat, turns }, spc);
        const events = planHornChannel(
            [
                {
                    from: 8,
                    to: 8 + counts,
                    kind: "momentary",
                    value: "builtin:rifle.toss",
                    label: "",
                    settings: { turns },
                    cueId: 1,
                },
            ],
            { defaultState: "up", secondsPerCount: () => spc },
        );
        return familyHornEvents(events, "rifle").find((e) => e.work)!;
    };
    /** A row's bake, as a few of its samples at the counts a row is sampled on: the piece and both wrists. */
    const bakeOf = (event: HornEvent) => {
        const ctx = {
            ...event.work!,
            from: holdOf("rifle", event.fromState ?? event.state),
            to: holdOf("rifle", event.state),
        };
        return JSON.stringify(
            [-1, 0, 0.5, 1, 1.5, 2.5, 3.5, 5.5, 7.5].map((t) => {
                const { instrument, right, left } = sampleMove(
                    toss,
                    ctx,
                    t,
                ).hold;
                return [instrument, right.wrist, left.wrist];
            }),
        );
    };

    it("names as many rows as there are lengths and nudge steps, and no two rows that bake alike", () => {
        for (let turns = 1; turns <= 10; turns++) {
            const names = new Map<string, string>();
            const pairs = new Set<string>();
            for (const bpm of TEMPOS) {
                const event = workAt(turns, bpm);
                const [name] = hornRowsOf([event], "rifle").filter((n) =>
                    n.startsWith("work:"),
                );
                const { length, nudge } = event.work!;
                expect(Number.isInteger(nudge)).toBe(true);
                expect(Math.abs(nudge)).toBeLessThanOrEqual(2);
                pairs.add(`${length} ${nudge}`);
                const bake = bakeOf(event);
                // the same name always bakes the same
                if (names.has(name)) expect(names.get(name)).toBe(bake);
                names.set(name, bake);
            }
            expect(names.size, `a ${turns}`).toBe(pairs.size);
            // and two names never bake the same
            expect(new Set(names.values()).size, `a ${turns}`).toBe(names.size);
            // far fewer rows than tempos
            expect(names.size).toBeLessThanOrEqual(8);
        }
    });

    it("names one row for a 1 cued for 4 counts at every tempo: its nudge is at its most", () => {
        const names = new Set(
            TEMPOS.flatMap((bpm) =>
                hornRowsOf([workAt(1, bpm, 4)], "rifle").filter((n) =>
                    n.startsWith("work:"),
                ),
            ),
        );
        expect([...names]).toEqual(["work:rifle:rifle.toss:up>up:L4:h2:n1"]);
    });

    it("says the nudge step in the name and bakes the row at it", async () => {
        const { skeleton } = (await fixture()).mesh;
        expect(workRowName("rifle", "rifle.toss", "up", "up", 3, -1, 6)).toBe(
            "work:rifle:rifle.toss:up>up:L3:h-1:n6",
        );
        const [low, usual, high] = [-2, 0, 2].map((nudge) =>
            hornRowSpec(
                workRowName("rifle", "rifle.toss", "up", "up", 3, nudge, 6),
                skeleton,
            ),
        );
        for (const spec of [low, usual, high]) expect(spec).not.toBeNull();
        // mid-air the piece is higher the higher the step: the grip (the piece's place) differs
        const mid = (spec: typeof low) =>
            new THREE.Vector3().setFromMatrixPosition(
                spec!.at!((1.5 + 1.5) / 4.5).grip,
            );
        expect(mid(low).distanceTo(mid(usual))).toBeGreaterThan(0.1);
        expect(mid(high).distanceTo(mid(usual))).toBeGreaterThan(0.1);
        for (const bad of [
            "work:rifle:rifle.toss:up>up:L3:h3x:n6",
            "work:rifle:rifle.toss:up>up:L3:h0.5:n6",
            "work:rifle:rifle.toss:up>up:L3:a1.5:n6",
        ])
            expect(hornRowSpec(bad, skeleton), bad).toBeNull();
    });
});

describe("hornPlay", () => {
    const rows = {
        "hold:rifle:up": { row: 3, frames: 1, counts: 1 / 30 },
        "hold:rifle:rifle.vertical": { row: 5, frames: 1, counts: 1 / 30 },
        [TOSS_UP]: { row: 7, frames: 105, counts: 3.5 },
        "work:rifle:rifle.toss:up>up:L2:h0:n2:p0": {
            row: 8,
            frames: 60,
            counts: 2,
        },
        "gpos:rifle:up>rifle.vertical": { row: 113, frames: 30, counts: 1 },
    };
    /** Counts into the row that `play` shows at count clock `c`. */
    const rowTime = (play: { phase: number; rate: number }, c: number) =>
        c * play.rate + play.phase;

    it("plays a work row once from the event's start", () => {
        const play = hornPlay(toss(), "rifle", rows, 5)!;
        expect(play).toMatchObject({
            row: 7,
            frames: 105,
            counts: 3.5,
            once: true,
            rate: 1,
            phase: -3.5,
        });
        // the row's start on the event's start, its dip half a count in and its release a count after
        expect(rowTime(play, 3.5)).toBe(0);
        expect(rowTime(play, 4)).toBe(0.5);
        expect(rowTime(play, 5)).toBe(1.5);
        expect(rowTime(play, 7)).toBe(3.5);
    });

    it("plays a move with a shorter prep from its own row, which starts where the event does", () => {
        // right behind another move: no prep, so the row starts on the release
        const behind = toss({
            from: 5,
            work: { ...toss().work!, prep: 0 },
        });
        const play = hornPlay(behind, "rifle", rows, 5)!;
        expect(play).toMatchObject({ row: 8, once: true, rate: 1, phase: -5 });
        expect(rowTime(play, 5)).toBe(0);
        expect(rowTime(play, 7)).toBe(2);
        // trimmed at its end (its piece taken away): the phase doesn't change
        expect(hornPlay(toss({ to: 6 }), "rifle", rows, 5)!.phase).toBe(-3.5);
    });

    it("plays the hold underneath while a move's row isn't baked", () => {
        expect(
            hornPlay(
                toss(),
                "rifle",
                {
                    "hold:rifle:up": rows["hold:rifle:up"],
                },
                5,
            ),
        ).toMatchObject({ row: 3, once: false });
    });

    it("plays a toss out of another position from its own row, and the hold it left until that bakes", () => {
        const from = "work:rifle:rifle.toss:rifle.vertical>up:L2:h0:n2";
        const out = toss({ fromState: "rifle.vertical" });
        expect(
            hornPlay(
                out,
                "rifle",
                {
                    ...rows,
                    [from]: { row: 9, frames: 105, counts: 3.5 },
                },
                5,
            ),
        ).toMatchObject({ row: 9, once: true, rate: 1, phase: -3.5 });
        // not the row of the toss out of "up", and the catch position is not shown early
        expect(hornPlay(out, "rifle", rows, 5)).toMatchObject({
            row: 5,
            once: false,
        });
    });

    it("bakes a move's row out of the position before and into the one it is caught in", async () => {
        const { skeleton } = (await fixture()).mesh;
        const row = hornRowSpec(
            "work:rifle:rifle.toss:rifle.vertical>up:L2:h0:n2",
            skeleton,
        )!;
        const grip = (name: string) =>
            hornRowSpec(name, skeleton)!.from.grip.elements;
        const close = (a: THREE.Matrix4, b: ArrayLike<number>) =>
            a.elements.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
        close(row.at!(0).grip, grip("hold:rifle:rifle.vertical"));
        // caught on the row's last sample, in right flat (the rifle's "up"), and not before
        close(row.at!(1).grip, grip("hold:rifle:up"));
        const before = row.at!(3.25 / 3.5).grip.elements;
        const caught = grip("hold:rifle:up");
        expect(
            Math.max(...before.map((v, i) => Math.abs(v - caught[i]))),
        ).toBeGreaterThan(0.05);
    });

    it("plays the hold for a move cut down to nothing", () => {
        expect(
            hornPlay(toss({ from: 5, to: 5 }), "rifle", rows, 5),
        ).toMatchObject({ row: 3, once: false });
    });

    it("plays a change of position like a transition: once, stretched to the event", () => {
        const play = hornPlay(
            { from: 2, to: 4, state: "rifle.vertical", fromState: "up" },
            "rifle",
            rows,
            3,
        )!;
        expect(play).toMatchObject({ row: 113, once: true, rate: 0.5 });
        expect(rowTime(play, 2)).toBe(0);
        expect(rowTime(play, 4)).toBe(1);
    });
});

/** A point through a column-major matrix of 16 at `o` in `m`, whose fourth row may hold a hand's shape. */
const through = (m: Float32Array, o: number, p: THREE.Vector3) => {
    const matrix = new THREE.Matrix4().fromArray(m, o);
    const e = matrix.elements;
    e[3] = e[7] = e[11] = 0;
    e[15] = 1;
    return p.clone().applyMatrix4(matrix);
};

describe("a work row composed onto a marching clip", () => {
    async function marching(names: string[]) {
        const f = await fixture();
        const { skeleton } = f.mesh;
        const bake = bakeChannels(f.scene, {
            feet: { "8to5": f.clips.get("8to5")! },
            horn: names.map((n) => hornRowSpec(n, skeleton)!),
        });
        const setup = composeSetupOf(bake.boneNames, bake.turn);
        const anim = {
            data: bake.texture.image.data as Float32Array,
            width: bake.layout.width,
            rowsPerColumn: bake.rowsPerColumn,
        };
        const state = emptyState(1);
        writeFeetState(state, 0, { row: bake.rows["8to5"] });
        const out = new Float32Array(bake.bones * 16);
        const bone = (name: string) => bake.boneNames.indexOf(name);
        const handR = bone("DEF-handR");
        // the right hand's grip point at bind: a palm's length up the hand from the wrist
        const bind = skeleton.boneInverses[handR].clone().invert();
        const palmAtBind = new THREE.Vector3()
            .setFromMatrixPosition(bind)
            .addScaledVector(
                new THREE.Vector3().setFromMatrixColumn(bind, 1).normalize(),
                PALM,
            );
        return {
            bake,
            /** Plays `event` and composes the performer at count clock `c`. */
            at(event: HornEvent, family: "rifle" | "flag", c: number) {
                writeChannelState(
                    state,
                    0,
                    "horn",
                    hornPlay(event, family, bake.rows, c),
                );
                composeSlot(anim, setup, state, 0, c, out, 0);
                return {
                    hand: through(out, handR * 16, palmAtBind),
                    prop: (p: THREE.Vector3) =>
                        through(out, bake.propBone * 16, p),
                    chest: new THREE.Matrix4().fromArray(
                        out,
                        bone("DEF-spine003") * 16,
                    ),
                };
            },
        };
    }

    /** The move's sample at `t` counts from its release, and where the right hand grips the piece. */
    function sampled(
        family: "rifle" | "flag",
        id: string,
        length: number,
        nudge: number,
        t: number,
    ) {
        const under = holdOf(family, "up");
        const s = sampleMove(
            guardMoveById(id)!,
            { length, nudge, turns: 2, from: under, to: under },
            t,
        );
        const { wrist, fingers } = s.hold.right;
        const f = Math.hypot(...fingers);
        const grip = toFrame(frameOf(s.hold.instrument), [
            wrist[0] + (fingers[0] / f) * PALM,
            wrist[1] + (fingers[1] / f) * PALM,
            wrist[2] + (fingers[2] / f) * PALM,
        ]);
        return { ...s, grip: new THREE.Vector3(...grip) };
    }

    it("keeps the piece in the hands on a marching clip", async () => {
        const spin = "work:flag:flag.dropSpin:up>up:L8:h0";
        const tossRow = TOSS_UP;
        const m = await marching([spin, tossRow]);
        // a flag spun for 8 counts from count 3, sampled every 0.1 count
        const spinEvent: HornEvent = {
            from: 3,
            to: 12,
            state: "up",
            fromState: "up",
            work: {
                move: "flag.dropSpin",
                release: 3,
                length: 8,
                nudge: 0,
            },
        };
        let held = 0;
        let worst = 0;
        for (let k = 0; k <= 80; k++) {
            const t = k / 10;
            const s = sampled("flag", "flag.dropSpin", 8, 0, t);
            if (!s.on.right) continue;
            held++;
            const got = m.at(spinEvent, "flag", 3 + t);
            worst = Math.max(worst, got.hand.distanceTo(got.prop(s.grip)));
        }
        // the right hand lets go for part of each loop
        expect(held).toBeGreaterThan(40);
        expect(worst).toBeLessThan(0.01);
        // a rifle through its prep, to the release, and from the catch on
        worst = 0;
        held = 0;
        for (let k = -30; k <= 60; k++) {
            const t = k / 20;
            const s = sampled("rifle", "rifle.toss", 2, 0, t);
            // holding it at the baked samples either side too: where the hand lets go to
            // go round the rifle, a baked sample beside this one has it off the wood
            const holds = [
                t - 1 / SAMPLES_PER_COUNT,
                t,
                t + 1 / SAMPLES_PER_COUNT,
            ]
                .map((x) => sampled("rifle", "rifle.toss", 2, 0, x).on.right)
                .every(Boolean);
            if (!holds) continue;
            held++;
            const got = m.at(toss(), "rifle", 5 + t);
            worst = Math.max(worst, got.hand.distanceTo(got.prop(s.grip)));
        }
        expect(held).toBeGreaterThan(15);
        expect(worst).toBeLessThan(0.01);
    });

    it("carries a piece in the air with the chest the feet move", async () => {
        const m = await marching([TOSS_UP]);
        const origin = new THREE.Vector3();
        let inAir = 0;
        let worst = 0;
        let moved = 0;
        let first: THREE.Vector3 | null = null;
        for (let k = 1; k < 40; k++) {
            const t = k / 20;
            const s = sampled("rifle", "rifle.toss", 2, 0, t);
            if (!s.inAir) continue;
            inAir++;
            const got = m.at(toss(), "rifle", 5 + t);
            // the chest's skinning matrix takes the rest body to where the
            // chest is now: the piece is where the move has it over the
            // rest body, moved as the chest is
            const want = new THREE.Vector3(
                ...s.hold.instrument.origin,
            ).applyMatrix4(got.chest);
            worst = Math.max(worst, got.prop(origin).distanceTo(want));
            // and the chest does move on this clip
            const chestAt = new THREE.Vector3(0, 1.3, 0).applyMatrix4(
                got.chest,
            );
            first ??= chestAt;
            moved = Math.max(moved, chestAt.distanceTo(first));
        }
        expect(inAir).toBeGreaterThan(10);
        expect(moved).toBeGreaterThan(0.005);
        expect(worst).toBeLessThan(0.005);
    });
});

describe("the bake time of a sampled row", () => {
    // BAKE_TIMES=1 prints the times
    it("bakes a toss and a spin, and logs the time when asked", async () => {
        const f = await fixture();
        const { skeleton } = f.mesh;
        const feet = { attention: f.clips.get("attention")! };
        // once without a sampled row, for the time the rest of the bake takes
        const base = () => {
            const t0 = performance.now();
            bakeChannels(f.scene, { feet });
            return performance.now() - t0;
        };
        base();
        const empty = base();
        for (const name of [TOSS_UP, "work:flag:flag.dropSpin:up>up:L4:h0"]) {
            const times: number[] = [];
            let frames = 0;
            for (let i = 0; i < 3; i++) {
                const t0 = performance.now();
                const spec = hornRowSpec(name, skeleton)!;
                const bake = bakeChannels(f.scene, { feet, horn: [spec] });
                times.push(performance.now() - t0 - empty);
                frames = bake.rows[name].frames;
            }
            expect(frames).toBeGreaterThan(0);
            if (!process.env.BAKE_TIMES) continue;
            // eslint-disable-next-line no-console -- the measurement this test exists to report
            console.info(
                `bake ${name}: ${frames} frames, ` +
                    `${Math.min(...times).toFixed(1)} ms ` +
                    `(best of 3, over a ${empty.toFixed(1)} ms bake without it)`,
            );
        }
    });
});

describe("a prep the planner made room for (GuardMove.minPrep)", () => {
    const options = { defaultState: "up" as const, secondsPerCount: () => 0.5 };
    const segment = (
        from: number,
        to: number,
        kind: "default" | "momentary" | "transition" | "lasting",
        value: string,
        cueId: number | null,
    ) => ({ from, to, kind, value, label: "", settings: { turns: 1 }, cueId });
    const PARALLEL = "builtin:rifle.parallelToss";
    const VERTICAL = "builtin:rifle.vertical";
    const rowsOf = (segments: ReturnType<typeof segment>[]) =>
        hornRowsOf(planHornChannel(segments, options), "rifle").filter((n) =>
            n.includes("rifle.parallelToss"),
        );

    it("is in the row's name: a forced half count is the half-count row, never the whole-prep one", () => {
        // room for the whole prep: no prep in the name
        const whole = rowsOf([
            segment(0, 6, "default", "", null),
            segment(6, 8, "lasting", VERTICAL, 1),
            segment(8, 9, "momentary", PARALLEL, 2),
        ]);
        expect(whole).toEqual([
            "work:rifle:rifle.parallelToss:rifle.vertical>rifle.overheadFlat:L1:h0:n1",
        ]);
        // the change lands on the release: the planner takes half a count from it
        const forced = rowsOf([
            segment(0, 6, "default", "", null),
            segment(6, 8, "transition", VERTICAL, 1),
            segment(8, 9, "momentary", PARALLEL, 2),
        ]);
        // half a count there anyway, since the change's click
        const unforced = rowsOf([
            segment(0, 5.5, "default", "", null),
            segment(5.5, 7.5, "transition", VERTICAL, 1),
            segment(7.5, 8, "lasting", VERTICAL, 1),
            segment(8, 9, "momentary", PARALLEL, 2),
        ]);
        expect(forced).toHaveLength(1);
        expect(forced[0]).toMatch(/:p0\.5$/);
        expect(forced[0].replace(/:p0\.5$/, "").replace(/:h-?\d/, ":h0")).toBe(
            whole[0],
        );
        // the same prep out of the same position is the same row, forced or not
        expect(unforced).toEqual(forced);
    });
});

describe("silkInPlaneAt", () => {
    const { silkInPlane, silkOpens } = guardMoveById("flag.toss")!;
    const over = silkInPlane!;
    const opens = silkOpens!;
    const event = (move: string, from: number, release: number, to: number) =>
        ({
            from,
            to,
            state: "up",
            fromState: "up",
            work: { move, release, length: to - release, nudge: 0 },
        }) satisfies HornEvent;

    it("counts from a toss's release, not from its prep", () => {
        const events = [event("flag.toss", 2.5, 4, 6)];
        expect(silkInPlaneAt(events, 0, 3.9)).toBe(0);
        expect(silkInPlaneAt(events, 0, 4)).toBe(0);
        expect(silkInPlaneAt(events, 0, 4 + over / 2)).toBeCloseTo(0.5);
        expect(silkInPlaneAt(events, 0, 4 + over)).toBe(1);
        // and then it opens out
        expect(silkInPlaneAt(events, 0, 4 + over + opens / 2)).toBeCloseTo(1.5);
        expect(silkInPlaneAt(events, 0, 5.5)).toBe(2);
    });

    it("stays in the plane from a spin into the toss right behind it", () => {
        const events = [
            event("flag.dropSpin", 0, 0, 4),
            event("flag.toss", 4, 4, 6),
        ];
        expect(silkInPlaneAt(events, 1, 4)).toBe(1);
        for (const c of [4 + opens, 5, 6])
            expect(silkInPlaneAt(events, 1, c)).toBe(2);
        // another piece's spin says nothing
        expect(silkInPlaneAt(events, 1, 4, 1)).toBe(0);
    });
});

describe("a long spin the body goes down under", () => {
    const LENGTH = 80;
    const spin = (move: string): HornEvent => ({
        from: 4 - guardMoveById(move)!.lead,
        to: 4 + LENGTH + 1,
        state: "up",
        fromState: "up",
        work: { move, release: 4, length: LENGTH, nudge: 0 },
    });
    const moves = [
        { from: 30, to: 32, out: "stand", into: "kneel0l" },
        { from: 50.5, to: 53, out: "kneel0l", into: "stand" },
    ];
    const names = (events: readonly HornEvent[]) =>
        events.map(
            (e) => hornRowsOf([e], "flag").find((n) => n.startsWith("work:"))!,
        );

    it.each(["flag.dropSpin", "flag.cone"])(
        "%s: plays short rows that show the whole spin",
        async (id) => {
            const { mesh } = await fixture();
            const whole = spin(id);
            const { lead, total } = moveSpan(guardMoveById(id)!, LENGTH);
            const start = 4 - lead;
            const at = (m: (typeof moves)[number]) =>
                `${m.out}~${m.into}@${(m.from - start) / total}+${(m.to - m.from) / total}`;
            const long = hornRowSpec(
                `work:flag:${id}:up>up:L${LENGTH}:h0/${moves.map(at).join(",")}`,
                mesh.skeleton,
            )!;
            const events = loweredEvents([whole], "flag", moves);
            expect(events.length).toBe(5);
            expect(events[0].from).toBe(whole.from);
            expect(events.at(-1)!.to).toBe(whole.to);
            const specs = names(events).map(
                (n) => hornRowSpec(n, mesh.skeleton)!,
            );
            const rows = Object.fromEntries(
                specs.map((r) => [
                    r.name,
                    {
                        row: 0,
                        frames: r.frames!,
                        counts: r.frames! / SAMPLES_PER_COUNT,
                    },
                ]),
            );
            for (const r of specs)
                expect(r.frames! / SAMPLES_PER_COUNT).toBeLessThan(40);
            const wrist = new THREE.Vector3();
            const other = new THREE.Vector3();
            for (const [i, e] of events.entries()) {
                if (i > 0) expect(e.from).toBe(events[i - 1].to);
                for (let c = Math.ceil(e.from * 10) / 10; c < e.to; c += 0.7) {
                    // a whole sample of both rows
                    const count =
                        Math.round(c * SAMPLES_PER_COUNT) / SAMPLES_PER_COUNT;
                    if (count < e.from || count >= e.to) continue;
                    const play = hornPlay(e, "flag", rows, count)!;
                    const t = count + play.phase;
                    const mine = specs[i].at!(
                        (t * SAMPLES_PER_COUNT) / specs[i].frames!,
                    );
                    const own = long.at!(
                        ((count - start) * SAMPLES_PER_COUNT) / long.frames!,
                    );
                    wrist.setFromMatrixPosition(mine.grip);
                    other.setFromMatrixPosition(own.grip);
                    expect(wrist.distanceTo(other)).toBeLessThan(2e-3);
                    mine.local.forEach((q, bone) =>
                        expect(q.angleTo(own.local.get(bone)!)).toBeLessThan(
                            0.02,
                        ),
                    );
                }
            }
        },
        60_000,
    );
});
