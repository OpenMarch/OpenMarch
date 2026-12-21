// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileCues, heldAt, type CueInput } from "@openmarch/core";
import {
    carryForModel,
    carryForSection,
    guardCarry,
} from "../../instruments/catalog";
import {
    carryForValue,
    familyHornEvents,
    heldHornEvents,
    slotEquipment,
} from "../equipmentSpans";
import { guardMoveById, holdOf } from "../../guard";
import { nudgeOf } from "../../guard/sample";
import {
    hornEventAt,
    planHornChannel,
    sectionCueCarry,
    type HornEvent,
} from "../hornChannel";

const COUNTS = 24;
const GUARD = {
    name: "Color Guard",
    equipment: {
        id: "builtin:equipment.flag",
        name: "Flag",
        label: "Flag",
        holds: "flag" as const,
    },
};

/** A cue for marcher 1 on show count `count`. */
const cue = (
    id: number,
    type: string,
    count: number,
    value: string,
    extra: Partial<CueInput> = {},
): CueInput => ({
    id,
    type,
    beatId: 100 + count,
    value,
    marcherIds: [1],
    ...extra,
});
const equipment = (
    id: number,
    count: number,
    holds: string,
    extra: Partial<CueInput> = {},
) => cue(id, "equipment", count, `builtin:equipment.${holds}`, extra);

/** Marcher 1 of `section` over the show's cues: their pieces, and the compile. */
function compile(section: string, cues: CueInput[] = []) {
    const compiled = compileCues({
        beats: Array.from({ length: COUNTS }, (_, i) => ({
            id: 100 + i,
            duration: 0.5,
        })),
        marchers: [{ id: 1, section, carries: sectionCueCarry(section) }],
        cues,
        sections: [GUARD],
    });
    return {
        compiled,
        held: slotEquipment(
            compiled.segments(1, "equipment"),
            (c) => heldAt(compiled, 1, c),
            carryForSection(section),
        ),
    };
}

describe("carryForValue", () => {
    const flag6 = carryForSection("Color Guard");
    const trumpet = carryForSection("Trumpet");
    const v = (key: string) => `builtin:equipment.${key}`;

    it("keeps the performer's own piece when the item is it", () => {
        expect(carryForValue(v("flag"), "flag", flag6)).toBe(flag6);
        expect(carryForValue(v("trumpet"), "winds", trumpet)).toBe(trumpet);
        // a section without a catalog item: the fallback keeps its own piece
        expect(carryForValue(v("winds"), "winds", trumpet)).toBe(trumpet);
    });

    it("draws the item's own model for anyone, and nothing for Nothing", () => {
        expect(carryForValue(v("flag"), "flag", trumpet)).toEqual(
            guardCarry("flag6"),
        );
        expect(carryForValue(v("rifle"), "rifle", flag6)).toEqual(
            guardCarry("rifle"),
        );
        expect(carryForValue(v("sabre"), "sabre", null)).toEqual(
            guardCarry("sabre"),
        );
        expect(carryForValue(v("tuba"), "winds", flag6)).toEqual(
            carryForModel("contra"),
        );
        expect(carryForValue(v("altoSax"), "winds", trumpet)).toEqual({
            model: "altoSax",
            family: "sax",
        });
        expect(carryForValue(v("snare"), "battery", null)).toEqual({
            model: "snare",
            family: "snare",
        });
        expect(carryForValue(v("none"), "none", trumpet)).toBeNull();
        expect(carryForValue(v("winds"), "winds", flag6)).toBeNull();
    });
});

