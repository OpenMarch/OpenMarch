// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileCues, type CueInput, type CueSegment } from "@openmarch/core";
import { guardMoveById, holdOf } from "../../guard";
import { SPIN, TOSS } from "../../guard/__test__/fixtures";
import { angleBetween, frameOf } from "../../guard/frame";
import type { GuardMove } from "../../guard/move";
import { sampleChange, sampleMove } from "../../guard/sample";
import type { Hold } from "../../instruments/holds";
import {
    hornEventAt,
    hornHoldOf,
    planHorn,
    planHornChannel,
    sectionCueCarry,
    type HornEvent,
} from "../hornChannel";

const COUNTS = 24;

/** A Position cue for marcher 1 on show count `count`. */
const cue = (
    id: number,
    count: number,
    value: string,
    extra: Partial<CueInput> = {},
): CueInput => ({
    id,
    type: "position",
    beatId: 100 + count,
    value,
    marcherIds: [1],
    ...extra,
});
/** A rifle toss of `turns` (its number; a 1 when the cue gives none) released on `count`, caught `length` counts later. */
const toss = (id: number, count: number, length = 2, turns?: number) =>
    cue(id, count, "builtin:rifle.toss", {
        length,
        ...(turns === undefined ? {} : { settings: { turns } }),
    });

/** Marcher 1 of `section`'s Position segments over the show's cues. */
const segmentsOf = (section: string, cues: CueInput[]) =>
    compileCues({
        beats: Array.from({ length: COUNTS }, (_, i) => ({
            id: 100 + i,
            duration: 0.5,
        })),
        marchers: [{ id: 1, section, carries: sectionCueCarry(section) }],
        cues,
        sections: [],
    }).segments(1, "position");

const eventsOf = (
    cues: CueInput[],
    section = "Rifle",
    secondsPerCount: (k: number) => number = () => 0.5,
) =>
    planHornChannel(segmentsOf(section, cues), {
        defaultState: "up",
        secondsPerCount,
    });

const works = (events: readonly HornEvent[]) => events.filter((e) => e.work);

/** No event ends before it starts, and they start in order. */
const wellFormed = (events: readonly HornEvent[]) => {
    for (const [i, e] of events.entries()) {
        expect(e.to).toBeGreaterThanOrEqual(e.from);
        if (i > 0) expect(e.from).toBeGreaterThan(events[i - 1].from);
    }
};

describe("hornHoldOf", () => {
    it("names a guard position by its id, besides the three horn states", () => {
        expect(hornHoldOf("builtin:horn.up")).toBe("up");
        expect(hornHoldOf("builtin:horn.down")).toBe("carry");
        expect(hornHoldOf("builtin:horn.trail")).toBe("trail");
        expect(hornHoldOf("builtin:rifle.vertical")).toBe("rifle.vertical");
        expect(hornHoldOf("builtin:rifle.rightFlat")).toBe("rifle.rightFlat");
        expect(hornHoldOf("builtin:rifle.leftFlat")).toBe("rifle.leftFlat");
    });

    it("names a renamed rifle position by its new id from the old one a show stored", () => {
        expect(hornHoldOf("builtin:rifle.present")).toBe("rifle.vertical");
        expect(hornHoldOf("builtin:rifle.portArms")).toBe("rifle.rightFlat");
    });

    it("gives no hold for a toss, a spin or a value without one", () => {
        expect(hornHoldOf("builtin:rifle.toss")).toBeNull();
        expect(hornHoldOf("builtin:rifle.toss1")).toBeNull();
        expect(hornHoldOf("builtin:flag.dropSpin")).toBeNull();
        expect(hornHoldOf("builtin:sabre.toss")).toBeNull();
        expect(hornHoldOf("builtin:sabre.dropSpin")).toBeNull();
        expect(hornHoldOf(null)).toBeNull();
    });

    it("names the flag's renamed positions from the ids a show stored: set is carry, port is right shoulder", () => {
        expect(hornHoldOf("builtin:flag.set")).toBe("flag.carry");
        expect(hornHoldOf("builtin:flag.port")).toBe("flag.rightShoulder");
    });
});

describe("planHornChannel: guard positions", () => {
    it("plays a lasting vertical on count 4 with a 2-count transition", () => {
        const events = eventsOf([
            cue(1, 4, "builtin:rifle.vertical", { transition: 2 }),
        ]);
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            { from: 3, to: 4, state: "rifle.vertical", fromState: "up" },
            { from: 4, to: 4, state: "rifle.vertical", fromState: null },
        ]);
    });
});

describe("planHornChannel: a show that stored an old id", () => {
    const plan = (segments: readonly CueSegment[]) =>
        planHornChannel(segments, {
            defaultState: "up",
            secondsPerCount: () => 0.5,
        });

    it("draws a stored present as vertical: compile gives the planner the new id", () => {
        const segments = segmentsOf("Rifle", [
            cue(1, 4, "builtin:rifle.present", { transition: 2 }),
        ]);
        expect(segments.map((s) => s.value)).toContain(
            "builtin:rifle.vertical",
        );
        expect(segments.map((s) => s.value)).not.toContain(
            "builtin:rifle.present",
        );
        expect(plan(segments)).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            { from: 3, to: 4, state: "rifle.vertical", fromState: "up" },
            { from: 4, to: 4, state: "rifle.vertical", fromState: null },
        ]);
    });

    it("draws a stored port arms as right flat", () => {
        const segments = segmentsOf("Rifle", [
            cue(1, 2, "builtin:rifle.present"),
            cue(2, 6, "builtin:rifle.portArms", { transition: 2 }),
        ]);
        expect(segments.map((s) => s.value)).toContain(
            "builtin:rifle.rightFlat",
        );
        expect(segments.map((s) => s.value)).not.toContain(
            "builtin:rifle.portArms",
        );
        expect(plan(segments).slice(-2)).toEqual([
            {
                from: 5,
                to: 6,
                state: "rifle.rightFlat",
                fromState: "rifle.vertical",
            },
            { from: 6, to: 6, state: "rifle.rightFlat", fromState: null },
        ]);
    });

    it.each([
        ["builtin:rifle.toss1", 1],
        ["builtin:rifle.toss2", 2],
    ])("plays a stored %s as the toss, a %i", (stored, number) => {
        const segments = segmentsOf("Rifle", [
            cue(1, 5, stored, { length: 2 }),
        ]);
        const momentary = segments.find((s) => s.kind === "momentary")!;
        expect(momentary.value).toBe("builtin:rifle.toss");
        expect(momentary.settings).toEqual({ turns: number });
        const [work] = works(plan(segments));
        expect(work.work).toMatchObject({
            move: "rifle.toss",
            release: 5,
            length: 2,
            turns: number,
        });
    });

    it("a stored double with a number of its own is that number", () => {
        const segments = segmentsOf("Rifle", [
            cue(1, 5, "builtin:rifle.toss2", {
                length: 2,
                settings: { turns: 5 },
            }),
        ]);
        expect(works(plan(segments))[0].work!.turns).toBe(5);
    });

    it("compiles a stored sabre single as the sabre's hilt toss, a 1", () => {
        const segments = segmentsOf("Color Guard", [
            {
                id: 9,
                type: "equipment",
                beatId: 100,
                value: "builtin:equipment.sabre",
                marcherIds: [1],
            },
            cue(1, 5, "builtin:sabre.toss1", { length: 2 }),
        ]);
        const momentary = segments.find((s) => s.kind === "momentary")!;
        expect(momentary.value).toBe("builtin:sabre.toss");
        expect(momentary.settings).toEqual({ turns: 1 });
        const [work] = works(plan(segments));
        expect(work.work).toMatchObject({
            move: "sabre.toss",
            release: 5,
            length: 2,
            turns: 1,
        });
    });
});

/** A hand-made Position segment, for what the compile can't be asked for (half counts, test moves). */
const seg = (
    from: number,
    to: number,
    kind: CueSegment["kind"],
    value: string,
    cueId: number | null,
    settings: Record<string, unknown> = {},
): CueSegment => ({ from, to, kind, value, label: "", settings, cueId });
const RIGHT_FLAT_VALUE = "builtin:rifle.rightFlat";
const TOSS_VALUE = "builtin:rifle.toss";

/** The hold the events pose at count clock `c`, through the real sampler; `moves` are test moves by id. */
function holdAt(
    events: readonly HornEvent[],
    c: number,
    moves: Readonly<Record<string, GuardMove>> = {},
): Hold {
    const e = events[hornEventAt(events, c)];
    const [from, to] = [
        holdOf("rifle", e.fromState ?? e.state),
        holdOf("rifle", e.state),
    ];
    if (e.work && c < e.to)
        return sampleMove(
            moves[e.work.move] ?? guardMoveById(e.work.move)!,
            { ...e.work, from, to },
            c - e.work.release,
        ).hold;
    if (e.fromState !== null && c < e.to)
        return sampleChange(from, to, (c - e.from) / (e.to - e.from));
    return to;
}

