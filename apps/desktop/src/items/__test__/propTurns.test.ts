import { describe, expect, it } from "vitest";
import { travelHeadings, type GeometryChange } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import {
    handTurnDegrees,
    itemGeometryWithTurn,
    planPropTurn,
    propTurns,
    rotationOfFacing,
    turnTransition,
} from "../propTurns";
import { propTurnTarget } from "../usePropTurnWrite";

/** Spec beat 0 (no length), then 16 counts; beat ids 100.. so ids never equal indexes. */
const beats = [
    { id: 100, duration: 0 },
    ...Array.from({ length: 16 }, (_, i) => ({ id: 101 + i, duration: 0.5 })),
];
const PROP = 7;
const PERFORMER = 3;

const cue = (
    id: number,
    beatId: number,
    degrees: number,
    marcherIds: readonly number[],
    transition: number | null = null,
): DatabaseCue => ({
    id,
    type: "facing",
    beatId,
    value: "builtin:facing.angle",
    settings: { degrees },
    length: null,
    transition,
    marcherIds: [...marcherIds],
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
});

const square: GeometryChange = {
    beat: 1,
    outlineType: "rectangle",
    width: 2,
    depth: 1,
    height: 0,
    rotation: 0,
    customOutline: null,
    transitionLength: 1,
    rollsOut: false,
    leadingEdge: null,
};

