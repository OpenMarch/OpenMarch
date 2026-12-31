import { describe, expect, it } from "vitest";
import { parseDrillPackage } from "../package";
import { straightShow } from "./threeDzShows";
import { writeThreeDz } from "./threeDzWriter";
import { readSetList } from "../document";

/**
 * PTB7 payload shaped like a real package that starts with a nameless
 * placeholder set (titleLen === 0); set ids are synthetic. The old parser treated that as end-of-list and returned [].
 */
const SHOW_R_PTB7_HEAD = Uint8Array.from([
    0x00, 0x01, 0x00, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x01,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x02, 0x00,
    0x18, 0x00, 0x00, 0x00, 0x00, 0x03, 0x32, 0x2d, 0x39, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01,
    0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10,
    0x03, 0x00, 0x30, 0x00, 0x00, 0x00, 0x00, 0x04, 0x37, 0x2d, 0x31, 0x34,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x10, 0x04, 0x00, 0x38, 0x00, 0x00, 0x00, 0x00, 0x05, 0x33,
    0x31, 0x2d, 0x33, 0x32, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x05, 0x00, 0x40, 0x00, 0x00,
    0x00, 0x00, 0x05, 0x33, 0x33, 0x2d, 0x33, 0x34, 0x00, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
]);

describe("readSetList", () => {
    it("reads named sets after a nameless placeholder", () => {
        const sets = readSetList(SHOW_R_PTB7_HEAD);
        expect(sets.length).toBeGreaterThanOrEqual(4);
        // The leading record is the count-0 opening formation; the old parser
        // treated its empty title as end-of-list and returned [].
        expect(sets[0]).toMatchObject({ name: "", cumulativeCount: 0 });
        expect(sets[1]).toMatchObject({ name: "2-9", cumulativeCount: 24 });
        expect(sets[2]).toMatchObject({ name: "7-14", cumulativeCount: 48 });
        expect(sets[3]).toMatchObject({ name: "31-32", cumulativeCount: 56 });
    });

    it("reads the trailer subset marker per set", () => {
        const sets = readSetList(SHOW_R_PTB7_HEAD);
        // The flag marks the set it sits on: "2-9" is the labeled hold, and it
        // is the one the source's own on-field "HOLD" text box annotates.
        expect(sets[1]).toMatchObject({ name: "2-9", isSubset: true });
        expect(sets[2]).toMatchObject({ name: "7-14", isSubset: false });
    });

    it("returns empty for a truncated payload", () => {
        expect(readSetList(new Uint8Array([0x00, 0x01]))).toEqual([]);
    });
});

describe("firstSetNumber", () => {
    const read = async (
        setNumber: number,
        first: { isSubset?: boolean; letter?: number; count?: number } = {},
    ) => {
        const show = straightShow();
        const sets = show.sets.map((s, i) =>
            i === 0 ? { ...s, name: "", ...first } : { ...s, name: "" },
        );
        return parseDrillPackage(
            await writeThreeDz({ ...show, sets, setNumber }),
        );
    };

    it("is the number the source prints for an unnamed first set", async () => {
        expect((await read(1)).firstSetNumber).toBe(1);
        expect((await read(13)).firstSetNumber).toBe(13);
    });

    it("is one less than the stored number when the first set is lettered", async () => {
        // 44 with a letter prints as 43A
        const show = await read(44, { isSubset: true });
        expect(show.firstSetNumber).toBe(43);
        expect(show.firstSetLetter).toBe("A");
    });

    it("reads which letter the first set has", async () => {
        const show = await read(34, { letter: 2 });
        expect([show.firstSetNumber, show.firstSetLetter]).toEqual([33, "B"]);
    });

    it("takes a marker byte past Z for a misread one, not a letter", async () => {
        const show = await read(1, { letter: 101 });
        expect(show.firstSetNumber).toBe(1);
        expect(show.firstSetLetter).toBeUndefined();
    });

    it.each([9, 10, 13])(
        "takes a marker byte that is a tab or a line break (%i) for a misread one",
        async (letter) => {
            const show = await read(1, { letter });
            expect(show.firstSetNumber).toBe(1);
            expect(show.firstSetLetter).toBeUndefined();
        },
    );

    it("counts the opening page the reader adds before a first set that is later", async () => {
        const show = await read(2, { count: 4 });
        expect(show.sets[0]!.startCount).toBe(0);
        expect(show.sets.map((s) => s.added ?? false)).toEqual([
            true,
            ...show.sets.slice(1).map(() => false),
        ]);
        expect(show.firstSetNumber).toBe(1);
        expect(show.firstSetLetter).toBeUndefined();
    });

    it.each([
        [1, undefined],
        [2, "A"],
    ])(
        "gives the added opening page the letter before a later first set's (%i)",
        async (letter, opening) => {
            const show = await read(44, { letter, count: 4 });
            expect([show.firstSetNumber, show.firstSetLetter]).toEqual([
                43,
                opening,
            ]);
            // The first set is a lettered page after it: 43A, or 43B
            expect(show.sets.slice(0, 2).map((s) => s.isSubset)).toEqual([
                false,
                true,
            ]);
        },
    );

    it("is 0 for a show that opens on a set 0", async () => {
        expect((await read(0)).firstSetNumber).toBe(0);
    });
});