/**
 * The furthest the piece's origin and a wrist go, meters, and the piece
 * turns, degrees, between two samples a sixtieth of a count apart, over
 * the events from count clock `from` to `to`, and the most one such step
 * is above the steps on both sides of it (a pop). In the air the piece is
 * not counted: it flies.
 */
function stepsOver(
    events: readonly HornEvent[],
    from: number,
    to: number,
    moves: Readonly<Record<string, GuardMove>> = {},
) {
    const N = 60;
    const inAir = (c: number) => {
        const e = events[hornEventAt(events, c)];
        return (
            !!e.work &&
            c < e.to &&
            sampleMove(
                moves[e.work.move] ?? guardMoveById(e.work.move)!,
                {
                    ...e.work,
                    from: holdOf("rifle", e.fromState ?? e.state),
                    to: holdOf("rifle", e.state),
                },
                c - e.work.release,
            ).inAir
        );
    };
    const dist = (a: readonly number[], b: readonly number[]) =>
        Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const series: Record<"piece" | "turn" | "wrist", (number | null)[]> = {
        piece: [],
        turn: [],
        wrist: [],
    };
    let before = holdAt(events, from, moves);
    let flying = inAir(from);
    for (let i = 1; i <= Math.round((to - from) * N); i++) {
        const c = from + i / N;
        const now = holdAt(events, c, moves);
        const air = inAir(c);
        const hand = flying || air;
        series.piece.push(
            hand ? null : dist(now.instrument.origin, before.instrument.origin),
        );
        series.turn.push(
            hand
                ? null
                : (angleBetween(
                      frameOf(now.instrument).q,
                      frameOf(before.instrument).q,
                  ) *
                      180) /
                      Math.PI,
        );
        series.wrist.push(
            Math.max(
                dist(now.right.wrist, before.right.wrist),
                dist(now.left.wrist, before.left.wrist),
            ),
        );
        before = now;
        flying = air;
    }
    const worst = (steps: (number | null)[]) =>
        Math.max(0, ...steps.filter((v): v is number => v !== null));
    const pop = (steps: (number | null)[]) =>
        Math.max(
            0,
            ...steps.map((step, i) => {
                const beside = [steps[i - 1], steps[i + 1]].filter(
                    (v): v is number => v !== null && v !== undefined,
                );
                return step === null || beside.length === 0
                    ? 0
                    : step - Math.max(...beside);
            }),
        );
    return {
        piece: worst(series.piece),
        turn: worst(series.turn),
        wrist: worst(series.wrist),
        piecePop: pop(series.piece),
        turnPop: pop(series.turn),
        wristPop: pop(series.wrist),
    };
}
/** `checkMove`'s limits (core/guard/__test__/checkMove.ts), which a join must stay inside too. */
const LIMIT = {
    wrist: 0.085,
    piece: 0.13,
    turn: 17,
    pop: 0.01,
    turnPop: 1.5,
};
const expectNoPop = (steps: ReturnType<typeof stepsOver>, where: string) => {
    expect(steps.wrist, `${where}: wrist`).toBeLessThanOrEqual(LIMIT.wrist);
    expect(steps.piece, `${where}: piece`).toBeLessThanOrEqual(LIMIT.piece);
    expect(steps.turn, `${where}: turn`).toBeLessThanOrEqual(LIMIT.turn);
    expect(steps.wristPop, `${where}: wrist pop`).toBeLessThanOrEqual(
        LIMIT.pop,
    );
    expect(steps.piecePop, `${where}: piece pop`).toBeLessThanOrEqual(
        LIMIT.pop,
    );
    expect(steps.turnPop, `${where}: turn pop`).toBeLessThanOrEqual(
        LIMIT.turnPop,
    );
};

describe("planHornChannel: moves", () => {
    it.each([4, 8])(
        "joins a %i-count flourish to another on count 8, even when the second cuts the first short",
        (length) => {
            const move = "builtin:rifle.flourish";
            const events = eventsOf([
                cue(1, 4, move, { length }),
                cue(2, 8, move, { length: 6 }),
            ]);
            expect(works(events).map((e) => e.work)).toMatchObject([
                { release: 4, length: 4 },
                { release: 8, length: 6 },
            ]);
            expect(holdAt(events, 8)).toEqual(holdOf("rifle", "up"));
            expectNoPop(stepsOver(events, 7, 9), "flourish into flourish");
        },
    );

    it("plays a toss from its prep to its catch, then holds the position it is caught in", () => {
        const events = eventsOf([toss(1, 5)]);
        // a count and a half of prep (the dip is on 4), released on 5, caught on 7
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            {
                from: 3.5,
                to: 7,
                state: "rifle.rightFlat",
                fromState: "up",
                work: {
                    move: "rifle.toss",
                    release: 5,
                    length: 2,
                    nudge: 2,
                    turns: 1,
                },
            },
            { from: 7, to: 7, state: "rifle.rightFlat", fromState: null },
        ]);
    });

    it("reads a toss's number from its cue's settings: a whole number from 1 to 10, 1 without one", () => {
        const numberOf = (turns?: unknown) =>
            works(
                eventsOf([
                    cue(1, 5, TOSS_VALUE, {
                        length: 2,
                        ...(turns === undefined ? {} : { settings: { turns } }),
                    }),
                ]),
            )[0].work!.turns;
        expect(numberOf()).toBe(1);
        expect(numberOf(4)).toBe(4);
        expect(numberOf(6)).toBe(6);
        expect(numberOf(2.6)).toBe(3);
        expect(numberOf(99)).toBe(10);
        expect(numberOf(0)).toBe(1);
        expect(numberOf(-2)).toBe(1);
        expect(numberOf("six")).toBe(1);
    });

    it("catches a toss its cue's length after its release, a 1-count cue one count later", () => {
        expect(works(eventsOf([toss(1, 5, 1)]))[0]).toMatchObject({
            from: 3.5,
            to: 6,
        });
        expect(works(eventsOf([toss(1, 5, 4, 6)]))[0]).toMatchObject({
            from: 3.5,
            to: 9,
            work: { length: 4, turns: 6 },
        });
    });

    it("gives a toss its height's nudge step for its time in the air at the tempo of its release count", () => {
        const nudgeOf = (
            length: number,
            turns: number,
            spc: (k: number) => number = () => 0.5,
        ) =>
            works(eventsOf([toss(1, 5, length, turns)], "Rifle", spc))[0].work!
                .nudge;
        // a six takes 1.65 s: 3 counts at 0.5 s a count is its natural length, no nudge
        expect(nudgeOf(3, 6)).toBe(0);
        // 4 counts is a fifth longer: still none; 5 a half longer: one step; 7 over twice: the most
        expect(nudgeOf(4, 6)).toBe(0);
        expect(nudgeOf(5, 6)).toBe(1);
        expect(nudgeOf(7, 6)).toBe(2);
        expect(nudgeOf(12, 6)).toBe(2);
        // short of it: a step down, and two for a count of it
        expect(nudgeOf(2, 6)).toBe(-1);
        expect(nudgeOf(1, 6)).toBe(-1);
        expect(nudgeOf(1, 10)).toBe(-2);
        // a single takes 0.46 s: a count at 0.5 s is natural, two counts the most
        expect(nudgeOf(1, 1)).toBe(0);
        expect(nudgeOf(2, 1)).toBe(2);
        // the tempo is the release count's: faster from 5 on, a six's 3 counts are short
        const fast = (k: number) => (k >= 5 ? 0.3 : 0.5);
        expect(nudgeOf(3, 6, fast)).toBe(-1);
    });

    it("gives a spin no nudge, no lead and no number", () => {
        const [work] = works(
            eventsOf(
                [cue(1, 5, "builtin:flag.dropSpin", { length: 2 })],
                "Color Guard",
            ),
        );
        expect(work).toEqual({
            from: 5,
            to: 8,
            state: "up",
            fromState: "up",
            work: {
                move: "flag.dropSpin",
                release: 5,
                length: 2,
                nudge: 0,
            },
        });
    });
});

