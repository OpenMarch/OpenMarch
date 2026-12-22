import { describe, expect, it } from "vitest";
import { parseDrillDocument } from "../document";
import { readPictureSlots, readSettings, SHAPE_MODEL_MIN } from "../settings";
import { straightShow } from "./threeDzShows";
import {
    pictureSlotsChunk,
    settingsChunk,
    writeThreeDj,
} from "./threeDzWriter";

/** Offset of the first record's body (after `u16 n`, `u64 id`, `u8 len`). */
const BODY = 2 + 8 + 1;

describe("readSettings", () => {
    it("reads every field of a full record", () => {
        const records = readSettings(
            settingsChunk([
                {
                    markerId: "123456789012345",
                    model: 12003,
                    visual: 4,
                    visualCounts: 2,
                    equipment: { category: 5, id: 5019 },
                    style: 1004,
                    styleCounts: 0,
                    facingMode: [257, 258],
                    facing: Math.PI / 2,
                    facingCounts: -4,
                    pictureSlot: 2,
                    size: { a: 2.667, b: 4, c: 0 },
                    sizeCounts: 3,
                },
            ]),
        );
        expect(records).toHaveLength(1);
        const [record] = records!;
        expect(record).toEqual({
            markerId: "123456789012345",
            model: 12003,
            visual: 4,
            visualCounts: 2,
            equipment: { category: 5, id: 5019 },
            style: 1004,
            styleCounts: 0,
            facingMode: [257, 258],
            facing: expect.closeTo(Math.PI / 2, 6),
            facingCounts: -4,
            pictureSlot: 2,
            size: { a: 2.667, b: 4, c: 0 },
            sizeCounts: 3,
        });
        expect(record!.model! >= SHAPE_MODEL_MIN).toBe(true);
    });

    it("reads an unset size and an unset picture as undefined", () => {
        const [record] = readSettings(
            settingsChunk([{ markerId: "7", model: 1000 }]),
        )!;
        expect(record!.size).toBeUndefined();
        expect(record!.pictureSlot).toBeUndefined();
        expect(record!.visualCounts).toBeUndefined();
        expect(record!.sizeCounts).toBeUndefined();
        expect(record!.model! >= SHAPE_MODEL_MIN).toBe(false);
    });

    it("reads a delta with only a facing as that facing and nothing else", () => {
        const records = readSettings(
            settingsChunk([
                { markerId: "42", facing: Math.PI, facingCounts: 3 },
            ]),
        );
        expect(records).toEqual([
            {
                markerId: "42",
                facing: expect.closeTo(Math.PI, 6),
                facingCounts: 3,
            },
        ]);
    });

    it("reads a delta's equipment, visual, style and facing mode when they change", () => {
        const [record] = readSettings(
            settingsChunk([
                {
                    markerId: "42",
                    visual: 9,
                    visualCounts: 1,
                    equipment: { category: 0, id: 6001 },
                    style: 0,
                    styleCounts: -3,
                    facingMode: [0, 2],
                },
            ]),
        )!;
        expect(record).toEqual({
            markerId: "42",
            visual: 9,
            visualCounts: 1,
            equipment: { category: 0, id: 6001 },
            style: 0,
            styleCounts: -3,
            facingMode: [0, 2],
        });
    });

    it("reads counts byte 0x7f as undefined and 0xfd as -3", () => {
        const payload = settingsChunk([{ markerId: "42", facing: 0 }]);
        const facingCounts = BODY + 21;
        payload[facingCounts] = 0x7f;
        expect(readSettings(payload)![0]!.facingCounts).toBeUndefined();
        payload[facingCounts] = 0xfd;
        expect(readSettings(payload)![0]!.facingCounts).toBe(-3);
    });

    it("returns null when any record's length is not 75", () => {
        const payload = settingsChunk([
            { markerId: "1", model: 1000 },
            { markerId: "2", model: 1000 },
        ]);
        // The second record's len byte
        payload[BODY + 75 + 8] = 74;
        expect(readSettings(payload)).toBeNull();
    });

    it("returns null when the records overrun the chunk", () => {
        const payload = settingsChunk([{ markerId: "1", model: 1000 }]);
        expect(
            readSettings(payload.subarray(0, payload.length - 1)),
        ).toBeNull();
        expect(readSettings(Uint8Array.of(0))).toBeNull();
    });

    it("reads a chunk with no records as an empty list", () => {
        expect(readSettings(Uint8Array.of(0, 0))).toEqual([]);
    });

    it("returns null for a record of length 76, even when the chunk holds 76 bytes", () => {
        const valid = settingsChunk([{ markerId: "1", model: 1000 }]);
        const payload = new Uint8Array(valid.length + 1);
        payload.set(valid);
        payload[BODY - 1] = 76;
        expect(readSettings(payload)).toBeNull();
    });

    it("returns null when bytes remain after the last record", () => {
        const valid = settingsChunk([{ markerId: "1", model: 1000 }]);
        expect(readSettings(valid)).toHaveLength(1);
        const payload = new Uint8Array(valid.length + 2);
        payload.set(valid);
        expect(readSettings(payload)).toBeNull();
    });

    it("keeps visual 0 and style 0 as values in a full record, and reads them as unchanged in a delta", () => {
        const payload = settingsChunk([
            { markerId: "1", model: 1000 },
            { markerId: "2", facing: 0 },
        ]);
        const deltaBody = BODY + 75 + 9;
        for (const c of [2, 10]) {
            expect(payload[BODY + c]! | payload[BODY + c + 1]!).toBe(0);
            expect(payload[deltaBody + c]! | payload[deltaBody + c + 1]!).toBe(
                0,
            );
        }
        expect(payload[deltaBody + 4]).toBe(127);
        expect(payload[deltaBody + 12]).toBe(127);
        const [full, delta] = readSettings(payload)!;
        expect(full!.visual).toBe(0);
        expect(full!.style).toBe(0);
        expect(delta!.visual).toBeUndefined();
        expect(delta!.style).toBeUndefined();
    });
});

