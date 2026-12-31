import { describe, expect, it } from "vitest";
import {
    carriedBy,
    footPoints,
    hipOf,
    isPosture,
    isRond,
    LEGS,
    poseBetween,
    poseOf,
    poseThrough,
    postureOf,
    rondOf,
    standingPoint,
    type BodyPose,
    type Rond,
    type Side,
} from "../postures";

const DEG = Math.PI / 180;
const SIDES = ["left", "right"] as const;
const of = (value: string, settings: Record<string, unknown> = {}) =>
    postureOf(`builtin:posture.${value}`, settings);
const RONDS = ["Out", "In"].flatMap((way) =>
    ["Ground", "Air"].flatMap((height) =>
        ["l", "r"].map((leg) => `rond${way}${height}${leg}` as Rond),
    ),
);
const legLength = (pose: BodyPose, side: Side) => {
    const hip = hipOf(pose, side);
    const { ankle } = footPoints(pose[side], side);
    return Math.hypot(...hip.map((h, a) => h - ankle[a]));
};

describe("what a Lower body cue asks for", () => {
    it("reads each value's defaults", () => {
        expect(postureOf(null)).toBe("stand");
        expect(of("neutral")).toBe("stand");
        expect(of("position")).toBe("pos1");
        expect(of("plie")).toBe("demi0");
        expect(of("lunge")).toBe("lunge90l");
        expect(of("barLunge")).toBe("bar90l");
        expect(of("kneel")).toBe("kneel0l");
    });

    it("stands for a value it doesn't know", () => {
        expect(of("handstand")).toBe("stand");
        expect(postureOf("custom:12")).toBe("stand");
    });

    it("has every dance position, with a front foot in third to fifth", () => {
        const all = (value: string, foot: string, more = {}) =>
            ["1", "2", "3", "4", "5", "6"].map((position) =>
                of(value, { position, foot, ...more }),
            );
        expect(all("position", "right")).toEqual([
            "pos1",
            "pos2",
            "pos3r",
            "pos4r",
            "pos5r",
            "pos6",
        ]);
        expect(all("plie", "left", { depth: "grand" })).toEqual([
            "grand1",
            "grand2",
            "grand3l",
            "grand4l",
            "grand5l",
            "grand6",
        ]);
    });

    it("takes a direction all the way round, onto the foot on that side", () => {
        const to = (direction: unknown, foot?: string) =>
            of("lunge", { direction, foot });
        expect(to(0)).toBe("lunge0l");
        expect(to(135)).toBe("lunge135l");
        expect(to(180)).toBe("lunge180r");
        expect(to(270)).toBe("lunge270r");
        expect(to(270, "left")).toBe("lunge270l");
        expect(to(270, "auto")).toBe("lunge270r");
        // round again, the other way, between steps, and as text
        expect(to(450)).toBe("lunge90l");
        expect(to(-90)).toBe("lunge270r");
        expect(to(358)).toBe("lunge0l");
        expect(to(47)).toBe("lunge45l");
        expect(to("45")).toBe("lunge45l");
        for (const bad of ["", "left", null, Number.NaN, Infinity])
            expect(to(bad)).toBe("lunge90l");
    });

    it("reads a rond de jambe, which is not a posture", () => {
        const rond = "builtin:posture.rondDeJambe";
        expect(rondOf(rond)).toBe("rondOutGroundl");
        expect(
            rondOf(rond, { way: "inward", height: "air", foot: "right" }),
        ).toBe("rondInAirr");
        expect(rondOf("builtin:posture.lunge")).toBeNull();
        expect(postureOf(rond)).toBe("stand");
        expect(RONDS.every(isRond)).toBe(true);
        expect(RONDS.some(isPosture)).toBe(false);
    });
});

describe("turnout", () => {
    it("is kept in every dance position, plié and lunge, and through a rond", () => {
        const least = (poses: BodyPose[]) =>
            Math.min(...poses.flatMap((p) => [p.left.yaw, -p.right.yaw])) / DEG;
        const all = ["pos", "demi", "grand"].flatMap((k) =>
            ["1", "2", "3l", "4r", "5l"].map((n) => k + n),
        );
        const lunges = ["lunge", "bar"].flatMap((k) =>
            [0, 45, 90, 135].map((d) => `${k}${d}l`),
        );
        expect(least([...all, ...lunges].map((p) => poseOf(p)))).toBeCloseTo(
            45,
        );
        for (const rond of RONDS)
            for (let u = 0; u <= 1; u += 0.05)
                expect(least([poseThrough(rond, u)])).toBeGreaterThan(44.9);
        // on the way from one to another too
        for (let u = 0; u <= 1; u += 0.05)
            expect(least([poseBetween("grand2", "pos5l", u)])).toBeCloseTo(62);
    });
});