describe("planHornChannel: staying in the catch position (owner, 2026-12-12)", () => {
    it("stays in right flat for the rest of the show after a toss from the default", () => {
        const events = eventsOf([toss(1, 5)]);
        expect(events[events.length - 1]).toEqual({
            from: 7,
            to: 7,
            state: "rifle.rightFlat",
            fromState: null,
        });
        expect(events).toHaveLength(3);
    });

    it("stays in right flat after a toss from vertical until the next position cue", () => {
        // vertical is lasting to the show's end: the compile reports it again from 7
        const cues = [cue(1, 2, "builtin:rifle.vertical"), toss(2, 5)];
        const segments = segmentsOf("Rifle", cues);
        expect(segments[segments.length - 1]).toMatchObject({
            from: 7,
            kind: "lasting",
            value: "builtin:rifle.vertical",
            cueId: 1,
        });
        const events = eventsOf(cues);
        expect(events.slice(-2)).toEqual([
            {
                from: 3.5,
                to: 7,
                state: "rifle.rightFlat",
                fromState: "rifle.vertical",
                work: {
                    move: "rifle.toss",
                    release: 5,
                    length: 2,
                    nudge: 2,
                    turns: 1,
                },
            },
            { from: 7, to: 7, state: "rifle.rightFlat", fromState: null },
        ]);
        expect(holdAt(events, 7)).toEqual(holdOf("rifle", "rifle.rightFlat"));
        expect(holdAt(events, 23)).toEqual(holdOf("rifle", "rifle.rightFlat"));
    });

    it("changes from the catch position by the next cue's own transition", () => {
        // caught on 7; left flat on 9 over 2 counts
        const events = eventsOf([
            toss(1, 5),
            cue(2, 9, "builtin:rifle.leftFlat", { transition: 2 }),
        ]);
        expect(events.slice(-3)).toEqual([
            { from: 7, to: 7, state: "rifle.rightFlat", fromState: null },
            {
                from: 8,
                to: 9,
                state: "rifle.leftFlat",
                fromState: "rifle.rightFlat",
            },
            { from: 9, to: 9, state: "rifle.leftFlat", fromState: null },
        ]);
        expectNoPop(stepsOver(events, 6.5, 10), "catch to left flat");
    });

    it("changes back to the position that was underneath when a new cue names it again", () => {
        // vertical, a toss, and vertical cued again on 9: a new cue, so it is a change
        const events = eventsOf([
            cue(1, 2, "builtin:rifle.vertical"),
            toss(2, 5),
            cue(3, 9, "builtin:rifle.vertical", { transition: 2 }),
        ]);
        expect(events.slice(-2)).toEqual([
            {
                from: 8,
                to: 9,
                state: "rifle.vertical",
                fromState: "rifle.rightFlat",
            },
            { from: 9, to: 9, state: "rifle.vertical", fromState: null },
        ]);
    });

    it("moves nothing for a later cue that names the catch position", () => {
        const events = eventsOf([
            toss(1, 5),
            cue(2, 9, "builtin:rifle.rightFlat", { transition: 2 }),
        ]);
        expect(events).toEqual(eventsOf([toss(1, 5)]));
    });

    it("stays in the catch position when the momentary position the toss was thrown from would have ended", () => {
        // a momentary vertical over 5 to 10 with a toss inside it on 6: the compile ends
        // vertical at the toss and brings the default back on 8, the catch count. A momentary
        // position replaces nothing underneath, so that default is the segment underneath going on
        const cues = [
            cue(1, 5, "builtin:rifle.vertical", { length: 5 }),
            toss(2, 6),
        ];
        const segments = segmentsOf("Rifle", cues);
        expect(
            segments.map((s) => [s.from, s.to, s.kind, s.cueId]).slice(-3),
        ).toEqual([
            [5, 6, "momentary", 1],
            [6, 8, "momentary", 2],
            [8, 24, "default", null],
        ]);
        const events = eventsOf(cues);
        expect(
            events.slice(-2).map((e) => [e.from, e.to, e.fromState, e.state]),
        ).toEqual([
            [5, 8, "rifle.vertical", "rifle.rightFlat"],
            [8, 8, null, "rifle.rightFlat"],
        ]);
        wellFormed(events);
    });

    it("stays through a spin and a second toss", () => {
        const events = eventsOf([
            cue(1, 2, "builtin:rifle.vertical"),
            toss(2, 5),
            cue(3, 9, "builtin:rifle.dropSpin", { length: 2 }),
            toss(4, 12),
        ]);
        const states = events.filter((e) => e.from >= 7).map((e) => e.state);
        expect(new Set(states)).toEqual(new Set(["rifle.rightFlat"]));
        // the spin plays over the catch position and settles back into it
        expect(works(events)[1]).toMatchObject({
            from: 9,
            fromState: "rifle.rightFlat",
            state: "rifle.rightFlat",
            work: { move: "rifle.dropSpin", release: 9, length: 2 },
        });
        // and the second toss leaves from it, caught on 14
        expect(works(events)[2]).toMatchObject({
            to: 14,
            fromState: "rifle.rightFlat",
            state: "rifle.rightFlat",
            work: { move: "rifle.toss", release: 12 },
        });
    });

    it("starts a position that takes effect on the catch count at the catch: the toss wins until it is caught", () => {
        // caught on 7; left flat cued on 7, whose 2-count lead-in the compile drops, and as a snap
        for (const leftFlat of [
            cue(2, 7, "builtin:rifle.leftFlat", { transition: 2 }),
            cue(2, 7, "builtin:rifle.leftFlat"),
        ]) {
            const events = eventsOf([toss(1, 5), leftFlat]);
            expect(events.slice(1)).toEqual([
                {
                    from: 3.5,
                    to: 7,
                    state: "rifle.rightFlat",
                    fromState: "up",
                    work: {
                        move: "rifle.toss",
                        release: 5,
                        length: 2,
                        nudge: 2,
                        turns: 1,
                    },
                },
                // a snap from the catch: 0.2 s at 0.5 s a count
                {
                    from: 7,
                    to: 7.4,
                    state: "rifle.leftFlat",
                    fromState: "rifle.rightFlat",
                },
                {
                    from: 7.4,
                    to: 7.4,
                    state: "rifle.leftFlat",
                    fromState: null,
                },
            ]);
            wellFormed(events);
            // the rifle is in right flat at the catch, and nothing jumps into the change
            expect(holdAt(events, 7).instrument).toEqual(
                holdOf("rifle", "rifle.rightFlat").instrument,
            );
        }
    });

    it("clips a transition that would start before the catch to start at it", () => {
        // caught on 7; vertical on 8 over 4 counts, of which the compile leaves 7 to 8
        const events = eventsOf([
            toss(1, 5),
            cue(2, 8, "builtin:rifle.vertical", { transition: 4 }),
        ]);
        expect(events.slice(-2)).toEqual([
            {
                from: 7,
                to: 8,
                state: "rifle.vertical",
                fromState: "rifle.rightFlat",
            },
            { from: 8, to: 8, state: "rifle.vertical", fromState: null },
        ]);
        wellFormed(events);
    });
});

describe("planHornChannel: a toss's number as its row names it", () => {
    /** The work of `value` thrown as `turns` by a guard performer handed `piece` on count 0. */
    const tossed = (piece: string, value: string, turns: number) =>
        works(
            eventsOf(
                [
                    {
                        id: 9,
                        type: "equipment",
                        beatId: 100,
                        value: `builtin:equipment.${piece}`,
                        marcherIds: [1],
                    },
                    cue(1, 5, value, { length: 3, settings: { turns } }),
                ],
                "Color Guard",
            ),
        )[0].work;

    it("is the number the toss plays: no higher than the piece's own table goes", () => {
        // a flag toss goes to a 4, a sabre blade toss to a 3: a number stored past that plays as
        // the last. A row is named from these fields (`workRowName`): the same work is the same row.
        expect(tossed("flag", "builtin:flag.toss", 9)).toEqual(
            tossed("flag", "builtin:flag.toss", 4),
        );
        expect(tossed("flag", "builtin:flag.toss", 9)?.turns).toBe(4);
        expect(tossed("sabre", "builtin:sabre.bladeToss", 7)).toEqual(
            tossed("sabre", "builtin:sabre.bladeToss", 3),
        );
        expect(tossed("sabre", "builtin:sabre.bladeToss", 7)?.turns).toBe(3);
        // a piece with the whole table keeps its number
        expect(tossed("rifle", "builtin:rifle.toss", 9)?.turns).toBe(9);
        expect(tossed("sabre", "builtin:sabre.toss", 9)?.turns).toBe(9);
    });
});

