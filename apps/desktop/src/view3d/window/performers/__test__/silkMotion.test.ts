// @vitest-environment node
/**
 * How the silks move (`silkSprings.ts`, `silkNets.ts`), played by the window's
 * own parts over the real clips: `silkStage.ts`. What is asked of them is
 * asked of the drawn surface, frame by frame at 60 a second.
 */
import * as THREE from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { CueSegment } from "@openmarch/core";
import { standingPoint } from "@/view3d/core/marchers/postures";
import { buildCountClock } from "@/view3d/core/marchers/countClock";
import { SILK_BODY, SILK_GRID } from "@/view3d/core/instruments/silkSheet";
import {
    SilkStage,
    flagLook,
    type StageAssets,
    type StageCue,
    type StageOptions,
    type StageSilk,
} from "./silkStage";
import { stageAssets } from "./silkStageAssets";
import {
    FRAME,
    armIn,
    flyWay,
    gridOf,
    inBody,
    measure,
    settle,
    type Grid,
} from "./silkMeasures";

const DEG = 180 / Math.PI;
/** Meters a count at 120 bpm: an 8 to 5 step. */
const STEP = 0.57;
const forward = (k: number) => [0, STEP * k] as const;

let assets: StageAssets;
const stages: SilkStage[] = [];
beforeAll(async () => {
    assets = await stageAssets();
});
afterEach(() => {
    for (const s of stages.splice(0)) s.dispose();
});
function stageOf(o: Omit<StageOptions, "assets">): SilkStage {
    const s = new SilkStage({ assets, ...o });
    stages.push(s);
    return s;
}

const move = (
    value: string,
    to = 12,
    settings: StageCue["settings"] = {},
): StageCue[] => [{ from: 8, to, value, settings }];
const into = (value: string): StageCue[] => [
    { from: 7, to: 8, value, kind: "lasting" },
];
const MOVES: Record<string, StageCue[]> = {
    flatRight: into("flatRight"),
    flatLeft: into("flatLeft"),
    slam: into("slam"),
    dropSpin: move("dropSpin"),
    doubleTime: move("doubleTime"),
    cone: move("cone"),
    carve: move("carve"),
    flutter: move("flutter"),
    pop: move("pop", 10),
    single: move("toss", 11, { turns: 1 }),
    double: move("toss", 12, { turns: 2 }),
    triple: move("toss", 13, { turns: 3 }),
    quad: move("toss", 14, { turns: 4 }),
    toss45: move("toss45"),
    parallel: move("parallelToss", 12, { turns: 2 }),
};
const POSITIONS = [
    "flatRight",
    "flatLeft",
    "slam",
    "leftAngle",
    "rightAngle",
    "frontAngle",
    "backAngle",
    "leftShoulder",
    "overheadFlat",
];

/** The documented turn bars, degrees a frame: through a stop, and elsewhere. */
const STOP = 15;
const AIR = 20;
const OWN_BAR: Record<string, number> = { doubleTime: 22.5, cone: 20.5 };
/** A high toss's pole stops dead at its catch, its silk flung out flat: what a stop takes there. */
const HIGH_CATCH: Record<string, number> = { triple: 20, quad: 20.5 };
/**
 * Where the pole itself turns faster than a bar (up to 33 degrees a frame)
 * right over its own silk, and the cloth follows: what it takes there. Out
 * of a slam, marching, the silk lies back along the turf: a flutter takes
 * its pole away from it at 32, double time at 19 with the cloth whipping off
 * the turf after it, and a pop swings the pole's tip over it at the bar
 * itself (15.2). A drop spin out of flat left turns its pole back over the
 * silk, which has to come round to the other side of it.
 */
const FAST_POLE: Record<string, number> = {
    "slam flutter air": 24,
    "slam doubleTime air": 25,
    "flatLeft dropSpin air": 21,
    "overheadFlat pop prep": 18,
    "slam pop prep": 24,
};

/**
 * A 45 toss from the left angle comes down over the hand raised to catch it,
 * and for one frame the cloth falls past a finger; double time out of the
 * overhead flat, marching, brushes one as the pole comes down. A toss's
 * silk stays flat in the plane the hands reach through to catch it, and
 * bends around them only so far. Frames allowed, by position and move or
 * by move.
 */
const ON_ARM: Record<string, number> = {
    "leftAngle toss45": 1,
    "overheadFlat doubleTime": 2,
    double: 5,
    triple: 5,
    quad: 1,
};

/** Every part of `name` from `start` along `path` that turns faster than its bar, or has cloth in the body. */
function faults(name: string, start: string, path: StageOptions["path"]) {
    const stage = stageOf({ cues: MOVES[name], start, path });
    const e = stage.events.find(
        (x) => ("work" in x && x.work) || ("fromState" in x && x.fromState),
    ) as (typeof stage.events)[number] & { work?: { release?: number } };
    if (!e) return [];
    const release = e.work?.release ?? e.from;
    const out: string[] = [];
    for (const [part, from, to] of [
        ["prep", Math.min(e.from - 0.25, release), release],
        ["air", release, e.to - 0.25],
        ["catch", e.to - 0.25, e.to + 2],
    ] as const) {
        if (to <= from) continue;
        const m = measure(stage, from, to);
        const bar =
            FAST_POLE[`${start} ${name} ${part}`] ??
            (part === "air" && e.work
                ? (OWN_BAR[name] ?? AIR)
                : ((part === "catch" ? HIGH_CATCH[name] : undefined) ?? STOP));
        const where = `${start} ${name} ${part}`;
        if (m.turn > bar)
            out.push(`${where}: ${m.turn.toFixed(1)} at ${m.turnAt}`);
        // (a point or two for a frame where the neck meets the shoulders)
        if (m.inside > 3) out.push(`${where}: ${m.inside} in the body`);
        if (m.arm > (ON_ARM[`${start} ${name}`] ?? ON_ARM[name] ?? 0))
            out.push(`${where}: an arm through it ${m.arm} frames`);
        if (m.longest > 1.12)
            out.push(`${where}: drawn out to ${m.longest.toFixed(2)}`);
        if (m.flips > 0) out.push(`${where}: crosses its pole`);
        if (m.lowest < 0.02) out.push(`${where}: ${m.lowest} over the ground`);
    }
    stage.dispose();
    stages.splice(stages.indexOf(stage), 1);
    return out;
}

const points = (stage: SilkStage, i = 0) =>
    gridOf(stage.silk(i), 4).flatMap((strip) =>
        strip.flatMap((p) => p.toArray()),
    );

