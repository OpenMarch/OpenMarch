import { describe, expect, it } from "vitest";
import { decodeCoordinateBlock, encodeCoordinateBlock } from "../crypto";
import { backSidelineUnits, frontSidelineUnits } from "../coords";
import { OlderDrillFormatError, parseDrillDocument } from "../document";
import { drillShowToOm } from "../om/writeOm";
import {
    isDrillDocumentBytes,
    isDrillPackageBytes,
    parseDrillDocumentFile,
    parseDrillPackage,
} from "../package";
import {
    STEP,
    rigidPropShow,
    dressedShow,
    columnShow,
    cornersShow,
    fileSizedPropsShow,
    followShow,
    freeCurveShow,
    halfArcShow,
    lateMarkerShow,
    lateStartShow,
    midHoldShow,
    quarterArcShow,
    straightShow,
    threeQuarterArcShow,
    unevenArcShow,
    unevenGridShow,
} from "./threeDzShows";
import { writeThreeDj, writeThreeDz, type Synth3dShow } from "./threeDzWriter";

describe("generated .3dz files", () => {
    it("a generated .3dj reads back with its cast, sets and set spots", async () => {
        const show = await parseDrillDocument(
            await writeThreeDj(cornersShow()),
        );
        expect(show.performers.map((p) => p.label)).toEqual(["T1"]);
        expect(show.sets.map((s) => [s.startCount, s.counts])).toEqual([
            [0, 0],
            [12, 12],
        ]);
        expect(show.sets[1]!.coordinates[show.performers[0]!.id]).toEqual({
            x: 6 * STEP,
            y: 6 * STEP,
        });
        expect(show.totalCounts).toBe(13);
    });

    it("a generated .3dz reads back through parseDrillPackage", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(straightShow()),
        );
        expect(show.sets).toHaveLength(2);
    });

    it("encodeCoordinateBlock round-trips", async () => {
        const plain = "s" + "7".padStart(18, "0") + "  1.250000" + " -3.500000";
        expect(
            await decodeCoordinateBlock(await encodeCoordinateBlock(plain)),
        ).toBe(plain);
    });

    it("a prop marker with a shared group id is discovered as a prop", async () => {
        const source = lateMarkerShow();
        const show = await parseDrillDocument(await writeThreeDj(source));
        const prop = source.markers.find((m) => m.kind === "prop")!;
        const reference = source.markers.find((m) => m.kind === "reference")!;
        expect(show.props.map((p) => p.id)).toEqual([prop.id]);
        expect(show.supplemental).toEqual([]);
        // the prop is absent until count 4, then stands where its track says
        expect(show.sets[1]!.coordinates[prop.id]).toEqual(prop.track[8]);
        expect(show.sets[0]!.coordinates[prop.id]).toBeUndefined();
        expect(show.sets[0]!.coordinates[reference.id]).toBeUndefined();
    });

    it("keeps titles, set names, notes, subsets and sync timestamps", async () => {
        const base = straightShow();
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...base,
                title: "Synthetic",
                sets: [
                    { name: "Set 1", count: 0 },
                    {
                        name: "Set 1A",
                        count: 4,
                        isSubset: true,
                        notes: "Hold 4",
                    },
                    { name: "Set 2", count: 8, notes: "Move 4 east" },
                ],
                syncTimestamps: [0.5, 1, 1.5],
            }),
        );
        expect(show.title).toBe("Synthetic");
        expect(
            show.sets.map((s) => [s.name, s.startCount, s.isSubset, s.notes]),
        ).toEqual([
            ["Set 1", 0, false, undefined],
            ["Set 1A", 4, true, "Hold 4"],
            ["Set 2", 8, false, "Move 4 east"],
        ]);
        expect(show.audioSync!.timestamps).toEqual([0.5, 1, 1.5]);
    });

    it("keeps short set names and subsets when no set has a note", async () => {
        const show = await parseDrillDocument(
            await writeThreeDj({
                ...straightShow(),
                sets: [
                    { name: "1", count: 0 },
                    { name: "1A", count: 4, isSubset: true },
                    { name: "2", count: 8 },
                ],
            }),
        );
        expect(show.sets.map((s) => [s.name, s.isSubset])).toEqual([
            ["1", false],
            ["1A", true],
            ["2", false],
        ]);
    });

    it("every count's spot survives to at least 5 decimals", async () => {
        const source = quarterArcShow(1);
        const show = await parseDrillDocument(await writeThreeDj(source));
        const id = show.performers[0]!.id;
        // a set on every count exposes every frame through the set coordinates
        const everyCount = await parseDrillDocument(
            await writeThreeDj({
                ...source,
                sets: source.markers[0]!.track.map((_, count) => ({
                    name: String(count),
                    count,
                })),
            }),
        );
        expect(show.totalCounts).toBe(17);
        source.markers[0]!.track.forEach((p, count) => {
            const read = everyCount.sets[count]!.coordinates[id]!;
            expect(read.x).toBeCloseTo(p!.x, 6);
            expect(read.y).toBeCloseTo(p!.y, 6);
        });
    });

    it.each([
        ["straightShow", straightShow, 8],
        ["lateStartShow", lateStartShow, 8],
        ["midHoldShow", midHoldShow, 8],
        ["quarterArcShow", () => quarterArcShow(1), 16],
        ["quarterArcShow other way", () => quarterArcShow(-1), 16],
        ["halfArcShow", () => halfArcShow(1), 24],
        ["halfArcShow other way", () => halfArcShow(-1), 24],
        ["threeQuarterArcShow", threeQuarterArcShow, 24],
        ["unevenArcShow", unevenArcShow, 16],
        ["cornersShow", cornersShow, 12],
        ["followShow", followShow, 16],
        ["columnShow", columnShow, 8],
        ["freeCurveShow", freeCurveShow, 16],
        ["lateMarkerShow", lateMarkerShow, 8],
        ["unevenGridShow", unevenGridShow, 16],
    ] as const)(
        "%s reads back with sets on count 0 and %i, and the cast where its tracks say",
        async (_name, make, last) => {
            const source = make();
            const show = await parseDrillPackage(await writeThreeDz(source));
            expect(show.totalCounts).toBe(last + 1);
            expect(show.sets.map((s) => s.startCount)).toEqual([0, last]);
            const cast = source.markers.filter((m) => m.kind === "cast");
            expect(show.performers.map((p) => p.label)).toEqual(
                cast.map((m) => m.label),
            );
            for (const set of show.sets) {
                for (const m of cast) {
                    const read = set.coordinates[m.id]!;
                    expect(read.x).toBeCloseTo(m.track[set.startCount]!.x, 6);
                    expect(read.y).toBeCloseTo(m.track[set.startCount]!.y, 6);
                }
            }
        },
    );

    describe("indoor floors", () => {
        /** Lines every `every` yards from `from` up to `to`, as `token` */
        const lines = (
            token: string,
            from: number,
            to: number,
            every: number,
        ) =>
            Array.from(
                { length: Math.round((to - from) / every) + 1 },
                (_, i) => `${token} ${(from + i * every).toFixed(6)}`,
            );
        const gridOf = async (gridTokens: string[]) =>
            (
                await parseDrillDocument(
                    await writeThreeDj({ ...quarterArcShow(1), gridTokens }),
                )
            ).grid;

        it("a 60 x 90 ft floor on a 5 ft grid counts six-to-five steps and measures in yards", async () => {
            const grid = await gridOf([
                "UNIT 0 1",
                "GRID 6 5 6 5 1 1",
                "BORD -15.0 -10.0 15.0 10.0",
                ...lines("HZMJ", -10, 10, 10 / 3),
                ...lines("VTMJ", -40 / 3, 40 / 3, 10 / 3),
            ]);
            expect(grid.stepInches).toBeCloseTo(30, 9);
            expect(grid.stepsPerUnitX).toBeCloseTo(1.6, 9);
            expect(grid.stepsPerUnitY).toBeCloseTo(1.6, 9);
            expect(frontSidelineUnits(grid)).toBeCloseTo(10, 5);
            expect(backSidelineUnits(grid)).toBeCloseTo(-10, 5);
        });

        it("a 50 x 70 ft floor whose 6 ft lines stop short of the back edge ends at its border", async () => {
            const grid = await gridOf([
                "UNIT 0 1",
                "GRID 15 5 15 5 0 1",
                "BORD -11.666667 -8.333333 11.666667 8.333333",
                ...lines("HZMJ", -7.666667, 8.333333, 2),
                ...lines("VTMJ", -10, 10, 2),
            ]);
            expect(grid.stepInches).toBeCloseTo(12, 9);
            expect(frontSidelineUnits(grid)).toBeCloseTo(8.333333, 5);
            expect(backSidelineUnits(grid)).toBeCloseTo(-8.333333, 5);
        });

        it("a 24-inch step floor", async () => {
            const grid = await gridOf([
                "UNIT 0 1",
                "GRID 3 2 3 2 1 1",
                "BORD -13.333333 -8.0 13.333333 8.666667",
            ]);
            expect(grid.stepInches).toBeCloseTo(24, 9);
            expect(grid.stepsPerUnitX).toBeCloseTo(1.6, 9);
        });

        it("a metric floor measures in meters", async () => {
            const grid = await gridOf([
                "UNIT 1 1",
                "GRID 5 9 5 9 1 1",
                "BORD -18.0 -18.0 18.0 18.0",
                "HZHS 0.0",
            ]);
            expect(grid.measurementSystem).toBe("metric");
            // 1.8 m to a step
            expect(grid.stepInches).toBeCloseTo(1800 / 25.4, 9);
            expect(grid.stepsPerUnitX).toBeCloseTo(1000 / 25.4 / 22.5, 9);
        });
    });

    it("followShow walks five marchers 2 steps apart round one corner", () => {
        const show = followShow();
        expect(show.markers.map((m) => m.label)).toEqual([
            "T1",
            "T2",
            "T3",
            "T4",
            "T5",
        ]);
        // T5 reaches T1's start after 8 counts: one step per count, 8 steps behind
        expect(show.markers[4]!.track[8]).toEqual(show.markers[0]!.track[0]);
        // every start is before the corner (on the first leg, y = 0)
        expect(show.markers.every((m) => m.track[0]!.y === 0)).toBe(true);
        // every end is past it
        expect(show.markers.every((m) => m.track[16]!.y > 0)).toBe(true);
    });
});