describe("planHornChannel: a momentary value with no move", () => {
    /** A show's own momentary Position value: no guard move plays it. */
    const POSE = {
        id: "custom:rifle.pose",
        type: "position" as const,
        name: "Pose",
        label: "Pose",
        fits: ["rifle" as const],
        natural: "momentary" as const,
        locked: true,
        defaultLength: 2,
    };
    const planned = (cues: CueInput[]) => {
        const segments = compileCues({
            beats: Array.from({ length: COUNTS }, (_, i) => ({
                id: 100 + i,
                duration: 0.5,
            })),
            marchers: [{ id: 1, section: "Rifle", carries: "rifle" }],
            cues,
            sections: [],
            values: [POSE],
        }).segments(1, "position");
        return {
            segments,
            events: planHornChannel(segments, {
                defaultState: "up",
                secondsPerCount: () => 0.5,
            }),
        };
    };

    it("keeps the hold underneath: no move, no change, over the default and over a position", () => {
        const { segments, events } = planned([
            cue(1, 6, POSE.id, { length: 2 }),
        ]);
        // the compile does give it a momentary segment
        expect(
            segments.some((s) => s.kind === "momentary" && s.value === POSE.id),
        ).toBe(true);
        expect(works(events)).toEqual([]);
        expect(new Set(events.map((e) => e.state))).toEqual(new Set(["up"]));
        wellFormed(events);

        const over = planned([
            cue(1, 2, "builtin:rifle.vertical"),
            cue(2, 6, POSE.id, { length: 2 }),
        ]).events;
        expect(works(over)).toEqual([]);
        for (const c of [5, 6, 7, 8, 9, 12])
            expect(over[hornEventAt(over, c)].state, `count ${c}`).toBe(
                "rifle.vertical",
            );
        wellFormed(over);
    });

    it("stays in a catch position through it", () => {
        const { events } = planned([
            toss(1, 5),
            cue(2, 9, POSE.id, { length: 2 }),
        ]);
        expect(works(events)).toHaveLength(1);
        for (const c of [7, 9, 10, 11, 14])
            expect(events[hornEventAt(events, c)].state, `count ${c}`).toBe(
                "rifle.rightFlat",
            );
    });
});

describe("planHornChannel: a momentary position", () => {
    it("after a catch goes back to the catch position, not to the position the toss replaced", () => {
        // vertical from 2; a toss on 5 caught on 7; left flat on 10 for 2 counts. The compile
        // reports vertical again from 12, which must not bring vertical back
        const cues = [
            cue(1, 2, "builtin:rifle.vertical"),
            toss(2, 5),
            cue(3, 10, "builtin:rifle.leftFlat", { length: 2 }),
        ];
        const segments = segmentsOf("Rifle", cues);
        expect(segments[segments.length - 1]).toMatchObject({
            from: 12,
            kind: "lasting",
            value: "builtin:rifle.vertical",
            cueId: 1,
        });
        const events = eventsOf(cues);
        expect(
            events.slice(-5).map((e) => [e.from, e.to, e.fromState, e.state]),
        ).toEqual([
            [7, 7, null, "rifle.rightFlat"],
            // snapped in over 0.2 s (0.4 of a count)
            [9.6, 10, "rifle.rightFlat", "rifle.leftFlat"],
            [10, 10, null, "rifle.leftFlat"],
            // and back to the catch position over as long, from the click it ends on
            [12, 12.4, "rifle.leftFlat", "rifle.rightFlat"],
            [12.4, 12.4, null, "rifle.rightFlat"],
        ]);
        expect(
            events.filter((e) => e.from > 7).map((e) => e.state),
        ).not.toContain("rifle.vertical");
        wellFormed(events);
        // no instant jump anywhere from before it to after it
        expectNoPop(stepsOver(events, 9, 14), "a momentary left flat");
        // and the performer is still staying: vertical's segment going on changes nothing
        expect(holdAt(events, 23)).toEqual(holdOf("rifle", "rifle.rightFlat"));
    });

    it("under the default returns to it by a change as long as its own lead-in, not an instant cut", () => {
        const events = eventsOf([
            cue(1, 10, "builtin:rifle.leftFlat", { length: 2, transition: 2 }),
        ]);
        expect(events.map((e) => [e.from, e.to, e.fromState, e.state])).toEqual(
            [
                [0, 0, null, "up"],
                [9, 10, "up", "rifle.leftFlat"],
                [10, 10, null, "rifle.leftFlat"],
                [12, 13, "rifle.leftFlat", "up"],
                [13, 13, null, "up"],
            ],
        );
        expectNoPop(stepsOver(events, 8, 14), "a momentary left flat");
        expect(holdAt(events, 13)).toEqual(holdOf("rifle", "rifle.rightFlat"));
    });

    it("that a lasting cue follows on the count it ends changes to that cue's position, never by a cut", () => {
        // the compile gives vertical no lead-in: left flat covers it. It changes over a snap from 12
        const cues = [
            cue(1, 10, "builtin:rifle.leftFlat", { length: 2 }),
            cue(2, 12, "builtin:rifle.vertical", { transition: 2 }),
        ];
        expect(
            segmentsOf("Rifle", cues)
                .slice(-2)
                .map((s) => [s.from, s.kind]),
        ).toEqual([
            [10, "momentary"],
            [12, "lasting"],
        ]);
        const events = eventsOf(cues);
        expect(
            events.slice(-2).map((e) => [e.from, e.to, e.fromState, e.state]),
        ).toEqual([
            [12, 12.4, "rifle.leftFlat", "rifle.vertical"],
            [12.4, 12.4, null, "rifle.vertical"],
        ]);
        expectNoPop(stepsOver(events, 9, 14), "left flat into vertical");
    });

    /** Where the plan leaves the performer, and every state it passes through from count `after`. */
    const endOf = (cues: CueInput[], after = 0) => {
        const events = eventsOf(cues);
        wellFormed(events);
        return {
            events,
            last: events[events.length - 1].state,
            states: events.filter((e) => e.from >= after).map((e) => e.state),
        };
    };
    const leftFlat = (id: number, count: number, length = 2) =>
        cue(id, count, "builtin:rifle.leftFlat", { length });
    const vertical = (id: number, count: number, length = 2) =>
        cue(id, count, "builtin:rifle.vertical", { length });

    it("followed at once by another returns, after the second, to what the first was covering: the default", () => {
        // left flat on 10 for 2, vertical on 12 for 2, under the default
        const { events, last } = endOf([leftFlat(1, 10), vertical(2, 12)]);
        expect(last).toBe("up");
        expect(
            events.slice(-2).map((e) => [e.from, e.fromState, e.state]),
        ).toEqual([
            [14, "rifle.vertical", "up"],
            [14.4, null, "up"],
        ]);
        expect(holdAt(events, 23)).toEqual(holdOf("rifle", "rifle.rightFlat"));
        expectNoPop(stepsOver(events, 9, 16), "two momentary positions");
    });

    it("followed at once by another, under a lasting vertical, ends in vertical", () => {
        const { last, states } = endOf(
            [
                cue(1, 2, "builtin:rifle.vertical"),
                leftFlat(2, 10),
                cue(3, 12, "builtin:rifle.rightFlat", { length: 2 }),
            ],
            14,
        );
        expect(last).toBe("rifle.vertical");
        expect(states).not.toContain("rifle.leftFlat");
    });

    it("overlapped by another returns to what the first was covering", () => {
        // left flat on 10 for 4; vertical on 12 for 4 cuts it
        const { last, events } = endOf([
            leftFlat(1, 10, 4),
            vertical(2, 12, 4),
        ]);
        expect(last).toBe("up");
        expect(events[events.length - 1].from).toBeGreaterThanOrEqual(16);
        expect(holdAt(events, 23)).toEqual(holdOf("rifle", "rifle.rightFlat"));
    });

    it("three in a row return to what the first was covering", () => {
        const { last, states } = endOf(
            [leftFlat(1, 10), vertical(2, 12), leftFlat(3, 14)],
            16.1,
        );
        expect(last).toBe("up");
        expect(states).toEqual(["up"]);
    });

    it("directly after a catch, followed directly by another, ends in the catch position", () => {
        // vertical from 2; a toss on 5 caught on 7; left flat on 7 for 2; vertical on 9 for 2
        const { last, events } = endOf([
            cue(1, 2, "builtin:rifle.vertical"),
            toss(2, 5),
            leftFlat(3, 7),
            vertical(4, 9),
        ]);
        expect(last).toBe("rifle.rightFlat");
        expect(holdAt(events, 23)).toEqual(holdOf("rifle", "rifle.rightFlat"));
        expectNoPop(stepsOver(events, 6.5, 13), "two after a catch");
    });

    it("of a horn keeps today's cut back on the count after it", () => {
        const events = eventsOf(
            [cue(1, 10, "builtin:horn.down", { length: 2, transition: 2 })],
            "Trumpet",
        );
        expect(events.map((e) => [e.from, e.to, e.fromState, e.state])).toEqual(
            [
                [0, 0, null, "up"],
                [9, 10, "up", "carry"],
                [10, 10, null, "carry"],
                [12, 12, null, "up"],
            ],
        );
    });
});