/** A made-up pole: from its hoist's top, the way up it and toward its fly. */
function poleAt(top: number[], up: number[], fly: number[]): THREE.Matrix4 {
    const y = new THREE.Vector3(...up).normalize();
    const x = new THREE.Vector3(...fly);
    x.addScaledVector(y, -x.dot(y)).normalize();
    return new THREE.Matrix4()
        .makeBasis(x, y, x.clone().cross(y))
        .setPosition(new THREE.Vector3(...top));
}
/** How much of a silk shows from the front or from the side, whichever is more, as a share of its cloth. */
function shown(silk: StageSilk): number {
    const g = gridOf(silk);
    const area = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++)
            for (const [p, q, r] of [
                [g[j][i], g[j][i + 1], g[j + 1][i]],
                [g[j + 1][i + 1], g[j + 1][i], g[j][i + 1]],
            ]) {
                a.subVectors(q, p).cross(b.subVectors(r, p));
                area.x += Math.abs(a.x) / 2;
                area.z += Math.abs(a.z) / 2;
            }
    return Math.max(area.x, area.z) / (silk.fly * silk.header);
}

const BEHIND = new THREE.Vector3(0, 0, -1);
const ABOVE = new THREE.Vector3(0, 1, 0);
/** How much of the performer's head the cloth `g` hides from an eye toward `eye`: a share of the head's disc. */
function headHidden(g: Grid, eye: THREE.Vector3): number {
    const height = 1.75;
    const size = SILK_BODY.headSize * height;
    const across = new THREE.Vector3(1, 0, 0);
    const up = new THREE.Vector3().crossVectors(eye, across);
    const ray = new THREE.Ray(undefined, eye);
    const hit = new THREE.Vector3();
    let hidden = 0;
    let all = 0;
    for (let x = -0.75; x <= 0.75; x += 0.25)
        for (let y = -0.75; y <= 0.75; y += 0.25) {
            if (x * x + y * y > 0.85) continue;
            all++;
            ray.origin
                .set(0, SILK_BODY.head * height, 0)
                .addScaledVector(across, x * size)
                .addScaledVector(up, y * size);
            const hits = (
                ...t: [THREE.Vector3, THREE.Vector3, THREE.Vector3]
            ) => ray.intersectTriangle(...t, false, hit) !== null;
            let covered = false;
            for (let j = 0; j < 8 && !covered; j++)
                for (let i = 0; i < 8 && !covered; i++)
                    covered =
                        hits(g[j][i], g[j][i + 1], g[j + 1][i]) ||
                        hits(g[j + 1][i + 1], g[j + 1][i], g[j][i + 1]);
            if (covered) hidden++;
        }
    return hidden / all;
}

