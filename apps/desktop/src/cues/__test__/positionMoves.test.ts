// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { cueEdgeDrag, endAtCount } from "../cueEdges";
import { positionLane } from "../equipmentLane";
import {
    cueLeastLength,
    cueNaturalLength,
    followNaturalLength,
    isFigure,
    minLengthOf,
    naturalLengthAt,
    newPositionLength,
    planPositionValue,
    positionAfter,
    positionAlready,
    positionCaught,
    shortCues,
    splitByFit,
    unpreparedCues,
    wholeLengthAt,
} from "../position";

/**
 * A rifle (1), two flags (2, 3) and a sabre (4, a guard member given one on count 0) over 32
 * counts at 120 bpm; counts 0–31 are beat ids 100–131.
 */
const MARCHERS = [
    { id: 1, section: "Rifle" },
    { id: 2, section: "Color Guard" },
    { id: 3, section: "Color Guard" },
    { id: 4, section: "Color Guard" },
];
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;
const countOf = (beatId: number) => beatId - 100;
const value = (key: string) => `builtin:${key}`;

let nextId = 1;
const stored = (
    count: number,
    key: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: beatOf(count),
    value: value(key),
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});
const SABRE = stored(0, "equipment.sabre", [4], { type: "equipment" });
const placeOf = (cues: DatabaseCue[]) => {
    const all = [SABRE, ...cues];
    return {
        ...compileShowCues(MARCHERS, BEATS, all),
        cues: all,
        beats: BEATS,
    };
};
const natural = (
    cues: DatabaseCue[],
    key: string,
    marcherId: number,
    count = 12,
) =>
    naturalLengthAt(placeOf(cues), {
        beatId: beatOf(count),
        marcherId,
        valueId: value(key),
        turns: null,
    });
const noLabel = () => null;

describe("the length a spin or figure plays whole at (second wave of moves)", () => {
    it("gives a cone and a carve four counts over any position: they need only their loop", () => {
        for (const key of ["flag.cone", "flag.carve"])
            for (const under of [
                null,
                "flag.frontAngle",
                "flag.rightShoulder",
                "flag.slam",
                "flag.overheadFlat",
            ])
                expect(
                    natural(under ? [stored(4, under, [2])] : [], key, 2),
                    `${key} over ${under}`,
                ).toBe(4);
    });

    it("keeps the library's length where that already plays a whole figure", () => {
        expect(natural([], "flag.doubleTime", 2)).toBe(2);
        expect(natural([], "flag.dropSpin", 2)).toBe(2);
        expect(natural([], "rifle.doubleTime", 1)).toBe(2);
        expect(natural([], "rifle.leftDoubleTime", 1)).toBe(2);
        expect(
            natural([stored(4, "rifle.vertical", [1])], "rifle.doubleTime", 1),
        ).toBe(2);
        expect(natural([], "rifle.dropSpin", 1)).toBe(2);
        expect(natural([], "sabre.dropSpin", 4)).toBe(2);
        expect(natural([], "sabre.flourish", 4)).toBe(3);
        expect(
            natural([stored(4, "sabre.vertical", [4])], "sabre.flourish", 4),
        ).toBe(3);
    });

    it("has none for a position, and a 45 toss has a toss's", () => {
        expect(natural([], "flag.carry", 2)).toBeNull();
        expect(
            naturalLengthAt(placeOf([]), {
                beatId: beatOf(12),
                marcherId: 2,
                valueId: value("flag.toss45"),
                turns: 2,
            }),
        ).toBeGreaterThanOrEqual(1);
    });

    it("a cone at its natural length keeps it when moved: four counts anywhere", () => {
        const front = stored(16, "flag.frontAngle", [2]);
        const cone = stored(4, "flag.cone", [2], { length: 4 });
        expect(
            followNaturalLength(placeOf([cone, front]), cone, {
                beatId: beatOf(20),
            }),
        ).toEqual({ beatId: beatOf(20) });
    });
});

