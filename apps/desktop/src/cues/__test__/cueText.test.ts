import { describe, expect, it } from "vitest";
import { parseCueText, readCueText, type CueWord } from "../cueText";

const WORDS: CueWord[] = [
    {
        text: "Their own instrument",
        choice: { kind: "equipment", choice: "usual" },
    },
    { text: "Flag", choice: { kind: "equipment", choice: "flag" } },
    { text: "Rifle", choice: { kind: "equipment", choice: "rifle" } },
    { text: "Bass drum", choice: { kind: "equipment", choice: "bassDrum" } },
    { text: "Front", choice: { kind: "facing", choice: { kind: "front" } } },
    { text: "Back", choice: { kind: "facing", choice: { kind: "back" } } },
    { text: "Side 1", choice: { kind: "facing", choice: { kind: "side1" } } },
    { text: "Side 2", choice: { kind: "facing", choice: { kind: "side2" } } },
    { text: "Hide", choice: { kind: "visible", on: false } },
];
const facing = (text: string) => parseCueText(text, WORDS, "facing");
const equipment = (text: string) => parseCueText(text, WORDS, "equipment");
const equipmentIn = (words: CueWord[], text: string) =>
    parseCueText(text, words, "equipment");

describe("parseCueText", () => {
    it("reads a direction and the counts its turn takes", () => {
        expect(facing("back 4")).toEqual({
            // Stored inclusively: four counts of turn land on the fifth
            choice: { kind: "facing", choice: { kind: "back" }, transition: 5 },
            word: "Back",
            counts: 4,
            also: [],
            times: 1,
            rotations: null,
        });
        expect(facing("  Back   4 cts ")).toEqual(facing("back 4"));
    });
    it("keeps the number that is part of a name", () => {
        expect(facing("side 1")).toMatchObject({
            choice: { choice: { kind: "side1" } },
            counts: null,
        });
        expect(facing("side 2 8")).toMatchObject({
            choice: { choice: { kind: "side2" }, transition: 9 },
            counts: 8,
        });
    });
    it("reads equipment for a number of counts, and lasting without one", () => {
        expect(equipment("rifle 8")).toMatchObject({
            choice: { kind: "equipment", choice: "rifle", length: 8 },
        });
        expect(equipment("rif")).toMatchObject({
            choice: { kind: "equipment", choice: "rifle" },
            counts: null,
        });
    });
    it("reads any kind from any tab, the open tab's first", () => {
        expect(equipment("back 2")).toMatchObject({
            choice: { kind: "facing", choice: { kind: "back" } },
        });
        // "b" starts Back and Bass drum
        expect(equipment("b")).toMatchObject({ word: "Bass drum" });
        expect(facing("b")).toMatchObject({ word: "Back" });
    });
    it("reads an angle with its sign, bare only in the Facing tab", () => {
        const angle = {
            kind: "facing",
            choice: { kind: "angle", degrees: 90 },
        };
        expect(facing("90")).toMatchObject({ choice: angle });
        expect(facing("−45 4")).toMatchObject({
            choice: { choice: { degrees: -45 }, transition: 5 },
        });
        expect(equipment("90")).toEqual({ error: "unknown" });
        expect(equipment("90°")).toMatchObject({ choice: angle });
    });
    it("says when nothing matches", () => {
        expect(facing("")).toBeNull();
        expect(facing("banana")).toEqual({ error: "unknown" });
    });

    it("reads hiding for counts: hidden for them, then back (UI-41)", () => {
        expect(facing("hide 4")).toMatchObject({
            choice: { kind: "visible", on: false, length: 4 },
            counts: 4,
        });
        // No counts is from that count on
        expect(facing("hide 0")).toMatchObject({
            choice: { kind: "visible", on: false, length: null },
        });
    });
});

