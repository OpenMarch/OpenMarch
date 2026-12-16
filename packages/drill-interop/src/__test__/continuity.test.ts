import { describe, expect, it } from "vitest";
import { readContinuity } from "../continuity";
import { parseDrillPackage } from "../package";
import { dressedShow, rigidPropShow } from "./threeDzShows";
import { continuityChunk, writeThreeDz } from "./threeDzWriter";

describe("readContinuity", () => {
    it("reads each phrase's counts, text and marker ids", () => {
        expect(
            readContinuity(
                continuityChunk([
                    {
                        firstCount: 1,
                        lastCount: 8,
                        mask: "Xs",
                        text: "Forward march – left",
                        markerIds: ["1", "18446744073709551615"],
                    },
                    { firstCount: 9, lastCount: 9, text: "", markerIds: [] },
                ]),
            ),
        ).toEqual([
            {
                firstCount: 1,
                lastCount: 8,
                text: "Forward march – left",
                markerIds: ["1", "18446744073709551615"],
            },
            { firstCount: 9, lastCount: 9, text: "", markerIds: [] },
        ]);
    });

    it("stops at a phrase that runs past the chunk", () => {
        const bytes = continuityChunk([
            { firstCount: 1, lastCount: 8, text: "Hold", markerIds: ["1"] },
            { firstCount: 9, lastCount: 16, text: "Turn", markerIds: ["2"] },
        ]);
        expect(readContinuity(bytes.subarray(0, bytes.length - 3))).toEqual([
            { firstCount: 1, lastCount: 8, text: "Hold", markerIds: ["1"] },
        ]);
    });
});

describe("continuity on the show", () => {
    it("names the show's performers and props, drops phrases for nobody, and ties one-move phrases to their set", async () => {
        const show = await parseDrillPackage(await writeThreeDz(dressedShow()));
        expect(show.continuity).toEqual([
            { text: "Forward march", performerIds: ["1", "2"], setIndex: 1 },
            { text: "Slide right", performerIds: ["3", "101"] },
        ]);
    });

    it("a phrase inside a move that starts mid-move still names that set", async () => {
        const base = dressedShow();
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...base,
                continuity: [
                    {
                        firstCount: 11,
                        lastCount: 14,
                        text: "Jazz run",
                        markerIds: ["1"],
                    },
                    {
                        firstCount: 8,
                        lastCount: 16,
                        text: "Mark time",
                        markerIds: ["2"],
                    },
                    {
                        firstCount: 0,
                        lastCount: 0,
                        text: "Set",
                        markerIds: ["3"],
                    },
                ],
            }),
        );
        expect(show.continuity?.map((c) => c.setIndex)).toEqual([
            2,
            2,
            undefined,
        ]);
    });

    it("a merged prop's other markers name the kept prop", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...rigidPropShow(),
                continuity: [
                    {
                        firstCount: 1,
                        lastCount: 16,
                        text: "Roll east",
                        markerIds: ["102", "103", "1"],
                    },
                ],
            }),
        );
        expect(show.continuity).toEqual([
            { text: "Roll east", performerIds: ["101", "1"], setIndex: 1 },
        ]);
    });

    it("leaves continuity undefined when every phrase names nobody", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...dressedShow(),
                continuity: [
                    {
                        firstCount: 1,
                        lastCount: 8,
                        text: "Hold",
                        markerIds: ["999"],
                    },
                ],
            }),
        );
        expect(show.continuity).toBeUndefined();
    });
});