describe("a prop's turn is its Facing (ADR 0015, 2026-12-05)", () => {
    it("draws a Facing angle as the Outline rotation the other way round", () => {
        expect(rotationOfFacing(90)).toBe(-90);
        expect(rotationOfFacing(-30)).toBe(30);
        expect(Object.is(rotationOfFacing(0), 0)).toBe(true);
    });

    it("turns a prop at an even speed over its cue's turn, landing on its count", () => {
        // Count c is spec beat c + 1: a cue on spec beat 9 (count 8) turning over 5 counts
        const turns = propTurns(beats, [cue(1, 109, 90, [PROP], 5)], [PROP]);
        const turnAt = turns.get(PROP)!;
        expect(turnAt(0)).toBe(0);
        expect(turnAt(5)).toBe(0);
        expect(turnAt(7)).toBe(-45);
        expect(turnAt(9)).toBe(-90);
        expect(turnAt(16)).toBe(-90);
    });

    it("leaves out performers' cues and gives a prop with none its front", () => {
        const turns = propTurns(beats, [cue(1, 103, 180, [PERFORMER])], [PROP]);
        expect(turns.get(PROP)!(10)).toBe(0);
        expect(turns.has(PERFORMER)).toBe(false);
    });

    it("turns the Outline as the cue says, keeping the rest of it", () => {
        const turnAt = () => 30;
        expect(itemGeometryWithTurn([square], 4, turnAt)).toMatchObject({
            width: 2,
            rotation: 30,
        });
        expect(itemGeometryWithTurn([square], 4, undefined)).toMatchObject({
            rotation: 0,
        });
        // On the field before its first change too (#1242), turned as its Facing says
        expect(itemGeometryWithTurn([square], 0.5, turnAt)).toMatchObject({
            width: 2,
            rotation: 30,
        });
    });

    it("holds the turn a prop was made with back to the start of the show", () => {
        // Made on count 8 (spec beat 9) and turned to side 2 there, as making a turned prop does
        const made = { ...square, beat: 9 };
        const turnAt = propTurns(beats, [cue(1, 109, 90, [PROP])], [PROP]).get(
            PROP,
        )!;
        for (const position of [0, 4, 8.5, 9, 12])
            expect(
                itemGeometryWithTurn([made], position, turnAt)?.rotation,
            ).toBe(-90);
        // A turn after it was made still turns from count to count
        const later = propTurns(
            beats,
            [cue(1, 109, 90, [PROP]), cue(2, 113, 180, [PROP], 3)],
            [PROP],
        ).get(PROP)!;
        expect(itemGeometryWithTurn([made], 4, later)?.rotation).toBe(-90);
        expect(itemGeometryWithTurn([made], 16, later)?.rotation).toBe(-180);
    });

    it("turns a prop at a count before the one it was made on, facing that turn before it", () => {
        // Made turned to side 2 on count 8; then turned to 45° on count 2 (spec beat 3)
        const made = { ...square, beat: 9 };
        const turnAt = propTurns(
            beats,
            [cue(1, 109, 90, [PROP]), cue(2, 103, 45, [PROP])],
            [PROP],
        ).get(PROP)!;
        const rotationAt = (p: number) =>
            itemGeometryWithTurn([made], p, turnAt)?.rotation;
        // The earliest turn it was given, from the start of the show: no swing back
        expect(rotationAt(0)).toBe(-45);
        expect(rotationAt(3)).toBe(-45);
        expect(rotationAt(8.5)).toBe(-45);
        expect(rotationAt(9)).toBe(-90);
    });

    it("faces where an earlier turn over counts lands, until it has landed", () => {
        // Made on count 8; a turn to side 2 over 3 counts landing on count 4 (spec beat 5)
        const made = { ...square, beat: 9 };
        const turnAt = propTurns(
            beats,
            [cue(1, 105, 90, [PROP], 3)],
            [PROP],
        ).get(PROP)!;
        expect(turnAt.firstTurn).toEqual({ start: 3, lands: 5 });
        for (const p of [0, 3, 4, 5, 9, 12])
            expect(itemGeometryWithTurn([made], p, turnAt)?.rotation).toBe(-90);
    });

    it("keeps a prop made facing front, front until it's turned", () => {
        // Made on count 0, turned to side 2 on count 8: front before, as it was made
        const turnAt = propTurns(beats, [cue(1, 109, 90, [PROP])], [PROP]).get(
            PROP,
        )!;
        expect(itemGeometryWithTurn([square], 4, turnAt)?.rotation).toBe(0);
        expect(itemGeometryWithTurn([square], 9, turnAt)?.rotation).toBe(-90);
    });

    describe("turnTransition", () => {
        it("takes the window from the start flag's count to the playhead's, inclusively", () => {
            expect(turnTransition(4, 11)).toBe(8);
        });

        it("is instant for one count, or with no window", () => {
            expect(turnTransition(4, 4)).toBeNull();
            expect(turnTransition(null, 11)).toBeNull();
        });
    });

    describe("propTurnTarget", () => {
        it("puts the cue on the playhead's beat, turning from the start flag", () => {
            // Start flag on spec beat 5 (count 4), playhead on spec beat 12 (count 11)
            expect(propTurnTarget(beats, 12, 5)).toEqual({
                beatId: 112,
                transition: 8,
            });
        });

        it("turns at once with no window, and at home on the first count", () => {
            expect(propTurnTarget(beats, 12, null)).toEqual({
                beatId: 112,
                transition: null,
            });
            expect(propTurnTarget(beats, 0, null)).toEqual({
                beatId: 101,
                transition: null,
            });
        });

        it("has nowhere to go past the last beat it is given", () => {
            expect(propTurnTarget(beats, 40, 5)).toBeNull();
        });
    });

    describe("handTurnDegrees", () => {
        /** A circle at `perCount` degrees a count, from the count the prop starts following it */
        const setup = (perCount: number, count = 64) => {
            const long = [
                { id: 100, duration: 0 },
                ...Array.from({ length: count }, (_, i) => ({
                    id: 101 + i,
                    duration: 0.5,
                })),
            ];
            const path = travelHeadings(
                count,
                (c) => {
                    const a = (c * perCount * Math.PI) / 180;
                    return [100 * Math.cos(a), 100 * Math.sin(a)] as const;
                },
                0.1,
            );
            const travel = {
                ...cue(1, 101, 0, [PROP]),
                value: "builtin:facing.travel",
                settings: {},
            } as DatabaseCue;
            return { beats: long, travel, travelHeadings: () => path };
        };

        for (const perCount of [22.5, -22.5, 9])
            for (const at of [12, 20, 40, 60])
                for (const transition of [null, 4, 8])
                    for (const added of [15, -15, 0])
                        it(`turns ${added}° on a ${perCount}° a count circle at ${at}, over ${transition}, without spinning`, () => {
                            const s = setup(perCount);
                            const before = propTurns(
                                s.beats,
                                [s.travel],
                                [PROP],
                                s.travelHeadings,
                            ).get(PROP)!;
                            const shown = -before(at);
                            const beatId = s.beats[at]!.id;
                            const degrees = handTurnDegrees({
                                beats: s.beats,
                                cues: [s.travel],
                                travelHeadings: s.travelHeadings,
                                marcherId: PROP,
                                playhead: at,
                                beatId,
                                transition,
                                degrees: shown + added,
                            });
                            // It lands where the hand put it
                            const off = (degrees - shown - added) / 360;
                            expect(off).toBeCloseTo(Math.round(off), 6);
                            const after = propTurns(
                                s.beats,
                                [
                                    s.travel,
                                    cue(2, beatId, degrees, [PROP], transition),
                                ],
                                [PROP],
                                s.travelHeadings,
                            ).get(PROP)!;
                            const turned = Math.abs(
                                after(at) - after(at - (transition ?? 1) + 1),
                            );
                            expect(turned).toBeLessThanOrEqual(195 + 1e-6);
                        });

        for (const perCount of [22.5, -22.5, 9])
            it(`turns 15° on a ${perCount}° a count circle one count past the last stored one, without spinning (#1382)`, () => {
                const shownShow = setup(perCount, 40);
                const longer = setup(perCount, 41);
                const at = shownShow.beats.length;
                const shown = -propTurns(
                    shownShow.beats,
                    [shownShow.travel],
                    [PROP],
                    shownShow.travelHeadings,
                ).get(PROP)!(at);
                const degrees = handTurnDegrees({
                    beats: longer.beats,
                    shownBeats: shownShow.beats,
                    cues: [shownShow.travel],
                    travelHeadings: shownShow.travelHeadings,
                    marcherId: PROP,
                    playhead: at,
                    beatId: longer.beats[at]!.id,
                    transition: 8,
                    degrees: shown + 15,
                });
                const after = propTurns(
                    longer.beats,
                    [
                        longer.travel,
                        cue(2, longer.beats[at]!.id, degrees, [PROP], 8),
                    ],
                    [PROP],
                    longer.travelHeadings,
                ).get(PROP)!;
                expect(Math.abs(after(at) - after(at - 7))).toBeLessThanOrEqual(
                    195 + 1e-6,
                );
            });

        it("keeps the spins of a prop that isn't following its path", () => {
            const s = setup(22.5);
            const args = {
                beats: s.beats,
                travelHeadings: s.travelHeadings,
                marcherId: PROP,
                playhead: 40,
                beatId: 140,
                transition: 4,
                degrees: 735,
            };
            expect(
                handTurnDegrees({
                    ...args,
                    cues: [s.travel, cue(2, 130, 720, [PROP], 8)],
                }),
            ).toBe(735);
            expect(
                handTurnDegrees({
                    ...args,
                    cues: [],
                    travelHeadings: undefined,
                }),
            ).toBe(735);
        });
    });

    describe("planPropTurn", () => {
        it("makes a lasting Angle cue for the prop alone", () => {
            expect(
                planPropTurn({
                    cues: [],
                    marcherId: PROP,
                    beatId: 112,
                    degrees: 90,
                    transition: 8,
                    label: null,
                }),
            ).toEqual({
                modifiedCues: [],
                deletedCueIds: [],
                newCues: [
                    {
                        type: "facing",
                        beatId: 112,
                        value: "builtin:facing.angle",
                        settings: { degrees: 90 },
                        transition: 8,
                        marcherIds: [PROP],
                        label: null,
                    },
                ],
            });
        });

        it("replaces the prop's own cue on that count, and leaves performers' alone", () => {
            const plan = planPropTurn({
                cues: [cue(1, 112, 45, [PROP]), cue(2, 112, 180, [PERFORMER])],
                marcherId: PROP,
                beatId: 112,
                degrees: 90,
                transition: null,
                label: null,
            });
            expect(plan.deletedCueIds).toEqual([1]);
            expect(plan.modifiedCues).toEqual([]);
            expect(plan.newCues).toHaveLength(1);
        });

        it("joins a cue there that turns the same way over the same counts", () => {
            const plan = planPropTurn({
                cues: [cue(1, 112, 90, [PERFORMER], 8)],
                marcherId: PROP,
                beatId: 112,
                degrees: 90,
                transition: 8,
                label: null,
            });
            expect(plan.modifiedCues).toEqual([
                { id: 1, marcherIds: [PERFORMER, PROP] },
            ]);
            expect(plan.newCues).toEqual([]);
        });
    });
});
