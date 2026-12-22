import { describe, expect, it } from "vitest";
import { parseDrillPackage } from "../package";
import type { DrillShow } from "../types";
import {
    platformLineShow,
    rigidPropShow,
    spinPropShow,
    splitPropShow,
    verticalPropShow,
    walkingPropLineShow,
} from "./threeDzShows";
import { writeThreeDz, type Synth3dShow } from "./threeDzWriter";

const read = async (source: Synth3dShow): Promise<DrillShow> =>
    parseDrillPackage(await writeThreeDz(source));

const centroid = (source: Synth3dShow, ids: string[], count: number) => {
    const points = ids.map(
        (id) => source.markers.find((m) => m.id === id)!.track[count]!,
    );
    return {
        x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
        y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
    };
};

describe("rigid prop groups", () => {
    it("a merged prop's angle is its own x axis on its first frame", async () => {
        const show = await read(verticalPropShow());
        expect(show.props).toHaveLength(1);
        const prop = show.props[0]!;
        expect(prop.propAngle).toBeCloseTo(90, 6);
        expect(prop.propSize!.width).toBeCloseTo(9, 6);
        expect(prop.propSize!.depth).toBeCloseTo(1, 6);
        // It merges because it moves; it never turns
        for (const turn of show.propTurns!["101"]!) {
            expect(turn).toBeCloseTo(0, 6);
        }
    });

    it("a prop that starts along +x has angle 0 and turns from there", async () => {
        const show = await read(rigidPropShow());
        expect(show.props[0]!.propAngle).toBeCloseTo(0, 6);
        expect(show.propTurns!["101"]![16]).toBeCloseTo(90, 6);
    });

    it("measures the angle in steps, not source units", async () => {
        const show = await read({
            ...walkingPropLineShow(45),
            stepsPerUnit: { x: 1.6, y: 2 },
        });
        expect(show.props[0]!.propAngle).toBeCloseTo(
            (Math.atan2(2, 1.6) * 180) / Math.PI,
            6,
        );
    });

    it("three markers in a turning line are one prop at their centroid", async () => {
        const source = rigidPropShow();
        const show = await read(source);
        expect(show.props).toHaveLength(1);
        const prop = show.props[0]!;
        expect(prop.id).toBe("101");
        expect(prop.label).toBe("PR1");
        expect(prop.propParts).toEqual(["101", "102", "103"]);

        const at16 = show.sets[1]!.coordinates["101"]!;
        const expected = centroid(source, ["101", "102", "103"], 16);
        expect(at16.x).toBeCloseTo(expected.x, 4);
        expect(at16.y).toBeCloseTo(expected.y, 4);
        // The other members are gone everywhere
        for (const set of show.sets) {
            expect(Object.keys(set.coordinates)).not.toContain("102");
            expect(Object.keys(set.coordinates)).not.toContain("103");
        }
        expect(Object.keys(show.tracks!)).not.toContain("102");
        expect(Object.keys(show.tracks!)).not.toContain("103");
        // The track is the centroid at every count, and shares the sets' points
        expect(show.tracks!["101"]![16]).toBe(at16);
        const at5 = centroid(source, ["101", "102", "103"], 5);
        expect(show.tracks!["101"]![5]!.x).toBeCloseTo(at5.x, 4);
        expect(show.tracks!["101"]![5]!.y).toBeCloseTo(at5.y, 4);

        expect(show.propTurns!["101"]![0]).toBe(0);
        expect(Math.abs(show.propTurns!["101"]![16]! - 90)).toBeLessThan(1e-6);
        expect(prop.propSize).toEqual({ width: 9, depth: 1, height: 0 });
        expect(prop.propSizeSource).toBe("inferred");
    });

    it("the merged prop's middle walks straight at an even pace, so it has no path", async () => {
        const show = await read(rigidPropShow());
        expect(show.sets[1]!.paths?.["101"]).toBeUndefined();
        expect(show.sets[1]!.paths?.["103"]).toBeUndefined();
    });

    it("props are renumbered PR1..PRn in id order after a merge", async () => {
        const source = rigidPropShow();
        source.markers.push({
            id: "200",
            kind: "prop",
            track: source.markers[1]!.track.map(() => ({ x: -20, y: 0 })),
        });
        const show = await read(source);
        expect(show.props.map((p) => [p.id, p.label, p.drill_order])).toEqual([
            ["101", "PR1", 1],
            ["200", "PR2", 2],
        ]);
        const single = show.props[1]!;
        expect(single.propParts).toBeUndefined();
        expect(single.propSize).toBeUndefined();
        expect(single.propSizeSource).toBeUndefined();
        expect(Object.keys(show.propTurns!)).toEqual(["101"]);
    });

    it("markers placed together that spread apart stay separate props", async () => {
        const show = await read(platformLineShow());
        expect(show.props.map((p) => p.id)).toEqual([
            "101",
            "102",
            "103",
            "104",
        ]);
        expect(show.props.every((p) => p.propParts === undefined)).toBe(true);
        expect(show.propTurns).toBeUndefined();
    });

    it("a pair rigid for one move and not the next is not merged", async () => {
        const show = await read(splitPropShow());
        expect(show.props.map((p) => p.id)).toEqual(["101", "102"]);
        expect(show.propTurns).toBeUndefined();
    });

    it("markers with no tuple 1 id are never one group", async () => {
        // Two ends of the turning line: rigid and moving, but nothing says they were made together
        const source = rigidPropShow();
        source.markers = source.markers
            .filter(
                (m) => m.kind === "cast" || m.id === "101" || m.id === "103",
            )
            .map((m) =>
                m.kind === "cast"
                    ? m
                    : { ...m, groupId: m.id, createGroupId: undefined },
            );
        const show = await read(source);
        expect(show.props.map((p) => p.id)).toEqual(["101", "103"]);
        expect(show.propTurns).toBeUndefined();
    });

    it("a rigid group that neither moves nor turns stays separate props", async () => {
        // The turning line held still at its count-0 spots: placed together, but no sign of one object
        const source = rigidPropShow();
        source.markers = source.markers.map((m) => ({
            ...m,
            track: m.track.map(() => m.track[0]!),
        }));
        const show = await read(source);
        expect(show.props.map((p) => [p.id, p.label])).toEqual([
            ["101", "PR1"],
            ["102", "PR2"],
            ["103", "PR3"],
        ]);
        expect(show.props.every((p) => p.propParts === undefined)).toBe(true);
        expect(show.props.every((p) => p.propSize === undefined)).toBe(true);
        expect(show.propTurns).toBeUndefined();
    });

    it("a rigid group that only turns in place is one prop", async () => {
        const source = spinPropShow();
        const show = await read(source);
        expect(show.props.map((p) => p.propParts)).toEqual([["101", "102"]]);
        // Its middle never moves
        const middle = centroid(source, ["101", "102"], 0);
        for (const at of show.tracks!["101"]!) {
            expect(at!.x).toBeCloseTo(middle.x, 4);
            expect(at!.y).toBeCloseTo(middle.y, 4);
        }
    });

    it("a prop turning 450° keeps counting past a full turn", async () => {
        const show = await read(spinPropShow());
        expect(show.props).toHaveLength(1);
        const turns = show.propTurns!["101"]!;
        expect(turns).toHaveLength(41);
        expect(turns[40]).toBeCloseTo(450, 4);
        for (let c = 1; c < turns.length; c++) {
            expect(turns[c]!).toBeGreaterThanOrEqual(turns[c - 1]!);
        }
    });

    it("two rigid moving markers that both carry file sizes stay two props", async () => {
        const source = spinPropShow();
        const show = await read({
            ...source,
            settings: [
                {
                    count: 0,
                    records: ["101", "102"].map((markerId) => ({
                        markerId,
                        model: 12000,
                        size: { a: 2, b: 1, c: 0 },
                    })),
                },
            ],
        });
        expect(show.props.map((p) => p.id)).toEqual(["101", "102"]);
        expect(show.props.every((p) => p.propParts === undefined)).toBe(true);
        expect(show.props.every((p) => p.propSizeSource === "file")).toBe(true);
        expect(show.propTurns).toBeUndefined();
    });
});