describe("slotEquipment", () => {
    it("is null for a performer who holds their section's piece all show", () => {
        expect(compile("Color Guard").held).toBeNull();
        expect(compile("Trumpet").held).toBeNull();
        expect(compile("Drum Major").held).toBeNull();
        // a cue for their own piece changes nothing either
        expect(
            compile("Color Guard", [equipment(1, 8, "flag")]).held,
        ).toBeNull();
    });

    it("swaps a guard's flag for a rifle on its count, and back on the next cue", () => {
        const { held } = compile("Color Guard", [
            equipment(1, 8, "rifle"),
            equipment(2, 16, "flag"),
        ]);
        expect(held).toEqual({
            carries: [carryForSection("Color Guard"), guardCarry("rifle")],
            spans: [
                { from: 0, held: 0 },
                { from: 8, held: 1 },
                { from: 16, held: 0 },
            ],
        });
    });

    it("empties the hands for a momentary Nothing, then gives the piece back", () => {
        const { held } = compile("Trumpet", [
            equipment(1, 8, "none", { length: 4 }),
        ]);
        expect(held).toEqual({
            carries: [carryForSection("Trumpet"), null],
            spans: [
                { from: 0, held: 0 },
                { from: 8, held: 1 },
                { from: 12, held: 0 },
            ],
        });
    });

    it("gives a performer who carries nothing a sabre", () => {
        const { held } = compile("Drum Major", [equipment(1, 4, "sabre")]);
        expect(held).toEqual({
            carries: [null, guardCarry("sabre")],
            spans: [
                { from: 0, held: 0 },
                { from: 4, held: 1 },
            ],
        });
    });
});

