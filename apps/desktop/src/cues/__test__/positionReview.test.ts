// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { planCueChange, sameSetting } from "../equipment";
import { positionLane } from "../equipmentLane";
import {
    fitLength,
    followNaturalLength,
    naturalLengthAt,
    naturalTossLength,
    planPositionSets,
    planPositionValue,
    positionAfter,
    positionAlready,
    positionRoom,
    positionUnder,
    positionValuesForAll,
    splitByFit,
} from "../position";

/**
 * Two rifles (1, 2), a flag (3) and a trumpet (4) over 32 counts; counts 0–31 are beat ids
 * 100–131. 120 bpm, or with `slowFrom` a count, 60 bpm from there on.
 */
const MARCHERS = [
    { id: 1, section: "Rifle" },
    { id: 2, section: "Rifle" },
    { id: 3, section: "Color Guard" },
    { id: 4, section: "Trumpet" },
];
const beatsOf = (slowFrom = Infinity) => [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: c >= slowFrom ? 1 : 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;
const countOf = (beatId: number) => beatId - 100;
const TOSS = "builtin:rifle.toss";
const RIGHT_FLAT = "builtin:rifle.rightFlat";
const LEFT_FLAT = "builtin:rifle.leftFlat";
const VERTICAL = "builtin:rifle.vertical";

let nextId = 1;
const stored = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: beatOf(count),
    value,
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
const toss = (
    count: number,
    ids: number[],
    turns: number,
    length: number,
    value = TOSS,
) => stored(count, value, ids, { length, settings: { turns } });
const equipment = (count: number, item: string, ids: number[]) =>
    stored(count, `builtin:equipment.${item}`, ids, { type: "equipment" });
const placeOf = (cues: DatabaseCue[], slowFrom?: number) => {
    const beats = beatsOf(slowFrom);
    return { ...compileShowCues(MARCHERS, beats, cues), cues, beats };
};
const noLabel = () => null;

describe("where a performer is after a toss (review 1)", () => {
    it("is the toss's catch position until their next lasting cue, as the 3D View plays it", () => {
        const cues = [
            stored(4, LEFT_FLAT, [1]),
            toss(12, [1], 6, 3),
            stored(24, VERTICAL, [1]),
        ];
        const { compiled } = placeOf(cues);
        const at = (count: number) => positionAfter(compiled, 1, count);
        expect(at(2)).toBe(RIGHT_FLAT);
        expect(at(8)).toBe(LEFT_FLAT);
        // in the air they haven't arrived: the toss is thrown from left flat
        expect(at(12)).toBe(LEFT_FLAT);
        expect(at(14)).toBe(LEFT_FLAT);
        // caught on 15 in right flat, and they stay there
        expect(at(15)).toBe(RIGHT_FLAT);
        expect(at(20)).toBe(RIGHT_FLAT);
        expect(at(26)).toBe(VERTICAL);
        expect(positionUnder(compiled, 1, 20)).toBe(RIGHT_FLAT);
        const already = (valueId: string) =>
            positionAlready({ compiled, valueId, marcherIds: [1], count: 20 });
        expect(already(LEFT_FLAT)).toBe(false);
        expect(already(RIGHT_FLAT)).toBe(true);
    });

    it("leaves winds, a spin and a change of piece as the compile has them", () => {
        const cues = [
            stored(8, "builtin:horn.down", [4]),
            stored(4, LEFT_FLAT, [1]),
            stored(8, "builtin:rifle.dropSpin", [1], { length: 2 }),
            toss(12, [1], 1, 1),
            equipment(20, "sabre", [1]),
        ];
        const { compiled } = placeOf(cues);
        expect(positionAfter(compiled, 4, 4)).toBe("builtin:horn.up");
        expect(positionAfter(compiled, 4, 10)).toBe("builtin:horn.down");
        // a spin has no end position of its own
        expect(positionAfter(compiled, 1, 11)).toBe(LEFT_FLAT);
        expect(positionAfter(compiled, 1, 16)).toBe(RIGHT_FLAT);
        // another piece starts in its own default
        expect(positionAfter(compiled, 1, 22)).toBe("builtin:sabre.rightFlat");
    });

    it("reads the position without one cue, for a toss that is being moved", () => {
        const cues = [stored(4, LEFT_FLAT, [1]), toss(12, [1], 6, 3)];
        const { compiled } = placeOf(cues);
        expect(positionAfter(compiled, 1, 20)).toBe(RIGHT_FLAT);
        expect(positionAfter(compiled, 1, 20, cues[1].id)).toBe(LEFT_FLAT);
    });

    it("draws the catch position after the pill, apart from the cue underneath", () => {
        const cues = [
            stored(4, LEFT_FLAT, [1]),
            toss(12, [1], 6, 3),
            stored(24, VERTICAL, [1]),
        ];
        const { compiled, usual, countOfBeat } = placeOf(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(
            lane.rows[0].pieces.map((p) => [
                p.from,
                p.to,
                p.kind,
                p.value,
                p.cueId,
                p.caught ?? false,
            ]),
        ).toEqual([
            [0, 4, "default", RIGHT_FLAT, null, false],
            [4, 12, "lasting", LEFT_FLAT, cues[0].id, false],
            [12, 15, "momentary", TOSS, cues[1].id, false],
            [15, 24, "default", RIGHT_FLAT, null, true],
            [24, 32, "lasting", VERTICAL, cues[2].id, false],
        ]);
    });
});

describe("a position on the count right after a move", () => {
    const DROP = "builtin:rifle.dropSpin";
    // [what plays before it, the performer (2 is given a flag, 3 a sabre), the position
    // underneath, the position on the count right after, what kind of cue plays before it]
    const CASES: [string, number, string, string, string][] = [
        ["flag.carve", 2, "flag.slam", "flag.carry", "spin"],
        ["flag.dropSpin", 2, "flag.slam", "flag.carry", "spin"],
        ["flag.doubleTime", 2, "flag.carry", "flag.flatRight", "spin"],
        ["flag.toss", 2, "flag.slam", "flag.flatLeft", "toss"],
        ["rifle.dropSpin", 1, "rifle.leftFlat", "rifle.rightFlat", "spin"],
        ["rifle.leftSpin", 1, "rifle.leftFlat", "rifle.vertical", "spin"],
        ["rifle.flourish", 1, "rifle.leftFlat", "rifle.vertical", "spin"],
        ["rifle.toss", 1, "rifle.leftFlat", "rifle.vertical", "toss"],
        ["sabre.dropSpin", 3, "sabre.leftFlat", "sabre.rightFlat", "spin"],
        ["sabre.leftSpin", 3, "sabre.leftFlat", "sabre.vertical", "spin"],
        ["sabre.toss", 3, "sabre.leftFlat", "sabre.vertical", "toss"],
        // a position with a length isn't a move, and its way back is the same kind of change
        ["rifle.vertical", 1, "rifle.leftFlat", "rifle.rightFlat", "position"],
    ];
    it.each(CASES)(
        "behind %s (performer %i, from %s) %s is a bar in their own row (%s)",
        (move, who, under, next, kind) => {
            const cues = [
                equipment(0, "flag", [2]),
                equipment(0, "sabre", [3]),
                stored(4, `builtin:${under}`, [who]),
                stored(12, `builtin:${move}`, [who], {
                    length: 4,
                    ...(kind === "toss" && { settings: { turns: 1 } }),
                }),
                stored(16, `builtin:${next}`, [who]),
            ];
            const place = placeOf(cues);
            const { rows } = positionLane(place);
            expect(rows.map((r) => [r.marcherIds, r.unfit ?? false])).toEqual([
                [[who], false],
            ]);
            expect(
                rows[0]!.pieces
                    .slice(-2)
                    .map((p) => [p.from, p.to, p.value, p.cueId, p.caught]),
            ).toEqual([
                [12, 16, `builtin:${move}`, cues[3]!.id, undefined],
                [16, 32, `builtin:${next}`, cues[4]!.id, undefined],
            ]);
            // and the menus read the same: on its count they are in it, the count before they aren't
            const at = (count: number) =>
                positionAfter(place.compiled, who, count);
            expect(at(16)).toBe(`builtin:${next}`);
            expect(at(15)).not.toBe(`builtin:${next}`);
        },
    );

    it("a position whose counts ran out gives way to the one underneath, as its cue's bar", () => {
        const cues = [
            stored(4, LEFT_FLAT, [1]),
            stored(12, VERTICAL, [1], { length: 4 }),
        ];
        const { rows } = positionLane(placeOf(cues));
        expect(rows[0]!.pieces.at(-1)).toMatchObject({
            from: 16,
            value: LEFT_FLAT,
            cueId: cues[0]!.id,
        });
        expect(rows[0]!.pieces.at(-1)!.caught).toBeUndefined();
    });

    it("a change that takes counts before its own count is still under way on them", () => {
        const { compiled } = placeOf([
            stored(4, LEFT_FLAT, [1]),
            stored(8, DROP, [1], { length: 2 }),
            stored(14, VERTICAL, [1], { transition: 2 }),
        ]);
        expect(positionAfter(compiled, 1, 13)).toBe(LEFT_FLAT);
        expect(positionAfter(compiled, 1, 14)).toBe(VERTICAL);
    });
});

describe("who a Position cue can take, and what it can change to (review 2)", () => {
    it("adds only the performers the cue's value fits on its count, and names the rest", () => {
        const cue = toss(12, [1], 6, 3);
        const { compiled } = placeOf([cue]);
        expect(
            splitByFit({ compiled, cue, marcherIds: [2, 3, 4], countOf }),
        ).toEqual({ fits: [2], skipped: [3, 4] });
        // other types take anyone
        const visible = stored(12, "builtin:visible.off", [1], {
            type: "visible",
        });
        expect(
            splitByFit({
                compiled,
                cue: visible,
                marcherIds: [2, 3],
                countOf,
            }),
        ).toEqual({ fits: [2, 3], skipped: [] });
    });

    it("offers a change only to values that fit everyone on the cue", () => {
        const rifle = positionValuesForAll(["rifle"]).map((v) => v.id);
        expect(rifle).toContain(TOSS);
        expect(rifle.every((id) => id.startsWith("builtin:rifle."))).toBe(true);
        expect(positionValuesForAll(["rifle", "flag"])).toEqual([]);
        expect(positionValuesForAll([])).toEqual([]);
    });
});

describe("a cue that stopped fitting (review 3)", () => {
    it("keeps a row and a mark in the lane, flagged, so it can be picked and deleted", () => {
        const cues = [toss(12, [1, 2], 6, 3), equipment(8, "flag", [1, 2])];
        const { compiled, usual, countOfBeat } = placeOf(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(lane.rows).toHaveLength(1);
        expect(lane.rows[0].marcherIds).toEqual([1, 2]);
        expect(lane.rows[0].pieces).toEqual([
            expect.objectContaining({
                from: 12,
                to: 15,
                kind: "momentary",
                value: TOSS,
                cueId: cues[0].id,
                unfit: true,
            }),
        ]);
        expect(lane.marks).toEqual([
            expect.objectContaining({ cueId: cues[0].id, count: 12 }),
        ]);
        expect(lane.marcherIds).toEqual([1, 2]);
    });

    it("shows a lasting one too, and leaves a cue that fits someone to its own row", () => {
        const cues = [
            stored(12, VERTICAL, [1]),
            equipment(8, "flag", [1]),
            stored(16, VERTICAL, [2, 3]),
        ];
        const { compiled, usual, countOfBeat } = placeOf(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        const unfit = lane.rows.flatMap((r) =>
            r.pieces.filter((p) => p.unfit).map((p) => p.cueId),
        );
        expect(unfit).toEqual([cues[0].id]);
        expect(lane.rows.map((r) => r.marcherIds)).toEqual([[1], [2]]);
    });
});

describe("the room a toss has (review 4)", () => {
    const room = (cues: DatabaseCue[], ids: number[], count: number) =>
        positionRoom({
            cues,
            marcherIds: ids,
            beatId: beatOf(count),
            countOf,
            showEnd: 32,
        });

    it("ends before their next Position cue, their next change of piece, and the show's end", () => {
        expect(room([], [1], 12)).toBe(20);
        expect(room([toss(14, [1], 1, 1)], [1], 12)).toBe(2);
        expect(room([stored(15, VERTICAL, [1, 2])], [2], 12)).toBe(3);
        expect(room([equipment(13, "flag", [1])], [1], 12)).toBe(1);
        // other performers' cues, and cues before it, don't count
        expect(room([toss(14, [2], 1, 1)], [1], 12)).toBe(20);
        expect(room([toss(10, [1], 1, 1)], [1], 12)).toBe(20);
        expect(room([], [1], 30)).toBe(2);
        // a cue on its own count is not after it; one count is the least
        expect(room([stored(12, VERTICAL, [1])], [1], 12)).toBe(20);
    });

    it("leaves out the cue itself", () => {
        const cue = toss(12, [1], 6, 3);
        expect(
            positionRoom({
                cues: [cue, toss(16, [1], 1, 1)],
                marcherIds: [1],
                beatId: cue.beatId,
                exceptId: cue.id,
                countOf,
                showEnd: 32,
            }),
        ).toBe(4);
    });

    it("fits a length into the room, a count at least", () => {
        expect(fitLength(3, 20)).toBe(3);
        expect(fitLength(3, 2)).toBe(2);
        expect(fitLength(5, 0)).toBe(1);
    });
});

describe("a toss's natural length follows it (review 5)", () => {
    it("counts the real time through a tempo change", () => {
        // a six hangs about 1.65 s: three counts at 120 bpm
        const six = (secondsOfCount: (k: number) => number) =>
            naturalTossLength({ valueId: TOSS, turns: 6, secondsOfCount });
        expect(six(() => 0.5)).toBe(3);
        // released on the last fast count: 0.5 s, then 1 s a count
        expect(six((k) => (k === 0 ? 0.5 : 1))).toBe(2);
        // released on the last slow count
        expect(six((k) => (k === 0 ? 1 : 0.5))).toBe(2);
        expect(six(() => 1)).toBe(2);
        expect(six(() => 0)).toBeNull();
    });

    it("reads the tempo from the counts after the release, and the position they throw from", () => {
        const place = placeOf([], 14);
        const at = (count: number) =>
            naturalLengthAt(place, {
                beatId: beatOf(count),
                marcherId: 1,
                valueId: TOSS,
                turns: 6,
            });
        expect(at(4)).toBe(3);
        expect(at(13)).toBe(2);
        expect(at(20)).toBe(2);
        expect(
            naturalLengthAt(place, {
                beatId: beatOf(4),
                marcherId: 1,
                valueId: VERTICAL,
                turns: null,
            }),
        ).toBeNull();
    });

    it("moving a toss at its natural length across a tempo change gives it the length there", () => {
        const cue = toss(4, [1], 6, 3);
        const place = placeOf([cue], 14);
        expect(followNaturalLength(place, cue, { beatId: beatOf(20) })).toEqual(
            { beatId: beatOf(20), length: 2 },
        );
        // and back
        const slow = toss(20, [1], 6, 2);
        expect(
            followNaturalLength(placeOf([slow], 14), slow, {
                beatId: beatOf(4),
            }),
        ).toEqual({ beatId: beatOf(4), length: 3 });
    });

    it("keeps a length the designer set, a spin's, and a change that sets a length", () => {
        const long = toss(4, [1], 6, 8);
        expect(
            followNaturalLength(placeOf([long], 14), long, {
                beatId: beatOf(20),
            }),
        ).toEqual({ beatId: beatOf(20) });
        const spin = stored(4, "builtin:rifle.dropSpin", [1], { length: 2 });
        expect(
            followNaturalLength(placeOf([spin], 14), spin, {
                beatId: beatOf(20),
            }),
        ).toEqual({ beatId: beatOf(20) });
        const cue = toss(4, [1], 6, 3);
        expect(
            followNaturalLength(placeOf([cue], 14), cue, {
                beatId: beatOf(20),
                length: 5,
            }),
        ).toEqual({ beatId: beatOf(20), length: 5 });
    });

    it("a moved toss fits the room where it lands, and still counts as natural there", () => {
        const cue = toss(4, [1], 6, 3);
        const next = stored(10, VERTICAL, [1]);
        const place = placeOf([cue, next]);
        expect(followNaturalLength(place, cue, { beatId: beatOf(8) })).toEqual({
            beatId: beatOf(8),
            length: 2,
        });
        // shortened to the room, it is still "at its natural length": moved on, it gets it back
        const short = { ...cue, beatId: beatOf(8), length: 2 };
        expect(
            followNaturalLength(placeOf([short, next]), short, {
                beatId: beatOf(16),
            }),
        ).toEqual({ beatId: beatOf(16), length: 3 });
    });

    it("sets one cue per length when the selection's tosses differ in length", () => {
        const plan = planPositionSets({
            cues: [],
            valueId: TOSS,
            turns: 6,
            groups: [
                { marcherIds: [1], length: 3 },
                { marcherIds: [2], length: 2 },
            ],
            beatId: beatOf(12),
            labelFor: noLabel,
        });
        expect(
            plan.newCues.map((c) => [c.marcherIds, c.length, c.settings]),
        ).toEqual([
            [[1], 3, { turns: 6 }],
            [[2], 2, { turns: 6 }],
        ]);
    });

    it("takes both groups out of the one cue they leave, as one change to it", () => {
        const old = toss(12, [1, 2, 3], 1, 1, TOSS);
        const plan = planPositionSets({
            cues: [old],
            valueId: TOSS,
            turns: 6,
            groups: [
                { marcherIds: [1], length: 3 },
                { marcherIds: [2], length: 2 },
            ],
            beatId: beatOf(12),
            labelFor: noLabel,
        });
        expect(plan.modifiedCues).toEqual([
            expect.objectContaining({ id: old.id, marcherIds: [3] }),
        ]);
        expect(plan.newCues).toHaveLength(2);
        expect(plan.deletedCueIds).toEqual([]);
    });
});

describe("a toss a show stored under its old id (minor)", () => {
    it("is the same toss as its new id with that number", () => {
        const old = stored(12, "builtin:rifle.toss2", [1], { length: 1 });
        const now = toss(12, [2], 2, 1);
        expect(sameSetting(old, now)).toBe(true);
        expect(sameSetting(old, toss(12, [2], 1, 1))).toBe(false);
        // moved onto it, they merge
        const moved = { ...old, beatId: beatOf(8) };
        const plan = planCueChange({
            cues: [moved, now],
            cueId: moved.id,
            change: { beatId: beatOf(12) },
            relabelFor: noLabel,
        });
        expect(plan.deletedCueIds).toEqual([now.id]);
    });

    it("changes nothing when changed to the value it already is", () => {
        const old = stored(12, "builtin:rifle.portArms", [1]);
        expect(
            planPositionValue({
                cues: [old],
                cueId: old.id,
                valueId: RIGHT_FLAT,
                natural: () => null,
                relabelFor: noLabel,
            }).modifiedCues,
        ).toEqual([]);
    });
});