describe("a value's least length (CueValue.minLength)", () => {
    const FLOURISH = value("sabre.flourish");

    it("reads it from the library", () => {
        expect(cueLibraryValue(FLOURISH)?.minLength).toBe(3);
        expect(minLengthOf(FLOURISH)).toBe(3);
        expect(minLengthOf(value("sabre.dropSpin"))).toBe(1);
        expect(minLengthOf(value("sabre.rightFlat"))).toBe(1);
    });

    it("starts a new cue no shorter", () => {
        expect(newPositionLength(FLOURISH, null)).toBe(3);
        expect(newPositionLength(FLOURISH, 2)).toBe(3);
        expect(newPositionLength(FLOURISH, 5)).toBe(5);
    });

    it("an end edge stops at it, and a start edge too", () => {
        const cue = { start: 12, length: 4 };
        expect(
            cueEdgeDrag({
                edge: "end",
                cue,
                until: 32,
                delta: -3,
                momentaryOnly: true,
                minLength: 3,
            }),
        ).toEqual({ start: 12, length: 3, end: 15 });
        expect(
            cueEdgeDrag({
                edge: "start",
                cue,
                until: 32,
                delta: 3,
                momentaryOnly: true,
                minLength: 3,
            }),
        ).toEqual({ start: 13, length: 3, end: 16 });
        // without one, a count is the least
        expect(
            cueEdgeDrag({ edge: "end", cue, until: 32, delta: -9 }).length,
        ).toBe(1);
    });

    it("a drag that only has room for less changes nothing", () => {
        // the next momentary cue is two counts on: the end can't go past it
        expect(
            cueEdgeDrag({
                edge: "end",
                cue: { start: 12, length: 3 },
                until: 32,
                nextMomentary: 14,
                delta: 1,
                momentaryOnly: true,
                minLength: 3,
            }),
        ).toEqual({ start: 12, length: 3, end: 15 });
    });

    it("End cue at playhead refuses a count that would leave it shorter", () => {
        const cue = stored(12, "sabre.flourish", [4], { length: 4 });
        const end = (count: number) =>
            endAtCount({
                cues: [cue],
                cue,
                countOf,
                count,
                showEnd: 32,
                momentaryOnly: true,
                minLength: 3,
            });
        expect(end(14)).toEqual({ refused: "tooShort" });
        expect(end(15)).toEqual({ length: 3 });
        expect(end(18)).toEqual({ length: 6 });
    });

    it("Add selected skips a performer with less room than it needs", () => {
        const flourish = stored(12, "sabre.flourish", [4], { length: 3 });
        // marcher 3 gets a sabre too, and has a spin two counts after the flourish starts
        const more = stored(0, "equipment.sabre", [3], { type: "equipment" });
        const soon = stored(14, "sabre.dropSpin", [3], { length: 2 });
        const place = placeOf([flourish, more, soon]);
        const split = (cues: readonly DatabaseCue[]) =>
            splitByFit({
                compiled: place.compiled,
                cue: flourish,
                marcherIds: [3],
                countOf,
                cues,
                showEnd: 32,
            });
        expect(split(place.cues)).toEqual({ fits: [], skipped: [3] });
        expect(split(place.cues.filter((c) => c.id !== soon.id))).toEqual({
            fits: [3],
            skipped: [],
        });
    });

    it("a cue changed to the value is made long enough", () => {
        const spin = stored(12, "sabre.dropSpin", [4], { length: 2 });
        const plan = planPositionValue({
            cues: [spin],
            cueId: spin.id,
            valueId: FLOURISH,
            natural: () => null,
            relabelFor: noLabel,
        });
        expect(plan.modifiedCues).toEqual([
            { id: spin.id, value: FLOURISH, settings: {}, length: 3 },
        ]);
    });

    it("its natural length is never under it, even with less room", () => {
        const flourish = stored(12, "sabre.flourish", [4], { length: 3 });
        const next = stored(14, "sabre.vertical", [4]);
        const place = placeOf([flourish, next]);
        expect(
            cueNaturalLength(place, flourish, { beatId: flourish.beatId }),
        ).toEqual({ length: 3, full: 3 });
    });
});

