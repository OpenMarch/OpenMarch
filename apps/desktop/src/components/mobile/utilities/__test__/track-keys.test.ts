// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkTrack, linearAt } from "@openmarch/schema";
import {
    BENT_TOLERANCE,
    heldFromShowEnd,
    joinedKeys,
    linearKeys,
    stepKeys,
} from "../track-keys";

/** Plays keys back as a reader does, for value 0 */
const play = (
    keys: ReturnType<typeof linearKeys>,
    tick: number,
    fallback: number,
) =>
    linearAt(
        keys.map((k) => ({ ...k, v: k.value[0]! })),
        tick,
        (k) => k.v,
        fallback,
    );

/** Every tick from 0 to `beats` beats, the worst gap between the keys and `at` */
const worstGap = (
    at: (beat: number) => number,
    keys: ReturnType<typeof linearKeys>,
    beats: number,
    fallback: number,
) => {
    let worst = 0;
    for (let t = 0; t <= beats * 480; t++)
        worst = Math.max(
            worst,
            Math.abs(play(keys, t, fallback) - at(t / 480)),
        );
    return worst;
};

describe("linearKeys", () => {
    it("writes nothing for a value that stays at its default", () => {
        expect(linearKeys(() => [0], 10, [0])).toEqual([]);
    });

    it("writes a tick-0 key for a value that starts elsewhere", () => {
        expect(linearKeys(() => [90], 10, [0])).toEqual([
            { tick: 0, easeTicks: 0, value: [90] },
        ]);
    });

    it("always writes a tick-0 key for a type with no default", () => {
        expect(linearKeys(() => [2, 3], 5, undefined)).toEqual([
            { tick: 0, easeTicks: 0, value: [2, 3] },
        ]);
    });

    it("writes one key per turn, its ease the turn's length", () => {
        // Turns from 0 to 180 over beats 4 to 7, then snaps to 270 on beat 10
        const at = (b: number) =>
            b < 4 ? 0 : b < 7 ? (180 * (b - 4)) / 3 : b < 10 ? 180 : 270;
        const keys = linearKeys((b) => [at(b)], 12, [0]);
        expect(keys).toEqual([
            { tick: 7 * 480, easeTicks: 3 * 480, value: [180] },
            { tick: 10 * 480, easeTicks: 0, value: [270] },
        ]);
        expect(checkTrack(keys)).toEqual([]);
        expect(worstGap(at, keys, 12, 0)).toBeLessThan(1e-9);
    });

    it("splits a turn whose speed changes, and keeps eases from overlapping", () => {
        // A turn cut by the next: 0 to 90 over beats 2-6, cut at 4 (45°) and turned to -30 by 8
        const at = (b: number) =>
            b < 2
                ? 0
                : b < 4
                  ? 22.5 * (b - 2)
                  : b < 8
                    ? 45 - 18.75 * (b - 4)
                    : -30;
        const keys = linearKeys((b) => [at(b)], 10, [0]);
        expect(keys.map((k) => k.tick)).toEqual([4 * 480, 8 * 480]);
        expect(checkTrack(keys)).toEqual([]);
        expect(worstGap(at, keys, 10, 0)).toBeLessThan(1e-9);
    });

    it("lands a turn a tick early when another snaps on its landing beat", () => {
        const at = (b: number) => (b < 2 ? 0 : b < 4 ? 45 * (b - 2) : 0);
        const keys = linearKeys((b) => [at(b)], 6, [0]);
        expect(checkTrack(keys)).toEqual([]);
        expect(keys.map((k) => k.tick)).toEqual([4 * 480 - 1, 4 * 480]);
        expect(worstGap(at, keys, 6, 0)).toBeLessThan(0.2);
    });

    it("reads a value that isn't straight within a beat in smaller pieces", () => {
        const at = (b: number) =>
            b < 1 ? 1 : b < 3 ? Math.sqrt(b) : Math.sqrt(3);
        const keys = linearKeys((b) => [at(b)], 4, undefined);
        expect(checkTrack(keys)).toEqual([]);
        expect(worstGap(at, keys, 4, 1)).toBeLessThan(
            2 * BENT_TOLERANCE * Math.sqrt(3),
        );
    });

    it("keeps a model resized out of proportion within a hair of its size, without jumps", () => {
        // An imported 2 m × 1 m model drawn at `modelScale`: the square root of the product
        // of its Outline's width and depth shares, each eased linearly over whole beats
        // (council finding bent-beat-sawtooth: changes [5,11,3,4] [8,19,1,4] [11,9,13,2]
        // [16,14,10,3] as [beat, width, depth, counts])
        const ease = (points: [number, number][]) => (b: number) => {
            if (b <= points[0]![0]) return points[0]![1];
            for (let i = 1; i < points.length; i++) {
                const [b0, v0] = points[i - 1]!;
                const [b1, v1] = points[i]!;
                if (b <= b1) return v0 + ((v1 - v0) * (b - b0)) / (b1 - b0);
            }
            return points[points.length - 1]![1];
        };
        const width = ease([
            [2, 2],
            [5, 11],
            [8, 19],
            [10, 19],
            [11, 9],
            [13, 9],
            [16, 14],
        ]);
        const depth = ease([
            [2, 1],
            [5, 3],
            [8, 1],
            [10, 1],
            [11, 13],
            [13, 13],
            [16, 10],
        ]);
        const size = (b: number) => 2 * Math.sqrt((width(b) / 2) * depth(b));
        const keys = linearKeys((b) => [size(b)], 18, undefined);
        expect(checkTrack(keys)).toEqual([]);
        // Within 2e-4 of the size at every tick, well under 1e-3 of it (174 keys over 18 beats)
        let worst = 0;
        for (let t = 0; t <= 18 * 480; t++) {
            const want = size(t / 480);
            worst = Math.max(
                worst,
                Math.abs(play(keys, t, want) - want) / want,
            );
        }
        expect(worst).toBeLessThan(2 * BENT_TOLERANCE);
        // No jumps back and forth: every key after the first eases into its value
        expect(keys.slice(1).every((k) => k.easeTicks > 0)).toBe(true);
        // A key per piece, far fewer than one per tick
        expect(keys.length).toBeLessThan(1000);
    });

    it("never writes two keys on one tick where a model's size falls steeply at the end of a beat", () => {
        // An imported 2 m × 1 m model whose depth eases to 0 over beat 2 to 3 and grows back
        // over beat 3 to 4 (finding bent-keys-duplicate-tick): its size, the square root of
        // the depth, is steepest just before beat 3, so the beat is read down to one-tick
        // pieces, and the last one meets what looks like a jump on beat 3
        const depth = (b: number) =>
            b < 2 ? 1 : b < 3 ? 3 - b : b < 4 ? b - 3 : 1;
        const size = (b: number) => 2 * Math.sqrt(depth(b));
        const keys = linearKeys((b) => [size(b)], 6, undefined);
        expect(checkTrack(keys)).toEqual([]);
        for (let i = 1; i < keys.length; i++)
            expect(keys[i]!.tick).toBeGreaterThan(keys[i - 1]!.tick);
        // On every whole tick the size is the app's: the steep tick eases straight into beat 3
        for (const t of [1438, 1439, 1440, 1441])
            expect(play(keys, t, 2)).toBeCloseTo(size(t / 480), 3);
        expect(worstGap(size, keys, 6, 2)).toBeLessThan(0.01);
    });
});