describe("heldHornEvents", () => {
    const eventsOf = (section: string, cues: CueInput[]) => {
        const { compiled, held } = compile(section, cues);
        const events = planHornChannel(compiled.segments(1, "position"), {
            defaultState: "up",
            secondsPerCount: () => 0.5,
        });
        return heldHornEvents(events, held!, "up");
    };
    const at = (events: ReturnType<typeof eventsOf>, c: number) => {
        const e = events[hornEventAt(events, c)];
        return [e.family, e.state, e.held];
    };

    it("plays each event on the piece in hand, and empty hands on Nothing", () => {
        const events = eventsOf("Trumpet", [
            cue(1, "position", 4, "builtin:horn.down"),
            equipment(2, 8, "none", { length: 4 }),
        ]);
        expect(at(events, 0)).toEqual(["trumpet", "up", 0]);
        expect(at(events, 5)).toEqual(["trumpet", "carry", 0]);
        expect(at(events, 8)).toEqual([null, "up", 1]);
        expect(at(events, 11)).toEqual([null, "up", 1]);
        // the horn comes back to its default hold, not horns down
        expect(at(events, 12)).toEqual(["trumpet", "up", 0]);
        expect(at(events, 20)).toEqual(["trumpet", "up", 0]);
    });

    it("switches a guard to the rifle's hold and back to the flag's", () => {
        const events = eventsOf("Color Guard", [
            equipment(1, 8, "rifle"),
            equipment(2, 16, "flag"),
        ]);
        expect(at(events, 7)).toEqual(["flag", "up", 0]);
        expect(at(events, 8)).toEqual(["rifle", "up", 1]);
        expect(at(events, 16)).toEqual(["flag", "up", 0]);
        expect(events.map((e) => e.from)).toEqual([0, 8, 16]);
    });

    it("lets a Position cue on the swap's count win over the default hold", () => {
        const events = eventsOf("Trumpet", [
            equipment(1, 8, "none", { length: 4 }),
            cue(2, "position", 12, "builtin:horn.down", { transition: 1 }),
        ]);
        expect(at(events, 12)).toEqual(["trumpet", "carry", 0]);
        // nothing starts before the horn is back in hand
        for (const e of events) if (e.from < 12) expect(e.to).toBeLessThan(12);
    });

    const position = (id: number, count: number, value: string, length = 2) =>
        cue(id, "position", count, `builtin:${value}`, { length });

    it("catches a rifle toss where a flag is handed out inside its cue: the compile ends the cue there", () => {
        const events = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            position(2, 5, "rifle.toss"),
            equipment(3, 6, "flag"),
        ]);
        const work = events.filter((e) => e.work);
        // right flat, where it is caught, is the rifle's "up"
        expect(work).toEqual([
            {
                from: 3.5,
                to: 6,
                state: "up",
                fromState: "up",
                work: {
                    move: "rifle.toss",
                    release: 5,
                    length: 1,
                    nudge: 0,
                    turns: 1,
                },
                family: "rifle",
                held: 1,
            },
        ]);
        // the flag comes in on its count, on its default hold
        expect(at(events, 6)).toEqual(["flag", "up", 0]);
        // no flag event plays the rifle's move
        for (const e of events)
            if (e.family === "flag") expect(e.work).toBeUndefined();
        for (const e of events) expect(e.to).toBeGreaterThanOrEqual(e.from);
    });

    it("drops a move whose family isn't the piece in hand at its release", () => {
        // a swing flag fits flag cues, but plays no flag move
        const events = eventsOf("Color Guard", [
            equipment(1, 0, "swingFlag"),
            position(2, 5, "flag.dropSpin"),
        ]);
        expect(events.some((e) => e.work)).toBe(false);
        expect(events.every((e) => e.state === "up")).toBe(true);
    });

    /** A toss right behind another move: it starts on its release click, on 5, and is caught on 7. */
    const tossOn5 = {
        from: 5,
        to: 7,
        state: "rifle.rightFlat" as const,
        fromState: "up" as const,
        work: {
            move: "rifle.toss",
            release: 5,
            length: 2,
            nudge: 0,
            turns: 2,
            prep: 0,
        },
    };
    const caughtOn7 = {
        from: 7,
        to: 7,
        state: "rifle.rightFlat" as const,
        fromState: null,
    };
    const swappedAt = (swap: number) =>
        heldHornEvents(
            [
                { from: 0, to: 0, state: "up", fromState: null },
                tossOn5,
                caughtOn7,
            ],
            {
                carries: [guardCarry("rifle"), carryForSection("Color Guard")],
                spans: [
                    { from: 0, held: 0 },
                    { from: swap, held: 1 },
                ],
            },
            "up",
        );

    it("judges a move's piece at its recorded release, and ends a toss whose piece is taken away in the air", () => {
        const events = swappedAt(5.25);
        expect(events.filter((e) => e.work)).toEqual([
            {
                ...tossOn5,
                state: "up",
                to: 5.25,
                family: "rifle",
                held: 0,
            },
        ]);
        // the flag is on its default hold from the swap, and through the count the rifle would have landed on
        expect(at(events, 5.25)).toEqual(["flag", "up", 1]);
        expect(at(events, 7)).toEqual(["flag", "up", 1]);
    });

    describe("an Equipment change cuts on its count", () => {
        /** The planner's events for marcher 1, before the pieces are told apart. */
        const planned = (section: string, cues: CueInput[]) =>
            planHornChannel(
                compile(section, cues).compiled.segments(1, "position"),
                { defaultState: "up", secondsPerCount: () => 0.5 },
            );
        /** No change of position is under way at or after count `c`: only holds. */
        const cutsOn = (
            events: readonly { from: number; to: number; fromState: unknown }[],
            c: number,
        ) => {
            for (const e of events)
                if (e.to > c && e.from <= c + 1)
                    expect(e.fromState, `event from ${e.from}`).toBeNull();
        };
        const vertical = cue(2, "position", 4, "builtin:rifle.vertical", {
            transition: 2,
        });

        it("to another family: the planner holds the default from the swap's count", () => {
            const cues = [
                equipment(1, 0, "rifle"),
                vertical,
                equipment(3, 10, "flag"),
            ];
            const events = planned("Color Guard", cues);
            expect(events[events.length - 1]).toEqual({
                from: 10,
                to: 10,
                state: "up",
                fromState: null,
            });
            const held = eventsOf("Color Guard", cues);
            expect(at(held, 9.9)).toEqual(["rifle", "rifle.vertical", 1]);
            expect(at(held, 10)).toEqual(["flag", "up", 0]);
            cutsOn(held, 10);
        });

        it("to a piece of the same family: no snap out of the old position on the new piece", () => {
            // the planner's events for a rifle in vertical that is swapped on 10, played over two rifles
            const events = planned("Color Guard", [
                equipment(1, 0, "rifle"),
                vertical,
                equipment(3, 10, "flag"),
            ]);
            const held = heldHornEvents(
                events,
                {
                    carries: [
                        guardCarry("rifle"),
                        { ...guardCarry("rifle"), artwork: "another" },
                    ],
                    spans: [
                        { from: 0, held: 0 },
                        { from: 10, held: 1 },
                    ],
                },
                "up",
            );
            expect(at(held, 9.9)).toEqual(["rifle", "rifle.vertical", 0]);
            expect(at(held, 10)).toEqual(["rifle", "up", 1]);
            expect(at(held, 10.2)).toEqual(["rifle", "up", 1]);
            cutsOn(held, 10);
        });

        it("while the performer is staying in a catch position, thrown from the default or from vertical", () => {
            for (const before of [[], [vertical]]) {
                const cues = [
                    equipment(1, 0, "rifle"),
                    ...before,
                    position(4, 6, "rifle.toss"),
                    equipment(5, 10, "flag"),
                ];
                const events = planned("Color Guard", cues);
                // caught on 8 in right flat; nothing changes position on 10 but the swap
                cutsOn(events, 10);
                const held = eventsOf("Color Guard", cues);
                expect(at(held, 9.9)).toEqual(["rifle", "up", 1]);
                expect(at(held, 10)).toEqual(["flag", "up", 0]);
                cutsOn(held, 10);
            }
        });

        it("on the very count of a catch", () => {
            const cues = [
                equipment(1, 0, "rifle"),
                vertical,
                position(4, 6, "rifle.toss"),
                equipment(5, 8, "flag"),
            ];
            cutsOn(planned("Color Guard", cues), 8);
            const held = eventsOf("Color Guard", cues);
            expect(at(held, 8)).toEqual(["flag", "up", 0]);
            cutsOn(held, 8);
        });
    });

    it("gives a toss whose rifle comes into the hands between its dip and its release the prep there is left", () => {
        // a toss released on 5 with its whole prep: it would start on 3.5 and dip on 4
        const whole = {
            ...tossOn5,
            from: 3.5,
            fromState: "rifle.vertical" as const,
            work: { ...tossOn5.work, prep: undefined },
        };
        delete (whole.work as { prep?: number }).prep;
        const comesIn = (swap: number) =>
            heldHornEvents(
                [
                    { from: 0, to: 0, state: "up", fromState: null },
                    whole,
                    caughtOn7,
                ],
                {
                    carries: [
                        carryForSection("Color Guard"),
                        guardCarry("rifle"),
                    ],
                    spans: [
                        { from: 0, held: 0 },
                        { from: swap, held: 1 },
                    ],
                },
                "up",
            );
        // handed the rifle on 4.5, between the dip and the release: half a count of prep, out of its default hold
        const [late] = comesIn(4.5).filter((e) => e.work);
        expect(late).toMatchObject({
            from: 4.5,
            to: 7,
            fromState: "up",
            state: "up",
            family: "rifle",
            held: 1,
            work: { release: 5, prep: 0.5 },
        });
        // on the dip's count: a count of prep; on the release's: none
        expect(comesIn(4).find((e) => e.work)).toMatchObject({
            from: 4,
            work: { prep: 1 },
        });
        expect(comesIn(5).find((e) => e.work)).toMatchObject({
            from: 5,
            work: { prep: 0 },
        });
        // before the prep starts: the whole prep, as planned
        const [early] = comesIn(3).filter((e) => e.work);
        expect(early.from).toBe(3.5);
        expect(early.work).not.toHaveProperty("prep");
        expect(early.fromState).toBe("rifle.vertical");
        // and the row it plays starts where the event does
        for (const swap of [4, 4.5, 5]) {
            const [e] = comesIn(swap).filter((e) => e.work);
            expect(e.work!.release - e.work!.prep!).toBe(e.from);
        }
    });

    it("plays nothing of a toss a swap leaves less than its least prep: the new piece's hold stays", () => {
        // a parallel toss released on 5 with its whole prep, caught in overhead flat on 6
        const parallel: HornEvent = {
            from: 3.5,
            to: 6,
            state: "rifle.overheadFlat",
            fromState: "up",
            work: {
                move: "rifle.parallelToss",
                release: 5,
                length: 1,
                nudge: 0,
                turns: 1,
            },
        };
        const comesIn = (swap: number) =>
            heldHornEvents(
                [{ from: 0, to: 0, state: "up", fromState: null }, parallel],
                {
                    carries: [
                        carryForSection("Color Guard"),
                        guardCarry("rifle"),
                    ],
                    spans: [
                        { from: 0, held: 0 },
                        { from: swap, held: 1 },
                    ],
                },
                "up",
            );
        // half a count before the release: its least prep, and it plays
        expect(comesIn(4.5).find((e) => e.work)).toMatchObject({
            from: 4.5,
            work: { release: 5, prep: 0.5 },
        });
        expect(comesIn(4).find((e) => e.work)!.work).toMatchObject({ prep: 1 });
        // later than that: no toss, the rifle in its default hold from the swap
        for (const swap of [4.75, 5]) {
            const held = comesIn(swap);
            expect(held.some((e) => e.work)).toBe(false);
            expect(held[held.length - 1]).toMatchObject({
                from: swap,
                state: "up",
                family: "rifle",
                fromState: null,
            });
        }
    });

    it("reckons a toss's height nudge again for the prep a swap leaves it", () => {
        const toss = guardMoveById("rifle.toss")!;
        const [vertical, rightFlat] = [
            holdOf("rifle", "rifle.vertical"),
            holdOf("rifle", "rifle.rightFlat"),
        ];
        // 150 bpm: a 1 caught a count later, out of vertical with its whole prep, is not nudged
        const tempo = () => 0.4;
        const planned = nudgeOf(
            toss,
            { from: vertical, to: rightFlat, turns: 1 },
            0.4,
        );
        const whole = {
            from: 3.5,
            to: 6,
            state: "rifle.rightFlat" as const,
            fromState: "rifle.vertical" as const,
            work: {
                move: "rifle.toss",
                release: 5,
                length: 1,
                nudge: planned,
                turns: 1,
            },
        };
        const comesIn = (swap: number, spc?: (k: number) => number) =>
            heldHornEvents(
                [{ from: 0, to: 0, state: "up", fromState: null }, whole],
                {
                    carries: [
                        carryForSection("Color Guard"),
                        guardCarry("rifle"),
                    ],
                    spans: [
                        { from: 0, held: 0 },
                        { from: swap, held: 1 },
                    ],
                },
                "up",
                spc,
            ).find((e) => e.work)!.work!;
        // handed the rifle on the release's count it leaves from the waist, in right flat:
        // further to rise, so the same count in the air is short for it
        const cut = nudgeOf(
            toss,
            { from: rightFlat, to: rightFlat, turns: 1, prep: 0 },
            0.4,
        );
        expect(cut).not.toBe(planned);
        expect(comesIn(5, tempo)).toMatchObject({ prep: 0, nudge: cut });
        // each prep there is left has its own
        for (const [swap, prep] of [
            [4, 1],
            [4.5, 0.5],
            [4.75, 0.25],
        ])
            expect(comesIn(swap, tempo)).toMatchObject({
                prep,
                nudge: nudgeOf(
                    toss,
                    { from: rightFlat, to: rightFlat, turns: 1, prep },
                    0.4,
                ),
            });
        // the tempo is the one at the release's count
        expect(comesIn(5, (k) => (k === 5 ? 0.4 : 2)).nudge).toBe(cut);
        // a toss whose prep is not cut keeps the planner's, and so does one played without a tempo
        expect(comesIn(3, tempo)).toEqual(whole.work);
        expect(comesIn(5).nudge).toBe(planned);
    });

    it("through the compile: a rifle handed out on the count before a toss gives it a count of prep, from right flat", () => {
        const events = eventsOf("Color Guard", [
            equipment(1, 4, "rifle"),
            position(2, 5, "rifle.toss"),
        ]);
        expect(events.find((e) => e.work)).toMatchObject({
            from: 4,
            to: 7,
            fromState: "up",
            state: "up",
            family: "rifle",
            work: { release: 5, prep: 1 },
        });
        for (const [i, e] of events.entries())
            if (i > 0) expect(e.from).toBeGreaterThan(events[i - 1].from);
    });

    it("a toss cut by the show's end or an equipment change yields no zero-length event", () => {
        // the rifle taken away at every point of the toss, its clicks included
        for (const swap of [4.5, 5, 5.01, 6, 6.99, 7, 7.5]) {
            const events = swappedAt(swap);
            for (const e of events.filter((e) => e.work)) {
                expect(e.to, `swap at ${swap}`).toBeGreaterThan(e.from);
                expect(e.family, `swap at ${swap}`).toBe("rifle");
            }
            for (const [i, e] of events.entries()) {
                expect(e.to).toBeGreaterThanOrEqual(e.from);
                if (i > 0) expect(e.from).toBeGreaterThan(events[i - 1].from);
            }
            // taken away on or before the release, the toss is not thrown at all
            expect(events.some((e) => e.work)).toBe(swap > 5);
        }
        // through the compile: a 6-count toss two counts before the show's end is caught where the show ends
        const late = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            position(2, COUNTS - 2, "rifle.toss", 6),
        ]);
        const [work] = late.filter((e) => e.work);
        expect(work.to).toBeGreaterThan(work.from);
        expect(work.work!.length).toBe(work.to - work.work!.release);
        expect(late[late.length - 1].to).toBeGreaterThanOrEqual(
            late[late.length - 1].from,
        );
    });

    it("plays right flat as the rifle's up, so changing to it changes nothing", () => {
        const events = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            cue(2, "position", 4, "builtin:rifle.vertical", { transition: 2 }),
            cue(3, "position", 8, "builtin:rifle.rightFlat", {
                transition: 2,
            }),
        ]);
        expect(events.map((e) => [e.from, e.to, e.fromState, e.state])).toEqual(
            [
                [0, 0, null, "up"],
                [3, 4, "up", "rifle.vertical"],
                [4, 4, null, "rifle.vertical"],
                [7, 8, "rifle.vertical", "up"],
                [8, 8, null, "up"],
            ],
        );
    });

    it("a toss is caught in right flat, the rifle's up, and a later cue naming right flat changes nothing", () => {
        const events = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            position(2, 5, "rifle.toss", 1),
            cue(3, "position", 8, "builtin:rifle.rightFlat"),
        ]);
        expect(events.map((e) => [e.from, e.to, e.state, !!e.work])).toEqual([
            [0, 0, "up", false],
            [3.5, 6, "up", true],
            [6, 6, "up", false],
        ]);
    });

    it("a toss out of vertical is caught in the rifle's up and stays, and a position on the catch count changes from it", () => {
        const stays = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            cue(2, "position", 2, "builtin:rifle.vertical"),
            position(3, 5, "rifle.toss"),
        ]);
        expect(stays.find((e) => e.work)).toMatchObject({
            from: 3.5,
            to: 7,
            fromState: "rifle.vertical",
            state: "up",
            family: "rifle",
        });
        expect(at(stays, 7)).toEqual(["rifle", "up", 1]);
        expect(at(stays, 30)).toEqual(["rifle", "up", 1]);
        const changes = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            position(2, 5, "rifle.toss"),
            cue(3, "position", 7, "builtin:rifle.vertical"),
        ]);
        expect(
            changes.slice(-3).map((e) => [e.from, e.to, e.fromState, e.state]),
        ).toEqual([
            [3.5, 7, "up", "up"],
            [7, 7.4, "up", "rifle.vertical"],
            [7.4, 7.4, null, "rifle.vertical"],
        ]);
        // the flag on 6 takes the rifle away on the count the compile ends the toss
        const swapped = eventsOf("Color Guard", [
            equipment(1, 0, "rifle"),
            position(2, 5, "rifle.toss", 3),
            equipment(4, 6, "flag"),
        ]);
        expect(swapped.find((e) => e.work)?.to).toBe(6);
        expect(swapped.map((e) => [e.from, e.family])).toEqual([
            [0, "rifle"],
            [3.5, "rifle"],
            [6, "flag"],
        ]);
    });

    it("holds a position that arrives with a new piece from the swap, not from the old piece's move's end", () => {
        // a flag's spin on 5 and 6; on 7 the rifle comes in, at vertical
        const events = eventsOf("Color Guard", [
            position(1, 5, "flag.dropSpin"),
            equipment(2, 7, "rifle"),
            cue(3, "position", 7, "builtin:rifle.vertical"),
        ]);
        // the spin ends on the flag's own hold, where the flag is taken away
        expect(events.find((e) => e.work)).toMatchObject({
            from: 5,
            to: 7,
            family: "flag",
            state: "up",
            fromState: "up",
        });
        expect(events.find((e) => e.work)?.work?.arrives).toBeUndefined();
        expect(at(events, 6.9)).toEqual(["flag", "up", 0]);
        expect(at(events, 7)).toEqual(["rifle", "rifle.vertical", 1]);
        expect(at(events, 7.5)).toEqual(["rifle", "rifle.vertical", 1]);
        expect(at(events, 9)).toEqual(["rifle", "rifle.vertical", 1]);
    });
});