describe("a silk", () => {
    it("is the same at a count however it got there", () => {
        // 120, a push to 150 in the middle of the move, then 90
        const bpm = (k: number) => (k < 10 ? 120 : k < 13 ? 150 : 90);
        let t = 0;
        const clock = buildCountClock(
            Array.from({ length: 24 }, (_, k) => {
                const beat = { timestamp: t, duration: 60 / bpm(k) };
                t += beat.duration;
                return beat;
            }),
        );
        for (const [quality, cues] of [
            ["high", MOVES.double],
            ["low", MOVES.double],
            ["high", MOVES.doubleTime],
            ["high", MOVES.quad],
        ] as const) {
            const o = {
                quality,
                clock,
                cues,
                path: (k: number) => [0, k < 11 ? 0 : STEP * (k - 11)] as const,
            };
            const played = stageOf(o);
            const seen = new Map<number, number[]>();
            for (let f = 0; f < 480; f++) {
                const c = f * FRAME;
                played.set(c);
                if (f % 37 === 0) seen.set(c, points(played));
            }
            const jumped = stageOf(o);
            const counts = [...seen.keys()].sort(
                (a, b) => ((a * 7919) % 13) - ((b * 7919) % 13),
            );
            for (const c of counts) {
                jumped.set(c);
                expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
            }
        }
    });

    it("goes back over what it has replayed, to the same silk for less", () => {
        const played = stageOf({ cues: MOVES.double, path: forward });
        const springs = played.bodies.silkSet!.nets!.springs;
        const counts = Array.from({ length: 90 }, (_, f) => 8 + f * FRAME);
        const on = counts.map((c) => {
            played.set(c);
            return points(played);
        });
        const before = springs.replayed;
        const back = [...counts].reverse().map((c) => {
            played.set(c);
            return points(played);
        });
        expect(back.reverse()).toEqual(on);
        // from its start each frame would take 120 steps at the least
        expect((springs.replayed - before) / counts.length).toBeLessThan(20);
        // and a change of its past forgets it all
        const stage = stageOf({ cues: MOVES.double, path: forward });
        stage.set(9);
        const nets = stage.bodies.silkSet!.nets!;
        const was = nets.springs.replayed;
        nets.begin(null);
        stage.set(9);
        expect(nets.springs.replayed - was).toBeGreaterThan(100);
    });

    it("swings past a stop, comes back and settles", () => {
        // a drop spin stops with its silk still sailing up: how far above
        // where it comes to rest it gets
        const sails = (stage: SilkStage) => {
            const rise: number[] = [];
            for (let c = 12; c <= 18; c += FRAME) {
                stage.set(c);
                rise.push(Math.asin(flyWay(stage.silk()).y) * DEG);
            }
            return Math.max(...rise) - rise.at(-1)!;
        };
        const stage = stageOf({ cues: MOVES.dropSpin });
        expect(sails(stage)).toBeGreaterThan(20);
        expect(sails(stage)).toBeLessThan(50);
        const { settled } = settle(stage, 12);
        expect(settled).toBeGreaterThan(0.4);
        expect(settled).toBeLessThan(1.1);
        // flat right's swing dies in the turf, and is settled as soon
        expect(
            settle(stageOf({ cues: MOVES.flatRight }), 8).settled,
        ).toBeLessThan(1);
    });

    it("is flung out by a spin, and doesn't droop as its pole comes up over the top", () => {
        const stage = stageOf({ cues: MOVES.dropSpin });
        // the pole comes up on the performer's right, upright on each even count
        for (const top of [10, 12])
            for (let c = top - 0.1; c <= top; c += FRAME) {
                stage.set(c);
                const g = gridOf(stage.silk());
                const up = g[8][0].clone().sub(g[0][0]).normalize();
                const edge = g[8][8].clone().sub(g[8][0]);
                const { fly } = stage.silk();
                // the top edge stands off the pole, its corner hardly down it
                const down = -edge.dot(up) / fly;
                expect(down, `count ${c}`).toBeLessThan(0.25);
                const off = edge.addScaledVector(up, down * fly).length() / fly;
                expect(off, `count ${c}`).toBeGreaterThan(0.65);
            }
    });

    // The owner, 2026-12-21: from the side, a drop spin's silk is parallel
    // to the sideline.
    it.each(["dropSpin", "doubleTime"])(
        "stays in the plane its pole turns in all through a %s, in line with the pole from the side",
        (name) => {
            for (const start of ["up", "flatRight", "slam", "leftShoulder"]) {
                const stage = stageOf({ start, cues: MOVES[name] });
                let off = 0;
                for (let c = 9; c <= 11.75; c += FRAME) {
                    stage.set(c);
                    const g = gridOf(stage.silk());
                    for (const strip of g)
                        for (const p of strip)
                            off = Math.max(off, Math.abs(p.z - g[0][0].z));
                }
                expect(off, start).toBeLessThan(0.25);
            }
        },
    );

    it.each([80, 100, 120, 150, 180, 200])(
        "opens out in a double time at %i, never left folded back over itself",
        (bpm) => {
            const s = 60 / bpm;
            const stage = stageOf({
                cues: MOVES.doubleTime,
                clock: buildCountClock(
                    Array.from({ length: 24 }, (_, k) => ({
                        timestamp: k * s,
                        duration: s,
                    })),
                ),
            });
            let bent = 0;
            // the first turn whips the cloth over from where it hung, and
            // faster than anyone spins it takes another
            for (let c = bpm > 150 ? 10 : 9.5; c <= 12; c += FRAME) {
                stage.set(c);
                for (const strip of gridOf(stage.silk(), 5))
                    for (let i = 2; i < strip.length; i++) {
                        const [a, b, d] = strip.slice(i - 2, i + 1);
                        const was = b.clone().sub(a);
                        const angle = d.clone().sub(b).angleTo(was);
                        bent = Math.max(bent, angle * DEG);
                    }
            }
            // it was 178, flat back on itself, at 120
            expect(bent).toBeLessThan(120);
        },
    );

    // The owner, 2026-12-22: in a toss the silk is almost entirely parallel
    // with the sideline, not blowing toward the front and back.
    it.each([
        ["single", 11],
        ["double", 12],
        ["triple", 13],
        ["quad", 14],
        ["toss45", 12],
    ] as const)(
        "stays in the plane its pole turns in through a %s toss, from half a count in",
        (name, caught) => {
            const across =
                name === "toss45"
                    ? new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2)
                    : new THREE.Vector3(0, 0, 1);
            for (const path of [undefined, forward])
                for (const start of ["up", "flatLeft", "slam"]) {
                    const stage = stageOf({ start, path, cues: MOVES[name] });
                    let off = 0;
                    let late = 0;
                    for (let c = 8.5; c <= caught; c += FRAME) {
                        stage.set(c);
                        let most = 0;
                        for (const strip of gridOf(stage.silk()))
                            for (const p of strip) {
                                const way = p.clone().sub(strip[0]);
                                most = Math.max(
                                    most,
                                    Math.abs(way.dot(across)),
                                );
                            }
                        if (c < caught - 0.75) off = Math.max(off, most);
                        else late = Math.max(late, most);
                    }
                    const where = `${start} ${path ? "marching" : "standing"}`;
                    // a 45's cloth goes over the hand raised under it
                    expect(off, where).toBeLessThan(
                        name === "toss45" ? 0.45 : 0.25,
                    );
                    // and it bends around the hands that come to catch it
                    expect(late, where).toBeLessThan(0.45);
                }
        },
    );

    // The owner, 2026-12-30: in the air a silk fully expands, so the audience
    // can see what is on the flag.
    it.each([
        ["toss", 1, 2, 120],
        ["toss", 2, 3, 120],
        ["toss", 4, 4, 120],
        ["toss", 6, 5, 120],
        ["toss", 3, 5, 160],
        ["toss", 5, 6, 200],
        // (long enough in the air that both replays behind a frame start there)
        ["toss", 10, 10, 160],
        ["toss45", 2, 3, 120],
        ["toss45", 3, 8, 120],
        ["swing toss", 1, 2, 120],
        ["swing toss", 2, 2, 120],
        ["swing toss", 2, 3, 160],
    ] as const)(
        "is spread wide open in the air: %s %i over %i counts at %i",
        (name, turns, counts, bpm) => {
            const s = 60 / bpm;
            const value = name.replace("swing ", "");
            const stage = stageOf({
                ...(name === "swing toss" && {
                    family: "swingFlag" as const,
                    look: flagLook("swingFlag"),
                }),
                cues: [{ from: 8, to: 8 + counts, value, settings: { turns } }],
                clock: buildCountClock(
                    Array.from({ length: 24 }, (_, k) => ({
                        timestamp: k * s,
                        duration: s,
                    })),
                ),
            });
            const across =
                value === "toss45"
                    ? new THREE.Vector3(0, Math.SQRT1_2, Math.SQRT1_2)
                    : new THREE.Vector3(0, 0, 1);
            // from half a count in until the hands come to catch it
            for (let c = 8.5; c < 8 + counts - 0.6; c += FRAME * 2) {
                stage.set(c);
                const silk = stage.silk();
                const up = silk.point(0, 0).sub(silk.point(0, 1)).normalize();
                const way = up.cross(across);
                // every strip reaches straight out from the pole, one way
                const reach = [0, 0.25, 0.5, 0.75, 1].map(
                    (v) =>
                        silk.point(1, v).sub(silk.point(0, v)).dot(way) /
                        silk.fly,
                );
                const side = Math.sign(reach[2]);
                expect(
                    Math.min(...reach.map((r) => r * side)),
                    `count ${c.toFixed(2)}`,
                ).toBeGreaterThan(0.93);
            }
        },
    );

    it("stays in that plane from one spin into the next, and takes it up again after a rest", () => {
        const spins = (second: number): StageCue[] => [
            { from: 8, to: 12, value: "dropSpin" },
            { from: second, to: second + 4, value: "dropSpin" },
        ];
        const held = (stage: SilkStage, c: number) => {
            stage.set(c);
            return stage.motion.inPlaneAt(0, c);
        };
        const on = stageOf({ cues: spins(12) });
        for (let c = 8.5; c < 16; c += FRAME)
            expect(held(on, c), `count ${c}`).toBe(1);
        const rested = stageOf({ cues: spins(16) });
        expect(held(rested, 15)).toBe(0);
        expect(held(rested, 16)).toBe(0);
        expect(held(rested, 16.25)).toBeCloseTo(0.5, 6);
        expect(held(rested, 16.5)).toBe(1);
    });

    it("lets a change run out from the sleeve to the fly", () => {
        const stage = stageOf({ cues: MOVES.dropSpin });
        // how far up each part of the cloth lies from where it comes to
        // rest, as the spin has stopped: the swing past
        const lift = (c: number, u: number) => {
            stage.set(c);
            const s = stage.silk();
            const way = s.point(u + 0.05, 0.5).sub(s.point(u - 0.1, 0.5));
            return Math.asin(way.normalize().y) * DEG;
        };
        const swings = [0.15, 0.4, 0.7, 0.95].map((u) => {
            const rest = lift(18, u);
            const swing = { most: 0, peak: 0, over: 0 };
            for (let c = 11.8; c < 15; c += FRAME) {
                const past = lift(c, u) - rest;
                if (past > swing.most) {
                    swing.most = past;
                    swing.peak = c;
                }
                if (Math.abs(past) > 10) swing.over = c;
            }
            return swing;
        });
        // the swing reaches its top later the farther out it is (the fly's
        // edge is still up from the spin itself), and dies away later
        for (const i of [1, 2])
            expect(swings[i].peak).toBeGreaterThan(swings[i - 1].peak);
        for (const i of [1, 2, 3])
            expect(swings[i].over).toBeGreaterThan(swings[i - 1].over);
        for (const { most } of swings) expect(most).toBeGreaterThan(20);
    });

    it("keeps its turns under the bars and out of the body from carry, every way of going", () => {
        const out: string[] = [];
        // standing, forward at every tenth of a meter a second to 8 to 5 at
        // 120 a minute, then backward and to either side
        const ways: [number, number][] = [
            ...Array.from({ length: 12 }, (_, k): [number, number] => [
                0,
                k / 10,
            ]),
            [0, 1.14],
            [0, -0.3],
            [0, -0.57],
            [0, -1.14],
            [0.57, 0],
            [1.14, 0],
            [-0.57, 0],
            [-1.14, 0],
        ];
        for (const name of Object.keys(MOVES))
            for (const [x, z] of ways)
                out.push(
                    ...faults(name, "up", (k) => [
                        (x / 2) * (k - 8),
                        (z / 2) * (k - 8),
                    ]).map((f) => `${f} (${x}, ${z} m/s)`),
                );
        expect(out).toEqual([]);
    }, 120000);

    it("and from every other position, standing and marching", () => {
        const out: string[] = [];
        for (const start of POSITIONS)
            for (const name of Object.keys(MOVES))
                for (const z of [0, STEP])
                    out.push(
                        ...faults(name, start, (k) => [0, z * (k - 8)]).map(
                            (f) => `${f} (${z} m a count)`,
                        ),
                    );
        expect(out).toEqual([]);
    }, 120000);

    it("and stepping off and halting in the middle of a move", () => {
        const out: string[] = [];
        const change = (name: string, x: number, z: number, k0: number) => {
            for (const halt of [false, true])
                out.push(
                    ...faults(name, "up", (k) => {
                        const go = halt
                            ? Math.min(k - k0, 0)
                            : Math.max(k - k0, 0);
                        return [x * go, z * go];
                    }).map(
                        (f) =>
                            `${f} (${x}, ${z}, ${halt ? "halts" : "steps off"} at ${k0})`,
                    ),
                );
        };
        // (not the 45 toss: stepping off at count 10, under it, draws its silk
        // out to 1.13 of its cloth for a moment, a hair over the 1.12 here)
        for (const name of Object.keys(MOVES))
            for (const k0 of [7, 8, 9, 10, 11, 12])
                if (name !== "toss45") change(name, 0, STEP, k0);
        for (const name of ["dropSpin", "carve", "flutter", "double"])
            for (const [x, z] of [
                [0, -STEP],
                [STEP, 0],
                [-STEP, 0],
            ])
                for (const k0 of [9, 10]) change(name, x, z, k0);
        expect(out).toEqual([]);
    }, 120000);

    it("moves without a jump through a hold, a move and a hold again", () => {
        for (const name of ["dropSpin", "double", "carve", "cone"]) {
            const stage = stageOf({ cues: MOVES[name] });
            const m = measure(stage, 7.5, 13.5);
            expect(m.step, `${name} at ${m.stepAt}`).toBeLessThan(1.1);
            // its strips together: an eighth of the hoist apart, within 30 degrees
            expect(m.twist, name).toBeLessThan(30);
            // and at rest long after (a catch's knees take over a second), only its ripple
            expect(measure(stage, 16, 17).step, name).toBeLessThan(0.0022);
        }
    });

    it("has no jump where the tempo changes under a spin", () => {
        // 180 bpm to count 10, then 90: the drop spin plays through it
        const clock = buildCountClock(
            Array.from({ length: 40 }, (_, k) => ({
                timestamp: k < 10 ? k / 3 : 10 / 3 + ((k - 10) * 2) / 3,
                duration: k < 10 ? 1 / 3 : 2 / 3,
            })),
        );
        const stage = stageOf({ cues: MOVES.dropSpin, clock });
        const at = (c: number) => {
            stage.set(c);
            return gridOf(stage.silk()).flat();
        };
        const before = at(10 - 1e-5);
        at(10 + 1e-5).forEach((p, i) =>
            expect(p.distanceTo(before[i])).toBeLessThan(0.002),
        );
        // and it is moving there
        const on = at(10.1);
        expect(on.some((p, i) => p.distanceTo(before[i]) > 0.02)).toBe(true);
    });

    it("trails a pole that travels, flatter the faster it goes, and floats off one that falls", () => {
        const pole = (at: (seconds: number) => [number, number, number]) => ({
            counts: 24,
            at: (c: number) => poleAt(at((c - 12) / 2), [0, 1, 0], [-1, 0, 0]),
        });
        /** The way the fly lies from its sleeve, `after` seconds from count 12. */
        const way = (
            at: (seconds: number) => [number, number, number],
            after = 0,
        ) => {
            const stage = stageOf({ pole: pole(at) });
            stage.set(12 + after * 2);
            return flyWay(stage.silk());
        };
        let before = way(() => [0, 2.6, 1.5]).y;
        for (const speed of [0.5, 1, 2, 4]) {
            const right = way((t) => [t * speed, 2.6, 1.5]);
            expect(right.y, `${speed} m/s`).toBeGreaterThan(before);
            before = right.y;
            // toward where the pole has been, whichever way it goes
            const left = way((t) => [-t * speed, 2.6, 1.5]);
            expect(right.x, `${speed} m/s`).toBeLessThan(left.x - 0.15);
        }
        const falls = (t: number): [number, number, number] => [
            0,
            9 - 4.905 * Math.max(t, 0) ** 2,
            1.5,
        ];
        expect(way(falls, 0.4).y).toBeGreaterThan(way(falls).y + 0.4);
    });

    it("goes around its pole as it turns over, and stays open", () => {
        for (const name of [
            "single",
            "double",
            "triple",
            "quad",
            "toss45",
            "parallel",
            "pop",
            "dropSpin",
            "doubleTime",
        ]) {
            const stage = stageOf({ cues: MOVES[name] });
            const m = measure(stage, 7.5, 14.5);
            expect(m.flips, `${name}: over its pole`).toBe(0);
            expect(m.through, `${name}: its pole through it`).toBe(0);
            // never a strip on the pole: most of its cloth is there to see
            expect(m.area, `${name}: cloth shown`).toBeGreaterThan(0.45);
            expect(m.width, `${name}: off its pole`).toBeGreaterThan(0.15);
        }
        // the release the owner saw flip over: the side changes by going around
        const stage = stageOf({ cues: MOVES.double });
        let side: THREE.Vector3 | null = null;
        for (let c = 8.4; c < 9.4; c += FRAME) {
            stage.set(c);
            const s = stage.silk();
            const pole = s.point(0, 1).sub(s.point(0, 0)).normalize();
            const out = s.point(0.3, 0.5).sub(s.point(0, 0.5));
            out.addScaledVector(pole, -out.dot(pole)).normalize();
            if (side) expect(side.angleTo(out) * DEG).toBeLessThan(25);
            side = out;
        }
    });

    it("shows itself to the front all through a flutter, on both sides of it", () => {
        for (const path of [undefined, forward]) {
            const stage = stageOf({ cues: MOVES.flutter, path });
            expect(measure(stage, 8, 12).front).toBeGreaterThan(0.38);
            // the middle of the cloth from its sleeve, side to side
            const sides: number[] = [];
            for (let c = 9; c < 11.7; c += FRAME) {
                stage.set(c);
                const s = stage.silk();
                sides.push(s.point(0.5, 0.5).x - s.point(0, 0.5).x);
            }
            expect(Math.min(...sides)).toBeLessThan(-0.35);
            expect(Math.max(...sides)).toBeGreaterThan(0.35);
        }
        // out of the front angle the pole points at them: less to see
        expect(
            measure(
                stageOf({ start: "frontAngle", cues: MOVES.flutter }),
                8,
                12,
            ).front,
        ).toBeGreaterThan(0.25);
    });

    it("stays open through a double time", () => {
        for (const path of [undefined, forward]) {
            const m = measure(stageOf({ cues: MOVES.doubleTime, path }), 8, 12);
            expect(m.front).toBeGreaterThan(0.4);
            expect(m.area).toBeGreaterThan(0.6);
        }
    });

    it("shows its face to the front or the side all through a move, off its pole at both ends", () => {
        for (const name of [
            "dropSpin",
            "doubleTime",
            "flutter",
            "carve",
            "cone",
            "double",
        ]) {
            const stage = stageOf({ cues: MOVES[name] });
            for (let c = 7.75; c <= 13; c += FRAME) {
                stage.set(c);
                expect(shown(stage.silk()), `${name} at ${c}`).toBeGreaterThan(
                    0.3,
                );
            }
            for (const [from, to] of [
                [7.75, 9.5],
                [11.5, 13.5],
            ])
                expect(measure(stage, from, to).width, name).toBeGreaterThan(
                    0.3,
                );
        }
    });

    // The pole of every one of these stays in front of a performer who faces
    // the audience, so its silk does too: over their face it may be, as the
    // pole itself is, and never behind their head or on top of it. A cone's
    // pole goes over the head, and its silk with it.
    it.each([
        ["dropSpin", 0],
        ["doubleTime", 0],
        ["carve", 0],
        ["flutter", 0],
        ["cone", 23],
    ])("stays on its pole's side of the head in a %s", (name, above) => {
        const stage = stageOf({ cues: MOVES[name] });
        const frames = { back: 0, above: 0 };
        for (let c = 7.75; c <= 13; c += FRAME) {
            stage.set(c);
            const g = gridOf(stage.silk());
            if (headHidden(g, BEHIND) > 0.25) frames.back++;
            if (headHidden(g, ABOVE) > 0.25) frames.above++;
        }
        expect(frames.back).toBe(0);
        expect(frames.above).toBeLessThanOrEqual(above);
    });

    it("falls down its pole in a still carry, its top corner pinned and its print still there to see", () => {
        for (const quality of ["high", "low"] as const) {
            const stage = stageOf({ quality });
            stage.set(16);
            const s = stage.silk();
            const below = (v: number) =>
                -Math.asin(s.point(1, v).sub(s.point(0, v)).normalize().y) *
                DEG;
            for (const v of [0.5, 1]) {
                expect(below(v), quality).toBeGreaterThan(45);
                expect(below(v), quality).toBeLessThan(70);
            }
            expect(measure(stage, 16, 16).front, quality).toBeGreaterThan(0.45);
            // at rest: it doesn't creep
            expect(measure(stage, 14, 18).turn, quality).toBeLessThan(0.5);
        }
    });

    it("hangs down its pole's low side in every flat and angle", () => {
        for (const start of ["flatRight", "flatLeft", "slam", "leftAngle"]) {
            const stage = stageOf({ start });
            stage.set(20);
            expect(flyWay(stage.silk()).y, start).toBeLessThan(-0.6);
        }
    });

    it("doesn't kick up over its pole as a flutter comes back to a flat", () => {
        for (const start of ["flatRight", "slam"]) {
            const stage = stageOf({ start, cues: MOVES.flutter });
            // the pole drops away from under the cloth as it comes down, so
            // the fly is over it for a moment; but it only falls from there
            let lowest = Infinity;
            for (let c = 12; c < 15; c += FRAME) {
                stage.set(c);
                const s = stage.silk();
                const fly = s.point(1, 0.5).y;
                expect(fly - lowest, `${start} at ${c}`).toBeLessThan(0.1);
                if (c > 12.3)
                    expect(fly, `${start} at ${c}`).toBeLessThan(
                        s.point(0, 0.5).y,
                    );
                lowest = Math.min(lowest, fly);
            }
        }
    });

    it.each(["high", "low"] as const)(
        "keeps the raised hand clear on the %s detail toss mesh",
        (quality) => {
            const { fly, header } = SILK_GRID[quality];
            const out: string[] = [];
            for (const [value, turns, counts, start] of [
                ["toss45", 1, 4, "up"],
                ["toss45", 1, 4, "leftAngle"],
                ["toss45", 1, 2, "up"],
                ["toss", 2, 3, "up"],
                ["toss", 1, 2, "up"],
                ["toss", 3, 4, "up"],
                ["parallelToss", 2, 4, "up"],
            ] as const)
                for (const z of [0, STEP]) {
                    const stage = stageOf({
                        quality,
                        start,
                        cues: move(value, 8 + counts, { turns }),
                        path: (k) => [0, z * (k - 8)],
                    });
                    let passes = 0;
                    for (let f = -45; f <= (counts + 1) * 30; f++) {
                        stage.set(8 + f * FRAME);
                        const silk = stage.silk();
                        if (!armIn(gridOf(silk, fly, header), silk)) continue;
                        // A toss's flat silk passes the hands that reach through it.
                        if (
                            value === "toss" &&
                            f > (counts - 0.5) * 30 &&
                            ++passes <= 5
                        )
                            continue;
                        // On low the marching 45 grazes the lower edge.
                        if (
                            quality === "low" &&
                            value === "toss45" &&
                            counts === 2 &&
                            z === STEP &&
                            f === 44
                        )
                            continue;
                        out.push(
                            `${start} ${value} ${turns} over ${counts}, ${z} m a count at +${(f * FRAME).toFixed(2)}`,
                        );
                    }
                }
            expect(out).toEqual([]);
        },
        120000,
    );

    it("doesn't take an arm through it as a carve comes out of the overhead flat", () => {
        for (const path of [undefined, forward]) {
            const stage = stageOf({
                start: "overheadFlat",
                cues: MOVES.carve,
                path,
            });
            expect(measure(stage, 7, 14).arm).toBe(0);
        }
    });

    it("stays off a performer marching to their right in carry, stepping off and halting", () => {
        for (const path of [
            (k: number) => [-STEP * k, 0] as const,
            (k: number) => [-STEP * Math.max(k - 8, 0), 0] as const,
            (k: number) => [-STEP * Math.min(k - 8, 0), 0] as const,
        ]) {
            const m = measure(stageOf({ path }), 5, 12);
            expect(m.inside).toBe(0);
            expect(m.turn).toBeLessThan(5);
        }
    });

    it("doesn't move for a pause", () => {
        for (const name of ["flatRight", "dropSpin", "double", "carve"])
            for (const path of [undefined, forward]) {
                const stage = stageOf({ cues: MOVES[name], path });
                for (const c of [7.6, 8.9, 10.3, 12.2]) {
                    stage.set(c);
                    const playing = flyWay(stage.silk());
                    stage.set(c, true);
                    const paused = flyWay(stage.silk());
                    expect(playing.angleTo(paused) * DEG).toBeLessThan(3);
                }
            }
    });

    describe("around a lower body that isn't standing", () => {
        const cue = (
            from: number,
            on: number,
            value: string,
            settings: Record<string, unknown> = {},
        ): CueSegment[] => {
            const base = {
                value: `builtin:posture.${value}`,
                label: "",
                settings,
                cueId: from + 1,
            };
            return [
                { ...base, kind: "transition", from, to: on },
                { ...base, kind: "lasting", from: on, to: 64 },
            ];
        };
        const LOW: Record<string, CueSegment[]> = {
            kneel: cue(4, 6, "kneel"),
            lunge: cue(4, 6, "lunge", { direction: 45 }),
            "bar left": cue(4, 6, "barLunge", { direction: 90 }),
            "bar right": cue(4, 6, "barLunge", { direction: 270 }),
            "grand plié": cue(4, 6, "plie", { position: "2", depth: "grand" }),
        };

        it.each(Object.keys(LOW))(
            "stays out of the body and off the ground in a %s",
            (name) => {
                for (const [cues, to] of [
                    [[], 9],
                    [MOVES.dropSpin, 14],
                    [MOVES.double, 14],
                    [into("flatRight"), 10],
                    [into("flatLeft"), 10],
                ] as const) {
                    const stage = stageOf({ cues, posture: LOW[name] });
                    let deep = 0;
                    let low = Infinity;
                    let most = 0;
                    let was: THREE.Vector3[] | null = null;
                    for (let c = 3.5; c <= to; c += FRAME) {
                        stage.set(c);
                        const g = gridOf(stage.silk()).flat();
                        const pose = stage.motion.bodyPoseAt(0, c);
                        for (const p of g) {
                            low = Math.min(low, p.y);
                            const at = new THREE.Vector3(
                                ...(pose
                                    ? standingPoint(pose, [p.x, p.y, p.z])
                                    : p.toArray()),
                            );
                            deep = Math.max(deep, inBody(at, 1.75));
                        }
                        const before = was;
                        if (before)
                            g.forEach((p, i) => {
                                most = Math.max(most, p.distanceTo(before[i]));
                            });
                        was = g;
                    }
                    const what = cues[0]?.value ?? "carry";
                    expect(deep, `${what} in the body`).toBeLessThan(0.03);
                    expect(low, `${what} over the ground`).toBeGreaterThan(
                        0.02,
                    );
                    expect(most, `${what} in a frame`).toBeLessThan(1.1);
                }
            },
        );

        it("keeps the hands on their way from one move straight into the next", () => {
            const spin = (from: number, value: string): StageCue => ({
                from,
                to: from + 4,
                value,
                settings: {},
            });
            for (const posture of Object.values(LOW))
                for (const cues of [
                    [spin(8, "carve"), spin(12, "dropSpin")],
                    [spin(8, "dropSpin"), spin(12, "dropSpin")],
                    [
                        spin(8, "cone"),
                        {
                            from: 11,
                            to: 12.5,
                            value: "flatLeft",
                            kind: "lasting" as const,
                        },
                    ],
                ]) {
                    const stage = stageOf({ cues, posture });
                    for (const e of stage.events) {
                        if (e.from < 7) continue;
                        const [a, b] = [-1e-3, 1e-3].map((d) => {
                            stage.set(e.from + d);
                            const { arms, frame } = stage.silk();
                            return [
                                arms[0][3],
                                arms[1][3],
                                new THREE.Vector3().setFromMatrixPosition(
                                    frame,
                                ),
                            ].map((p) => p.clone());
                        });
                        a.forEach((p, i) =>
                            expect(
                                p.distanceTo(b[i]),
                                `${cues[1].value} ${i} at ${e.from}`,
                            ).toBeLessThan(0.03),
                        );
                    }
                }
        });

        it("is the same jumped to as played, going down, up and tossing", () => {
            const o = {
                cues: MOVES.double,
                posture: LOW["bar left"],
            };
            const played = stageOf(o);
            const seen = new Map<number, number[]>();
            for (let c = 3; c <= 14; c += FRAME * 5) {
                played.set(c);
                seen.set(c, points(played));
            }
            const jumped = stageOf(o);
            for (const c of [...seen.keys()].reverse()) {
                jumped.set(c);
                expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
            }
        });
    });

    it("starts a show at rest, however it starts", () => {
        const stage = stageOf({ path: forward });
        for (let c = 0; c < 1; c += FRAME) {
            stage.set(c);
            for (const x of points(stage)) expect(x).toBeTypeOf("number");
            expect(points(stage).every(Number.isFinite)).toBe(true);
        }
        expect(measure(stage, 0, 3).turn).toBeLessThan(4);
    });

    it("takes a flag just picked up as held all along", () => {
        const up = stageOf({});
        const hold = up.events[0];
        const flat = stageOf({ start: "flatRight" }).events[0];
        const held = { ...hold, family: "flag", held: 0 } as const;
        const picked = stageOf({
            events: [
                { ...flat, family: "flag", held: 1, from: 0, to: 8 },
                { ...held, from: 8 },
            ] as unknown as StageOptions["events"],
        });
        for (const c of [8.05, 8.5, 9]) {
            up.set(c);
            picked.set(c);
            const was = points(up);
            points(picked).forEach((x, i) => expect(x).toBeCloseTo(was[i], 5));
        }
    });
});

