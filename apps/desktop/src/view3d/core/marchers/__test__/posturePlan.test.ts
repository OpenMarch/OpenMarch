import { describe, expect, it } from "vitest";
import type { CueSegment } from "@openmarch/core";
import {
    planPostures,
    postureMoveAt,
    type PostureMove,
    type Rest,
    type Throw,
} from "../posturePlan";

const ALWAYS: Rest[] = [[-Infinity, Infinity]];
let id = 0;
const seg = (
    kind: CueSegment["kind"],
    from: number,
    to: number,
    value: string,
    settings: Record<string, unknown> = {},
): CueSegment => ({
    kind,
    from,
    to,
    value: `builtin:posture.${value}`,
    label: "",
    settings,
    cueId: ++id,
});
/** A lasting cue: a change over `[from, on]`, then held to `to`. */
const on = (
    from: number,
    at: number,
    to: number,
    value: string,
    settings: Record<string, unknown> = {},
) => [
    seg("transition", from, at, value, settings),
    seg("lasting", at, to, value, settings),
];
const brief = (moves: readonly PostureMove[]) =>
    moves.map((m) => [m.from, m.to, m.out, m.rond ?? m.into]);
const plan = (
    segments: CueSegment[],
    rests: readonly Rest[] = ALWAYS,
    throws: readonly Throw[] = [],
) => brief(planPostures(segments, rests, throws));

/** Nothing overlaps, each picks up where the last one left off, and every rest ends standing. */
function sound(moves: readonly PostureMove[], rests: readonly Rest[]) {
    let now = "stand";
    let free = -Infinity;
    for (const m of moves) {
        expect(m.from).toBeGreaterThanOrEqual(free);
        expect(m.to).toBeGreaterThan(m.from);
        expect(m.out).toBe(now);
        now = m.into;
        free = m.to;
    }
    for (const [, end] of rests) {
        if (end === Infinity) continue;
        const last = moves.findLast((m) => m.from < end);
        if (!last) continue;
        expect(last.into).toBe("stand");
        expect(last.to).toBeLessThanOrEqual(end);
    }
}

describe("planning a performer's postures", () => {
    it("has nothing for somebody who only stands", () => {
        expect(plan([])).toEqual([]);
        expect(plan(on(2, 4, 20, "neutral"))).toEqual([]);
        expect(plan(on(2, 4, 20, "handstand"))).toEqual([]);
    });

    it("lands a change on its count and holds it", () => {
        expect(plan(on(6, 8, 40, "kneel"))).toEqual([
            [6, 8, "stand", "kneel0l"],
        ]);
    });

    it("goes from one shape to the next, and up when told", () => {
        expect(
            plan([
                ...on(6, 8, 14, "kneel"),
                ...on(14, 16, 22, "lunge", { direction: 225 }),
                ...on(22, 23, 40, "neutral"),
            ]),
        ).toEqual([
            [6, 8, "stand", "kneel0l"],
            [14, 16, "kneel0l", "lunge225r"],
            [22, 23, "lunge225r", "stand"],
        ]);
    });

    it("turns a lunge from one direction to another", () => {
        const to = (direction: number) => ({ direction });
        expect(
            plan([
                ...on(2, 4, 8, "lunge", to(0)),
                ...on(8, 10, 40, "lunge", to(90)),
            ]),
        ).toEqual([
            [2, 4, "stand", "lunge0l"],
            [8, 10, "lunge0l", "lunge90l"],
        ]);
    });

    it("is in it from the start when the show opens in it", () => {
        const moves = plan([seg("lasting", 0, 40, "kneel")]);
        expect(moves).toEqual([[-1, 0, "stand", "kneel0l"]]);
    });

    it("gets a cue without a change there quickly, from its click", () => {
        expect(plan([seg("lasting", 8, 40, "plie")])).toEqual([
            [8, 9, "stand", "demi0"],
        ]);
    });

    it("is up by the count it steps off", () => {
        const rests: Rest[] = [[-Infinity, 16]];
        const moves = planPostures(on(6, 8, 40, "kneel"), rests);
        expect(brief(moves)).toEqual([
            [6, 8, "stand", "kneel0l"],
            [14, 16, "kneel0l", "stand"],
        ]);
        sound(moves, rests);
    });

    it("goes down once it has stopped, under a cue that came on the way", () => {
        expect(plan(on(6, 8, 40, "kneel"), [[12, Infinity]])).toEqual([
            [12, 14, "stand", "kneel0l"],
        ]);
    });

    it("stays up where there is no time to be in it", () => {
        expect(plan(on(6, 8, 40, "kneel"), [[-Infinity, 9]])).toEqual([]);
        expect(plan(on(6, 8, 40, "kneel"), [[10, 12]])).toEqual([]);
    });

    it("stays sound under any cues and any halts", () => {
        // a small generator, the same each run
        let s = 7;
        const rand = (n: number) => {
            s = (s * 48271) % 2147483647;
            return s % n;
        };
        const values = [
            "kneel",
            "lunge",
            "barLunge",
            "plie",
            "position",
            "neutral",
            "rondDeJambe",
        ];
        for (let round = 0; round < 400; round++) {
            const cues: CueSegment[] = [];
            let c = rand(4);
            while (c < 40) {
                const value = values[rand(values.length)];
                const took = rand(4);
                const held = 1 + rand(6);
                const settings = { direction: rand(72) * 5 };
                if (value === "rondDeJambe")
                    cues.push(seg("momentary", c, c + held, value));
                else {
                    if (took > 0)
                        cues.push(
                            seg("transition", c, c + took, value, settings),
                        );
                    cues.push(
                        seg(
                            "lasting",
                            c + took,
                            c + took + held,
                            value,
                            settings,
                        ),
                    );
                    c += took;
                }
                c += held;
            }
            const a = 4 + rand(14);
            const b = a + 1 + rand(8);
            const rests: Rest[] = [
                [-Infinity, a],
                [b, b + 1 + rand(12)],
            ];
            const t = 6 + rand(20);
            const throws = [{ prep: t - 1, release: t, caught: t + 2 }];
            sound(planPostures(cues, rests, throws), rests);
        }
    });
});