describe("planHornChannel: moves back to back (owner, 2026-12-12: no pop)", () => {
    const BPMS = [90, 120, 180];
    /** Counts between a catch and the next release: none, and up to more than the toss's whole prep. */
    const GAPS = [0, 0.5, 1, 1.5, 2];
    /** Two tosses, the second released `gap` counts after the first is caught on 7. */
    const twoTosses = (gap: number, bpm: number) =>
        planHornChannel(
            [
                seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
                seg(5, 7, "momentary", TOSS_VALUE, 1, { turns: 2 }),
                ...(gap > 0
                    ? [seg(7, 7 + gap, "default", RIGHT_FLAT_VALUE, null)]
                    : []),
                seg(7 + gap, 9 + gap, "momentary", TOSS_VALUE, 2, { turns: 2 }),
                seg(9 + gap, 24, "default", RIGHT_FLAT_VALUE, null),
            ],
            { defaultState: "up", secondsPerCount: () => 60 / bpm },
        );

    it("rounds the prep there is time for down to a quarter count, so tempos don't multiply rows", () => {
        const second = (gap: number) => works(twoTosses(gap, 120))[1];
        // 0.6 of a count since the catch: half a count of prep, starting a tenth of a count after it
        expect(second(0.6)).toMatchObject({ from: 7.1, work: { prep: 0.5 } });
        expect(second(0.6).work!.release).toBeCloseTo(7.6, 9);
        expect(second(0.2).work!.prep).toBe(0);
        expect(second(0.2).from).toBeCloseTo(7.2, 9);
        expect(second(1.3).work!.prep).toBe(1.25);
        // a snap's length after a catch (0.4 of a count at 120 bpm, 0.6 at 180) is no row of its own
        for (const bpm of [120, 180]) {
            const events = eventsOf(
                [toss(1, 5), cue(2, 7, "builtin:rifle.leftFlat"), toss(3, 8)],
                "Rifle",
                () => 60 / bpm,
            );
            const prep = works(events)[1].work!.prep!;
            expect(prep * 4).toBe(Math.round(prep * 4));
            wellFormed(events);
            expectNoPop(stepsOver(events, 6.5, 11), `${bpm} bpm`);
        }
    });

    it("gives the second toss the prep there is time for", () => {
        const second = (gap: number) => works(twoTosses(gap, 120))[1];
        expect(second(0)).toMatchObject({
            from: 7,
            to: 9,
            fromState: "rifle.rightFlat",
            work: { release: 7, prep: 0 },
        });
        expect(second(0.5)).toMatchObject({
            from: 7,
            to: 9.5,
            work: { release: 7.5, prep: 0.5 },
        });
        // a count: straight from the catch into a quick dip and throw
        expect(second(1)).toMatchObject({
            from: 7,
            to: 10,
            work: { release: 8, prep: 1 },
        });
        // a count and a half is its whole lead, and two counts leave it half a count to stand
        expect(second(1.5)).toMatchObject({ from: 7, to: 10.5 });
        expect(second(1.5).work).not.toHaveProperty("prep");
        expect(second(2)).toMatchObject({ from: 7.5, to: 11 });
        expect(second(2).work).not.toHaveProperty("prep");
        for (const gap of GAPS) {
            const events = twoTosses(gap, 120);
            wellFormed(events);
            // the first is never cut: it is caught on 7
            expect(works(events)[0]).toMatchObject({ from: 3.5, to: 7 });
        }
    });

    it.each(GAPS)(
        "two tosses %s counts apart never step above the jump limit",
        (gap) => {
            for (const bpm of BPMS) {
                const events = twoTosses(gap, bpm);
                expectNoPop(
                    stepsOver(events, 3, 12),
                    `${gap} apart at ${bpm} bpm`,
                );
                // each is caught exactly in right flat
                for (const c of [7, 9 + gap])
                    expect(holdAt(events, c)).toEqual(
                        holdOf("rifle", "rifle.rightFlat"),
                    );
            }
        },
    );

    it("two compiled tosses on the count of each other's catch join without a jump", () => {
        for (const bpm of BPMS) {
            const events = eventsOf(
                [toss(1, 5, 2, 2), toss(2, 7, 2, 2), toss(3, 9, 1, 1)],
                "Rifle",
                () => 60 / bpm,
            );
            expect(works(events).map((e) => [e.from, e.to])).toEqual([
                [3.5, 7],
                [7, 9],
                [9, 10],
            ]);
            wellFormed(events);
            expectNoPop(stepsOver(events, 3, 11), `${bpm} bpm`);
        }
    });

    /** A test spin and a test toss of one family, by the values that play them. */
    const TEST_MOVES: Record<string, GuardMove> = {
        "test.spin": SPIN,
        "test.toss": TOSS,
    };
    const testMove = (value: string | null) =>
        (value !== null && TEST_MOVES[value.replace("builtin:", "")]) || null;
    /** A 2-count spin on 5, then a toss released `gap` counts after the spin ends on 7. */
    const spinThenToss = (gap: number, bpm: number) =>
        planHornChannel(
            [
                seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
                seg(5, 7, "momentary", "builtin:test.spin", 1),
                ...(gap > 0
                    ? [seg(7, 7 + gap, "default", RIGHT_FLAT_VALUE, null)]
                    : []),
                seg(7 + gap, 9 + gap, "momentary", "builtin:test.toss", 2),
                seg(9 + gap, 24, "default", RIGHT_FLAT_VALUE, null),
            ],
            {
                defaultState: "up",
                secondsPerCount: () => 60 / bpm,
                moveOf: testMove,
            },
        );

    it("a drop spin straight into a toss never steps above the jump limit", () => {
        for (const gap of [0, 1])
            for (const bpm of BPMS) {
                const events = spinThenToss(gap, bpm);
                const [spin, toss] = works(events);
                // the spin is back in its position on 7 and ends where the toss starts
                expect(spin).toMatchObject({ from: 5, to: toss.from });
                expect(toss.from).toBe(gap === 0 ? 7 : 7.5);
                expect(toss.work!.prep).toBe(gap === 0 ? 0 : undefined);
                wellFormed(events);
                expectNoPop(
                    stepsOver(events, 4.5, 10 + gap, TEST_MOVES),
                    `${gap} apart at ${bpm} bpm`,
                );
            }
    });

    it("a toss right behind a change of position leaves from the position, on its click", () => {
        // vertical's transition runs 4 to 5, and the toss is released on 5
        const events = eventsOf([
            cue(1, 5, "builtin:rifle.vertical", { transition: 2 }),
            toss(2, 5),
        ]);
        const [work] = works(events);
        expect(work).toMatchObject({
            from: 5,
            to: 7,
            fromState: "rifle.vertical",
            work: { release: 5, prep: 0 },
        });
        wellFormed(events);
        for (const bpm of BPMS)
            expectNoPop(stepsOver(events, 3.5, 8), `${bpm} bpm`);
    });

    it("a toss on the show's first count has no prep, and one cut by the show's end is caught there", () => {
        const first = eventsOf([toss(1, 0)]);
        expect(works(first)[0]).toMatchObject({
            from: 0,
            to: 2,
            work: { prep: 0 },
        });
        // a 6-count toss on 22 of a 24-count show: the compile ends it on 24
        const last = eventsOf([toss(1, 22, 6, 6)]);
        expect(works(last)[0]).toMatchObject({
            from: 20.5,
            to: 24,
            work: { length: 2, turns: 6 },
        });
        for (const events of [first, last]) {
            wellFormed(events);
            for (const e of works(events)) expect(e.to).toBeGreaterThan(e.from);
        }
    });
});