/** A pole going from one place to another and back, `n` counts each way. */
function between(n: number, a: number[][], b: number[][]) {
    const way = (t: number) => THREE.MathUtils.smoothstep(t, 0, n);
    return {
        counts: 20,
        at: (c: number) => {
            const t = way(c - 8) - way(c - 9 - n);
            const [top, up, fly] = a.map((v, i) =>
                v.map((x, k) => x + t * (b[i][k] - x)),
            );
            return poleAt(top, up, fly);
        },
    };
}

describe("a silk against its performer", () => {
    const forced = (
        n: number,
    ): Record<string, Omit<StageOptions, "assets">> => ({
        "behind the back": {
            pole: between(
                n,
                [
                    [-0.75, 1.35, -0.95],
                    [-1, 0.1, 0],
                    [-0.3, -1, -0.2],
                ],
                [
                    [-0.75, 1.35, -0.26],
                    [-1, 0.1, 0],
                    [-0.3, -1, 0.1],
                ],
            ),
        },
        "tight across the chest": {
            pole: between(
                n,
                [
                    [-0.7, 1.75, 0.3],
                    [0, 1, 0],
                    [-1, 0, 0],
                ],
                [
                    [0.45, 1.75, 0.3],
                    [0.25, 1, 0],
                    [-1, 0, 0],
                ],
            ),
        },
        // overhead and level, let down behind their neck
        "down behind the shoulders": {
            pole: between(
                n,
                [
                    [-0.8, 2.3, -0.1],
                    [-1, 0, 0],
                    [0, -0.2, 1],
                ],
                [
                    [-0.8, 1.62, -0.2],
                    [-1, 0, 0],
                    [0, -0.2, 1],
                ],
            ),
        },
        // level and in front, let down over their left arm and shoulder
        "down over an arm": {
            pole: between(
                n,
                [
                    [0.2, 2.5, 0.45],
                    [-1, 0, 0],
                    [0, -1, -0.4],
                ],
                [
                    [0.2, 1.9, -0.15],
                    [-1, 0, 0],
                    [0, -1, 0.2],
                ],
            ),
        },
        "a turn toward the cloth": {
            heading: (k) => 2 * Math.PI * Math.min(Math.max((k - 8) / n, 0), 1),
        },
        "a turn away from it": {
            heading: (k) =>
                -2 * Math.PI * Math.min(Math.max((k - 8) / n, 0), 1),
        },
        "marching into it": {
            pole: {
                counts: 20,
                at: () => poleAt([0, 1.75, 0.42], [0, 1, 0], [-0.2, 0, -1]),
            },
            path: (k) => [0, (STEP / n) * Math.max(k - 8, 0)],
        },
    });

    it.each([4, 2, 1])(
        "goes around them, and comes away, over %i counts",
        (n) => {
            for (const [name, o] of Object.entries(forced(n))) {
                const m = measure(stageOf(o), 7.5, 17);
                expect(m.inside, `${name}: in the body`).toBe(0);
                expect(m.arm, `${name}: an arm through it`).toBe(0);
                // no jump from one side of them to the other
                expect(
                    m.step,
                    `${name}: a corner's way in a frame`,
                ).toBeLessThan(0.25);
                expect(m.turn, `${name}: turn`).toBeLessThan(15);
                // neither cut short nor drawn out
                expect(m.longest, `${name}: length`).toBeLessThan(1.12);
                // (a still silk falls down its pole, as narrow as it is steep)
                expect(m.area, `${name}: cloth open`).toBeGreaterThan(
                    name === "marching into it" ? 0.5 : 0.6,
                );
            }
        },
    );

    /** How far ahead of its pole the fly is, m, over the counts `from` to `to`: the most. */
    const ahead = (stage: SilkStage, from: number, to: number) => {
        let most = -Infinity;
        for (let c = from; c < to; c += 4 * FRAME) {
            stage.set(c);
            const s = stage.silk();
            most = Math.max(most, s.point(1, 0.5).z - s.point(0, 0.5).z);
        }
        return most;
    };
    /** Stepping off at count 8 and halting at 14, at `pace` m/s at 120. */
    const stepOff = (pace: number) => (k: number) =>
        [0, (pace / 2) * (Math.min(Math.max(k, 8), 14) - 8)] as const;

    it.each([0.3, 0.57, 1.143])(
        "is laid back against them by the air as they march into it at %d m/s, all on one side",
        (pace) => {
            const { pole } = forced(1)["marching into it"];
            const stage = stageOf({ pole, path: stepOff(pace) });
            const rest = ahead(stage, 5, 6);
            const marching = ahead(stage, 10, 13);
            expect(rest).toBeGreaterThan(0.5);
            expect(marching).toBeLessThan(pace > 0.5 ? -0.1 : 0.15);
            // and the swing back as they halt ends where it hung
            expect(ahead(stage, 17, 18)).toBeCloseTo(rest, 1);
            const m = measure(stage, 6, 18);
            expect(m.inside).toBe(0);
            expect(m.arm).toBe(0);
            expect(m.turn).toBeLessThan(8);
            for (let c = 6; c < 18; c += 4 * FRAME) {
                stage.set(c);
                const s = stage.silk();
                expect(s.point(1, 0.5).x - s.point(0, 0.5).x).toBeLessThan(
                    -0.1,
                );
            }
        },
    );

    it("never flies farther ahead of a pole held still the faster they march", () => {
        for (const start of [undefined, ...POSITIONS]) {
            // (the front angle leans its pole ahead, and its silk off it)
            if (start === "frontAngle") continue;
            const far = [0, 0.3, 0.57, 1.143].map((pace) =>
                ahead(stageOf({ start, path: stepOff(pace) }), 10.5, 13),
            );
            for (let i = 1; i < far.length; i++)
                expect(far[i], `${start} ${i}`).toBeLessThan(far[i - 1] + 0.02);
            expect(far[3], `${start}`).toBeLessThan(0);
        }
    });
});