/** One step in source units, written out rather than taken from the builders. */
const UNIT_PER_STEP = 0.625;
type Pt = { x: number; y: number };
/** Marker 0's track in steps. */
const stepsOf = (show: Synth3dShow, marker = 0): Pt[] =>
    show.markers[marker]!.track.map((p) => ({
        x: p!.x / UNIT_PER_STEP,
        y: p!.y / UNIT_PER_STEP,
    }));
const expectAt = (p: Pt, x: number, y: number) => {
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
};
const degrees = (p: Pt) => (Math.atan2(p.y, p.x) * 180) / Math.PI;
/** Sweep in degrees between consecutive counts, summed (signed). */
const sweep = (track: Pt[]) =>
    track.slice(1).reduce((total, p, i) => {
        const q = track[i]!;
        return total + Math.atan2(q.x * p.y - q.y * p.x, q.x * p.x + q.y * p.y);
    }, 0) *
    (180 / Math.PI);

describe("generated shows have the geometry their names promise", () => {
    it("straightShow: 8 steps east in 8 counts, 1 step per count", () => {
        const t = stepsOf(straightShow());
        expect(t).toHaveLength(9);
        t.forEach((p, c) => expectAt(p, c, 0));
    });

    it("lateStartShow: still on counts 0..4, then 1 step east per count to 4 steps", () => {
        const t = stepsOf(lateStartShow());
        expect(t).toHaveLength(9);
        for (let c = 0; c <= 4; c++) expectAt(t[c]!, 0, 0);
        for (let c = 5; c <= 8; c++) expectAt(t[c]!, c - 4, 0);
    });

    it("midHoldShow: 4 steps in 3 counts, holds counts 3..5, 4 steps in 3, 8 in all", () => {
        const t = stepsOf(midHoldShow());
        expect(t).toHaveLength(9);
        expectAt(t[0]!, 0, 0);
        expectAt(t[3]!, 4, 0);
        expectAt(t[4]!, 4, 0);
        expectAt(t[5]!, 4, 0);
        expectAt(t[8]!, 8, 0);
        expectAt(t[1]!, 4 / 3, 0);
        expectAt(t[7]!, 4 + 8 / 3, 0);
    });

    it.each([1, -1] as const)(
        "quarterArcShow(%i): radius 8 steps about the origin, 90° in 16 even counts",
        (dir) => {
            const t = stepsOf(quarterArcShow(dir));
            expect(t).toHaveLength(17);
            for (const p of t) expect(Math.hypot(p.x, p.y)).toBeCloseTo(8, 9);
            expectAt(t[0]!, 8, 0);
            expectAt(t[16]!, 0, 8 * dir);
            expect(sweep(t)).toBeCloseTo(90 * dir, 9);
            t.forEach((p, c) =>
                expect(degrees(p)).toBeCloseTo(dir * 5.625 * c, 9),
            );
        },
    );

    it("quarterArcShow(1) and (-1) end on opposite sides of the start line", () => {
        expect(stepsOf(quarterArcShow(1))[8]!.y).toBeGreaterThan(0);
        expect(stepsOf(quarterArcShow(-1))[8]!.y).toBeLessThan(0);
    });

    it.each([1, -1] as const)(
        "halfArcShow(%i): radius 6 steps, 180° in 24 counts",
        (dir) => {
            const t = stepsOf(halfArcShow(dir));
            expect(t).toHaveLength(25);
            for (const p of t) expect(Math.hypot(p.x, p.y)).toBeCloseTo(6, 9);
            expectAt(t[0]!, 6, 0);
            expectAt(t[12]!, 0, 6 * dir);
            expectAt(t[24]!, -6, 0);
            expect(sweep(t)).toBeCloseTo(180 * dir, 9);
        },
    );

    it("threeQuarterArcShow: radius 6 steps, 270° in 24 counts, past a half turn", () => {
        const t = stepsOf(threeQuarterArcShow());
        expect(t).toHaveLength(25);
        for (const p of t) expect(Math.hypot(p.x, p.y)).toBeCloseTo(6, 9);
        expectAt(t[0]!, 6, 0);
        expectAt(t[16]!, -6, 0);
        expectAt(t[24]!, 0, -6);
        expect(sweep(t)).toBeCloseTo(270, 9);
    });

    it("unevenArcShow: radius 8 steps, 45° by count 4, 90° by count 16", () => {
        const t = stepsOf(unevenArcShow());
        expect(t).toHaveLength(17);
        for (const p of t) expect(Math.hypot(p.x, p.y)).toBeCloseTo(8, 9);
        expect(degrees(t[0]!)).toBeCloseTo(0, 9);
        expect(degrees(t[2]!)).toBeCloseTo(22.5, 9);
        expect(degrees(t[4]!)).toBeCloseTo(45, 9);
        expect(degrees(t[10]!)).toBeCloseTo(67.5, 9);
        expect(degrees(t[16]!)).toBeCloseTo(90, 9);
    });

    it("cornersShow: (6 steps, 0) on count 6 and (6, 6) on count 12, 1 step per count", () => {
        const t = stepsOf(cornersShow());
        expect(t).toHaveLength(13);
        expectAt(t[0]!, 0, 0);
        expectAt(t[3]!, 3, 0);
        expectAt(t[6]!, 6, 0);
        expectAt(t[9]!, 6, 3);
        expectAt(t[12]!, 6, 6);
    });

    it("columnShow: 5 marchers 2 steps apart, each 8 steps straight east in 8 counts", () => {
        const show = columnShow();
        expect(show.markers).toHaveLength(5);
        show.markers.forEach((_, i) => {
            const t = stepsOf(show, i);
            expect(t).toHaveLength(9);
            t.forEach((p, c) => expectAt(p, c - 2 * i, 0));
        });
    });

    it("freeCurveShow: one sine period, amplitude 3 steps, over 16 steps east in 16 counts", () => {
        const t = stepsOf(freeCurveShow());
        expect(t).toHaveLength(17);
        expectAt(t[0]!, 0, 0);
        expectAt(t[4]!, 4, 3);
        expectAt(t[8]!, 8, 0);
        expectAt(t[12]!, 12, -3);
        expectAt(t[16]!, 16, 0);
        expect(Math.max(...t.map((p) => Math.abs(p.y)))).toBeCloseTo(3, 9);
    });

    it("lateMarkerShow: the prop is absent on counts 0..3 and present 4..8", () => {
        const prop = lateMarkerShow().markers.find((m) => m.kind === "prop")!;
        expect(prop.track).toHaveLength(9);
        expect(prop.track.slice(0, 4)).toEqual([null, null, null, null]);
        expect(prop.track.slice(4).every((p) => p !== null)).toBe(true);
    });

    it("unevenGridShow: quarterArcShow(1)'s tracks on a 1.6 by 1.5 grid", () => {
        const show = unevenGridShow();
        expect(show.stepsPerUnit).toEqual({ x: 1.6, y: 1.5 });
        expect(show.markers.map((m) => m.track)).toEqual(
            quarterArcShow(1).markers.map((m) => m.track),
        );
    });
});