describe("planHornChannel: a move with no end position (a spin)", () => {
    const VERTICAL_VALUE = "builtin:rifle.vertical";
    const plan = (segments: CueSegment[]) =>
        planHornChannel(segments, {
            defaultState: "up",
            secondsPerCount: () => 0.5,
            moveOf: (value) => (value === "builtin:test.spin" ? SPIN : null),
        });
    const spin = seg(5, 9, "momentary", "builtin:test.spin", 1);

    it("goes back to the position underneath", () => {
        const events = plan([
            seg(0, 2, "default", RIGHT_FLAT_VALUE, null),
            seg(2, 5, "lasting", VERTICAL_VALUE, 3),
            spin,
            seg(9, 24, "lasting", VERTICAL_VALUE, 3),
        ]);
        expect(events.slice(-2)).toEqual([
            {
                from: 5,
                to: 10,
                state: "rifle.vertical",
                fromState: "rifle.vertical",
                work: {
                    move: "test.spin",
                    release: 5,
                    length: 4,
                    nudge: 0,
                },
            },
            { from: 10, to: 10, state: "rifle.vertical", fromState: null },
        ]);
    });

    it("settles into the position that arrives where its cue ends, as before", () => {
        const events = plan([
            seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
            spin,
            seg(9, 24, "lasting", VERTICAL_VALUE, 2),
        ]);
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            {
                from: 5,
                to: 10,
                state: "rifle.vertical",
                fromState: "up",
                work: {
                    move: "test.spin",
                    release: 5,
                    length: 4,
                    nudge: 0,
                    arrives: 9,
                },
            },
            { from: 10, to: 10, state: "rifle.vertical", fromState: null },
        ]);
    });

    it("starts a change that lands later no sooner than the spin has settled", () => {
        const events = plan([
            seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
            spin,
            seg(9, 9.5, "default", RIGHT_FLAT_VALUE, null),
            { ...seg(9.5, 10.5, "transition", VERTICAL_VALUE, 2) },
            seg(10.5, 24, "lasting", VERTICAL_VALUE, 2),
        ]);
        expect(events.slice(1).map((e) => [e.from, e.to, e.state])).toEqual([
            [5, 9.5, "up"],
            [9.5, 10.5, "rifle.vertical"],
            [10.5, 10.5, "rifle.vertical"],
        ]);
        wellFormed(events);
    });
});