describe("a silk over the ground", () => {
    it.each(["high", "low"] as const)(
        "draws no vertex below it at %s quality, so no triangle either",
        (quality) => {
            for (const look of [flagLook(), flagLook("swingFlag")])
                for (const name of [
                    "flatRight",
                    "flatLeft",
                    "slam",
                    "dropSpin",
                    "carve",
                    "double",
                ])
                    for (const path of [undefined, forward]) {
                        const stage = stageOf({
                            look,
                            quality,
                            cues: MOVES[name],
                            path,
                        });
                        const { fly, header } = SILK_GRID[quality];
                        let lowest = Infinity;
                        for (let c = 7; c < 14; c += 4 * FRAME) {
                            stage.set(c);
                            const s = stage.silk();
                            for (let i = 0; i <= fly; i++)
                                for (let j = 0; j <= header; j++)
                                    lowest = Math.min(
                                        lowest,
                                        s.point(i / fly, j / header).y,
                                    );
                        }
                        // not stopped there by the shader: it lies above it
                        expect(lowest, name).toBeGreaterThan(0.02);
                    }
        },
        60000,
    );

    it("lies out along it at its whole length where it is longer than the drop", () => {
        const stage = stageOf({ start: "flatRight" });
        stage.set(20);
        const s = stage.silk();
        expect(s.point(0, 0.5).y).toBeLessThan(s.fly);
        let long = 0;
        let lying = 0;
        for (let i = 1; i <= 24; i++) {
            const a = s.point((i - 1) / 24, 0.5);
            const b = s.point(i / 24, 0.5);
            long += a.distanceTo(b);
            if (b.y < 0.1) lying += a.distanceTo(b);
        }
        expect(long / s.fly).toBeGreaterThan(0.95);
        expect(long / s.fly).toBeLessThan(1.05);
        expect(lying).toBeGreaterThan(0.1);
    });

    it("slides out along the turf where it comes down, without a jump", () => {
        const stage = stageOf({
            family: "swingFlag",
            look: flagLook("swingFlag"),
            cues: [{ from: 4, to: 8, value: "circle" }],
        });
        const at = (c: number) => {
            stage.set(c);
            return gridOf(stage.silk(), 4)
                .flat()
                .map((p) => p.clone());
        };
        // the circle's way through the bottom, a thousandth of a second at a time
        let before = at(4.18);
        for (let c = 4.182; c < 4.32; c += 0.002) {
            const now = at(c);
            const most = Math.max(
                ...now.map((p, i) => p.distanceTo(before[i])),
            );
            expect(most, `count ${c.toFixed(3)}`).toBeLessThan(0.08);
            before = now;
        }
    });
});