describe("where a performer is after the new moves", () => {
    it("a 45 toss is caught in flat right, and they stay there", () => {
        const cues = [
            stored(4, "flag.rightShoulder", [2]),
            stored(12, "flag.toss45", [2], {
                length: 2,
                settings: { turns: 2 },
            }),
        ];
        const { compiled } = placeOf(cues);
        expect(positionAfter(compiled, 2, 13)).toBe(
            value("flag.rightShoulder"),
        );
        expect(positionAfter(compiled, 2, 14)).toBe(value("flag.flatRight"));
        expect(positionAfter(compiled, 2, 24)).toBe(value("flag.flatRight"));
        expect(
            positionAlready({
                compiled,
                valueId: value("flag.flatRight"),
                marcherIds: [2],
                count: 24,
            }),
        ).toBe(true);
    });

    it.each([
        ["flag.cone", 2, "flag.rightShoulder", 5],
        ["flag.carve", 2, "flag.rightShoulder", 5],
        ["flag.doubleTime", 2, "flag.rightShoulder", 2],
        ["rifle.doubleTime", 1, "rifle.vertical", 2],
        ["rifle.leftDoubleTime", 1, "rifle.vertical", 2],
        ["sabre.flourish", 4, "sabre.vertical", 3],
    ])(
        "%s ends in the position underneath, as a spin does",
        (key, marcherId, under, length) => {
            const cues = [
                stored(4, under, [marcherId]),
                stored(12, key, [marcherId], { length }),
            ];
            const { compiled } = placeOf(cues);
            expect(positionAfter(compiled, marcherId, 13)).toBe(value(under));
            expect(positionAfter(compiled, marcherId, 12 + length + 2)).toBe(
                value(under),
            );
            // a spin can always be done again; the position under it is "already" theirs
            const already = (valueId: string) =>
                positionAlready({
                    compiled,
                    valueId,
                    marcherIds: [marcherId],
                    count: 24,
                });
            expect(already(value(key))).toBe(false);
            expect(already(value(under))).toBe(true);
        },
    );
});

describe("a figure's least length is one whole figure from the position underneath", () => {
    const least = (cues: DatabaseCue[], cue: DatabaseCue, count?: number) =>
        cueLeastLength(
            placeOf(cues),
            cue,
            count === undefined ? cue.beatId : beatOf(count),
        );

    it("is a figure for the cone, the carve, the flutter and the flourishes only", () => {
        for (const key of [
            "flag.cone",
            "flag.carve",
            "flag.flutter",
            "rifle.flourish",
            "sabre.flourish",
        ])
            expect(isFigure(value(key)), key).toBe(true);
        for (const key of [
            "flag.dropSpin",
            "flag.doubleTime",
            "rifle.dropSpin",
            "rifle.doubleTime",
            "rifle.leftDoubleTime",
            "sabre.dropSpin",
            "flag.toss",
            "flag.carry",
        ])
            expect(isFigure(value(key)), key).toBe(false);
    });

    it("a cone and a carve need four counts anywhere, a flourish three, a flutter one and two over overhead flat", () => {
        const front = stored(4, "flag.frontAngle", [2]);
        const overhead = stored(4, "flag.overheadFlat", [2]);
        const cone = stored(12, "flag.cone", [2], { length: 5 });
        expect(least([cone], cone)).toBe(4);
        expect(least([front, cone], cone)).toBe(4);
        const carve = stored(12, "flag.carve", [2], { length: 5 });
        expect(least([front, carve], carve)).toBe(4);
        const flourish = stored(12, "sabre.flourish", [4], { length: 3 });
        expect(least([flourish], flourish)).toBe(3);
        const flutter = stored(12, "flag.flutter", [2], { length: 2 });
        expect(least([flutter], flutter)).toBe(1);
        expect(least([overhead, flutter], flutter)).toBe(2);
        // where it would be, for a cue being moved
        expect(least([overhead, flutter], flutter, 2)).toBe(1);
    });

    it("is the most any of its performers needs", () => {
        const overhead = stored(4, "flag.overheadFlat", [2]);
        const flutter = stored(12, "flag.flutter", [2, 3], { length: 2 });
        expect(least([overhead, flutter], flutter)).toBe(2);
        expect(
            least([overhead, { ...flutter, marcherIds: [3] }], flutter),
        ).toBe(2);
        expect(
            least([overhead, flutter], { ...flutter, marcherIds: [3] }),
        ).toBe(1);
    });

    it("spins and tosses stay free: a count is their least", () => {
        for (const key of ["flag.dropSpin", "flag.doubleTime", "flag.toss"]) {
            const cue = stored(12, key, [2], { length: 2 });
            expect(least([cue], cue), key).toBe(1);
        }
    });

    it("a flutter left too short by a change underneath is not resized: the lane flags it", () => {
        const overhead = stored(4, "flag.overheadFlat", [2]);
        const flutter = stored(12, "flag.flutter", [2], { length: 1 });
        const lane = (cues: DatabaseCue[]) => {
            const place = placeOf(cues);
            return positionLane({ ...place, cues: place.cues })
                .rows.flatMap((r) => r.pieces)
                .find((p) => p.cueId === flutter.id);
        };
        expect(lane([flutter])).toMatchObject({ from: 12, to: 13 });
        expect(lane([flutter])?.short).toBeUndefined();
        // overhead flat put underneath: there it needs two. It still plays: not `unfit`
        expect(lane([overhead, flutter])).toMatchObject({
            from: 12,
            to: 13,
            short: 2,
        });
        expect(lane([overhead, flutter])?.unfit).toBeUndefined();
    });
});

