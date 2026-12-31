import { describe, expect, it } from "vitest";
import {
    BODY_WORK_CLIP,
    bodyWorkAt,
    SWAY_CLIP,
} from "@/view3d/core/guard/bodyWork";
import type { CueSegment } from "@openmarch/core";
import type { HornEvent } from "../hornChannel";
import {
    bodyOfLegs,
    changeRow,
    legPoseAt,
    legRowsOf,
    planLowerBody,
    postureOfRow,
    postureRow,
    rondRow,
} from "../lowerBody";
import type { MarcherPlan } from "../planner";
import { poseBetween, poseOf, poseThrough } from "../postures";

/** 120 bpm */
const seconds = (count: number) => count * 0.5;
const LEAD = 1;

const toss: HornEvent = {
    from: 4.5,
    to: 8,
    state: "up",
    fromState: "up",
    work: { move: "rifle.toss", release: 6, length: 2, nudge: 0, turns: 4 },
};
const circle: HornEvent = {
    from: 20,
    to: 29,
    state: "up",
    fromState: "up",
    work: { move: "swing.circle", release: 20, length: 8, nudge: 0 },
};
const still: HornEvent = { from: 0, to: 40, state: "up", fromState: null };

const event = (kind: "rest" | "loop", count: number, clip = "attention") =>
    ({ kind, count, clip }) as unknown as MarcherPlan["events"][number];
const legs = planLowerBody([toss], "rifle", seconds)!;
const at = (events: MarcherPlan["events"], index: number, count: number) =>
    legPoseAt(legs, events, index, count + LEAD, LEAD);

describe("planning a performer's legs", () => {
    it("has nothing for a performer whose arms ask nothing of the legs", () => {
        expect(planLowerBody([], null, seconds)).toBeNull();
        expect(planLowerBody([still], "flag", seconds)).toBeNull();
    });

    it("names the rows it plays", () => {
        expect(legRowsOf(legs)).toEqual([BODY_WORK_CLIP]);
        const swung = planLowerBody([circle], "swingFlag", seconds)!;
        expect(legRowsOf(swung)).toEqual([SWAY_CLIP]);
    });
});

describe("the legs at a count", () => {
    const standing = [event("rest", 0)];

    it("does a standing performer's body work, on the show's own clock", () => {
        const pose = at(standing, 0, 5.4)!;
        expect(pose.row).toBe(BODY_WORK_CLIP);
        expect(pose.at).toBeGreaterThan(0.3);
        expect(pose.at).toBeCloseTo(bodyWorkAt(legs.work, 5.4).at, 9);
        expect(at(standing, 0, 1)).toBeNull();
    });

    it("leaves a marching performer's legs, and any other rest's, alone", () => {
        expect(at([event("loop", 0, "8to5")], 0, 5.4)).toBeNull();
        expect(at([event("rest", 0, "marktime")], 0, 5.4)).toBeNull();
    });

    it("eases out as the performer steps off, and in as they come to rest", () => {
        const full = at(standing, 0, 5.4)!.at;
        const off = [event("rest", 0), event("loop", 5.4 + LEAD + 0.25)];
        expect(at(off, 0, 5.4)!.at).toBeCloseTo(full / 2, 6);
        const on = [event("loop", 0), event("rest", 5.4 + LEAD - 0.25)];
        expect(at(on, 1, 5.4)!.at).toBeCloseTo(full / 2, 6);
        // one rest behind another is one stand
        const two = [event("rest", 0), event("rest", 5.4 + LEAD)];
        expect(at(two, 1, 5.4)!.at).toBeCloseTo(full, 9);
    });
});

describe("the row of a posture", () => {
    it("says the body in it at each place", () => {
        const at = (row: string, place: number) =>
            postureOfRow(row)!.poseAt(place);
        expect(at(postureRow("kneel0l"), 0.5)).toEqual(poseOf("kneel0l"));
        expect(at(postureRow("demi0"), 1)).toEqual(poseOf("demi0", 1));
        const { row, back } = changeRow("lunge90l", "stand");
        expect(back).toBe(true);
        expect(row).toBe("posture.stand~lunge90l");
        expect(at(row, 0.4)).toEqual(poseBetween("stand", "lunge90l", 0.4));
        expect(at(rondRow("rondInAirr"), 0.4)).toEqual(
            poseThrough("rondInAirr", 0.4),
        );
        expect(postureOfRow("posture.bar45l-h090")!.suffix).toBe("-h090");
    });

    it("isn't any other row", () => {
        for (const name of [
            "attention",
            "attention-h090",
            BODY_WORK_CLIP,
            "posture.split",
            "posture.stand~split",
            "posture.rondInAirr~stand",
        ])
            expect(postureOfRow(name), name).toBeNull();
    });
});

