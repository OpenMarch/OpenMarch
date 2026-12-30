// The eyes follow a toss by its height (docs/3d/guard/README.md, "Body work").
import { describe, expect, it } from "vitest";
import { HEAD_UP } from "../../instruments/arm";
import {
    NECK_TRACK_SHARE,
    TRACK_MAX,
    trackedHead,
    trackPitch,
    trackShare,
} from "../eyes";
import { GUARD_FAMILIES, holdOf } from "../index";
import type { GuardMove } from "../move";
import { HANDS_EARLY, sampleMove, type MoveContext } from "../sample";

const TOSSES = Object.values(GUARD_FAMILIES)
    .flatMap((f) => Object.values(f.moves))
    .filter((m) => m.kind === "toss");

/** The toss's head over its whole row, every 60th of a count. */
function heads(move: GuardMove, turns: number, length: number) {
    const ctx: MoveContext = {
        length,
        turns,
        from: holdOf(move.family, "up"),
        to: holdOf(move.family, move.ends ?? "up"),
    };
    const out: { t: number; pitch: number; neck: number; inAir: boolean }[] =
        [];
    for (let i = -Math.round(move.lead * 60); i <= length * 60 + 30; i++) {
        const t = i / 60;
        const s = sampleMove(move, ctx, t);
        const h = s.hold.head;
        out.push({
            t,
            pitch: h?.pitch ?? HEAD_UP.pitch,
            neck: h?.neck ?? 0,
            inAir: s.inAir,
        });
    }
    return out;
}

const rifleToss = GUARD_FAMILIES.rifle.moves["rifle.toss"];
const flagToss = GUARD_FAMILIES.flag.moves["flag.toss"];

