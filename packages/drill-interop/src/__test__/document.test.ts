import { describe, expect, it } from "vitest";
import { parseDrillDocument, readDrillPageFrames } from "../document";
import { straightShow } from "./threeDzShows";
import { writeThreeDj } from "./threeDzWriter";

describe("marker records", () => {
    it("reads tuple 0 and tuple 1 ids at full width, with their slots", async () => {
        const base = straightShow();
        const track = base.markers[0]!.track;
        const frames = await readDrillPageFrames(
            await writeThreeDj({
                ...base,
                markers: [
                    ...base.markers,
                    {
                        id: "101",
                        kind: "prop",
                        groupId: "0001aabbccddeeff",
                        createGroupId: "00ff112233445566",
                        slot: 3,
                        createSlot: 9,
                        track,
                    },
                    {
                        id: "102",
                        kind: "prop",
                        groupId: "0002aabbccddeeff",
                        track,
                    },
                ],
            }),
        );
        const first = frames[0]!.records;
        const a = first.get("101")!;
        const b = first.get("102")!;
        // The two ids differ only in byte 1, which the reader used to drop
        expect(a.formGroupId).toBe("0001aabbccddeeff");
        expect(b.formGroupId).toBe("0002aabbccddeeff");
        expect(a.createGroupId).toBe("00ff112233445566");
        expect(a.formSlot).toBe(3);
        expect(a.createSlot).toBe(9);
        // Defaults: first of its group, nothing created
        expect(b.formSlot).toBe(1);
        expect(b.createGroupId).toBe("0000000000000000");
        expect(b.createSlot).toBe(0);
    });
});

type SetSpec = { name: string; count: number; notes?: string };

/** Writes `sets` on straightShow (counts 0–8) and reads back each set's name, note and count. */
async function roundTrip(sets: SetSpec[]) {
    const show = await parseDrillDocument(
        await writeThreeDj({ ...straightShow(), sets }),
    );
    return show.sets.map((s) => [s.name, s.notes, s.startCount]);
}

const expected = (sets: SetSpec[]) =>
    sets.map((s) => [s.name, s.notes, s.count]);

describe("set list", () => {
    // Short names beside notes: each of these once read a note, or a name, in the wrong field
    const cases: [string, SetSpec[]][] = [
        [
            "a one-letter name with a note, then a plain set",
            [
                { name: "A", count: 0, notes: "Hold" },
                { name: "2", count: 8 },
            ],
        ],
        [
            "a plain one-character set, then one with a note",
            [
                { name: "1", count: 0 },
                { name: "2", count: 8, notes: "Move 8" },
            ],
        ],
        [
            "two- and three-character names, both with notes",
            [
                { name: "AB", count: 0, notes: "Hold" },
                { name: "XYZ", count: 8, notes: "Move 8" },
            ],
        ],
        [
            "one-character names with a one-character note",
            [
                { name: "1", count: 0, notes: "x" },
                { name: "2", count: 8, notes: "Move 8" },
            ],
        ],
        [
            "three sets of short names with notes",
            [
                { name: "1", count: 0, notes: "Open" },
                { name: "2", count: 4, notes: "Move 4" },
                { name: "3", count: 8, notes: "Move 4" },
            ],
        ],
        [
            "four- and two-character names with notes",
            [
                { name: "Open", count: 0, notes: "Hold" },
                { name: "12", count: 8, notes: "Move 8" },
            ],
        ],
    ];
    for (const [title, sets] of cases) {
        it(`reads back ${title}`, async () => {
            expect(await roundTrip(sets)).toEqual(expected(sets));
        });
    }

    it("reads back the leading placeholder and one set, both on count 0", async () => {
        // The marcher walks on to count 8, so the reader adds END there
        expect(
            await roundTrip([
                { name: "", count: 0 },
                { name: "1", count: 0 },
            ]),
        ).toEqual([
            ["", undefined, 0],
            ["1", undefined, 0],
            ["END", undefined, 8],
        ]);
    });

    it("reads back the leading placeholder and a subset, both on count 0", async () => {
        const show = await parseDrillDocument(
            await writeThreeDj({
                ...straightShow(),
                sets: [
                    { name: "", count: 0 },
                    { name: "1", count: 0, isSubset: true },
                ],
            }),
        );
        expect(
            show.sets.map((s) => [s.name, s.startCount, s.isSubset]),
        ).toEqual([
            ["", 0, false],
            ["1", 0, true],
            ["END", 8, false],
        ]);
    });

    it("reads back a nameless set when no set has a note", async () => {
        const sets = [
            { name: "", count: 0 },
            { name: "1", count: 8 },
        ];
        expect(await roundTrip(sets)).toEqual(expected(sets));
    });

    it("the writer refuses a nameless set in a list with notes, which the reader frames wrongly", async () => {
        await expect(
            roundTrip([
                { name: "", count: 0 },
                { name: "1", count: 8, notes: "Hold" },
            ]),
        ).rejects.toThrow(/nameless set/);
    });
});