describe("a lunge's direction", () => {
    it("is the way the foot goes, all the way round", () => {
        for (let d = 0; d < 360; d += 15) {
            const p = of("lunge", { direction: d });
            const side: Side = p.endsWith("l") ? "left" : "right";
            const foot = poseOf(p)[side];
            const went = Math.atan2(foot.x, foot.z - LEGS.ankle[2]) / DEG;
            const off = Math.abs(((went - d + 540) % 360) - 180);
            expect(off, p).toBeLessThan(5);
            // and the other foot doesn't slide
            const other = side === "left" ? "right" : "left";
            expect(poseOf(p)[other]).toEqual(poseOf("stand")[other]);
        }
    });

    it("mirrors from side to side", () => {
        const a = poseOf("bar45l");
        const b = poseOf("bar315r");
        expect(b.hips[0]).toBeCloseTo(-a.hips[0], 9);
        expect(b.hips[2]).toBeCloseTo(a.hips[2], 9);
        expect(b.lean[0]).toBeCloseTo(-a.lean[0], 9);
        expect(b.right.x).toBeCloseTo(-a.left.x, 9);
    });
});

describe("the way between two shapes", () => {
    it("is the same backward, and starts and ends in them", () => {
        for (const [a, b] of [
            ["stand", "kneel90l"],
            ["bar200r", "grand4l"],
        ]) {
            expect(poseBetween(a, b, 0)).toEqual(poseOf(a));
            expect(poseBetween(a, b, 1)).toEqual(poseOf(b));
            expect(poseBetween(a, b, 0.25)).toEqual(poseBetween(b, a, 0.75));
        }
    });
});

describe("a rond de jambe", () => {
    const places = Array.from({ length: 101 }, (_, i) => i / 100);

    it.each(RONDS)("%s starts and ends standing, without a jump", (rond) => {
        const poses = places.map((u) => poseThrough(rond, u));
        expect(poses[0]).toEqual(poseOf("stand"));
        expect(poses.at(-1)).toEqual(poseOf("stand"));
        for (const side of SIDES) {
            const at = poses.map((p) => footPoints(p[side], side));
            for (let i = 1; i < at.length; i++)
                for (const j of ["ankle", "ball"] as const)
                    expect(
                        Math.hypot(
                            ...at[i][j].map((x, a) => x - at[i - 1][j][a]),
                        ),
                        `${side} ${j} at ${places[i]}`,
                    ).toBeLessThan(0.065);
        }
    });

    it.each(RONDS)(
        "%s keeps both legs straight and the other foot down",
        (r) => {
            const works: Side = r.endsWith("l") ? "left" : "right";
            const stands = works === "left" ? "right" : "left";
            for (const u of places) {
                const pose = poseThrough(r, u);
                expect(legLength(pose, works)).toBeGreaterThan(
                    LEGS.reach * 0.98,
                );
                expect(legLength(pose, stands)).toBeGreaterThan(
                    LEGS.reach * 0.98,
                );
                expect(pose[stands]).toEqual(poseOf("stand")[stands]);
            }
        },
    );

    it.each(RONDS)("%s points the foot down the line of the shin", (rond) => {
        const side: Side = rond.endsWith("l") ? "left" : "right";
        for (let u = 0.24; u <= 0.76; u += 0.02) {
            const pose = poseThrough(rond, u);
            const hip = hipOf(pose, side);
            const { ankle, ball } = footPoints(pose[side], side);
            const way = (a: readonly number[], b: readonly number[]) => {
                const d = a.map((x, i) => b[i] - x);
                return d.map((x) => x / Math.hypot(...d));
            };
            const [leg, foot] = [way(hip, ankle), way(ankle, ball)];
            const on = leg.reduce((sum, x, i) => sum + x * foot[i], 0);
            expect(Math.acos(Math.min(on, 1)) / DEG, `${u}`).toBeLessThan(10);
        }
    });

    it("goes front, side and back outward, and back to front inward", () => {
        const foot = (rond: Rond, u: number) => poseThrough(rond, u).left;
        for (const h of ["Ground", "Air"] as const) {
            expect(foot(`rondOut${h}l`, 0.22).z).toBeGreaterThan(0.25);
            expect(foot(`rondOut${h}l`, 0.5).x).toBeGreaterThan(0.25);
            expect(foot(`rondOut${h}l`, 0.78).z).toBeLessThan(-0.15);
            for (const u of places)
                expect(poseThrough(`rondIn${h}l`, u)).toEqual(
                    poseThrough(`rondOut${h}l`, 1 - u),
                );
        }
        // higher in the air
        const up = (rond: Rond) => footPoints(foot(rond, 0.5), "left").ankle[1];
        expect(up("rondOutAirl")).toBeGreaterThan(up("rondOutGroundl") + 0.05);
    });
});

describe("the body the legs carry", () => {
    it("carries a point there and back", () => {
        const pose = poseBetween("kneel30l", "bar200r", 0.6);
        const at = [0.3, 1.4, -0.2] as const;
        const back = standingPoint(pose, carriedBy(pose, [...at]));
        back.forEach((x, a) => expect(x).toBeCloseTo(at[a], 9));
        expect(carriedBy(poseOf("stand"), [...at])).toEqual([...at]);
    });
});