describe("parseCueText: Position and Posture (UI-36)", () => {
    const DOWN = "builtin:horn.down";
    const KNEEL = "builtin:posture.kneel";
    const NEUTRAL = "builtin:posture.neutral";
    const TOSS = "builtin:rifle.toss1";
    const DOUBLE = "builtin:rifle.toss2";
    const SPIN = "builtin:rifle.dropSpin";
    // The names and short forms of what fits the subject, as the tab hands them over
    const POSE: CueWord[] = [
        ...WORDS,
        { text: "Horns down", choice: { kind: "position", value: DOWN } },
        { text: "down", choice: { kind: "position", value: DOWN } },
        {
            text: "Rifle single toss",
            choice: { kind: "position", value: TOSS },
        },
        { text: "toss", choice: { kind: "position", value: TOSS } },
        {
            text: "Rifle double toss",
            choice: { kind: "position", value: DOUBLE },
        },
        {
            text: "double toss",
            choice: { kind: "position", value: DOUBLE },
            name: "Rifle double toss",
        },
        { text: "Rifle drop spin", choice: { kind: "position", value: SPIN } },
        { text: "drop spin", choice: { kind: "position", value: SPIN } },
        { text: "Kneel", choice: { kind: "posture", value: KNEEL } },
        { text: "Neutral", choice: { kind: "posture", value: NEUTRAL } },
        { text: "stand", choice: { kind: "posture", value: NEUTRAL } },
    ];
    const position = (text: string) => parseCueText(text, POSE, "position");
    const posture = (text: string) => parseCueText(text, POSE, "posture");

    it("reads a lasting value alone, with the value's own change", () => {
        expect(position("down")).toEqual({
            choice: { kind: "position", value: DOWN },
            word: "down",
            counts: null,
            also: [],
            times: 1,
            rotations: null,
        });
        expect(posture("kneel")).toMatchObject({
            choice: { kind: "posture", value: KNEEL },
            counts: null,
        });
        expect(posture("stand")).toMatchObject({
            choice: { kind: "posture", value: NEUTRAL },
        });
        expect(posture("neutral")).toMatchObject({
            choice: { kind: "posture", value: NEUTRAL },
        });
    });

    it("reads the counts a value that can last is held for, then back (UI-41)", () => {
        // "down 2" is Horns down for 2 counts
        expect(position("down 2")).toMatchObject({
            choice: { kind: "position", value: DOWN, length: 2 },
            counts: 2,
        });
        expect(posture("kneel 4")).toMatchObject({
            choice: { kind: "posture", value: KNEEL, length: 4 },
            counts: 4,
        });
        // Counts are when it shows, never a change into it
        expect(position("down 2")).not.toHaveProperty("choice.transition");
        // "kneel 0" lasts, at once
        const snap = posture("kneel 0");
        expect(snap).toMatchObject({ choice: { transition: 1 } });
        expect(snap).not.toHaveProperty("choice.length");
    });

    it("reads the counts a toss or spin takes, and never a lead-in", () => {
        expect(position("toss 4")).toMatchObject({
            choice: { kind: "position", value: TOSS, length: 4 },
            counts: 4,
        });
        // A short form is said back as the value it stands for
        expect(position("double toss")).toEqual({
            choice: { kind: "position", value: DOUBLE },
            word: "Rifle double toss",
            counts: null,
            also: [],
            times: 1,
            rotations: null,
        });
        expect(position("double 4")).toMatchObject({
            choice: { value: DOUBLE, length: 4 },
            word: "Rifle double toss",
        });
        expect(position("drop spin 2")).toMatchObject({
            choice: { kind: "position", value: SPIN, length: 2 },
        });
        // A toss takes at least a count
        expect(position("toss 0")).toMatchObject({ choice: { length: 1 } });
        expect(position("toss 4")).not.toHaveProperty("choice.transition");
    });

    it("reads them from another tab too, after that tab's own words", () => {
        expect(equipmentIn(POSE, "kneel 2")).toMatchObject({
            choice: { kind: "posture", value: KNEEL, length: 2 },
        });
        // "r" is a Rifle in Equipment and a rifle toss in Position
        expect(equipmentIn(POSE, "r")).toMatchObject({ word: "Rifle" });
        expect(position("r")).toMatchObject({ word: "Rifle single toss" });
    });

    it("repeats a toss or spin with x4, and nothing else (UI-37)", () => {
        expect(position("drop spin 2 x4")).toMatchObject({
            choice: { kind: "position", value: SPIN, length: 2 },
            counts: 2,
            times: 4,
        });
        // The sign, a space after it, and the counts spelled out all read the same
        expect(position("drop spin 2 ×4")).toEqual(position("drop spin 2 x4"));
        expect(position("drop spin 2 x 4")).toEqual(position("drop spin 2 x4"));
        expect(position("drop spin 2 counts x4")).toEqual(
            position("drop spin 2 x4"),
        );
        expect(position("toss x3")).toMatchObject({
            choice: { value: TOSS },
            counts: null,
            times: 3,
        });
        // Once is what it is without it; a slip is held to the most it repeats
        expect(position("toss x1")).toMatchObject({ times: 1 });
        expect(position("toss x0")).toMatchObject({ times: 1 });
        expect(position("toss x4000")).toMatchObject({ times: 64 });
        // A lasting value holds until the next cue: there is nothing to repeat
        expect(position("down x4")).toEqual({ error: "noRepeat" });
        expect(position("down 4 x4")).toEqual({ error: "noRepeat" });
        expect(posture("kneel x2")).toEqual({ error: "noRepeat" });
        expect(facing("back 4 x2")).toEqual({ error: "noRepeat" });
        // An x that is the end of a name is not a repeat
        expect(
            equipmentIn(
                [
                    ...WORDS,
                    {
                        text: "Alto sax",
                        choice: { kind: "equipment", choice: "altoSax" },
                    },
                ],
                "alto sax 4",
            ),
        ).toMatchObject({
            choice: { kind: "equipment", choice: "altoSax", length: 4 },
            times: 1,
        });
    });

    it("reads a toss's rotations: a number with the x on its end (UI-40)", () => {
        // "toss 6" is a 6-count toss: nothing is said of its rotations, which are one a count
        expect(position("toss 6")).toMatchObject({
            choice: { kind: "position", value: TOSS, length: 6 },
            counts: 6,
            rotations: null,
        });
        expect(position("toss 6")).not.toHaveProperty("choice.settings");
        // "toss 6x 8" and "6x toss 8" are six rotations over eight counts
        const over = {
            choice: {
                kind: "position",
                value: TOSS,
                length: 8,
                settings: { rotations: 6 },
            },
            counts: 8,
            rotations: 6,
            times: 1,
        };
        expect(position("toss 6x 8")).toMatchObject(over);
        expect(position("6x toss 8")).toMatchObject(over);
        expect(position("toss 6× 8 counts")).toMatchObject(over);
        // With no counts it is six rotations, for the counts it is added over
        expect(position("toss 6x")).toMatchObject({
            choice: { value: TOSS, settings: { rotations: 6 } },
            counts: null,
            rotations: 6,
        });
        expect(position("toss 6x")).not.toHaveProperty("choice.length");
        // Rotations and times are told apart by where the x is
        expect(position("toss 6x 8 x2")).toMatchObject({
            ...over,
            times: 2,
        });
        expect(position("toss x6")).toMatchObject({
            rotations: null,
            times: 6,
        });
        // Only a toss turns in the air
        expect(position("drop spin 2x")).toEqual({ error: "noRotations" });
        expect(position("down 2x")).toEqual({ error: "noRotations" });
        expect(posture("kneel 3x 4")).toEqual({ error: "noRotations" });
    });

    it("takes what is typed apart before any name is looked up (UI-40)", () => {
        expect(readCueText("")).toBeNull();
        expect(readCueText("  6x ")).toBeNull();
        expect(readCueText("Toss")).toEqual({
            whole: "toss",
            name: "toss",
            counts: null,
            rotations: null,
            times: null,
        });
        expect(readCueText("side 1 8")).toMatchObject({
            whole: "side 1 8",
            name: "side 1",
            counts: 8,
        });
        expect(readCueText("6x toss 8 cts x4")).toEqual({
            whole: "toss 8",
            name: "toss",
            counts: 8,
            rotations: 6,
            times: 4,
        });
        // A slip is held to what can be written
        expect(readCueText("toss 400x 4000 x400")).toMatchObject({
            counts: 999,
            rotations: 99,
            times: 64,
        });
    });

    it("gives a toss or spin to every group whose word it is (UI-38)", () => {
        const FLAG_TOSS = "builtin:flag.toss1";
        const SABRE_TOSS = "builtin:sabre.toss1";
        const FLAG_SPIN = "builtin:flag.dropSpin";
        const FLAG_SET = "builtin:flag.set";
        const SABRE_SET = "builtin:sabre.set";
        const pose = (value: string, text: string, name?: string): CueWord => ({
            text,
            choice: { kind: "position", value },
            ...(name && { name }),
        });
        // Flags, rifles and sabres selected: the groups in the tab's order
        const MIXED: CueWord[] = [
            pose(FLAG_SET, "Flag set"),
            pose(FLAG_SET, "set", "Flag set"),
            pose(FLAG_SPIN, "Flag drop spin"),
            pose(FLAG_SPIN, "spin", "Flag drop spin"),
            pose(FLAG_TOSS, "Flag single toss"),
            pose(FLAG_TOSS, "toss", "Flag single toss"),
            pose(SPIN, "Rifle drop spin"),
            pose(SPIN, "spin", "Rifle drop spin"),
            pose(TOSS, "Rifle single toss"),
            pose(TOSS, "toss", "Rifle single toss"),
            pose(DOUBLE, "double toss", "Rifle double toss"),
            pose(SABRE_SET, "Sabre set"),
            pose(SABRE_SET, "set", "Sabre set"),
            pose(SABRE_TOSS, "toss", "Sabre single toss"),
        ];
        const mixed = (text: string) => parseCueText(text, MIXED, "position");
        expect(mixed("toss")).toEqual({
            choice: { kind: "position", value: FLAG_TOSS },
            word: "Flag single toss",
            counts: null,
            also: [
                {
                    choice: { kind: "position", value: TOSS },
                    word: "Rifle single toss",
                },
                {
                    choice: { kind: "position", value: SABRE_TOSS },
                    word: "Sabre single toss",
                },
            ],
            times: 1,
            rotations: null,
        });
        // The counts and the repeat go to each of them
        expect(mixed("toss 4 x2")).toMatchObject({
            choice: { value: FLAG_TOSS, length: 4 },
            also: [
                { choice: { value: TOSS, length: 4 } },
                { choice: { value: SABRE_TOSS, length: 4 } },
            ],
            times: 2,
        });
        // A spin is the same: every group that has one
        expect(mixed("spin")).toMatchObject({
            choice: { value: FLAG_SPIN },
            also: [{ choice: { value: SPIN }, word: "Rifle drop spin" }],
        });
        // Only the rifles have a double, and a full name is one group's
        expect(mixed("double toss")).toMatchObject({
            choice: { value: DOUBLE },
            also: [],
        });
        expect(mixed("rifle single toss")).toMatchObject({
            choice: { value: TOSS },
            also: [],
        });
        // A lasting word shared by two groups still goes to the first in the tab's order
        expect(mixed("set")).toMatchObject({
            choice: { value: FLAG_SET },
            word: "Flag set",
            also: [],
        });
    });
});
