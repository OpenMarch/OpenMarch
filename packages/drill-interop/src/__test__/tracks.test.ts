import { describe, expect, it } from "vitest";
import { parseDrillDocument } from "../document";
import { parseDrillPackage } from "../package";
import { lateMarkerShow, quarterArcShow } from "./threeDzShows";
import { writeThreeDj, writeThreeDz } from "./threeDzWriter";

describe("per-count tracks", () => {
    it("keeps one position per count for every kept marker", async () => {
        const source = quarterArcShow(1);
        const show = await parseDrillDocument(await writeThreeDj(source));
        const id = show.performers[0]!.id;
        expect(show.tracks![id]).toHaveLength(show.totalCounts);
        source.markers[0]!.track.forEach((p, c) => {
            expect(show.tracks![id]![c]!.x).toBeCloseTo(p!.x, 5);
            expect(show.tracks![id]![c]!.y).toBeCloseTo(p!.y, 5);
        });
    });

    it("marks counts where a marker is absent as null", async () => {
        const source = lateMarkerShow();
        const show = await parseDrillDocument(await writeThreeDj(source));
        const prop = source.markers.find((m) => m.kind === "prop")!;
        const reference = source.markers.find((m) => m.kind === "reference")!;
        const track = show.tracks![prop.id]!;
        expect(track).toHaveLength(show.totalCounts);
        expect(track.slice(0, 4)).toEqual([null, null, null, null]);
        track.slice(4).forEach((p, i) => {
            expect(p).not.toBeNull();
            expect(p!.x).toBeCloseTo(prop.track[i + 4]!.x, 5);
            expect(p!.y).toBeCloseTo(prop.track[i + 4]!.y, 5);
        });
        // only kept markers get a track
        expect(show.tracks![reference.id]).toBeUndefined();
        expect(Object.keys(show.tracks!).sort()).toEqual(
            [show.performers[0]!.id, prop.id].sort(),
        );
    });

    it("set coordinates are unchanged", async () => {
        const show = await parseDrillDocument(
            await writeThreeDj(quarterArcShow(1)),
        );
        const set = show.sets[1]!;
        for (const [id, point] of Object.entries(set.coordinates)) {
            expect(show.tracks![id]![set.startCount]).toEqual(point);
        }
    });

    it("parseDrillPackage passes the tracks through", async () => {
        const source = quarterArcShow(1);
        const show = await parseDrillPackage(await writeThreeDz(source));
        const id = show.performers[0]!.id;
        expect(show.tracks![id]).toHaveLength(show.totalCounts);
    });
});