describe("familyHornEvents", () => {
    const planned = (section: string, cues: CueInput[]) =>
        planHornChannel(
            compile(section, cues).compiled.segments(1, "position"),
            {
                defaultState: "up",
                secondsPerCount: () => 0.5,
            },
        );

    it("keeps a flag's spin, and drops it for a swing flag", () => {
        const spin = cue(1, "position", 5, "builtin:flag.dropSpin", {
            length: 2,
        });
        const events = planned("Color Guard", [spin]);
        expect(familyHornEvents(events, "flag")).toEqual(events);
        const swing = familyHornEvents(events, "swingFlag");
        expect(swing.some((e) => e.work)).toBe(false);
        expect(swing.every((e) => e.state === "up")).toBe(true);
    });

    it("names a toss's catch position as the piece does: on a rifle, right flat is its up", () => {
        const toss = cue(1, "position", 5, "builtin:rifle.toss", {
            length: 2,
        });
        const events = planned("Rifle", [toss]);
        // as planned, the toss is caught in right flat and the performer stays there
        expect(events.find((e) => e.work)).toMatchObject({
            to: 7,
            fromState: "up",
            state: "rifle.rightFlat",
        });
        expect(events[events.length - 1].state).toBe("rifle.rightFlat");
        expect(
            familyHornEvents(events, "rifle").map((e) => [
                e.from,
                e.to,
                e.fromState,
                e.state,
                !!e.work,
            ]),
        ).toEqual([
            [0, 0, null, "up", false],
            [3.5, 7, "up", "up", true],
            [7, 7, null, "up", false],
        ]);
        // a later cue that names right flat changes nothing on a rifle either
        expect(
            familyHornEvents(
                planned("Rifle", [
                    toss,
                    cue(2, "position", 9, "builtin:rifle.rightFlat"),
                ]),
                "rifle",
            ),
        ).toEqual(familyHornEvents(events, "rifle"));
    });

    it("plays a spin through a hold that only renames the position it ends in", () => {
        // a spin over "up" on 5 for 2 counts, and a hold of the same name starting inside its last count
        const spin = {
            from: 5,
            to: 7.6,
            state: "up" as const,
            fromState: "up" as const,
            work: {
                move: "flag.dropSpin",
                release: 5,
                length: 2,
                nudge: 0,
            },
        };
        expect(
            familyHornEvents(
                [
                    { from: 0, to: 0, state: "up", fromState: null },
                    spin,
                    { from: 7.6, to: 7.6, state: "up", fromState: null },
                ],
                "flag",
            ).map((e) => [e.from, e.to, e.state, !!e.work]),
        ).toEqual([
            [0, 0, "up", false],
            [5, 8, "up", true],
            [8, 8, "up", false],
        ]);
    });

    it("returns the events as planned for a performer with no guard cue", () => {
        const events = planned("Trumpet", [
            cue(1, "position", 4, "builtin:horn.down", { transition: 2 }),
        ]);
        expect(familyHornEvents(events, "trumpet")).toEqual(events);
        expect(familyHornEvents(events, null)).toEqual(events);
    });
});