describe("the eyes follow a toss by its height", () => {
    it("scales with the toss's peak: a 1 barely lifts, a 6 tracks near the top of the range", () => {
        const top = (turns: number, length: number) =>
            Math.max(...heads(rifleToss, turns, length).map((h) => h.pitch));
        const one = top(1, 1);
        const four = top(4, 2);
        const six = top(6, 3);
        expect(one - HEAD_UP.pitch).toBeGreaterThan(0.5);
        expect(one - HEAD_UP.pitch).toBeLessThan(7);
        expect(four).toBeGreaterThan(one + 8);
        expect(six).toBeGreaterThan(four + 5);
        expect(six).toBeGreaterThan(HEAD_UP.pitch + TRACK_MAX * 0.85);
        expect(trackShare(1.5)).toBeLessThan(0.2);
        expect(trackShare(4.6)).toBe(1);
    });

    it("tracks the piece up and back down: highest near the peak, low at the release and the catch", () => {
        const h = heads(rifleToss, 6, 3);
        const air = h.filter((x) => x.inAir);
        const peakAt = air.reduce((a, b) => (b.pitch > a.pitch ? b : a)).t;
        expect(peakAt).toBeGreaterThan(0.5);
        expect(peakAt).toBeLessThan(2.5);
        const at = (t: number) => h.find((x) => Math.abs(x.t - t) < 1e-9)!;
        expect(at(0.1).pitch).toBeLessThan(at(1).pitch);
        expect(at(2.5).pitch).toBeLessThan(at(1.5).pitch);
    });

    it("stays inside the neck's range and turns smoothly, across tosses and lengths", () => {
        for (const move of TOSSES)
            for (const turns of [1, 4, 6, 10])
                for (const length of [1, 2, 3, 5]) {
                    const h = heads(move, turns, length);
                    for (let i = 0; i < h.length; i++) {
                        const { pitch, neck } = h[i];
                        expect(pitch).toBeLessThanOrEqual(
                            HEAD_UP.pitch + TRACK_MAX + 1e-9,
                        );
                        expect(neck).toBeGreaterThanOrEqual(0);
                        expect(neck).toBeLessThanOrEqual(
                            NECK_TRACK_SHARE * TRACK_MAX + 1e-9,
                        );
                        // never more than 4 degrees a 60th of a count
                        if (i > 0) {
                            const step = Math.abs(pitch - h[i - 1].pitch);
                            expect(
                                step,
                                `${move.id} ${turns} L${length} t ${h[i].t}`,
                            ).toBeLessThan(4);
                            expect(Math.abs(neck - h[i - 1].neck)).toBeLessThan(
                                2,
                            );
                        }
                    }
                }
    });

    it("keeps moving with the piece: no two counts of a high toss share a pitch on the way up or down", () => {
        for (const [turns, length] of [
            [6, 3],
            [10, 5],
        ]) {
            const h = heads(rifleToss, turns, length);
            const at = (t: number) => h.find((x) => Math.abs(x.t - t) < 1e-9)!;
            // from a sixth to a third of the way up, and the same coming down
            for (const [low, high] of [
                [length / 6, length / 3],
                [(5 * length) / 6, (2 * length) / 3],
            ])
                expect(at(high).pitch - at(low).pitch).toBeGreaterThan(6);
        }
    });

    it("watches the piece into the hands and has the catch position's head on the catch", () => {
        for (const move of [rifleToss, flagToss])
            for (const length of [1, 2, 4]) {
                const caught = holdOf(move.family, move.ends ?? "up").head;
                for (const h of heads(move, 4, length))
                    if (h.t >= length) {
                        expect(h.pitch).toBeCloseTo(
                            (caught ?? HEAD_UP).pitch,
                            9,
                        );
                        expect(h.neck).toBeCloseTo(0, 9);
                    }
            }
        // still up when the hands are there, a quarter count before
        const six = heads(rifleToss, 6, 3);
        const early = six.find(
            (h) => Math.abs(h.t - (3 - HANDS_EARLY)) < 1e-9,
        )!;
        expect(early.pitch).toBeGreaterThan(HEAD_UP.pitch + 5);
    });

    it("takes the catch pose at once for a toss of no length", () => {
        const caught = { pitch: 30, neck: 6, roll: 0, yaw: -10 };
        const release = { pitch: 20, neck: 2, roll: 4, yaw: 10 };
        expect(trackedHead(release, undefined, caught, 8, 8, 0, 0)).toEqual(
            caught,
        );
    });

    it("keeps the catch pose through a second release with no prep", () => {
        const flat = holdOf("rifle", "up");
        const caught = {
            ...flat,
            head: { pitch: 24, neck: 3, roll: 2, yaw: -5 },
        };
        const first = { length: 3, turns: 6, from: flat, to: caught };
        const next = { ...first, prep: 0, from: caught, to: flat };
        expect(sampleMove(rifleToss, first, 3).hold.head).toEqual(caught.head);
        expect(sampleMove(rifleToss, next, 0).hold.head).toEqual(caught.head);
        expect(sampleMove(rifleToss, next, 1e-6).hold.head!.neck).toBeCloseTo(
            3,
            6,
        );
        expect(
            sampleMove(rifleToss, next, 1.5).hold.head!.pitch,
        ).toBeGreaterThan(40);
        expect(sampleMove(rifleToss, next, 3).hold.head).toBeUndefined();
    });

    it("takes roll and yaw from the waiting pose and splits only the lift with the neck", () => {
        const ready = { pitch: -10, neck: 7, roll: 8, yaw: -12 };
        const at = (t: number) =>
            trackedHead(undefined, ready, undefined, 8, 8, t, 3);
        expect(at(1)).toMatchObject({ roll: 8, yaw: -12 });
        for (const t of [0.15, 1, 2.625]) {
            const head = at(t);
            expect(head.pitch).toBeGreaterThan(HEAD_UP.pitch);
            expect(head.neck).toBeCloseTo(
                (head.pitch - HEAD_UP.pitch) * NECK_TRACK_SHARE,
            );
        }
    });

    it("does not look up at a piece below the chest", () => {
        expect(trackPitch(1.2, 9)).toBe(0);
        expect(trackPitch(9, 9)).toBe(TRACK_MAX);
    });
});