describe("the third wave of moves", () => {
    const least = (cues: DatabaseCue[], cue: DatabaseCue, count?: number) =>
        cueLeastLength(
            placeOf(cues),
            cue,
            count === undefined ? cue.beatId : beatOf(count),
        );

    it("a rifle spin over any position is two counts: its ways over the other flat, or a change in and out", () => {
        const over = (key: string | null, spin: string) =>
            natural(key ? [stored(4, key, [1])] : [], spin, 1);
        for (const spin of ["rifle.dropSpin", "rifle.leftSpin"])
            for (const key of [
                null,
                "rifle.rightFlat",
                "rifle.leftFlat",
                "rifle.vertical",
                "rifle.overheadFlat",
            ])
                expect(over(key, spin), `${spin} over ${key}`).toBe(2);
    });

    it("a flutter starts at two counts, two eights, and one count of it is a whole one", () => {
        expect(natural([], "flag.flutter", 2)).toBe(2);
        expect(
            natural([stored(4, "flag.frontAngle", [2])], "flag.flutter", 2),
        ).toBe(2);
        const flutter = stored(12, "flag.flutter", [2], { length: 2 });
        expect(least([flutter], flutter)).toBe(1);
        expect(newPositionLength(value("flag.flutter"), null)).toBe(2);
    });

    it("a rifle flourish needs three counts, from any position", () => {
        expect(minLengthOf(value("rifle.flourish"))).toBe(3);
        expect(natural([], "rifle.flourish", 1)).toBe(3);
        const overhead = stored(4, "rifle.overheadFlat", [1]);
        expect(natural([overhead], "rifle.flourish", 1)).toBe(3);
        const flourish = stored(12, "rifle.flourish", [1], { length: 3 });
        expect(least([overhead, flourish], flourish)).toBe(3);
    });

    it("overhead flat is a position: lasting, with no natural length, and where they are after it", () => {
        expect(cueLibraryValue(value("rifle.overheadFlat"))?.natural).not.toBe(
            "momentary",
        );
        expect(natural([], "rifle.overheadFlat", 1)).toBeNull();
        const place = placeOf([stored(4, "rifle.overheadFlat", [1])]);
        expect(positionAfter(place.compiled, 1, 12)).toBe(
            value("rifle.overheadFlat"),
        );
    });
});

