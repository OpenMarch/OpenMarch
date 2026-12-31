import { describe, expect, it } from "vitest";
import {
    GUARD_FAMILIES,
    holdOf,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { frameOf, toBody } from "../frame";
import { CLEAR, lowered, loweredEvents, readPath } from "../lowered";
import { balancePoint, poseOfHold } from "../pose";
import { airCounts, changeSample, moveSpan, sampleMove } from "../sample";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import {
    carriedBy,
    poseBetween,
    poseOf,
} from "@/view3d/core/marchers/postures";
import type { PostureMove } from "@/view3d/core/marchers/posturePlan";

const LOW = [
    "demi0",
    "grand1",
    "kneel0l",
    "kneel270r",
    "lunge90l",
    "lunge180r",
    "bar0l",
    "bar90l",
    "bar180r",
    "bar270r",
];
const FAMILIES = Object.keys(GUARD_FAMILIES) as GuardFamilyId[];
const ENDS: Record<GuardFamilyId, readonly number[]> = {
    flag: [-0.6, 1.23],
    rifle: [-0.3, 0.62],
    sabre: [-0.2, 0.75],
    swingFlag: [-0.06, 1.26],
    doubleSwingFlag: [-0.06, 1.26],
};
const refs = (f: GuardFamilyId) =>
    ["up", ...Object.keys(GUARD_FAMILIES[f].positions)] as HoldRef[];
type Held = ReturnType<typeof lowered>[number];
const lowest = (f: GuardFamilyId, h: Held, pose: ReturnType<typeof poseOf>) =>
    Math.min(
        ...ENDS[f].map(
            (z) => carriedBy(pose, toBody(frameOf(h.instrument), [0, 0, z]))[1],
        ),
    );
/** A move's samples from its prep on, 30 a count, and where it is in the air. */
function samplesOf(f: GuardFamilyId, id: string, length: number) {
    const move = GUARD_FAMILIES[f].moves[id];
    const ctx = {
        length,
        from: holdOf(f, "up"),
        to: holdOf(f, (move.ends ?? "up") as HoldRef),
        turns: 2,
    };
    const { lead, total } = moveSpan(move, length);
    const n = Math.ceil(total * 30);
    const samples = Array.from({ length: n + 1 }, (_, i) =>
        sampleMove(move, ctx, i / 30 - lead),
    );
    const air = move.air
        ? ([lead * 30, (lead + airCounts(move, length)) * 30] as const)
        : null;
    return { samples, air };
}

describe("equipment over a lowered body", () => {
    it.each(FAMILIES)("keeps a %s held clear of the ground", (f) => {
        for (const p of LOW)
            for (const ref of refs(f)) {
                const hold = holdOf(f, ref);
                const [h] = lowered(f, [{ hold, on: poseOfHold(hold).on }], p);
                expect(
                    lowest(f, h, poseOf(p)),
                    `${ref} in ${p}`,
                ).toBeGreaterThan(CLEAR - 0.01);
            }
    });

    it.each(FAMILIES)(
        "keeps a %s clear on the way down, held or changing",
        (f) => {
            const [a, ...rest] = refs(f);
            for (const p of LOW)
                for (const b of [a, ...rest]) {
                    const from = holdOf(f, a);
                    const to = holdOf(f, b);
                    const samples = Array.from({ length: 31 }, (_, i) =>
                        changeSample(from, to, i / 30),
                    );
                    const out = lowered(
                        f,
                        samples,
                        readPath(`stand~${p}@0+1`)!,
                    );
                    out.forEach((h, i) =>
                        expect(
                            lowest(f, h, poseBetween("stand", p, i / 30)),
                            `${b} into ${p} at ${i}`,
                        ).toBeGreaterThan(CLEAR - 0.01),
                    );
                }
        },
    );

    it.each(FAMILIES)("keeps every move of a %s clear", (f) => {
        for (const id of Object.keys(GUARD_FAMILIES[f].moves))
            for (const p of LOW) {
                const { samples, air } = samplesOf(f, id, 4);
                const out = lowered(f, samples, p, air, true);
                out.forEach((h, i) => {
                    // no lower than it is standing, or clear
                    const was = lowest(f, samples[i].hold, poseOf("stand"));
                    expect(
                        lowest(f, h, poseOf(p)),
                        `${id} in ${p} at ${i}`,
                    ).toBeGreaterThan(Math.min(was, CLEAR) - 0.01);
                });
            }
    });

    it("moves a held piece smoothly, sample to sample", () => {
        for (const f of FAMILIES)
            for (const id of Object.keys(GUARD_FAMILIES[f].moves))
                for (const p of LOW) {
                    const { samples, air } = samplesOf(f, id, 4);
                    const out = lowered(f, samples, p, air, true);
                    const y = (hs: readonly Held[], i: number) =>
                        frameOf(hs[i].instrument).o[1];
                    const own = samples.map((s) => s.hold);
                    for (let i = 1; i < out.length; i++) {
                        const extra =
                            y(out, i) -
                            y(own, i) -
                            (y(out, i - 1) - y(own, i - 1));
                        expect(
                            Math.abs(extra),
                            `${id} in ${p} at ${i}`,
                        ).toBeLessThan(0.05);
                    }
                }
    });

    it("a toss thrown standing and caught in a kneel falls on one arc", () => {
        const { samples, air } = samplesOf("rifle", "rifle.toss", 4);
        const last = samples.length - 1;
        const [a, b] = air!;
        // the body goes down in the middle of the air
        const at = (a + (b - a) * 0.4) / last;
        const over = ((b - a) * 0.4) / last;
        const out = lowered(
            "rifle",
            samples,
            readPath(`stand~kneel0l@${at}+${over}`)!,
            air,
            true,
        );
        const balance = GUARD_FAMILIES.rifle.moves["rifle.toss"].air!.balance;
        const height = out.map((h, i) => {
            const u = (i / last - at) / over;
            return carriedBy(
                poseBetween("stand", "kneel0l", u),
                balancePoint(frameOf(h.instrument), balance),
            )[1];
        });
        const speeds = [];
        for (let i = Math.ceil(a) + 2; i < Math.floor(b) - 1; i++)
            speeds.push(height[i + 1] - 2 * height[i] + height[i - 1]);
        // one gravity all the way
        const mean = speeds.reduce((x, y) => x + y, 0) / speeds.length;
        expect(mean).toBeLessThan(0);
        for (const s of speeds) expect(Math.abs(s - mean)).toBeLessThan(0.002);
        // and into the hands of somebody kneeling
        const standing = balancePoint(
            frameOf(samples[Math.round(b)].hold.instrument),
            balance,
        )[1];
        expect(standing - height[Math.round(b)]).toBeGreaterThan(0.3);
    });
});

const down: PostureMove = { from: 6, to: 8, out: "stand", into: "kneel0l" };
const up: PostureMove = { from: 14, to: 16, out: "kneel0l", into: "stand" };
const still = (from: number, state = "up"): HornEvent =>
    ({ from, to: from, state, fromState: null }) as HornEvent;

describe("a channel's events under postures", () => {
    it("are the same list for somebody who only stands", () => {
        const events = [still(0)];
        expect(loweredEvents(events, "flag", [])).toBe(events);
    });

    it("cuts a hold where the body goes down and comes up", () => {
        const out = loweredEvents([still(0)], "flag", [down, up]);
        expect(out.map((e) => [e.from, e.to, e.body])).toEqual([
            [0, 0, undefined],
            [6, 8, "stand~kneel0l@0+1"],
            [8, 8, "kneel0l"],
            [14, 16, "kneel0l~stand@0+1"],
            [16, 16, undefined],
        ]);
    });

    it("leaves other instruments alone", () => {
        const events = [still(0)];
        expect(loweredEvents(events, "trumpet", [down])).toEqual(events);
    });

    it("takes a hold that starts partway down from there", () => {
        const out = loweredEvents([still(0), still(7)], "flag", [down, up]);
        expect(out.map((e) => [e.from, e.to, e.body])).toEqual([
            [0, 0, undefined],
            [6, 7, "stand~kneel0l@0+2"],
            [7, 8, "stand~kneel0l@-1+2"],
            [8, 8, "kneel0l"],
            [14, 16, "kneel0l~stand@0+1"],
            [16, 16, undefined],
        ]);
    });
});
