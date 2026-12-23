import { describe, expect, it } from "vitest";
import { parseCueText, type CueWord } from "../cueText";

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

describe("parseCueText", () => {
    it("reads a direction and the counts its turn takes", () => {
        expect(facing("back 4")).toEqual({
            // Stored inclusively: four counts of turn land on the fifth
            choice: { kind: "facing", choice: { kind: "back" }, transition: 5 },
            word: "Back",
            counts: 4,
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
    it("says when nothing matches, or counts mean nothing", () => {
        expect(facing("")).toBeNull();
        expect(facing("banana")).toEqual({ error: "unknown" });
        expect(facing("hide 4")).toEqual({ error: "noCounts" });
    });
});