describe("settings become performer changes", () => {
    it("a facing that follows travel, a visual and a half turn reach show.changes", async () => {
        // One marcher walking 8 steps toward the audience's right over counts 0-8
        const source: Synth3dShow = {
            ...straightShow(),
            settings: [
                { count: 0, records: [{ markerId: "1", model: 1000 }] },
                {
                    count: 2,
                    records: [
                        { markerId: "1", facing: Math.PI, facingCounts: 2 },
                    ],
                },
                {
                    count: 4,
                    records: [
                        { markerId: "1", facingMode: [0, 3], facing: 1.5 },
                    ],
                },
                {
                    count: 6,
                    records: [{ markerId: "1", visual: 5, visualCounts: 0 }],
                },
            ],
        };
        const show = await parseDrillPackage(await writeThreeDz(source));
        expect(show.changes).toEqual([
            { kind: "facing", performerId: "1", count: 0, degrees: 0 },
            {
                kind: "equipment",
                performerId: "1",
                count: 0,
                carry: "none",
                source: "1:1",
            },
            { kind: "facing", performerId: "1", count: 2, degrees: 180 },
            { kind: "facing", performerId: "1", count: 4, degrees: 90 },
            {
                kind: "animation",
                performerId: "1",
                count: 6,
                name: "visual 5",
                until: 8,
            },
        ]);
    });

    it("equipment ids reach show.changes with the instrument, and the .om extras keep it", async () => {
        const source: Synth3dShow = {
            ...straightShow(),
            settings: [
                {
                    count: 0,
                    records: [
                        {
                            markerId: "1",
                            model: 1000,
                            equipment: { category: 5, id: 5000 },
                        },
                    ],
                },
                {
                    count: 4,
                    records: [
                        { markerId: "1", equipment: { category: 5, id: 6000 } },
                    ],
                },
            ],
        };
        const show = await parseDrillPackage(await writeThreeDz(source));
        const equipment = show.changes!.filter((c) => c.kind === "equipment");
        expect(equipment).toEqual([
            {
                kind: "equipment",
                performerId: "1",
                count: 0,
                carry: "flag",
                instrument: "flag",
                source: "5:5000",
            },
            {
                kind: "equipment",
                performerId: "1",
                count: 4,
                carry: "rifle",
                instrument: "rifle",
                source: "5:6000",
            },
        ]);
        const { extras } = drillShowToOm(show);
        expect(
            extras.changes!.filter((c) => c.kind === "equipment"),
        ).toMatchObject([
            { instrument: "flag", source: "5:5000" },
            { instrument: "rifle", source: "5:6000" },
        ]);
    });

    it("a prop's records give no changes", async () => {
        const source = fileSizedPropsShow();
        source.settings!.push({
            count: 4,
            records: [
                { markerId: "1", facing: Math.PI },
                { markerId: "5", facing: Math.PI },
                { markerId: "201", facing: Math.PI },
            ],
        });
        const show = await parseDrillPackage(await writeThreeDz(source));
        const changed = new Set(show.changes!.map((c) => c.performerId));
        expect([...changed].sort()).toEqual(["1", "2", "3", "4"]);
        expect(show.changes!.filter((c) => c.count > 0)).toEqual([
            { kind: "facing", performerId: "1", count: 4, degrees: 180 },
        ]);
    });

    it("a supplemental performer's records give changes; a prop's do not", async () => {
        const source = fileSizedPropsShow();
        // T4 (id 4) becomes a performer the cast does not name
        source.markers = source.markers.map((m) =>
            m.id === "4"
                ? { id: m.id, kind: "supplemental" as const, track: m.track }
                : m,
        );
        source.settings!.push({
            count: 4,
            records: [
                { markerId: "4", facing: Math.PI },
                { markerId: "5", facing: Math.PI },
                { markerId: "201", facing: Math.PI },
            ],
        });
        const show = await parseDrillPackage(await writeThreeDz(source));
        expect(show.supplemental.map((p) => p.id)).toEqual(["4"]);
        expect(show.changes!.filter((c) => c.count > 0)).toEqual([
            { kind: "facing", performerId: "4", count: 4, degrees: 180 },
        ]);

        const { extras } = drillShowToOm(show);
        const omId = Number(
            Object.entries(extras.sourceIds).find(([, id]) => id === "4")![0],
        );
        expect(extras.changes!.filter((c) => c.count > 0)).toEqual([
            { kind: "facing", performerId: omId, count: 4, degrees: 180 },
        ]);
    });

    it("a show with no settings has no changes", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(straightShow()),
        );
        expect(show.changes).toBeUndefined();
    });
});