describe("a start edge reads the least length where it lands", () => {
    // a flutter from 12 to 20 out of carry; overhead flat underneath from 14 on
    const flutter = stored(12, "flag.flutter", [2], { length: 8 });
    const overhead = stored(14, "flag.overheadFlat", [2]);
    const place = placeOf([flutter, overhead]);
    const leastOn = (start: number) =>
        cueLeastLength(place, flutter, beatOf(start));
    const drag = (delta: number, span = { start: 12, length: 8 }) =>
        cueEdgeDrag({
            edge: "start",
            cue: span,
            until: 32,
            delta,
            minLength: leastOn(span.start),
            minLengthAt: leastOn,
        });

    it("needs one count where it is and two once it starts over overhead flat", () => {
        expect(leastOn(12)).toBe(1);
        expect(leastOn(16)).toBe(2);
    });

    it("dragged later it stops two counts before its end, not one", () => {
        expect(drag(4)).toEqual({ start: 16, length: 4, end: 20 });
        expect(drag(7)).toEqual({ start: 18, length: 2, end: 20 });
    });

    it("a drag later never makes a cue that is already too short longer", () => {
        expect(
            cueEdgeDrag({
                edge: "start",
                cue: { start: 12, length: 3 },
                until: 32,
                delta: 1,
                minLength: 5,
                minLengthAt: () => 5,
            }),
        ).toEqual({ start: 12, length: 3, end: 15 });
    });
});

describe("the rifle's parallel toss", () => {
    const parallel = (count: number, who = [1], turns = 1) =>
        stored(count, "rifle.parallelToss", who, {
            length: 1,
            settings: { turns },
        });
    const pieceOf = (cues: DatabaseCue[], cue: DatabaseCue) => {
        const place = placeOf(cues);
        return positionLane({ ...place, cues: place.cues })
            .rows.flatMap((r) => r.pieces)
            .find((p) => p.cueId === cue.id);
    };

    it("has a natural length for each of its numbers", () => {
        const lengths = [1, 2, 3].map((turns) =>
            naturalLengthAt(placeOf([]), {
                beatId: beatOf(12),
                marcherId: 1,
                valueId: value("rifle.parallelToss"),
                turns,
            }),
        );
        for (const length of lengths) expect(length).toBeGreaterThanOrEqual(1);
        expect(lengths[2]!).toBeGreaterThanOrEqual(lengths[0]!);
    });

    it("is caught in overhead flat, and they stay there", () => {
        const toss = parallel(12);
        const { compiled } = placeOf([stored(4, "rifle.leftFlat", [1]), toss]);
        expect(unpreparedCues(compiled, 1).size).toBe(0);
        expect(positionAfter(compiled, 1, 12)).toBe(value("rifle.leftFlat"));
        expect(positionAfter(compiled, 1, 13)).toBe(
            value("rifle.overheadFlat"),
        );
        expect(positionAfter(compiled, 1, 24)).toBe(
            value("rifle.overheadFlat"),
        );
        expect(pieceOf([toss], toss)?.unfit).toBeUndefined();
    });

    it("right behind a catch it has no room to prepare: placed, flagged, and nothing plays", () => {
        const first = stored(10, "rifle.toss", [1], {
            length: 2,
            settings: { turns: 2 },
        });
        const toss = parallel(12);
        const { compiled } = placeOf([first, toss]);
        expect([...unpreparedCues(compiled, 1)]).toEqual([[toss.id, 0.5]]);
        expect(pieceOf([first, toss], toss)).toMatchObject({
            from: 12,
            to: 13,
            unfit: true,
            prep: 0.5,
        });
        // the hold underneath stays: where the first toss was caught, not overhead flat
        expect(positionAfter(compiled, 1, 20)).toBe(
            positionAfter(placeOf([first]).compiled, 1, 20),
        );
        // a count later there is room
        const later = parallel(13);
        expect(unpreparedCues(placeOf([first, later]).compiled, 1).size).toBe(
            0,
        );
    });

    it("is left out on the count they are handed the rifle, and plays a count after", () => {
        const rifle = stored(12, "equipment.rifle", [2], { type: "equipment" });
        const on = parallel(12, [2]);
        expect([...unpreparedCues(placeOf([rifle, on]).compiled, 2)]).toEqual([
            [on.id, 0.5],
        ]);
        expect(pieceOf([rifle, on], on)).toMatchObject({ prep: 0.5 });
        const after = parallel(13, [2]);
        expect(unpreparedCues(placeOf([rifle, after]).compiled, 2).size).toBe(
            0,
        );
    });
});

