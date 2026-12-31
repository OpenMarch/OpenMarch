import { describe, expect, it } from "vitest";
import {
    BODY_WORK_CLIP,
    bodyWorkAt,
    SWAY_CLIP,
} from "@/view3d/core/guard/bodyWork";
import type { HornEvent } from "../hornChannel";
import { legPoseAt, legRowsOf, planLowerBody } from "../lowerBody";
import type { MarcherPlan } from "../planner";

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
