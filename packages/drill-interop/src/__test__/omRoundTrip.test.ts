import { describe, expect, it } from "vitest";
import { safeValidateOpenMarchData } from "@openmarch/schema";
import { parseDrlDocument } from "../drl";
import { drillShowToOm } from "../om/writeOm";
import { parseDrillPackage } from "../package";
import { twoMarchersThreeSets } from "./drlShows";
import { writeDrl, type SynthShow } from "./drlWriter";
import { worstOmGap } from "./omPlayback";
import { ALL_SHOWS } from "./threeDzShows";
import { writeThreeDz } from "./threeDzWriter";

/** 1/100 of a step */
const TOLERANCE_STEPS = 0.01;

/** {@link twoMarchersThreeSets} with T1 walking one drawn cubic over set 10's two subsets. */
function curvedDrl(): SynthShow {
    const base = twoMarchersThreeSets();
    return {
        ...base,
        performers: [
            {
                ...base.performers[0]!,
                keyframes: [
                    {
                        at: { x: 0, y: 0 },
                        legs: [
                            {
                                items: [
                                    { kind: "node", at: { x: 0, y: 0 }, t: 0 },
                                    {
                                        kind: "cubic",
                                        c1: { x: 0, y: 1 },
                                        c2: { x: 1, y: 2 },
                                    },
                                    { kind: "node", at: { x: 2, y: 2 }, t: 1 },
                                ],
                                startSubset: 0,
                                counts: 8,
                                endFraction: 1,
                            },
                        ],
                    },
                    { at: { x: 2, y: 2 } },
                    { at: { x: 2, y: 2 } },
                ],
            },
            base.performers[1]!,
        ],
        sets: [
            { tempo: 120, subsets: [{ counts: 4 }, { counts: 4 }] },
            ...base.sets.slice(1),
        ],
    };
}

describe("a written .om show plays back as its source", () => {
    it.each(ALL_SHOWS)(
        "%s: the .om plays within 1/100 step of the generated positions at every count",
        async (_name, make) => {
            const drill = await parseDrillPackage(await writeThreeDz(make()));
            const { show, extras } = drillShowToOm(drill);
            const valid = safeValidateOpenMarchData(show);
            if (!valid.success) throw valid.error;
            const byMarcher: Record<string, number> = {};
            const compared: Record<string, number> = {};
            const worst = worstOmGap(drill, show, extras, byMarcher, compared);
            // a written performer with no source position anywhere would pass with gap 0
            for (const id of Object.keys(extras.sourceIds)) {
                expect(compared[id]).toBeGreaterThan(0);
            }
            // every written marcher was compared, followShow's five included
            expect(Object.keys(byMarcher)).toEqual(
                Object.keys(extras.sourceIds),
            );
            for (const gap of Object.values(byMarcher)) {
                expect(gap).toBeLessThanOrEqual(TOLERANCE_STEPS);
            }
            expect(worst).toBeLessThanOrEqual(TOLERANCE_STEPS);
        },
    );

    it("the generated positions are the source's own tracks, compared count by count", async () => {
        const source = ALL_SHOWS.find(([n]) => n === "followShow")![1]();
        const drill = await parseDrillPackage(await writeThreeDz(source));
        expect(Object.keys(drill.tracks!)).toHaveLength(5);
        for (const marker of source.markers) {
            expect(drill.tracks![marker.id]).toHaveLength(marker.track.length);
        }
        const { show } = drillShowToOm(drill);
        expect(new Set(show.exactPaths!.map((e) => e.marcherId)).size).toBe(5);
    });

    it.each([
        ["curved .drl", curvedDrl],
        ["straight .drl", twoMarchersThreeSets],
    ])(
        "%s: the .om plays within 1/100 step of the drawn walk at every count",
        (_name, make) => {
            const drill = parseDrlDocument(writeDrl(make()));
            const { show, extras } = drillShowToOm(drill);
            const valid = safeValidateOpenMarchData(show);
            if (!valid.success) throw valid.error;
            const compared: Record<string, number> = {};
            expect(
                worstOmGap(drill, show, extras, undefined, compared),
            ).toBeLessThanOrEqual(TOLERANCE_STEPS);
            for (const id of Object.keys(extras.sourceIds)) {
                expect(compared[id]).toBeGreaterThan(0);
            }
        },
    );

    it("a drawn .drl cubic is written as a cubic, over the page it belongs to", () => {
        const drill = parseDrlDocument(writeDrl(curvedDrl()));
        const { show } = drillShowToOm(drill);
        const paths = show.exactPaths ?? [];
        // T1 curves into 10A and into 11; T2 and every other move walk straight
        expect(paths.map((e) => [e.marcherId, e.startTick, e.endTick])).toEqual(
            [
                ["1", 1 * 480, 5 * 480],
                ["1", 5 * 480, 9 * 480],
            ],
        );
        for (const entry of paths) {
            expect(entry.path.shapes.at(-1)!.kind).toBe("cubic");
        }
    });

    it("a curved .drl walk is not the straight line between its pages", () => {
        // guards the comparison itself: without its exact paths the show misses the curve
        const drill = parseDrlDocument(writeDrl(curvedDrl()));
        const { show, extras } = drillShowToOm(drill);
        const { exactPaths: _, ...straight } = show;
        expect(worstOmGap(drill, straight, extras)).toBeGreaterThan(0.1);
    });
});