describe("the flag's overhead flat and parallel toss", () => {
    const overhead = stored(4, "flag.overheadFlat", [2]);
    const pieceOf = (cues: DatabaseCue[], cue: DatabaseCue) => {
        const place = placeOf(cues);
        return positionLane({ ...place, cues: place.cues })
            .rows.flatMap((r) => r.pieces)
            .find((p) => p.cueId === cue.id);
    };

    it("a drop spin over overhead flat turns its whole two counts, as anywhere else", () => {
        expect(natural([overhead], "flag.dropSpin", 2)).toBe(2);
        expect(natural([], "flag.dropSpin", 2)).toBe(2);
        // right after a parallel toss, caught in overhead flat on 14
        const toss = stored(12, "flag.parallelToss", [2], {
            length: 2,
            settings: { turns: 1 },
        });
        expect(positionAfter(placeOf([toss]).compiled, 2, 14)).toBe(
            value("flag.overheadFlat"),
        );
        const spin = stored(14, "flag.dropSpin", [2], { length: 2 });
        expect(
            cueNaturalLength(placeOf([toss, spin]), spin, {
                beatId: spin.beatId,
            }),
        ).toEqual({ length: 2, full: 2 });
        expect(pieceOf([toss, spin], spin)?.short).toBeUndefined();
    });

    it("one count of it doesn't turn, there or anywhere: the planner says so", () => {
        const spin = stored(12, "flag.dropSpin", [2], { length: 2 });
        expect(pieceOf([overhead, spin], spin)?.short).toBeUndefined();
        expect(pieceOf([spin], spin)?.short).toBeUndefined();
        expect(pieceOf([overhead, { ...spin, length: 1 }], spin)).toMatchObject(
            { short: 2 },
        );
        expect(pieceOf([{ ...spin, length: 1 }], spin)?.short).toBe(2);
        expect(
            pieceOf([overhead, { ...spin, length: 1 }], spin)?.unfit,
        ).toBeUndefined();
    });

    it("stays free to drag and set there: it is no figure", () => {
        const spin = stored(12, "flag.dropSpin", [2], { length: 2 });
        expect(isFigure(value("flag.dropSpin"))).toBe(false);
        expect(
            cueLeastLength(placeOf([overhead, spin]), spin, spin.beatId),
        ).toBe(1);
    });

    it("the flag's parallel toss needs three quarters of a count, by the same rule as the rifle's", () => {
        const first = stored(10, "flag.toss", [2], {
            length: 2,
            settings: { turns: 1 },
        });
        const toss = stored(12, "flag.parallelToss", [2], {
            length: 1,
            settings: { turns: 2 },
        });
        expect([...unpreparedCues(placeOf([first, toss]).compiled, 2)]).toEqual(
            [[toss.id, 0.75]],
        );
        expect(pieceOf([first, toss], toss)).toMatchObject({
            unfit: true,
            prep: 0.75,
        });
        expect(unpreparedCues(placeOf([toss]).compiled, 2).size).toBe(0);
        expect(positionAfter(placeOf([toss]).compiled, 2, 20)).toBe(
            value("flag.overheadFlat"),
        );
    });
});