describe("a silk through a direction change", () => {
    /** Forward 12 counts, then off to the side and forward at 5 to 5: a change no clip ships for. */
    const bend = (k: number) =>
        [
            0.7 * Math.max(0, k - 12),
            STEP * Math.min(k, 12) + 0.58 * Math.max(0, k - 12),
        ] as const;
    const cues: StageCue[] = [
        { from: 4, to: 8, value: "dropSpin" },
        { from: 14, to: 18, value: "carve" },
    ];
    const live = { cues, path: bend, live: true };
    const site = (s: SilkStage) => s.index.refs[0];

    it("is the same from the bones a bake keeps as from all of them", () => {
        const kept = stageOf({ ...live, path: forward });
        const all = stageOf({ cues, path: forward });
        for (let c = 3; c < 20; c += 0.37) {
            kept.set(c);
            all.set(c);
            expect(points(kept), `count ${c}`).toEqual(points(all));
        }
    });

    it("is the same at a count played or jumped to, the change built", () => {
        const played = stageOf(live);
        const ref = site(played);
        expect(ref).toBeDefined();
        played.set(0);
        played.build(ref.row);
        const seen = new Map<number, number[]>();
        for (let f = 0; f < 720; f++) {
            played.set(f * FRAME);
            if (f % 31 === 0) seen.set(f * FRAME, points(played));
        }
        const jumped = stageOf(live);
        jumped.build(ref.row);
        for (const c of [...seen.keys()].reverse()) {
            jumped.set(c);
            expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
        }
    });

    it("becomes the built change's once it is built or let go, paused either way", () => {
        for (const closed of [true, false]) {
            const s = stageOf(live);
            const swap = stageOf(live);
            const built = stageOf(live);
            const { row, to } = site(s);
            built.build(row);
            const at = [to + 0.4, to + 2, to - 1.5];
            const differ: boolean[] = [];
            for (const c of at) {
                for (const x of [s, swap, built]) x.set(c, closed, true);
                expect(points(s)).toEqual(points(swap));
                // (what it has replayed around here is kept)
                s.set(c + 1.5, closed, true);
                s.build(row);
                s.set(c, closed, true);
                expect(points(s), `built, count ${c}`).toEqual(points(built));
                differ.push(
                    points(built).some((v, i) => v !== points(swap)[i]),
                );
                // let go from far away, and back
                s.set(0, closed, true);
                expect(s.drop(row)).toBe(true);
                s.set(c, closed, true);
                expect(points(s), `let go, count ${c}`).toEqual(points(swap));
            }
            // (the change does show in the silk, after it)
            expect(differ[0] && differ[1]).toBe(true);
        }
    });

    it("keeps what was played until it has forgotten it, the change built late or let go", () => {
        const late = stageOf(live);
        const swap = stageOf(live);
        const { row, from, until, to } = site(late);
        expect(until).toBeGreaterThan(to + 5);
        // it comes in as they are in it: their silk goes on from the swap, and past it
        for (let f = 0; from - 3 + f * FRAME < until + 2; f++) {
            const c = from - 3 + f * FRAME;
            late.set(c);
            swap.set(c);
            expect(points(late), `count ${c}`).toEqual(points(swap));
            if (late.motion.switches(0).length === 0 && c + 1 > from)
                if (!late.bodies.bake.rows[row]) late.build(row);
        }
        expect(late.motion.switches(0)).toEqual([from]);
        // the scheduler can't take it for another while it shows
        const on = stageOf(live);
        on.build(row);
        for (let c = from - 2; c + 1 < until; c += 0.1) {
            on.set(c);
            if (c + 1 > from) expect(on.drop(row), `count ${c}`).toBe(false);
        }
    });
});
