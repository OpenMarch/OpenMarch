import { describe, expect, it } from "vitest";
import { parseDrillPackage } from "../package";
import { readFieldObjects } from "../text";
import { shapesBesideTextShow, textOnlyShow } from "./threeDzShows";
import { fieldObjectsChunk, writeThreeDz } from "./threeDzWriter";

describe("PRP8 field text", () => {
    it("keeps every text box beside shapes and type-4 objects, and says what is not carried", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(shapesBesideTextShow()),
        );
        expect(show.sets.map((s) => [s.startCount, s.notes])).toEqual([
            [0, undefined],
            [4, "HOLD\n\nTurn to face the side\n\nSubset"],
            [8, "Halt"],
        ]);
        expect(show.notCarried).toEqual(["shapes", "PRP8 type 4"]);
    });

    it("reads text-only chunks onto their sets and carries everything", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(textOnlyShow()),
        );
        expect(show.sets.map((s) => [s.startCount, s.notes])).toEqual([
            [0, "HOLD"],
            [8, "Move 8 east"],
        ]);
        expect(show.notCarried).toBeUndefined();
    });

    it("keeps the texts before an object of unknown type and stops there", () => {
        const known = fieldObjectsChunk([
            { kind: "text", text: "HOLD", box: [0, 0, 1, 1] },
            {
                kind: "line",
                points: [
                    [0, 0],
                    [1, 1],
                    [2, 0],
                ],
            },
        ]);
        // One more object, of a type no file has: its type byte and some bytes after it
        const payload = new Uint8Array(known.length + 12);
        payload.set(known);
        new DataView(payload.buffer).setUint16(0, 3);
        payload[known.length] = 9;

        let texts: ReturnType<typeof readFieldObjects>["texts"] = [];
        expect(
            () => (texts = readFieldObjects(payload, 4).texts),
        ).not.toThrow();
        expect(texts.map((t) => [t.count, t.text])).toEqual([[4, "HOLD"]]);
    });
});