describe("the lane's too-short flag is the planner's, and agrees with the lane's own least length", () => {
    // [value, performer, the position underneath (null: the piece's default), the whole counts
    // one loop takes there]
    const CASES: [string, number, string | null, number][] = [
        ["flag.cone", 2, null, 4],
        ["flag.cone", 2, "flag.frontAngle", 4],
        ["flag.cone", 2, "flag.overheadFlat", 4],
        ["flag.carve", 2, null, 4],
        ["flag.carve", 2, "flag.slam", 4],
        ["flag.flutter", 2, null, 1],
        ["flag.flutter", 2, "flag.overheadFlat", 2],
        ["rifle.flourish", 1, null, 3],
        ["rifle.flourish", 1, "rifle.overheadFlat", 3],
        ["sabre.flourish", 4, null, 3],
        ["flag.dropSpin", 2, null, 2],
        ["flag.dropSpin", 2, "flag.overheadFlat", 2],
        ["flag.doubleTime", 2, null, 1],
        ["flag.doubleTime", 2, "flag.slam", 2],
        ["flag.doubleTime", 2, "flag.overheadFlat", 2],
    ];
    const cuesOf = (
        key: string,
        who: number,
        under: string | null,
        length: number,
    ) => {
        const cue = stored(12, key, [who], { length });
        return {
            cue,
            cues: [...(under ? [stored(4, under, [who])] : []), cue],
        };
    };
    const flagAt = (
        key: string,
        who: number,
        under: string | null,
        length: number,
    ) => {
        const { cue, cues } = cuesOf(key, who, under, length);
        const place = placeOf(cues);
        return positionLane({ ...place, cues: place.cues })
            .rows.flatMap((r) => r.pieces)
            .find((p) => p.cueId === cue.id)?.short;
    };

    it.each(CASES)(
        "%s for performer %i over %s turns whole at %i counts",
        (key, who, under, whole) => {
            // the planner: whole at that length, too short a count under it
            expect(flagAt(key, who, under, whole)).toBeUndefined();
            if (whole > 1)
                expect(flagAt(key, who, under, whole - 1)).toBe(whole);
            // the lane's natural length always plays whole
            const { cue, cues } = cuesOf(key, who, under, whole);
            const full = cueNaturalLength(placeOf(cues), cue, {
                beatId: cue.beatId,
            })!.full;
            expect(full).toBeGreaterThanOrEqual(whole);
            expect(flagAt(key, who, under, full)).toBeUndefined();
            // a figure's drag limit and greyed lengths are that same number; a spin's are free
            expect(cueLeastLength(placeOf(cues), cue, cue.beatId)).toBe(
                isFigure(value(key)) ? whole : 1,
            );
        },
    );

    it("a parallel toss doesn't starve the figure before it: the figure plays whole and the toss is flagged", () => {
        // a one-count flutter has no room to spare, and a parallel toss is right behind it: the
        // flutter plays whole and the toss is left out
        const flutter = stored(11, "flag.flutter", [2], { length: 1 });
        const toss = stored(12, "flag.parallelToss", [2], {
            length: 1,
            settings: { turns: 1 },
        });
        const place = placeOf([flutter, toss]);
        const pieces = positionLane({
            ...place,
            cues: place.cues,
        }).rows.flatMap((r) => r.pieces);
        expect(
            pieces.find((p) => p.cueId === flutter.id)?.short,
        ).toBeUndefined();
        expect(pieces.find((p) => p.cueId === toss.id)).toMatchObject({
            unfit: true,
            prep: 0.75,
        });
    });
});

describe("the Position lane's rows", () => {
    it("are in the performers' own order, not by who got a cue first", () => {
        const place = placeOf([
            stored(20, "rifle.vertical", [1]),
            stored(8, "flag.rightShoulder", [3]),
            stored(2, "sabre.vertical", [4]),
            stored(12, "flag.frontAngle", [2]),
        ]);
        expect(
            positionLane({ ...place, cues: place.cues }).rows.map(
                (r) => r.marcherIds,
            ),
        ).toEqual([[1], [2], [3], [4]]);
    });
});

describe("already in a position because of a catch", () => {
    it("is told apart from a cue having put them there", () => {
        const toss = stored(12, "rifle.parallelToss", [1], {
            length: 1,
            settings: { turns: 1 },
        });
        const at = (cues: DatabaseCue[], count: number) => ({
            compiled: placeOf(cues).compiled,
            valueId: value("rifle.overheadFlat"),
            marcherIds: [1],
            count,
        });
        expect(positionCaught(at([toss], 20))).toBe(true);
        // before the catch they aren't there at all
        expect(positionCaught(at([toss], 8))).toBe(false);
        // put there by a cue: ticked, with nothing to explain
        const cue = stored(4, "rifle.overheadFlat", [1]);
        expect(positionAlready(at([cue], 20))).toBe(true);
        expect(positionCaught(at([cue], 20))).toBe(false);
    });
});