describe("stepKeys", () => {
    it("writes a key on each beat the value changes, none while it stays at the default", () => {
        expect(stepKeys(() => true, 10, true)).toEqual([]);
        expect(stepKeys((b) => !(b >= 3 && b < 7), 10, true)).toEqual([
            { tick: 3 * 480, easeTicks: 0, value: false },
            { tick: 7 * 480, easeTicks: 0, value: true },
        ]);
    });
});

describe("heldFromShowEnd", () => {
    /** A turn from 0 to 180 degrees over beats 3 to 7 */
    const turn = (beat: number) => [
        180 * Math.min(1, Math.max(0, (beat - 3) / 4)),
    ];

    it("stops a change across the end where it is at the end", () => {
        const keys = linearKeys(heldFromShowEnd(turn, 5), 10, [0]);
        expect(keys).toEqual([
            { tick: 5 * 480, easeTicks: 2 * 480, value: [90] },
        ]);
        expect(checkTrack(keys)).toEqual([]);
        expect(
            worstGap((b) => turn(Math.min(b, 5))[0]!, keys, 10, 0),
        ).toBeLessThan(1e-9);
    });

    it("writes nothing for a change that starts after the end", () => {
        expect(linearKeys(heldFromShowEnd(turn, 3), 10, [0])).toEqual([]);
        expect(
            stepKeys(
                heldFromShowEnd((b) => b < 6, 4),
                10,
                true,
            ),
        ).toEqual([]);
    });

    it("keeps a change that lands on the end", () => {
        expect(
            stepKeys(
                heldFromShowEnd((b) => b < 4, 4),
                10,
                true,
            ),
        ).toEqual([{ tick: 4 * 480, easeTicks: 0, value: false }]);
    });

    it("changes nothing when every change is over by the end", () => {
        expect(linearKeys(heldFromShowEnd(turn, 7), 10, [0])).toEqual(
            linearKeys(turn, 10, [0]),
        );
        expect(heldFromShowEnd(turn, undefined)).toBe(turn);
    });
});