describe("planHorn: a move with a least prep (the parallel toss always has half a count)", () => {
    const PARALLEL_VALUE = "builtin:rifle.parallelToss";
    const VERTICAL_VALUE = "builtin:rifle.vertical";
    const DROP_SPIN_VALUE = "builtin:rifle.dropSpin";
    const options = { defaultState: "up" as const, secondsPerCount: () => 0.5 };
    const plan = (segments: CueSegment[]) => planHorn(segments, options);
    /** A parallel toss released on `count`, a count in the air, as cue 9, and what is underneath going on after it: the default, or cue 1's vertical. */
    const parallel = (
        count: number,
        under: "default" | "vertical" = "default",
    ) => [
        seg(count, count + 1, "momentary", PARALLEL_VALUE, 9, { turns: 1 }),
        under === "default"
            ? seg(count + 1, 24, "default", RIGHT_FLAT_VALUE, null)
            : seg(count + 1, 24, "lasting", VERTICAL_VALUE, 1),
    ];
    const tossOf = (events: readonly HornEvent[]) =>
        events.find((e) => e.work?.move === "rifle.parallelToss");

    it("declares half a count, the only move that declares any", () => {
        expect(guardMoveById("rifle.parallelToss")!.minPrep).toBe(0.5);
    });

    it("plays its whole prep with room for it, and lists nothing", () => {
        const { events, unplayed } = plan([
            seg(0, 8, "default", RIGHT_FLAT_VALUE, null),
            ...parallel(8),
        ]);
        expect(unplayed).toEqual([]);
        expect(tossOf(events)).toMatchObject({
            from: 6.5,
            to: 9,
            fromState: "up",
            state: "rifle.overheadFlat",
        });
        expect(tossOf(events)!.work).not.toHaveProperty("prep");
        expect(
            planHornChannel(
                [seg(0, 8, "default", RIGHT_FLAT_VALUE, null), ...parallel(8)],
                options,
            ),
        ).toEqual(events);
    });

    it("behind a change of position that lands on its release, the change ends half a count sooner", () => {
        const { events, unplayed } = plan([
            seg(0, 6, "default", RIGHT_FLAT_VALUE, null),
            seg(6, 8, "transition", VERTICAL_VALUE, 1),
            ...parallel(8, "vertical"),
        ]);
        expect(unplayed).toEqual([]);
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            { from: 6, to: 7.5, state: "rifle.vertical", fromState: "up" },
            {
                from: 7.5,
                to: 9,
                state: "rifle.overheadFlat",
                fromState: "rifle.vertical",
                work: {
                    move: "rifle.parallelToss",
                    release: 8,
                    length: 1,
                    nudge: expect.any(Number),
                    turns: 1,
                    prep: 0.5,
                },
            },
            { from: 9, to: 9, state: "rifle.overheadFlat", fromState: null },
        ]);
        wellFormed(events);
        expectNoPop(stepsOver(events, 5.5, 9.5), "behind a change");
    });

    it("a change that ends with room to spare is left alone", () => {
        const { events } = plan([
            seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
            seg(5, 7, "transition", VERTICAL_VALUE, 1),
            seg(7, 8, "lasting", VERTICAL_VALUE, 1),
            ...parallel(8, "vertical"),
        ]);
        expect(events[1]).toMatchObject({ from: 5, to: 7 });
        // a count since the change: a count of prep
        expect(tossOf(events)).toMatchObject({ from: 7, work: { prep: 1 } });
    });

    it("a snap that lands on its release keeps its length and moves half a count sooner", () => {
        // 0.2 s at half a second a count: 0.4 of a count, from 7.6 to 8
        const snap = {
            ...seg(8, 8, "transition", VERTICAL_VALUE, 1),
            snap: true,
        };
        const { events, unplayed } = plan([
            seg(0, 8, "default", RIGHT_FLAT_VALUE, null),
            snap,
            ...parallel(8, "vertical"),
        ]);
        expect(unplayed).toEqual([]);
        expect(events[1].from).toBeCloseTo(7.1, 9);
        expect(events[1]).toMatchObject({ to: 7.5, state: "rifle.vertical" });
        expect(tossOf(events)).toMatchObject({
            from: 7.5,
            work: { prep: 0.5 },
        });
        wellFormed(events);
    });

    it("a snap with a catch right before it has nowhere to go: the toss is left out", () => {
        const snap = {
            ...seg(8, 8, "transition", VERTICAL_VALUE, 1),
            snap: true,
        };
        const before = [
            seg(0, 5.75, "default", RIGHT_FLAT_VALUE, null),
            // caught on 7.75: the snap runs from there to 8
            seg(5.75, 7.75, "momentary", TOSS_VALUE, 2, { turns: 2 }),
            snap,
        ];
        const { events, unplayed } = plan([
            ...before,
            ...parallel(8, "vertical"),
        ]);
        expect(unplayed).toEqual([
            {
                cueId: 9,
                move: "rifle.parallelToss",
                release: 8,
                reason: "prep",
                needs: 0.5,
                has: 0,
            },
        ]);
        expect(tossOf(events)).toBeUndefined();
        // the position underneath stays, as without the cue
        expect(events).toEqual(planHornChannel(before, options));
        expect(events[events.length - 1]).toMatchObject({
            from: 8,
            state: "rifle.vertical",
        });
    });

    it("behind a spin that settles on its release, the spin settles half a count sooner", () => {
        const spinThen = (rest: CueSegment[]) =>
            plan([
                seg(0, 4, "default", RIGHT_FLAT_VALUE, null),
                seg(4, 8, "momentary", DROP_SPIN_VALUE, 1),
                ...rest,
            ]);
        const alone = works(
            spinThen([seg(8, 24, "default", RIGHT_FLAT_VALUE, null)]).events,
        )[0];
        expect(alone).toMatchObject({ from: 4, to: 9, work: { length: 4 } });
        const { events, unplayed } = spinThen(parallel(8));
        expect(unplayed).toEqual([]);
        const [spin, toss] = works(events);
        // its first click stays; three and a half counts, cut where the prep starts
        expect(spin).toMatchObject({
            from: 4,
            to: 7.5,
            work: { release: 4, length: 3.5 },
        });
        expect(toss).toMatchObject({
            from: 7.5,
            to: 9,
            fromState: "up",
            work: { release: 8, prep: 0.5 },
        });
        wellFormed(events);
        expectNoPop(stepsOver(events, 3.5, 9.5), "behind a spin");
    });

    /** Whether the piece turns anywhere in the events' moves named `move`, through the real sampler. */
    const turnsIn = (
        events: readonly HornEvent[],
        move: string,
        family: "rifle" | "flag",
    ) => {
        const e = events.find((x) => x.work?.move === move)!;
        const ctx = {
            ...e.work!,
            from: holdOf(family, e.fromState ?? e.state),
            to: holdOf(family, e.state),
        };
        for (let c = e.from; c < e.to; c += 1 / 16)
            if (
                sampleMove(guardMoveById(move)!, ctx, c - e.work!.release)
                    .turnRate !== 0
            )
                return true;
        return false;
    };

    it.each([
        // half a count in, one loop, half a count out: exactly its cue, nothing to spare
        ["rifle", "rifle.flourish", 3, "rifle.parallelToss", 0.5],
    ] as const)(
        "%s: a %s cue of one whole loop (%i counts) ending on the release plays whole, and the toss is the one left out (app run 3)",
        (family, spin, length, tossed, needs) => {
            const before = [
                seg(0, 10, "default", RIGHT_FLAT_VALUE, null),
                seg(10, 10 + length, "momentary", `builtin:${spin}`, 1),
            ];
            const { events, unplayed, short } = plan([
                ...before,
                seg(
                    10 + length,
                    11 + length,
                    "momentary",
                    `builtin:${tossed}`,
                    9,
                    {
                        turns: 1,
                    },
                ),
                seg(11 + length, 24, "default", RIGHT_FLAT_VALUE, null),
            ]);
            expect(guardMoveById(tossed)!.minPrep).toBe(needs);
            expect(unplayed).toEqual([
                {
                    cueId: 9,
                    move: tossed,
                    release: 10 + length,
                    reason: "prep",
                    needs,
                    has: 0,
                },
            ]);
            expect(short).toEqual([]);
            // the move before is as it is with no toss behind it, and it turns
            const alone = planHornChannel(
                [
                    ...before,
                    seg(10 + length, 24, "default", RIGHT_FLAT_VALUE, null),
                ],
                options,
            );
            expect(works(events)).toEqual(works(alone));
            expect(works(events)[0].work).toMatchObject({ move: spin, length });
            expect(turnsIn(events, spin, family)).toBe(true);
        },
    );

    it.each([
        // the flag's double time blends in and out (no `enters` since 2026-12-14): one loop is one count
        ["flag", "flag.doubleTime", 2, "flag.parallelToss", 0.75],
        ["flag", "flag.doubleTime", 3, "flag.parallelToss", 0.75],
        ["rifle", "rifle.flourish", 5, "rifle.parallelToss", 0.5],
    ] as const)(
        "%s: a %s cue with a loop to spare (%i counts) gives the room and still turns",
        (family, spin, length, tossed, needs) => {
            const { events, unplayed, short } = plan([
                seg(0, 10, "default", RIGHT_FLAT_VALUE, null),
                seg(10, 10 + length, "momentary", `builtin:${spin}`, 1),
                seg(
                    10 + length,
                    11 + length,
                    "momentary",
                    `builtin:${tossed}`,
                    9,
                    {
                        turns: 1,
                    },
                ),
                seg(11 + length, 24, "default", RIGHT_FLAT_VALUE, null),
            ]);
            expect(unplayed).toEqual([]);
            expect(short).toEqual([]);
            const [first, second] = works(events);
            expect(first.work).toMatchObject({
                move: spin,
                release: 10,
                length: length - needs,
            });
            expect(second.work).toMatchObject({ move: tossed, prep: needs });
            expect(turnsIn(events, spin, family)).toBe(true);
            wellFormed(events);
        },
    );

    it("lists a spin that plays for less than one whole loop, by its cue: one cued too short, and one an event cuts", () => {
        // a flourish needs three counts; cued for two it changes in and out and never turns
        const cued = plan([
            seg(0, 10, "default", RIGHT_FLAT_VALUE, null),
            seg(10, 12, "momentary", "builtin:rifle.flourish", 4),
            seg(12, 24, "default", RIGHT_FLAT_VALUE, null),
        ]);
        expect(cued.short).toEqual([
            { cueId: 4, move: "rifle.flourish", release: 10, needs: 3, has: 2 },
        ]);
        expect(turnsIn(cued.events, "rifle.flourish", "rifle")).toBe(false);
        // a whole one is not listed
        expect(
            plan([
                seg(0, 10, "default", RIGHT_FLAT_VALUE, null),
                seg(10, 13, "momentary", "builtin:rifle.flourish", 4),
                seg(13, 24, "default", RIGHT_FLAT_VALUE, null),
            ]).short,
        ).toEqual([]);
        // a toss released two counts into it cuts it there
        const cut = plan([
            seg(0, 10, "default", RIGHT_FLAT_VALUE, null),
            seg(10, 13, "momentary", "builtin:rifle.flourish", 4),
            seg(12, 13, "momentary", TOSS_VALUE, 5, { turns: 1 }),
            seg(13, 24, "default", RIGHT_FLAT_VALUE, null),
        ]);
        expect(cut.short).toMatchObject([
            { cueId: 4, move: "rifle.flourish", needs: 3 },
        ]);
        expect(cut.short[0].has).toBeLessThan(3);
    });

    it("lists a spin too short for the position it ends in: a flag carve out of a slam needs its four counts whatever it settles into", () => {
        const carve = (length: number, after: CueSegment) =>
            planHorn(
                [
                    seg(0, 4, "default", "", null),
                    seg(4, 6, "transition", "builtin:flag.slam", 1),
                    seg(6, 6 + length, "momentary", "builtin:flag.carve", 2),
                    after,
                ],
                options,
            );
        // staying in the slam: a way each end, four counts
        const stays = (length: number) =>
            carve(
                length,
                seg(6 + length, 24, "lasting", "builtin:flag.slam", 1),
            );
        expect(stays(4).short).toEqual([]);
        expect(stays(2).short).toMatchObject([{ cueId: 2, needs: 4, has: 2 }]);
        // a position arriving as it ends: a way at one end only, and still four
        const arrives = (length: number) =>
            carve(
                length,
                seg(6 + length, 24, "lasting", "builtin:flag.frontAngle", 3),
            );
        const whole = arrives(4);
        expect(works(whole.events)[0]).toMatchObject({
            fromState: "flag.slam",
            state: "flag.frontAngle",
        });
        expect(whole.short).toEqual([]);
        expect(arrives(2).short).toMatchObject([
            { cueId: 2, move: "flag.carve", needs: 4, has: 2 },
        ]);
    });

    it("lists a one-count flutter out of flat right, which needs two, and not one out of carry", () => {
        const flutter = (position: string, length: number) =>
            planHorn(
                [
                    seg(0, 4, "default", "", null),
                    seg(4, 6, "transition", position, 1),
                    seg(6, 6 + length, "momentary", "builtin:flag.flutter", 2),
                    seg(6 + length, 24, "lasting", position, 1),
                ],
                options,
            ).short;
        expect(flutter("builtin:flag.flatRight", 1)).toEqual([
            { cueId: 2, move: "flag.flutter", release: 6, needs: 2, has: 1 },
        ]);
        expect(flutter("builtin:flag.flatRight", 2)).toEqual([]);
        expect(flutter("builtin:flag.carry", 1)).toEqual([]);
    });

    it("a spin of a count has nothing to give: the toss is left out and the spin plays whole", () => {
        const before = [
            seg(0, 7, "default", RIGHT_FLAT_VALUE, null),
            seg(7, 8, "momentary", DROP_SPIN_VALUE, 1),
        ];
        const { events, unplayed } = plan([...before, ...parallel(8)]);
        expect(unplayed).toMatchObject([{ cueId: 9, release: 8, has: 0 }]);
        expect(works(events)).toHaveLength(1);
        expect(works(events)[0].work).toMatchObject({ length: 1 });
    });

    it("behind a catch the catch stays on its beat: a count later it has a count of prep", () => {
        const { events, unplayed } = plan([
            seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
            seg(5, 7, "momentary", TOSS_VALUE, 1, { turns: 2 }),
            seg(7, 8, "default", RIGHT_FLAT_VALUE, null),
            ...parallel(8),
        ]);
        expect(unplayed).toEqual([]);
        const [first, second] = works(events);
        expect(first).toMatchObject({ to: 7, state: "rifle.rightFlat" });
        expect(second).toMatchObject({
            from: 7,
            fromState: "rifle.rightFlat",
            work: { release: 8, prep: 1 },
        });
        expectNoPop(stepsOver(events, 6.5, 9.5), "a count behind a catch");
    });

    it("half a count behind a catch is the least: it plays, and the catch is held until the prep", () => {
        const { events, unplayed } = plan([
            seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
            seg(5, 7, "momentary", TOSS_VALUE, 1, { turns: 2 }),
            seg(7, 7.5, "default", RIGHT_FLAT_VALUE, null),
            ...parallel(7.5),
        ]);
        expect(unplayed).toEqual([]);
        expect(works(events)[0].to).toBe(7);
        expect(works(events)[1]).toMatchObject({
            from: 7,
            work: { release: 7.5, prep: 0.5 },
        });
        expectNoPop(stepsOver(events, 6.5, 9), "half a count behind a catch");
    });

    it("with less than half a count since a catch it cannot play: the catch position stays and the plan says so", () => {
        for (const gap of [0, 0.25, 0.4]) {
            const before = [
                seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
                seg(5, 7, "momentary", TOSS_VALUE, 1, { turns: 2 }),
                ...(gap > 0
                    ? [seg(7, 7 + gap, "default", RIGHT_FLAT_VALUE, null)]
                    : []),
            ];
            const { events, unplayed } = plan([
                ...before,
                ...parallel(7 + gap),
            ]);
            expect(unplayed).toHaveLength(1);
            expect(unplayed[0]).toMatchObject({
                cueId: 9,
                move: "rifle.parallelToss",
                release: 7 + gap,
                reason: "prep",
                needs: 0.5,
            });
            expect(unplayed[0].has).toBeCloseTo(gap, 9);
            expect(works(events)).toHaveLength(1);
            expect(events[events.length - 1]).toEqual({
                from: 7,
                to: 7,
                state: "rifle.rightFlat",
                fromState: null,
            });
        }
    });

    it("on the first count of the show there is no time before it: left out, the default hold stays", () => {
        const { events, unplayed } = plan(parallel(0));
        expect(unplayed).toEqual([
            {
                cueId: 9,
                move: "rifle.parallelToss",
                release: 0,
                reason: "prep",
                needs: 0.5,
                has: 0,
            },
        ]);
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
        ]);
        // from the "and" of the first count it has its least
        const later = plan([
            seg(0, 0.5, "default", RIGHT_FLAT_VALUE, null),
            ...parallel(0.5),
        ]);
        expect(later.unplayed).toEqual([]);
        expect(tossOf(later.events)).toMatchObject({
            from: 0,
            work: { prep: 0.5 },
        });
    });

    it("comes through the compile as any toss does: its number from the cue, no higher than a 3", () => {
        const planned = (turns: number, count = 8) =>
            planHorn(
                segmentsOf("Rifle", [
                    toss(1, 4),
                    cue(2, count, PARALLEL_VALUE, {
                        length: 2,
                        settings: { turns },
                    }),
                ]),
                options,
            );
        expect(works(planned(2).events)[1]).toMatchObject({
            from: 6.5,
            to: 10,
            fromState: "rifle.rightFlat",
            state: "rifle.overheadFlat",
            work: { release: 8, length: 2, turns: 2 },
        });
        expect(works(planned(9).events)[1].work!.turns).toBe(3);
        // on the count of the catch before it: left out, by its cue's id
        expect(planned(1, 6).unplayed).toMatchObject([
            { cueId: 2, release: 6, has: 0 },
        ]);
        expect(works(planned(1, 6).events)).toHaveLength(1);
    });

    it("never plans it with less than its least prep, and a move without one is never listed", () => {
        for (let gap = 0; gap <= 2; gap += 0.125) {
            const { events, unplayed } = plan([
                seg(0, 5, "default", RIGHT_FLAT_VALUE, null),
                seg(5, 7, "momentary", TOSS_VALUE, 1, { turns: 2 }),
                ...(gap > 0
                    ? [seg(7, 7 + gap, "default", RIGHT_FLAT_VALUE, null)]
                    : []),
                ...parallel(7 + gap),
                seg(8 + gap, 10 + gap, "momentary", TOSS_VALUE, 3, {
                    turns: 1,
                }),
            ]);
            const toss = tossOf(events);
            expect(toss === undefined, `gap ${gap}`).toBe(gap < 0.5);
            expect(unplayed.length, `gap ${gap}`).toBe(gap < 0.5 ? 1 : 0);
            for (const u of unplayed) expect(u.move).toBe("rifle.parallelToss");
            if (toss?.work?.prep !== undefined)
                expect(toss.work.prep).toBeGreaterThanOrEqual(0.5);
            wellFormed(events);
        }
    });
});