describe("a spin's whole length reads both ends: the position arriving by its end", () => {
    // [value, performer, the position it starts over, the one arriving at its end, the whole
    // counts one loop takes between them]
    const CASES: [string, number, string | null, string, number][] = [
        ["rifle.leftSpin", 1, "rifle.rightFlat", "rifle.vertical", 2],
        ["rifle.leftSpin", 1, "rifle.rightFlat", "rifle.leftFlat", 2],
        ["rifle.dropSpin", 1, "rifle.leftFlat", "rifle.vertical", 2],
        ["flag.carve", 2, "flag.slam", "flag.carry", 4],
        ["flag.carve", 2, null, "flag.overheadFlat", 4],
        ["flag.dropSpin", 2, "flag.overheadFlat", "flag.carry", 2],
        ["flag.dropSpin", 2, null, "flag.overheadFlat", 2],
        ["flag.flutter", 2, "flag.overheadFlat", "flag.carry", 2],
        ["flag.doubleTime", 2, "flag.slam", "flag.carry", 1],
    ];
    /** The spin on 12 for `length` counts, over `from`, with `to` taking effect on its last count. */
    const laid = (
        key: string,
        who: number,
        from: string | null,
        to: string,
        length: number,
    ) => {
        const cue = stored(12, key, [who], { length });
        const cues = [
            ...(from ? [stored(4, from, [who])] : []),
            cue,
            stored(12 + length, to, [who]),
        ];
        const place = placeOf(cues);
        return {
            cue,
            place,
            short: positionLane({ ...place, cues: place.cues })
                .rows.flatMap((r) => r.pieces)
                .find((p) => p.cueId === cue.id)?.short,
        };
    };

    it.each(CASES)(
        "%s for performer %i from %s into %s turns whole at %i counts",
        (key, who, from, to, whole) => {
            // the planner: whole at that length, and the lane's lengths say the same
            const at = laid(key, who, from, to, whole);
            expect(at.short).toBeUndefined();
            expect(
                naturalLengthAt(at.place, {
                    beatId: at.cue.beatId,
                    marcherId: who,
                    valueId: at.cue.value,
                    turns: null,
                    withoutCueId: at.cue.id,
                }),
            ).toBe(
                Math.max(whole, cueLibraryValue(at.cue.value)!.defaultLength!),
            );
            expect(cueLeastLength(at.place, at.cue, at.cue.beatId)).toBe(
                isFigure(value(key)) ? whole : 1,
            );
            // a count under it, the planner's flag names the same number
            if (whole > 1)
                expect(laid(key, who, from, to, whole - 1).short).toBe(whole);
        },
    );

    it("without the arriving position the answer is the one over where it starts", () => {
        const cue = stored(12, "flag.flutter", [2], { length: 2 });
        const overhead = stored(13, "flag.overheadFlat", [2]);
        // one count out of carry; with overhead flat arriving by its end, two
        expect(cueLeastLength(placeOf([cue]), cue, cue.beatId)).toBe(1);
        expect(cueLeastLength(placeOf([cue, overhead]), cue, cue.beatId)).toBe(
            2,
        );
    });

    it("a position on the spin's own count is where it settles, not where it starts", () => {
        // [value, the position it starts in, the one on its count, the whole counts]
        const CASES: [string, string, string, number][] = [
            ["flag.flutter", "flag.carry", "flag.overheadFlat", 2],
            ["flag.doubleTime", "flag.carry", "flag.frontAngle", 1],
            ["flag.doubleTime", "flag.slam", "flag.carry", 1],
        ];
        for (const [key, from, on, whole] of CASES)
            // at rest, and behind another spin that ends on that count
            for (const before of [[], [8]]) {
                const shortAt = (length: number) => {
                    const cue = stored(12, key, [2], { length });
                    const place = placeOf([
                        stored(4, from, [2]),
                        ...before.map((c) =>
                            stored(c, "flag.dropSpin", [2], { length: 4 }),
                        ),
                        stored(12, on, [2]),
                        cue,
                    ]);
                    return {
                        planned: shortCues(place.compiled, 2).get(cue.id),
                        lane: wholeLengthAt(place.compiled, {
                            valueId: cue.value,
                            marcherId: 2,
                            count: 12,
                            withoutCueId: cue.id,
                            under: place,
                        }),
                    };
                };
                expect(shortAt(whole)).toEqual({
                    planned: undefined,
                    lane: whole,
                });
                if (whole > 1) expect(shortAt(whole - 1).planned).toBe(whole);
            }
    });
});
