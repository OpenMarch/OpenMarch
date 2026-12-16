import { describe, expect, it } from "vitest";
import { parseDrillDocument } from "../document";
import { fillPaths } from "../motion/fillPaths";
import {
    cornersShow,
    followShow,
    lateMarkerShow,
    midHoldShow,
    quarterArcShow,
    straightShow,
} from "./threeDzShows";
import { writeThreeDj, type Synth3dShow } from "./threeDzWriter";

const read = async (source: Synth3dShow) =>
    parseDrillDocument(await writeThreeDj(source));

/** The kinds of the one marcher's path segments in the move into set 1. */
async function kindsOf(source: Synth3dShow): Promise<string[]> {
    const show = await read(source);
    const id = show.performers[0]!.id;
    return show.sets[1]!.paths![id]!.segments.map((s) => s.kind);
}

describe("fillPaths", () => {
    it("a show of straight moves has no paths", async () => {
        const show = await read(straightShow());
        expect(show.sets).toHaveLength(2);
        expect(show.sets[1]!.paths).toBeUndefined();
    });

    it("an arc, a hold and a corner each arrive as a path", async () => {
        expect(await kindsOf(quarterArcShow(1))).toEqual(["arc"]);
        expect(await kindsOf(midHoldShow())).toEqual(["line", "line", "line"]);
        expect(await kindsOf(cornersShow())).toEqual(["line", "line"]);
    });

    it("a marker absent for part of a move gets no path and nothing throws", async () => {
        const show = await read(lateMarkerShow());
        expect(show.sets[1]!.paths).toBeUndefined();
        const report = fillPaths(show.sets, show.tracks!, show.grid);
        expect(report.byRule.absent).toBe(1);
        expect(report.byRule.straight).toBe(1);
        expect(show.sets[1]!.paths).toBeUndefined();
    });

    it("a zero-count set gets no paths", async () => {
        const arc = quarterArcShow(1);
        const source: Synth3dShow = {
            ...arc,
            sets: [
                { name: "1", count: 0 },
                { name: "2", count: 16 },
                { name: "3", count: 16 },
            ],
        };
        const show = await read(source);
        expect(show.sets.map((s) => s.counts)).toEqual([0, 16, 0]);
        expect(show.sets[1]!.paths).toBeDefined();
        expect(show.sets[2]!.paths).toBeUndefined();
        const report = fillPaths(show.sets, show.tracks!, show.grid);
        const total = Object.values(report.byRule).reduce((a, b) => a + b, 0);
        expect(total).toBe(1);
    });

    it("the report counts every marker-move once", async () => {
        const show = await read(followShow());
        const report = fillPaths(show.sets, show.tracks!, show.grid);
        const total = Object.values(report.byRule).reduce((a, b) => a + b, 0);
        expect(total).toBe(5);
        expect(report.worstGapSteps).toBeLessThanOrEqual(0.01);
        // all five turn the corner during the move, so none walks straight
        expect(report.byRule.straight + report.byRule.still).toBe(0);
    });
});