describe("the legs under Lower body cues", () => {
    const cue = (
        from: number,
        on: number,
        value: string,
        to = 40,
    ): CueSegment[] => {
        const base = {
            value: `builtin:posture.${value}`,
            label: "",
            settings: {},
            cueId: from + 1,
        };
        return [
            { ...base, kind: "transition", from, to: on },
            { ...base, kind: "lasting", from: on, to },
        ];
    };
    const standing = [event("rest", 0)];
    const under = (
        segments: CueSegment[],
        events = standing,
        played: HornEvent[] = [],
        family: "rifle" | "swingFlag" | null = null,
    ) => {
        const plan = planLowerBody(played, family, seconds, {
            segments,
            events,
            lead: LEAD,
        });
        const pose = (count: number) => {
            const i = events.findLastIndex((e) => e.count <= count + LEAD);
            return legPoseAt(plan!, events, Math.max(i, 0), count + LEAD, LEAD);
        };
        return { plan, pose };
    };

    it("has nothing for a performer who only stands", () => {
        expect(under([]).plan).toBeNull();
        expect(under(cue(4, 6, "neutral")).plan).toBeNull();
    });

    it("goes down on the show's clock with nothing in the hands", () => {
        const { plan, pose } = under(cue(4, 6, "kneel"));
        expect(legRowsOf(plan!)).toEqual([
            "posture.stand~kneel0l",
            "posture.kneel0l",
        ]);
        expect(pose(3.9)).toBeNull();
        expect(pose(5)).toEqual({ row: "posture.stand~kneel0l", at: 0 });
        expect(pose(6)).toEqual({ row: "posture.kneel0l", at: 0 });
        expect(bodyOfLegs(pose(6)!)).toEqual(poseOf("kneel0l"));
    });

    it("moves the hips without a jump, down, across, up and stepping off", () => {
        const events = [
            event("rest", 0),
            event("loop", 20 + LEAD, "8to5"),
            event("rest", 28 + LEAD),
        ];
        const { pose } = under(
            [...cue(4, 6, "lunge", 10), ...cue(10, 12, "barLunge")],
            events,
        );
        const hips = (c: number) => {
            const legs = pose(c);
            return (legs && bodyOfLegs(legs)?.hips) ?? [0, 0, 0];
        };
        for (let c = 1; c < 38; c += 1 / 32) {
            const [a, b] = [hips(c), hips(c + 1 / 32)];
            expect(
                Math.hypot(...a.map((x, i) => x - b[i])),
                `count ${c}`,
            ).toBeLessThan(0.05);
        }
        // up by the step off, and down again after the halt
        expect(hips(20)).toEqual([0, 0, 0]);
        expect(hips(24)).toEqual([0, 0, 0]);
        expect(hips(32)[0]).toBeGreaterThan(0.2);
    });

    it("works a toss from the posture, and doesn't sway in one", () => {
        const { pose } = under(cue(1, 3, "plie"), standing, [toss], "rifle");
        expect(pose(5.4)!.row).toBe("posture.demi0");
        expect(pose(5.4)!.at).toBeGreaterThan(0.3);
        expect(pose(12)).toEqual({ row: "posture.demi0", at: 0 });
        const swung = under(
            cue(14, 16, "lunge"),
            standing,
            [circle],
            "swingFlag",
        );
        for (let c = 20; c < 29; c += 0.25)
            expect(swung.pose(c)).toEqual({ row: "posture.lunge90l", at: 0 });
    });

    it("plays a rond de jambe once through", () => {
        const { plan, pose } = under([
            {
                value: "builtin:posture.rondDeJambe",
                label: "",
                settings: { height: "air", foot: "right" },
                cueId: 1,
                kind: "momentary",
                from: 8,
                to: 12,
            },
        ]);
        expect(legRowsOf(plan!)).toEqual(["posture.rondOutAirr"]);
        expect(pose(7.9)).toBeNull();
        expect(pose(10)).toEqual({ row: "posture.rondOutAirr", at: 0 });
        expect(pose(12)).toBeNull();
    });
});