describe("planHorn: a momentary position's way back", () => {
    const planned = (section: string, cues: CueInput[]) =>
        planHorn(segmentsOf(section, cues), {
            defaultState: "up",
            secondsPerCount: () => 0.5,
        });
    /** A flat held on counts 4 and 5 that took 3 counts to get to: its way back would run from 6 to 9. */
    const flat = cue(1, 4, "builtin:flag.flatRight", {
        length: 2,
        transition: 4,
    });

    it.for([
        ["flag.toss", 2],
        ["flag.toss", 1],
        ["flag.dropSpin", 4],
    ] as const)(
        "ends by the first click of a %s %i counts long behind it",
        ([move, length]) => {
            const { events, unplayed } = planned("Flag", [
                flat,
                cue(2, 8, `builtin:${move}`, { length }),
            ]);
            const [played] = works(events);
            expect(played).toMatchObject({
                from: 8,
                fromState: "up",
                work: { move, release: 8, length },
            });
            expect(events[events.indexOf(played) - 1]).toMatchObject({
                from: 6,
                to: 8,
                state: "up",
                fromState: "flag.flatRight",
            });
            expect(unplayed).toEqual([]);
            wellFormed(events);
        },
    );

    it("leaves a snap's room for a position that lands while it is going on", () => {
        const { events } = planned("Flag", [
            cue(1, 6, "builtin:flag.flatRight", { length: 3, transition: 4 }),
            cue(2, 12, "builtin:flag.overheadFlat"),
        ]);
        const change = events.find(
            (e) => e.state === "flag.overheadFlat" && e.fromState !== null,
        )!;
        expect(change).toMatchObject({ fromState: "up", to: 12 });
        expect(change.from).toBeCloseTo(11.6);
        wellFormed(events);
    });

    it("changes back, never cuts, from a position a spin settled into", () => {
        const { events } = planned("Flag", [
            cue(1, 2, "builtin:flag.dropSpin", { length: 4 }),
            cue(2, 6, "builtin:flag.flatRight", { length: 4 }),
        ]);
        expect(works(events)[0].state).toBe("flag.flatRight");
        expect(events.at(-2)).toMatchObject({
            from: 10,
            state: "up",
            fromState: "flag.flatRight",
        });
        expect(events.at(-2)!.to).toBeCloseTo(10.4);
        expect(events.at(-1)).toMatchObject({ state: "up", fromState: null });
    });

    it("stays in the catch position when the momentary position was that one", () => {
        const { events } = planned("Flag", [
            cue(1, 4, "builtin:flag.toss", { length: 2 }),
            cue(2, 6, "builtin:flag.flatRight", { length: 4 }),
        ]);
        expect(events.at(-1)).toEqual({
            from: 6,
            to: 6,
            state: "flag.flatRight",
            fromState: null,
        });
    });
});

// The owner, 2026-12-22: "keep spinning low circle" until we change it.
describe("planHornChannel: a spin on a lasting cue", () => {
    const spin = (id: number, count: number) =>
        cue(id, count, "builtin:rifle.dropSpin");

    it("spins until the next position, and settles into it on its count", () => {
        const events = eventsOf([
            spin(1, 2),
            cue(2, 18, "builtin:rifle.vertical"),
        ]);
        wellFormed(events);
        expect(works(events)).toHaveLength(1);
        expect(works(events)[0]).toMatchObject({
            from: 2,
            fromState: "up",
            state: "rifle.vertical",
            work: {
                move: "rifle.dropSpin",
                release: 2,
                length: 16,
                arrives: 18,
            },
        });
        expect(events.at(-1)!.state).toBe("rifle.vertical");
    });

    it("spins to the end of the show with nothing after it", () => {
        expect(works(eventsOf([spin(1, 2)]))[0].work).toMatchObject({
            release: 2,
            length: COUNTS - 2,
        });
    });

    it("goes on after a toss laid over it, though the toss is caught in a position", () => {
        const events = eventsOf([
            spin(1, 0),
            toss(2, 8),
            cue(3, 20, "builtin:rifle.vertical"),
        ]);
        wellFormed(events);
        expect(
            works(events).map((e) => [e.work!.move, e.work!.release]),
        ).toEqual([
            ["rifle.dropSpin", 0],
            ["rifle.toss", 8],
            ["rifle.dropSpin", 10],
        ]);
        expect(events.at(-1)!.state).toBe("rifle.vertical");
    });

    it("goes on after a position laid over it, and ends where it would have", () => {
        const events = eventsOf([
            spin(1, 0),
            cue(2, 8, "builtin:rifle.vertical", { length: 4 }),
        ]);
        wellFormed(events);
        const last = works(events).at(-1)!;
        expect(last).toMatchObject({
            fromState: "rifle.vertical",
            state: "up",
            work: { release: 12, length: COUNTS - 12 },
        });
        expect(events.at(-1)!.state).toBe("up");
    });

    it("gives way to another lasting spin on its count", () => {
        const events = eventsOf([
            spin(1, 0),
            cue(2, 8, "builtin:rifle.doubleTime"),
        ]);
        expect(
            works(events).map((e) => [e.work!.move, e.work!.release]),
        ).toEqual([
            ["rifle.dropSpin", 0],
            ["rifle.doubleTime", 8],
        ]);
    });
});