describe("a rond de jambe in the plan", () => {
    const rond = (from: number, to: number) =>
        seg("momentary", from, to, "rondDeJambe");

    it("takes its own counts, from standing to standing", () => {
        expect(plan([rond(8, 12)])).toEqual([
            [8, 12, "stand", "rondOutGroundl"],
        ]);
    });

    it("comes up out of a posture first", () => {
        const moves = plan([
            ...on(2, 4, 8, "lunge"),
            rond(8, 12),
            ...on(14, 16, 40, "lunge"),
        ]);
        expect(moves).toEqual([
            [2, 4, "stand", "lunge90l"],
            [8, 9, "lunge90l", "stand"],
            [9, 12, "stand", "rondOutGroundl"],
            [14, 16, "stand", "lunge90l"],
        ]);
    });

    it("isn't started when the feet go before it is home", () => {
        expect(plan([rond(8, 12)], [[-Infinity, 11]])).toEqual([]);
    });
});

describe("a toss in a bar lunge", () => {
    const bar = on(2, 5, 40, "barLunge");
    const at = (release: number): Throw => ({
        prep: release - 1.5,
        release,
        caught: release + 2,
    });

    it("is thrown and caught with the back straight", () => {
        expect(plan(bar, ALWAYS, [at(10)])).toEqual([
            [2, 5, "stand", "bar90l"],
            [8.5, 10, "bar90l", "lunge90l"],
            [12, 13, "lunge90l", "bar90l"],
        ]);
    });

    it("stays up between two that follow on", () => {
        expect(plan(bar, ALWAYS, [at(10), at(14)])).toEqual([
            [2, 5, "stand", "bar90l"],
            [8.5, 10, "bar90l", "lunge90l"],
            [16, 17, "lunge90l", "bar90l"],
        ]);
    });

    it("doesn't change a kneel or a lunge", () => {
        for (const value of ["kneel", "lunge"])
            expect(plan(on(2, 4, 40, value), ALWAYS, [at(10)])).toHaveLength(1);
    });
});

describe("the change at a count", () => {
    it("is the last one started", () => {
        const moves = planPostures(
            [...on(6, 8, 14, "kneel"), ...on(14, 16, 40, "neutral")],
            ALWAYS,
        );
        expect(
            [0, 6, 7, 12, 14, 30].map((c) => postureMoveAt(moves, c)),
        ).toEqual([-1, 0, 0, 0, 1, 1]);
    });
});