describe("joinedKeys", () => {
    const at = (keys: ReturnType<typeof linearKeys>, tick: number) => {
        let before = 0;
        for (const k of keys) {
            const start = k.tick - k.easeTicks;
            if (tick < start) return before;
            if (tick < k.tick)
                return (
                    before +
                    ((k.value[0]! - before) * (tick - start)) / k.easeTicks
                );
            before = k.value[0]!;
        }
        return before;
    };

    it("runs on through a snap that is only rounding", () => {
        const key = (tick: number, easeTicks: number, v: number) => ({
            tick,
            easeTicks,
            value: [v],
        });
        // As `linearKeys` writes it: the landing goes a tick early to leave room for the snap
        const keys = [
            key(0, 0, 0),
            key(479, 479, 47.9),
            key(480, 0, 48.0000001),
            key(960, 480, 96),
        ] as ReturnType<typeof linearKeys>;
        expect(joinedKeys(keys, 0.5)).toEqual([
            key(0, 0, 0),
            key(960, 960, 96),
        ]);
        // A real one stays, and so does a hold that ends in one
        const snap = [...keys];
        snap[2] = key(480, 0, 50) as (typeof keys)[number];
        expect(joinedKeys(snap, 0.5)).toHaveLength(4);
        const hold = [
            key(0, 0, 5),
            key(480, 480, 15),
            key(960, 0, 15.0001),
            key(1440, 480, 25),
        ] as ReturnType<typeof linearKeys>;
        expect(joinedKeys(hold, 0.5)).toEqual(hold);
    });

    it("keeps a corner late in a beat where it is", () => {
        for (const corner of [0.1, 0.8, 0.875, 0.95]) {
            const keys = linearKeys((b) => [b < corner ? 90 : 0], 2, [0]);
            const turned = keys.find((k) => k.value[0] === 0)!;
            expect(Math.abs(turned.tick - corner * 480)).toBeLessThanOrEqual(2);
        }
    });

    it("writes a wavering turn in far fewer keys, within the tolerance, and keeps snaps and holds", () => {
        const value = (beat: number) =>
            beat < 2
                ? 0
                : beat < 12
                  ? 20 + beat * 9 + Math.sin(beat * 3) * 4
                  : beat < 15
                    ? 200
                    : 200 + (beat - 15) * 10;
        const exact = linearKeys((b) => [value(b)], 20, [0]);
        const joined = joinedKeys(exact, 0.5);
        expect(joined.length).toBeLessThan(exact.length / 5);
        for (let tick = 0; tick <= 20 * 480; tick += 7)
            expect(
                Math.abs(at(joined, tick) - at(exact, tick)),
            ).toBeLessThanOrEqual(0.5 + 1e-6);
        for (const beat of [2, 12, 15, 20])
            expect(at(joined, beat * 480)).toBeCloseTo(
                at(exact, beat * 480),
                6,
            );
    });
});