describe("readPictureSlots", () => {
    it("returns slots in file order with base names, skipping empty slots", () => {
        const slots = readPictureSlots(
            pictureSlotsChunk([
                { slot: 4, name: "tree.png", kind: 1 },
                { slot: 1, name: "", kind: 7 },
                { slot: 2, name: "flag.png", kind: 2 },
            ]),
        );
        expect(slots).toEqual([
            { slot: 4, name: "tree.png", kind: 1 },
            { slot: 2, name: "flag.png", kind: 2 },
        ]);
    });

    it("keeps the slots read before a cut-off entry", () => {
        const payload = pictureSlotsChunk([
            { slot: 1, name: "tree.png", kind: 1 },
            { slot: 2, name: "flag.png", kind: 2 },
        ]);
        expect(
            readPictureSlots(payload.subarray(0, payload.length - 3)),
        ).toEqual([{ slot: 1, name: "tree.png", kind: 1 }]);
    });
});

describe("a generated show with settings", () => {
    it("keeps the chunks by count, and a figure's settings change nothing else", async () => {
        const base = straightShow();
        const id = base.markers[0]!.id;
        const withSettings = await parseDrillDocument(
            await writeThreeDj({
                ...base,
                settings: [
                    { count: 0, records: [{ markerId: id, model: 1000 }] },
                    { count: 4, records: [{ markerId: id, facing: Math.PI }] },
                ],
                pictureSlots: [{ slot: 1, name: "tree.png", kind: 1 }],
            }),
        );
        const without = await parseDrillDocument(await writeThreeDj(base));
        const { settings, pictureSlots, ...rest } = withSettings;
        expect(rest).toEqual(without);
        expect(settings).toEqual([
            { count: 0, records: [expect.objectContaining({ model: 1000 })] },
            {
                count: 4,
                records: [{ markerId: id, facing: Math.fround(Math.PI) }],
            },
        ]);
        expect(pictureSlots).toEqual([{ slot: 1, name: "tree.png", kind: 1 }]);
    });
});
