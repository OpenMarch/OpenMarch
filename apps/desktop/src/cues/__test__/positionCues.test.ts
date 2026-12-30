// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BLADE_TOSS_TURNS_MAX, FLAG_TOSS_TURNS_MAX } from "./positionFixtures";
import { CUE_LIBRARY, cueValueAt } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { guardMoveOf, holdOf } from "@/view3d/core/guard";
import { naturalCounts } from "@/view3d/core/guard/sample";
import { compileShowCues } from "../showCues";
import { cueEdgeDrag, endAtCount } from "../cueEdges";
import { planAddToCue, planCueChange } from "../equipment";
import { positionLane } from "../equipmentLane";
import {
    carriesAt,
    isMomentaryOnly,
    naturalTossLength,
    newPositionLength,
    planPositionSet,
    planPositionValue,
    planTossNumber,
    positionAlready,
    positionKeyOf,
    positionValueId,
    positionValuesFor,
    POSITION_VALUES,
    tossNumberOf,
    tossTurnsField,
    whoFits,
} from "../position";

/**
 * Two rifles (1, 2), a flag (3), a trumpet (4) and a snare (5) over 32 counts at 120 bpm; counts
 * 0–31 are beat ids 100–131.
 */
const MARCHERS = [
    { id: 1, section: "Rifle" },
    { id: 2, section: "Rifle" },
    { id: 3, section: "Color Guard" },
    { id: 4, section: "Trumpet" },
    { id: 5, section: "Snare" },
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
const RIFLE_TOSS = "builtin:rifle.toss";
const RIGHT_FLAT = "builtin:rifle.rightFlat";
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
const compile = (cues: DatabaseCue[]) => compileShowCues(MARCHERS, BEATS, cues);
const noLabel = () => null;
/** The natural length at 120 bpm out of the piece's default position */
const natural = (valueId: string, turns: number | null) =>
    naturalTossLength({
        valueId,
        turns: turns ?? undefined,
        secondsOfCount: () => 0.5,
    });

describe("Position values (fork #1297)", () => {
    it("lists every Position value in the library by its key", () => {
        expect(POSITION_VALUES.map((v) => v.id)).toEqual(
            CUE_LIBRARY.filter((v) => v.type === "position").map((v) => v.id),
        );
        expect(positionKeyOf(RIGHT_FLAT)).toBe("rifle.rightFlat");
        expect(positionValueId("rifle.rightFlat")).toBe(RIGHT_FLAT);
        // a renamed id reads as its new value
        expect(positionKeyOf("builtin:rifle.portArms")).toBe("rifle.rightFlat");
        expect(positionKeyOf("builtin:equipment.rifle")).toBeNull();
        expect(positionKeyOf(null)).toBeNull();
    });

    it("offers only the values that fit what the selection holds", () => {
        const { compiled } = compile([]);
        expect(carriesAt(compiled, [1, 2], 4)).toEqual(["rifle"]);
        const rifle = positionValuesFor(["rifle"]).map((v) => v.id);
        expect(rifle).toContain(RIFLE_TOSS);
        expect(rifle.every((id) => id.startsWith("builtin:rifle."))).toBe(true);
        expect(positionValuesFor(["winds"]).map((v) => v.id)).toEqual([
            "builtin:horn.up",
            "builtin:horn.down",
            "builtin:horn.trail",
        ]);
        expect(positionValuesFor(["battery"]).map((v) => v.id)).toEqual([
            "builtin:battery.playing",
            "builtin:battery.sticksIn",
            "builtin:battery.sticksDown",
        ]);
        expect(positionValuesFor(["none"])).toEqual([]);
        expect(
            positionValuesFor(carriesAt(compiled, [3, 4], 4)).map((v) => v.id),
        ).toEqual([
            ...positionValuesFor(["winds"]).map((v) => v.id),
            ...positionValuesFor(["flag"]).map((v) => v.id),
        ]);
    });

    it("fits a value to who holds its equipment on that count, after an Equipment cue too", () => {
        const sabre: DatabaseCue = {
            ...stored(8, "builtin:equipment.sabre", [1]),
            type: "equipment",
        };
        const { compiled } = compile([sabre]);
        const ids = [1, 2, 3, 4, 5];
        const fits = (valueId: string, count: number) =>
            whoFits({ compiled, valueId, marcherIds: ids, count });
        expect(fits(RIFLE_TOSS, 4)).toEqual([1, 2]);
        expect(fits(RIFLE_TOSS, 8)).toEqual([2]);
        expect(fits("builtin:sabre.toss", 8)).toEqual([1]);
        expect(fits("builtin:horn.up", 4)).toEqual([4]);
        expect(fits("builtin:battery.sticksIn", 4)).toEqual([5]);
    });

    it("reads a toss's number field from the library: 1 to 10, 1 to 4 on a flag, 1 to 3 for a blade toss", () => {
        expect(tossTurnsField(RIFLE_TOSS)).toMatchObject({
            min: 1,
            max: 10,
            whole: true,
        });
        expect(tossTurnsField("builtin:sabre.toss")?.max).toBe(10);
        expect(tossTurnsField("builtin:flag.toss")?.max).toBe(
            FLAG_TOSS_TURNS_MAX,
        );
        expect(tossTurnsField("builtin:sabre.bladeToss")?.max).toBe(
            BLADE_TOSS_TURNS_MAX,
        );
        expect(tossTurnsField(RIGHT_FLAT)).toBeNull();
        expect(tossTurnsField("builtin:rifle.dropSpin")).toBeNull();
        expect(
            tossNumberOf({ value: RIFLE_TOSS, settings: { turns: 6 } }),
        ).toBe(6);
        expect(tossNumberOf({ value: RIFLE_TOSS, settings: {} })).toBe(1);
        // the double toss a show stored is the toss as a 2
        expect(
            tossNumberOf({ value: "builtin:rifle.toss2", settings: {} }),
        ).toBe(2);
        expect(tossNumberOf({ value: RIGHT_FLAT, settings: {} })).toBeNull();
        expect(isMomentaryOnly(RIFLE_TOSS)).toBe(true);
        // a spin may keep going until the next cue; a flourish may not
        expect(isMomentaryOnly("builtin:flag.dropSpin")).toBe(false);
        expect(isMomentaryOnly("builtin:rifle.flourish")).toBe(true);
        expect(isMomentaryOnly(RIGHT_FLAT)).toBe(false);
    });
});

describe("A toss's natural length", () => {
    it("is the 3D View's own, for every toss with a move, number and tempo", () => {
        for (const value of POSITION_VALUES) {
            const move = guardMoveOf(value.id);
            if (!move?.air) {
                expect(
                    naturalTossLength({
                        valueId: value.id,
                        secondsOfCount: () => 0.5,
                    }),
                ).toBeNull();
                continue;
            }
            const field = tossTurnsField(value.id);
            const from = holdOf(move.family, "up");
            const to = move.ends
                ? holdOf(move.family, move.ends as never)
                : from;
            for (let turns = 1; turns <= (field?.max ?? 1); turns++)
                for (const bpm of [60, 96, 120, 144, 180, 200]) {
                    const spc = 60 / bpm;
                    expect(
                        naturalTossLength({
                            valueId: value.id,
                            turns: field ? turns : undefined,
                            secondsOfCount: () => spc,
                        }),
                    ).toBe(
                        naturalCounts(
                            move,
                            { from, to, turns: field ? turns : undefined },
                            spc,
                        ),
                    );
                }
        }
    });

    it("gives a rifle toss out of right flat the counts the author guide names", () => {
        const at = (bpm: number) => (turns: number) =>
            naturalTossLength({
                valueId: RIFLE_TOSS,
                turns,
                secondsOfCount: () => 60 / bpm,
                from: RIGHT_FLAT,
            });
        expect([1, 4, 6, 10].map(at(120))).toEqual([1, 2, 3, 5]);
        expect([1, 4, 6, 10].map(at(180))).toEqual([1, 3, 5, 7]);
    });

    it("has none for a position, a spin, or without a tempo", () => {
        expect(
            naturalTossLength({
                valueId: RIGHT_FLAT,
                secondsOfCount: () => 0.5,
            }),
        ).toBeNull();
        expect(
            naturalTossLength({
                valueId: "builtin:rifle.dropSpin",
                secondsOfCount: () => 0.5,
            }),
        ).toBeNull();
        expect(
            naturalTossLength({
                valueId: RIFLE_TOSS,
                turns: 6,
                secondsOfCount: () => 0,
            }),
        ).toBeNull();
    });

    it("starts a new cue lasting for a position, and a toss or spin at its natural or default length", () => {
        expect(newPositionLength(RIGHT_FLAT, null)).toBeNull();
        expect(newPositionLength("builtin:horn.up", null)).toBeNull();
        expect(newPositionLength(RIFLE_TOSS, 3)).toBe(3);
        expect(newPositionLength(RIFLE_TOSS, null)).toBe(1);
        expect(newPositionLength("builtin:rifle.dropSpin", null)).toBe(2);
    });
});

describe("Setting a position from the playhead", () => {
    it("writes one lasting cue for a position", () => {
        const plan = planPositionSet({
            cues: [],
            valueId: VERTICAL,
            marcherIds: [1, 2],
            beatId: beatOf(4),
            length: null,
            labelFor: () => "Rifles",
        });
        expect(plan.newCues).toEqual([
            {
                type: "position",
                beatId: beatOf(4),
                value: VERTICAL,
                settings: {},
                marcherIds: [1, 2],
                label: "Rifles",
            },
        ]);
        expect(plan.modifiedCues).toEqual([]);
        expect(plan.deletedCueIds).toEqual([]);
    });

    it("writes a toss with its number and length, the number kept in the value's range", () => {
        const six = planPositionSet({
            cues: [],
            valueId: RIFLE_TOSS,
            turns: 6,
            marcherIds: [1],
            beatId: beatOf(12),
            length: 3,
            labelFor: noLabel,
        });
        expect(six.newCues).toEqual([
            {
                type: "position",
                beatId: beatOf(12),
                value: RIFLE_TOSS,
                settings: { turns: 6 },
                marcherIds: [1],
                label: null,
                length: 3,
            },
        ]);
        const flag = planPositionSet({
            cues: [],
            valueId: "builtin:flag.toss",
            turns: 9.4,
            marcherIds: [3],
            beatId: beatOf(12),
            length: 2,
            labelFor: noLabel,
        });
        expect(flag.newCues[0].settings).toEqual({ turns: 4 });
        const none = planPositionSet({
            cues: [],
            valueId: RIFLE_TOSS,
            marcherIds: [1],
            beatId: beatOf(12),
            length: 1,
            labelFor: noLabel,
        });
        expect(none.newCues[0].settings).toEqual({ turns: 1 });
    });

    it("compiles: the toss plays for its length over the position underneath", () => {
        const cues = [
            stored(4, VERTICAL, [1]),
            stored(12, RIFLE_TOSS, [1], { length: 3, settings: { turns: 6 } }),
        ];
        const { compiled } = compile(cues);
        expect(cueValueAt(compiled, 1, "position", 3)).toBe(RIGHT_FLAT);
        expect(cueValueAt(compiled, 1, "position", 4)).toBe(VERTICAL);
        expect(cueValueAt(compiled, 1, "position", 12)).toBe(RIFLE_TOSS);
        expect(cueValueAt(compiled, 1, "position", 14)).toBe(RIFLE_TOSS);
        expect(cueValueAt(compiled, 1, "position", 15)).toBe(VERTICAL);
        const toss = compiled
            .segments(1, "position")
            .find((s) => s.kind === "momentary");
        expect(toss).toMatchObject({
            from: 12,
            to: 15,
            settings: { turns: 6 },
        });
        expect(compiled.flags).toEqual([]);
    });

    it("takes the selection out of its other cue of that kind on the count, whatever its length", () => {
        const lasting = stored(4, VERTICAL, [1, 2]);
        const single = stored(4, RIFLE_TOSS, [1, 2], {
            length: 1,
            settings: { turns: 1 },
        });
        const plan = planPositionSet({
            cues: [lasting, single],
            valueId: RIFLE_TOSS,
            turns: 6,
            marcherIds: [2],
            beatId: beatOf(4),
            length: 3,
            labelFor: noLabel,
        });
        // the lasting cue under it stays: a toss sits on top of a position
        expect(plan.modifiedCues).toEqual([
            expect.objectContaining({ id: single.id, marcherIds: [1] }),
        ]);
        expect(plan.newCues).toHaveLength(1);
        const position = planPositionSet({
            cues: [lasting, single],
            valueId: "builtin:rifle.leftFlat",
            marcherIds: [1, 2],
            beatId: beatOf(4),
            length: null,
            labelFor: noLabel,
        });
        expect(position.deletedCueIds).toEqual([lasting.id]);
        expect(position.newCues).toHaveLength(1);
    });

    it("joins the cue there that does the same, and changes nothing for those already in it", () => {
        const six = stored(12, RIFLE_TOSS, [1], {
            length: 3,
            settings: { turns: 6 },
        });
        const join = planPositionSet({
            cues: [six],
            valueId: RIFLE_TOSS,
            turns: 6,
            marcherIds: [2],
            beatId: beatOf(12),
            length: 3,
            labelFor: noLabel,
            relabelFor: () => "Rifles",
        });
        expect(join.newCues).toEqual([]);
        expect(join.modifiedCues).toEqual([
            { id: six.id, marcherIds: [1, 2], label: "Rifles" },
        ]);
        const again = planPositionSet({
            cues: [six],
            valueId: RIFLE_TOSS,
            turns: 6,
            marcherIds: [1],
            beatId: beatOf(12),
            length: 3,
            labelFor: noLabel,
        });
        expect(again).toEqual({
            modifiedCues: [],
            deletedCueIds: [],
            newCues: [],
        });
        // another number is another cue
        const four = planPositionSet({
            cues: [six],
            valueId: RIFLE_TOSS,
            turns: 4,
            marcherIds: [2],
            beatId: beatOf(12),
            length: 2,
            labelFor: noLabel,
        });
        expect(four.newCues).toHaveLength(1);
    });

    it("knows when everyone is in a position already; a toss can always be thrown again", () => {
        const cues = [
            stored(4, VERTICAL, [1, 2]),
            stored(8, RIFLE_TOSS, [1, 2], { length: 2 }),
        ];
        const { compiled } = compile(cues);
        const already = (valueId: string, ids: number[], count: number) =>
            positionAlready({ compiled, valueId, marcherIds: ids, count });
        expect(already(VERTICAL, [1, 2], 6)).toBe(true);
        expect(already(VERTICAL, [1, 2], 2)).toBe(false);
        expect(already(RIGHT_FLAT, [1, 2], 2)).toBe(true);
        expect(already(VERTICAL, [], 6)).toBe(false);
        expect(already(RIFLE_TOSS, [1, 2], 8)).toBe(false);
    });
});

describe("Changing a Position cue", () => {
    it("throws a toss by another number, its natural length following", () => {
        const toss = stored(12, RIFLE_TOSS, [1], {
            length: natural(RIFLE_TOSS, 1),
            settings: { turns: 1 },
        });
        const plan = planTossNumber({
            cues: [toss],
            cueId: toss.id,
            turns: 6,
            natural,
        });
        expect(plan.modifiedCues).toEqual([
            { id: toss.id, settings: { turns: 6 }, length: 3 },
        ]);
    });

    it("keeps a length the designer set when the number changes", () => {
        const toss = stored(12, RIFLE_TOSS, [1], {
            length: 8,
            settings: { turns: 6 },
        });
        const plan = planTossNumber({
            cues: [toss],
            cueId: toss.id,
            turns: 4,
            natural,
        });
        expect(plan.modifiedCues).toEqual([
            { id: toss.id, settings: { turns: 4 } },
        ]);
    });

    it("keeps the number whole and inside the value's range, and does nothing for the same number", () => {
        const flag = stored(12, "builtin:flag.toss", [3], {
            length: 8,
            settings: { turns: 2 },
        });
        const turns = (n: number) =>
            planTossNumber({ cues: [flag], cueId: flag.id, turns: n, natural })
                .modifiedCues[0]?.settings;
        expect(turns(99)).toEqual({ turns: 4 });
        expect(turns(0)).toEqual({ turns: 1 });
        expect(turns(2.6)).toEqual({ turns: 3 });
        expect(turns(2)).toBeUndefined();
        const position = stored(4, VERTICAL, [1]);
        expect(
            planTossNumber({
                cues: [position],
                cueId: position.id,
                turns: 3,
                natural,
            }).modifiedCues,
        ).toEqual([]);
    });

    it("changes a position to another, keeping its count, performers and change length", () => {
        const cue = stored(4, VERTICAL, [1, 2], { transition: 3 });
        const plan = planPositionValue({
            cues: [cue],
            cueId: cue.id,
            valueId: "builtin:rifle.leftFlat",
            natural,
            relabelFor: noLabel,
        });
        expect(plan).toEqual({
            deletedCueIds: [],
            newCues: [],
            modifiedCues: [
                { id: cue.id, value: "builtin:rifle.leftFlat", settings: {} },
            ],
        });
    });

    it("gives a position turned into a toss its natural length, and takes its performers out of their toss there", () => {
        const cue = stored(4, VERTICAL, [1, 2], { transition: 3 });
        const other = stored(4, "builtin:rifle.dropSpin", [2], { length: 2 });
        const plan = planPositionValue({
            cues: [cue, other],
            cueId: cue.id,
            valueId: RIFLE_TOSS,
            natural,
            relabelFor: noLabel,
        });
        expect(plan.deletedCueIds).toEqual([other.id]);
        expect(plan.modifiedCues).toEqual([
            {
                id: cue.id,
                value: RIFLE_TOSS,
                settings: { turns: 1 },
                length: 1,
                transition: null,
            },
        ]);
    });

    it("carries a toss's number to another toss inside its range, and follows the natural length", () => {
        const eight = stored(12, "builtin:sabre.toss", [1], {
            length: natural("builtin:sabre.toss", 8),
            settings: { turns: 8 },
        });
        const plan = planPositionValue({
            cues: [eight],
            cueId: eight.id,
            valueId: "builtin:sabre.bladeToss",
            natural,
            relabelFor: noLabel,
        });
        expect(plan.modifiedCues[0]).toMatchObject({
            value: "builtin:sabre.bladeToss",
            settings: { turns: BLADE_TOSS_TURNS_MAX },
        });
        expect(plan.modifiedCues[0].length ?? eight.length).toBe(
            natural("builtin:sabre.bladeToss", BLADE_TOSS_TURNS_MAX),
        );
    });

    it("makes a toss turned into a position last, and keeps a momentary position's length", () => {
        const toss = stored(12, RIFLE_TOSS, [1], {
            length: 3,
            settings: { turns: 6 },
        });
        expect(
            planPositionValue({
                cues: [toss],
                cueId: toss.id,
                valueId: VERTICAL,
                natural,
                relabelFor: noLabel,
            }).modifiedCues,
        ).toEqual([
            { id: toss.id, value: VERTICAL, settings: {}, length: null },
        ]);
        const brief = stored(12, VERTICAL, [1], { length: 4 });
        expect(
            planPositionValue({
                cues: [brief],
                cueId: brief.id,
                valueId: "builtin:rifle.leftFlat",
                natural,
                relabelFor: noLabel,
            }).modifiedCues,
        ).toEqual([
            { id: brief.id, value: "builtin:rifle.leftFlat", settings: {} },
        ]);
    });

    it("moving a cue takes its performers out of their cue of that kind where it lands", () => {
        const toss = stored(12, RIFLE_TOSS, [1, 2], {
            length: 3,
            settings: { turns: 6 },
        });
        const spin = stored(16, "builtin:rifle.dropSpin", [2], { length: 2 });
        const under = stored(16, VERTICAL, [1, 2]);
        const plan = planCueChange({
            cues: [toss, spin, under],
            cueId: toss.id,
            change: { beatId: beatOf(16) },
            relabelFor: noLabel,
        });
        expect(plan.deletedCueIds).toEqual([spin.id]);
        expect(plan.modifiedCues).toEqual([
            { id: toss.id, beatId: beatOf(16) },
        ]);
    });

    it("moving a toss onto the same toss for others merges them; another number stays apart", () => {
        const six = stored(12, RIFLE_TOSS, [1], {
            length: 3,
            settings: { turns: 6 },
        });
        const same = stored(16, RIFLE_TOSS, [2], {
            length: 3,
            settings: { turns: 6 },
        });
        const merged = planCueChange({
            cues: [six, same],
            cueId: six.id,
            change: { beatId: beatOf(16) },
            relabelFor: () => "Rifles",
        });
        expect(merged.deletedCueIds).toEqual([same.id]);
        expect(merged.modifiedCues).toEqual([
            {
                id: six.id,
                beatId: beatOf(16),
                marcherIds: [1, 2],
                label: "Rifles",
            },
        ]);
        const four = { ...same, settings: { turns: 4 } };
        const apart = planCueChange({
            cues: [six, four],
            cueId: six.id,
            change: { beatId: beatOf(16) },
            relabelFor: noLabel,
        });
        expect(apart.deletedCueIds).toEqual([]);
    });

    it("changing a toss's value or number (an agent's edit) keeps its id, and joins the same toss there", () => {
        const six = stored(12, RIFLE_TOSS, [1], {
            length: 3,
            settings: { turns: 6 },
        });
        const change = (cues: DatabaseCue[], to: object) =>
            planCueChange({
                cues,
                cueId: six.id,
                change: to,
                relabelFor: () => "Rifles",
            });
        // Alone on its count: only what changed is written
        expect(change([six], { settings: { turns: 4 } })).toEqual({
            deletedCueIds: [],
            newCues: [],
            modifiedCues: [{ id: six.id, settings: { turns: 4 } }],
        });
        expect(
            change([six], { value: RIGHT_FLAT, settings: {}, length: null })
                .modifiedCues,
        ).toEqual([
            { id: six.id, value: RIGHT_FLAT, settings: {}, length: null },
        ]);
        // The other rifle's 4 for as long, on the same count: one cue now
        const four = stored(12, RIFLE_TOSS, [2], {
            length: 3,
            settings: { turns: 4 },
        });
        const merged = change([six, four], { settings: { turns: 4 } });
        expect(merged.deletedCueIds).toEqual([four.id]);
        expect(merged.modifiedCues).toEqual([
            {
                id: six.id,
                settings: { turns: 4 },
                marcherIds: [1, 2],
                label: "Rifles",
            },
        ]);
        // Another number, or the same for longer, is another toss
        for (const to of [
            { settings: { turns: 5 } },
            { settings: { turns: 4 }, length: 4 },
        ]) {
            const apart = change([six, four], to);
            expect(apart.deletedCueIds).toEqual([]);
            expect(apart.modifiedCues).toEqual([{ id: six.id, ...to }]);
        }
        // The double toss an old show stored is the toss as a 2
        const double = stored(12, "builtin:rifle.toss2", [2], { length: 3 });
        expect(
            change([six, double], { settings: { turns: 2 } }).deletedCueIds,
        ).toEqual([double.id]);
    });

    it("adding performers to a toss takes them out of their own toss on that count", () => {
        const six = stored(12, RIFLE_TOSS, [1], {
            length: 3,
            settings: { turns: 6 },
        });
        const single = stored(12, RIFLE_TOSS, [2], { length: 1 });
        const under = stored(12, VERTICAL, [2]);
        const plan = planAddToCue({
            cues: [six, single, under],
            cueId: six.id,
            marcherIds: [2],
            countOf: (beatId) => beatId - 100,
            relabelFor: noLabel,
        });
        expect(plan.deletedCueIds).toEqual([single.id]);
        expect(plan.modifiedCues).toEqual([
            { id: six.id, marcherIds: [1, 2], label: null },
        ]);
    });
});

describe("A toss's or spin's end edge", () => {
    it("stops at the next lasting cue and stays momentary", () => {
        expect(
            cueEdgeDrag({
                edge: "end",
                cue: { start: 12, length: 3 },
                until: 20,
                delta: 30,
                momentaryOnly: true,
            }),
        ).toEqual({ start: 12, length: 8, end: 20 });
        // another cue lasts again there
        expect(
            cueEdgeDrag({
                edge: "end",
                cue: { start: 12, length: 3 },
                until: 20,
                delta: 30,
            }),
        ).toEqual({ start: 12, length: null, end: 20 });
    });

    it("ends at the playhead by the same rule", () => {
        const toss = stored(12, RIFLE_TOSS, [1], { length: 3 });
        const next = stored(20, VERTICAL, [1]);
        const end = (count: number) =>
            endAtCount({
                cues: [toss, next],
                cue: toss,
                countOf: (beatId) => beatId - 100,
                count,
                showEnd: 32,
                momentaryOnly: true,
            });
        expect(end(16)).toEqual({ length: 4 });
        expect(end(20)).toEqual({ length: 8 });
        expect(end(24)).toEqual({ refused: "pastNext" });
    });
});

describe("The Position lane's rows", () => {
    it("draws a row per group with the same history: a bar for a position, a pill for a toss", () => {
        const cues = [
            stored(4, VERTICAL, [1, 2]),
            stored(12, RIFLE_TOSS, [1, 2], {
                length: 3,
                settings: { turns: 6 },
            }),
            stored(8, "builtin:horn.down", [4]),
        ];
        const { compiled, usual, countOfBeat } = compile(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(lane.marcherIds).toEqual([1, 2, 4]);
        expect(lane.rows.map((r) => r.marcherIds)).toEqual([[1, 2], [4]]);
        expect(
            lane.rows[0].pieces.map((p) => [p.from, p.to, p.kind, p.value]),
        ).toEqual([
            [0, 4, "default", RIGHT_FLAT],
            [4, 12, "lasting", VERTICAL],
            [12, 15, "momentary", RIFLE_TOSS],
            // caught in right flat, where they stay (the 3D View's rule)
            [15, 32, "default", RIGHT_FLAT],
        ]);
        expect(lane.rows[0].pieces.every((p) => p.holds === "rifle")).toBe(
            true,
        );
        expect(lane.rows[1].pieces.map((p) => p.holds)).toEqual([
            "winds",
            "winds",
        ]);
        expect(lane.marks.map((m) => [m.cueId, m.count])).toEqual([
            [cues[0].id, 4],
            [cues[1].id, 12],
            [cues[2].id, 8],
        ]);
    });

    it("draws the counts a change takes before its cue's count as a piece of their own", () => {
        // a transition of 3 lands on count 8 and starts on count 6 (the compile's rule)
        const cues = [stored(8, VERTICAL, [1], { transition: 3 })];
        const { compiled, usual, countOfBeat } = compile(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(lane.rows[0].pieces.map((p) => [p.from, p.to, p.kind])).toEqual([
            [0, 6, "default"],
            [6, 8, "transition"],
            [8, 32, "lasting"],
        ]);
        expect(lane.marks).toEqual([
            { cueId: cues[0].id, count: 8, holds: "rifle" },
        ]);
    });

    it("leaves out a performer the cue doesn't fit, and anyone without a Position cue", () => {
        const cues = [stored(4, VERTICAL, [1, 4])];
        const { compiled, usual, countOfBeat } = compile(cues);
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(lane.rows.map((r) => r.marcherIds)).toEqual([[1]]);
        expect(lane.marcherIds).toEqual([1]);
    });
});