describe("older documents", () => {
    /** Every marker's spot at every set, to a ten-thousandth of a unit */
    const spots = (show: Awaited<ReturnType<typeof parseDrillPackage>>) =>
        show.sets.map((set) =>
            Object.fromEntries(
                Object.entries(set.coordinates).map(([id, p]) => [
                    id,
                    [Math.round(p.x * 1e4), Math.round(p.y * 1e4)],
                ]),
            ),
        );

    it.each([
        ["straightShow", straightShow],
        ["followShow", followShow],
        ["dressedShow", dressedShow],
        ["rigidPropShow", rigidPropShow],
        ["lateMarkerShow", lateMarkerShow],
    ] as const)(
        "%s reads the same from PG11 frames, positions inline, as from PG15",
        async (_name, build) => {
            const current = await parseDrillPackage(
                await writeThreeDz(build()),
            );
            const older = await parseDrillPackage(
                await writeThreeDz({ ...build(), plainFrames: true }),
            );
            expect(older.sets.map((s) => [s.name, s.counts])).toEqual(
                current.sets.map((s) => [s.name, s.counts]),
            );
            expect(older.performers.map((p) => p.id)).toEqual(
                current.performers.map((p) => p.id),
            );
            expect(older.props.map((p) => p.id)).toEqual(
                current.props.map((p) => p.id),
            );
            expect(older.supplemental.map((p) => p.id)).toEqual(
                current.supplemental.map((p) => p.id),
            );
            expect(spots(older)).toEqual(spots(current));
        },
    );

    it("a document from before CST7 and PG15 is refused, not read as an empty show", async () => {
        const bytes = await writeThreeDj({
            markers: [],
            sets: [],
            extraChunks: [
                { tag: "CST6", payload: new Uint8Array(8) },
                { tag: "PAGE", payload: new Uint8Array(8) },
            ],
        });
        await expect(parseDrillDocument(bytes)).rejects.toThrow(
            OlderDrillFormatError,
        );
    });

    it.each(["CST7", "PG15"])(
        "a document whose other half is older than %s is refused too",
        async (tag) => {
            const text = new TextDecoder("latin1").decode(
                await writeThreeDj(straightShow()),
            );
            const older = text.replaceAll(
                tag,
                tag === "CST7" ? "CST6" : "PAGE",
            );
            await expect(
                parseDrillDocument(
                    Uint8Array.from(older, (c) => c.charCodeAt(0)),
                ),
            ).rejects.toThrow(OlderDrillFormatError);
        },
    );

    it("a document cut short inside its frames is refused, not read as a shorter show", async () => {
        const bytes = await writeThreeDj({
            ...straightShow(),
            plainFrames: true,
        });
        const text = new TextDecoder("latin1").decode(bytes);
        const last = text.lastIndexOf("PG11");
        expect(last).toBeGreaterThan(0);
        await expect(
            parseDrillDocument(bytes.slice(0, last + 40)),
        ).rejects.toThrow(/unreadable PG11 frame/);
    });
});

describe("a bare .3dj document", () => {
    it("reads as the package that wraps it does, without the package's media", async () => {
        const show = dressedShow();
        const fromPackage = await parseDrillPackage(await writeThreeDz(show));
        const document = await writeThreeDj(show);
        expect(isDrillDocumentBytes(document)).toBe(true);
        expect(isDrillPackageBytes(document)).toBe(false);
        const bare = await parseDrillDocumentFile(document);
        expect(bare.sets).toEqual(fromPackage.sets);
        expect(bare.performers).toEqual(fromPackage.performers);
        expect(bare.grid).toEqual(fromPackage.grid);
        expect(bare.audio).toBeUndefined();
        expect(bare.surface).toBeUndefined();
        expect(bare.images).toBeUndefined();
    });

    it("a package starts like a zip", async () => {
        const bytes = await writeThreeDz(straightShow());
        expect(isDrillPackageBytes(bytes)).toBe(true);
        expect(isDrillDocumentBytes(bytes)).toBe(false);
    });
});
