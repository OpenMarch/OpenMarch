import { describe, expect, it, vi } from "vitest";
import {
    checkExactPath,
    SCHEMA_VERSION,
    safeValidateOpenMarchData,
    TICKS_PER_BEAT,
    type OpenMarchShowData,
} from "@openmarch/schema";
import { parseDrlDocument } from "../drl";
import { drillShowToOm } from "../om/writeOm";
import { parseDrillPackage } from "../package";
import type { DrillPath, DrillPoint, DrillSet, DrillShow } from "../types";
import { twoMarchersThreeSets } from "./drlShows";
import { writeDrl } from "./drlWriter";
import {
    ALL_SHOWS,
    holdBothEndsShow,
    lateMarkerShow,
    lateStartShow,
    midHoldShow,
    dressedShow,
    quarterArcShow,
    rigidPropShow,
    STEP,
    straightShow,
    verticalPropShow,
} from "./threeDzShows";
import { writeThreeDz, type Synth3dShow } from "./threeDzWriter";

const fromThreeDz = async (source: Synth3dShow) =>
    drillShowToOm(await parseDrillPackage(await writeThreeDz(source)));

const expectValid = (show: OpenMarchShowData) => {
    const result = safeValidateOpenMarchData(show);
    if (!result.success) throw result.error;
};

/** Every beat's length in seconds, beat 0 first, from the tempo sections. */
const beatSeconds = (show: OpenMarchShowData): number[] =>
    show.tempoSections.flatMap((s) =>
        Array.from({ length: s.numberOfBeats }, () =>
            s.tempo > 0 ? 60 / s.tempo : 0,
        ),
    );

/** The pages in order, each with the beats it covers: [start, end). */
const pageBeats = (show: OpenMarchShowData) => {
    const total = beatSeconds(show).length;
    const pages = [...show.pages].sort(
        (a, b) => a.startBeatIndex - b.startBeatIndex,
    );
    return pages.map((page, i) => ({
        page,
        start: page.startBeatIndex,
        end: i === 0 ? 1 : (pages[i + 1]?.startBeatIndex ?? total),
    }));
};

/** A hand-built show: two marchers, the given sets, the standard synthetic grid. */
function handShow(
    sets: Omit<DrillSet, "isSubset" | "coordinates">[],
    extra: Partial<DrillShow> = {},
): DrillShow {
    const at = (i: number): Record<string, DrillPoint> => ({
        a: { x: i, y: 0 },
        b: { x: i, y: 5 },
    });
    return {
        performers: [
            { id: "a", label: "T1", drill_prefix: "T", drill_order: 1 },
            { id: "b", label: "T2", drill_prefix: "T", drill_order: 2 },
        ],
        props: [],
        supplemental: [],
        sets: sets.map((s, i) => ({
            isSubset: false,
            coordinates: at(i),
            ...s,
        })),
        field: { minX: -50, minY: -26.25, maxX: 50, maxY: 26.25 },
        grid: {
            border: { minX: -50, minY: -26.25, maxX: 50, maxY: 26.25 },
            stepsPerUnitX: 1.6,
            stepsPerUnitY: 1.6,
            stepInches: 22.5,
            sidelinesY: [-26.25, 26.25],
            hashesY: [-8.75, 8.75],
            yardLinesX: [-50, -45, 0, 45, 50],
            measurementSystem: "imperial",
        },
        totalCounts: sets.reduce((n, s) => n + s.counts, 0),
        ...extra,
    };
}

describe("drillShowToOm", () => {
    it("a straight show validates and has no exactPaths", async () => {
        const { show } = await fromThreeDz(straightShow());
        expect(safeValidateOpenMarchData(show).success).toBe(true);
        expect(show.omSchemaVersion).toBe(SCHEMA_VERSION);
        expect(show.exactPaths ?? []).toEqual([]);
    });

    it("performers are numbered 1..N and extras maps each back to its source id", () => {
        const drill = handShow(
            [
                { name: "1", startCount: 0, counts: 0 },
                { name: "2", startCount: 4, counts: 4 },
            ],
            {
                supplemental: [
                    {
                        id: "s",
                        label: "X9",
                        drill_prefix: "X",
                        drill_order: 9,
                        name: "Name 9",
                        section: "Mellophone",
                    },
                ],
            },
        );
        drill.sets[1]!.coordinates.s = { x: 3, y: 3 };
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        expect(show.performers.map((p) => [p.id, p.label])).toEqual([
            [1, "T1"],
            [2, "T2"],
            [3, "X9"],
        ]);
        expect(extras.sourceIds).toEqual({ 1: "a", 2: "b", 3: "s" });
        // the source's section, else OpenMarch's catch-all; never a name
        expect(show.performers.map((p) => p.section)).toEqual([
            "Other",
            "Other",
            "Mellophone",
        ]);
        expect(show.performers.some((p) => "name" in p)).toBe(false);
    });

    it("props are in extras, not performers", async () => {
        const { show, extras } = await fromThreeDz(lateMarkerShow());
        expectValid(show);
        expect(show.performers.map((p) => p.label)).toEqual(["T1"]);
        expect(Object.values(extras.sourceIds)).not.toContain("101");
        expect(extras.props).toHaveLength(1);
        const prop = extras.props[0]!;
        expect(prop.sourceId).toBe("101");
        expect(prop.label).toBe("PR1");
        expect(prop.track.slice(0, 4)).toEqual([null, null, null, null]);
        expect(prop.track[4]).not.toBeNull();
        const marcherIds = new Set(show.coordinates.map((c) => c.marcherId));
        expect([...marcherIds]).toEqual(["1"]);
    });

    it("every page's beats exist and pages cover the show's counts with no gap or overlap", () => {
        // Set 3 has no counts (merged into set 2's page) and 6 counts follow the last set
        const drill = handShow(
            [
                { name: "1", startCount: 0, counts: 0 },
                { name: "2", startCount: 8, counts: 8, tempo: 120 },
                { name: "2A", startCount: 8, counts: 0, tempo: 120 },
                { name: "3", startCount: 12, counts: 4, tempo: 150 },
            ],
            { trailingCounts: 6, totalCounts: 18 },
        );
        const { show } = drillShowToOm(drill);
        expectValid(show);
        const seconds = beatSeconds(show);
        const covered = pageBeats(show);
        // page 0 alone on the zero-length beat 0
        expect(covered[0]).toMatchObject({ start: 0, end: 1 });
        expect(covered[0]!.page.duration).toBe(0);
        expect(seconds[0]).toBe(0);
        expect(covered.map((c) => [c.page.name, c.end - c.start])).toEqual([
            ["1", 1],
            ["2", 8],
            ["3", 4],
            ["3A", 6],
        ]);
        expect(covered.at(-1)!.page.isSubset).toBe(true);
        // no gap or overlap, every page's beats exist, and they are the show's counts
        for (let i = 1; i < covered.length; i++) {
            expect(covered[i]!.start).toBe(covered[i - 1]!.end);
            expect(covered[i]!.end).toBeLessThanOrEqual(seconds.length);
            const sum = seconds
                .slice(covered[i]!.start, covered[i]!.end)
                .reduce((a, b) => a + b, 0);
            expect(covered[i]!.page.duration).toBeCloseTo(sum, 9);
        }
        expect(covered.at(-1)!.end).toBe(seconds.length);
        expect(seconds.length - 1).toBe(8 + 4 + 6);
        // the merged set's spots land on the page before
        const pageOf2 = covered[1]!.page.id;
        const a = show.coordinates.find(
            (c) => c.marcherId === "1" && c.pageId === pageOf2,
        )!;
        expect(a.xSteps).toBeCloseTo(2 * 1.6, 9);
    });

    it("tempo sections are runs of equal beats: from the sets' tempo, else 120", () => {
        const sets = [
            { name: "1", startCount: 0, counts: 0 },
            { name: "2", startCount: 8, counts: 8, tempo: 120 },
            { name: "3", startCount: 12, counts: 4, tempo: 150 },
        ];
        expect(drillShowToOm(handShow(sets)).show.tempoSections).toEqual([
            { tempo: 0, numberOfBeats: 1 },
            { tempo: 120, numberOfBeats: 8 },
            { tempo: 150, numberOfBeats: 4 },
        ]);
        const noTempo = sets.map(({ tempo: _, ...s }) => s);
        expect(drillShowToOm(handShow(noTempo)).show.tempoSections).toEqual([
            { tempo: 0, numberOfBeats: 1 },
            { tempo: 120, numberOfBeats: 12 },
        ]);
    });

    it("tempo comes from the audio sync when the show has one", () => {
        // 1 s lead-in, 4 counts at 0.5 s, then 4 at 0.25 s
        const timestamps = [1, 1.5, 2, 2.5, 3, 3.25, 3.5, 3.75, 4];
        const { show } = drillShowToOm(
            handShow(
                [
                    { name: "1", startCount: 0, counts: 0 },
                    { name: "2", startCount: 8, counts: 8, tempo: 90 },
                ],
                { audioSync: { path: "a.mp3", timestamps } },
            ),
        );
        expectValid(show);
        expect(show.tempoSections).toEqual([
            { tempo: 0, numberOfBeats: 1 },
            { tempo: 120, numberOfBeats: 4 },
            { tempo: 240, numberOfBeats: 4 },
        ]);
        expect(show.metadata.audioOffsetSeconds).toBe(-1);
    });

    it("a sync shorter than the counts leaves the later beats to the set's tempo", () => {
        // 4 counts at 0.5 s, then the stamps run out
        const timestamps = [0, 0.5, 1, 1.5, 2];
        const { show } = drillShowToOm(
            handShow(
                [
                    { name: "1", startCount: 0, counts: 0 },
                    { name: "2", startCount: 8, counts: 8, tempo: 150 },
                ],
                { audioSync: { path: "a.mp3", timestamps } },
            ),
        );
        expectValid(show);
        expect(show.tempoSections).toEqual([
            { tempo: 0, numberOfBeats: 1 },
            { tempo: 120, numberOfBeats: 4 },
            { tempo: 150, numberOfBeats: 4 },
        ]);
    });

    const threeSets = [
        { name: "1", startCount: 0, counts: 0 },
        { name: "2", startCount: 4, counts: 4 },
        { name: "3", startCount: 8, counts: 4 },
    ];
    /** marcher id "1" (source "a") on each page, by page order */
    const spotsOfA = (show: OpenMarchShowData) =>
        pageBeats(show).map(({ page }) => {
            const c = show.coordinates.find(
                (c) => c.marcherId === "1" && c.pageId === page.id,
            )!;
            return [c.xSteps, c.ySteps];
        });

    it("a performer with no spot in any set is left out and listed as unplaced", () => {
        const drill = handShow(threeSets, {
            supplemental: [
                { id: "s", label: "X9", drill_prefix: "X", drill_order: 9 },
            ],
        });
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        expect(show.performers.map((p) => p.label)).toEqual(["T1", "T2"]);
        expect(Object.values(extras.sourceIds)).toEqual(["a", "b"]);
        expect(extras.unplaced).toEqual(["s"]);
        expect(extras.heldSpots).toBe(0);
        expect(show.coordinates).toHaveLength(
            show.performers.length * show.pages.length,
        );
    });

    it("a performer missing from a middle set stands at the earlier spot", () => {
        const drill = handShow(threeSets);
        delete drill.sets[1]!.coordinates.a;
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        expect(extras.heldSpots).toBe(1);
        expect(extras.unplaced).toEqual([]);
        const spots = spotsOfA(show);
        expect(spots[1]).toEqual(spots[0]);
        expect(spots[2]![0]).toBeCloseTo(2 * 1.6, 9);
        expect(show.coordinates).toHaveLength(2 * 3);
    });

    it("a performer missing from the first set takes its first later spot", () => {
        const drill = handShow(threeSets);
        delete drill.sets[0]!.coordinates.a;
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        expect(extras.heldSpots).toBe(1);
        const spots = spotsOfA(show);
        expect(spots[0]![0]).toBeCloseTo(1 * 1.6, 9);
        expect(spots[0]).toEqual(spots[1]);
    });

    it("every coordinate names a real performer and a real page", async () => {
        for (const { show } of [
            await fromThreeDz(lateMarkerShow()),
            drillShowToOm(parseDrlDocument(writeDrl(twoMarchersThreeSets()))),
        ]) {
            const performers = new Set(
                show.performers.map((p) => String(p.id)),
            );
            const pages = new Set(show.pages.map((p) => p.id));
            expect(show.coordinates.length).toBe(performers.size * pages.size);
            for (const c of show.coordinates) {
                expect(performers.has(c.marcherId)).toBe(true);
                expect(pages.has(c.pageId)).toBe(true);
            }
        }
    });

    it("y points up-field: a marker nearer the audience has the smaller y", async () => {
        // T1 4 steps toward the audience from center, T2 4 steps toward the back
        const toward = (y: number) => ({ x: 0, y: y * STEP });
        const { show } = await fromThreeDz({
            markers: [
                {
                    id: "1",
                    kind: "cast",
                    label: "T1",
                    track: [toward(4), toward(4)],
                },
                {
                    id: "2",
                    kind: "cast",
                    label: "T2",
                    track: [toward(-4), toward(-4)],
                },
            ],
            sets: [
                { name: "1", count: 0 },
                { name: "2", count: 1 },
            ],
        });
        expectValid(show);
        expect(show.metadata.performanceArea.yOrigin).toBe("center");
        const firstPage = pageBeats(show)[0]!.page.id;
        const y = (id: string) =>
            show.coordinates.find(
                (c) => c.marcherId === id && c.pageId === firstPage,
            )!.ySteps;
        expect(y("1")).toBeCloseTo(-4, 6);
        expect(y("2")).toBeCloseTo(4, 6);
        const front = show.metadata.performanceArea.yCheckpoints.find(
            (c) => c.terseName === "FSL",
        )!;
        const back = show.metadata.performanceArea.yCheckpoints.find(
            (c) => c.terseName === "BSL",
        )!;
        expect(front.stepsFromYOrigin).toBeLessThan(back.stepsFromYOrigin);
    });

    it("the performance area is the source grid in steps and feet", async () => {
        const { show } = await fromThreeDz(straightShow());
        const area = show.metadata.performanceArea;
        expect(area.inchesPerStep).toBe(22.5);
        expect(area.useHashes).toBe(true);
        // 100 units across, 52.5 deep, at 1.6 steps per unit
        expect(area.widthFeet).toBeCloseTo((160 * 22.5) / 12, 9);
        expect(area.heightFeet).toBeCloseTo((84 * 22.5) / 12, 9);
        expect(area.xCheckpoints).toHaveLength(21);
        expect(
            area.xCheckpoints.find((c) => c.stepsFromCenter === 0)!.terseName,
        ).toBe("50");
        expect(
            area.yCheckpoints.map((c) => [c.terseName, c.stepsFromYOrigin]),
        ).toEqual([
            ["FSL", -42],
            ["FH", -14],
            ["BH", 14],
            ["BSL", 42],
        ]);
    });

    describe("exactPaths", () => {
        const TICK = TICKS_PER_BEAT;

        it("a late start is one path over the moving counts only", async () => {
            const { show } = await fromThreeDz(lateStartShow());
            expectValid(show);
            expect(show.exactPaths).toHaveLength(1);
            expect(show.exactPaths![0]).toMatchObject({
                marcherId: "1",
                startTick: (4 + 1) * TICK,
                endTick: (8 + 1) * TICK,
            });
            expect(show.exactPaths![0]!.path.keys[0]).toEqual({
                tick: 0,
                u: 0,
            });
            // one straight even leg is still written: a reader can't infer the late start
            expect(show.exactPaths![0]!.path.keys).toEqual([
                { tick: 0, u: 0 },
                { tick: 4 * TICK, u: 1 },
            ]);
        });

        it("a hold at both ends of one move trims both off", async () => {
            const { show } = await fromThreeDz(holdBothEndsShow());
            expectValid(show);
            expect(show.exactPaths).toHaveLength(1);
            const entry = show.exactPaths![0]!;
            expect(entry).toMatchObject({
                startTick: (2 + 1) * TICK,
                endTick: (10 + 1) * TICK,
            });
            const keys = entry.path.keys;
            expect(keys[0]).toEqual({ tick: 0, u: 0 });
            expect(keys.at(-1)!.tick).toBe(8 * TICK);
            // no hold left at either end
            expect(keys[1]!.u).toBeGreaterThan(0);
            expect(keys.at(-2)!.u).toBeLessThan(keys.at(-1)!.u);
            expect(checkExactPath(entry.path)).toEqual([]);
        });

        it("an arc's bend has the opposite sign to the source's", async () => {
            for (const dir of [1, -1] as const) {
                const drill = await parseDrillPackage(
                    await writeThreeDz(quarterArcShow(dir)),
                );
                const source = Object.values(drill.sets[1]!.paths!)[0]!;
                const sourceBends = source.segments.flatMap((s) =>
                    s.kind === "arc" ? [s.bend] : [],
                );
                expect(sourceBends.length).toBeGreaterThan(0);
                const { show } = drillShowToOm(drill);
                expectValid(show);
                const bends = show.exactPaths![0]!.path.shapes.flatMap((s) =>
                    s.kind === "arc" ? [s.bend] : [],
                );
                expect(bends).toEqual(sourceBends.map((b) => -b));
            }
        });

        it("a mid-move hold stays inside one path", async () => {
            const { show } = await fromThreeDz(midHoldShow());
            expectValid(show);
            expect(show.exactPaths).toHaveLength(1);
            const entry = show.exactPaths![0]!;
            expect(entry).toMatchObject({ startTick: TICK, endTick: 9 * TICK });
            // the hold over counts 3–5 is a key span with no progress
            const keys = entry.path.keys;
            const held = keys.findIndex(
                (k, i) => i > 0 && k.u === keys[i - 1]!.u,
            );
            expect(held).toBeGreaterThan(0);
            expect(keys[held - 1]!.tick).toBe(3 * TICK);
            expect(keys[held]!.tick).toBe(5 * TICK);
        });

        it("every exact path names a real performer and lies inside one page's ticks", async () => {
            for (const [, make] of ALL_SHOWS) {
                const { show } = await fromThreeDz(make());
                expectValid(show);
                const performers = new Set(
                    show.performers.map((p) => String(p.id)),
                );
                const pages = pageBeats(show);
                for (const e of show.exactPaths ?? []) {
                    expect(performers.has(e.marcherId)).toBe(true);
                    expect(checkExactPath(e.path)).toEqual([]);
                    const page = pages.find(
                        (p) =>
                            p.start * TICK <= e.startTick &&
                            e.startTick < p.end * TICK,
                    )!;
                    expect(page).toBeDefined();
                    expect(e.endTick).toBeLessThanOrEqual(page.end * TICK);
                }
            }
        });

        /** A path from `a` to `b` that bows off the straight line: two legs through a corner. */
        const bowed = (a: DrillPoint, b: DrillPoint): DrillPath => ({
            from: a,
            segments: [
                {
                    kind: "line",
                    to: { x: (a.x + b.x) / 2, y: a.y + 3 },
                    at: 0.5,
                },
                { kind: "line", to: b, at: 1 },
            ],
        });
        const sets4 = [
            { name: "1", startCount: 0, counts: 0 },
            { name: "2", startCount: 8, counts: 8 },
            { name: "2A", startCount: 8, counts: 0 },
            { name: "3", startCount: 12, counts: 4 },
        ];
        const withPaths = (
            drill: DrillShow,
            setIndex: number,
            ids: string[],
        ) => {
            const prev = drill.sets[setIndex - 1]!.coordinates;
            const set = drill.sets[setIndex]!;
            set.paths = Object.fromEntries(
                ids.map((id) => [
                    id,
                    bowed(prev[id] ?? { x: 0, y: 0 }, set.coordinates[id]!),
                ]),
            );
        };

        it("a move after a set merged into the page before keeps its own beats", () => {
            const drill = handShow(sets4, { totalCounts: 12 });
            // 2A repeats set 2's spots: it has no move of its own
            drill.sets[2]!.coordinates = { ...drill.sets[1]!.coordinates };
            drill.sets[3]!.coordinates = {
                a: { x: 3, y: 0 },
                b: { x: 3, y: 5 },
            };
            withPaths(drill, 1, ["a"]);
            withPaths(drill, 3, ["a"]);
            const { show } = drillShowToOm(drill);
            expectValid(show);
            expect(
                show.exactPaths!.map((e) => [e.startTick, e.endTick]),
            ).toEqual([
                [1 * TICK, 9 * TICK],
                [9 * TICK, 13 * TICK],
            ]);
            // each lies in its own page: "2" over beats 1–9, "3" over 9–13
            expect(
                pageBeats(show).map((p) => [p.page.name, p.start, p.end]),
            ).toEqual([
                ["1", 0, 1],
                ["2", 1, 9],
                ["3", 9, 13],
            ]);
        });

        it("a path whose every segment stands still writes nothing", () => {
            const drill = handShow(sets4.slice(0, 2));
            const here = drill.sets[0]!.coordinates.a!;
            drill.sets[1]!.coordinates.a = here;
            drill.sets[1]!.paths = {
                a: {
                    from: here,
                    segments: [
                        { kind: "line", to: here, at: 0.5 },
                        { kind: "line", to: here, at: 1 },
                    ],
                },
            };
            const { show } = drillShowToOm(drill);
            expectValid(show);
            expect(show.exactPaths ?? []).toEqual([]);
        });

        it("one straight leg over the whole move is not written", () => {
            const drill = handShow(sets4.slice(0, 2));
            const a = drill.sets[0]!.coordinates.a!;
            const b = drill.sets[1]!.coordinates.a!;
            drill.sets[1]!.paths = {
                a: { from: a, segments: [{ kind: "line", to: b, at: 1 }] },
            };
            expect(drillShowToOm(drill).show.exactPaths ?? []).toEqual([]);
        });

        it("a held-spot performer gets no path for the pages it was absent", () => {
            const drill = handShow(threeSets);
            delete drill.sets[1]!.coordinates.a;
            // b curves into set 2; a curves into set 3 only (from the spot it held)
            drill.sets[1]!.paths = {
                b: bowed(
                    drill.sets[0]!.coordinates.b!,
                    drill.sets[1]!.coordinates.b!,
                ),
            };
            // a source path for a where a has no spot (ending off the held spot) is not written
            drill.sets[1]!.paths.a = bowed(drill.sets[0]!.coordinates.a!, {
                x: 9,
                y: 9,
            });
            drill.sets[2]!.paths = {
                a: bowed(
                    drill.sets[0]!.coordinates.a!,
                    drill.sets[2]!.coordinates.a!,
                ),
                b: bowed(
                    drill.sets[1]!.coordinates.b!,
                    drill.sets[2]!.coordinates.b!,
                ),
            };
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.heldSpots).toBe(1);
            expect(extras.mismatchedPaths).toBe(1);
            expect(extras.droppedPaths).toBe(0);
            expect(
                show.exactPaths!.map((e) => [e.marcherId, e.startTick]),
            ).toEqual([
                ["1", 5 * TICK],
                ["2", 1 * TICK],
                ["2", 5 * TICK],
            ]);
        });

        it("a path that ends where a merged zero-count set moved the performer from is not written", () => {
            const drill = handShow(sets4, { totalCounts: 12 });
            // 2A moves a 2 units on: page "2" ends on 2A's spot, not where the path ends
            drill.sets[2]!.coordinates = {
                ...drill.sets[1]!.coordinates,
                a: { x: 3, y: 0 },
            };
            drill.sets[3]!.coordinates = {
                a: { x: 3, y: 0 },
                b: { x: 3, y: 5 },
            };
            withPaths(drill, 1, ["a", "b"]);
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.mismatchedPaths).toBe(1);
            expect(show.exactPaths!.map((e) => e.marcherId)).toEqual(["2"]);
        });

        it("a path into a page after a back-filled held spot is not written when it starts elsewhere", () => {
            const drill = handShow(threeSets);
            // a has no spot in set 1: page 0 takes a's first later spot, (1, 0)
            delete drill.sets[0]!.coordinates.a;
            drill.sets[2]!.paths = {
                // the source walks a from (-5, 0), not from the back-filled spot
                a: bowed({ x: -5, y: 0 }, drill.sets[2]!.coordinates.a!),
            };
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.heldSpots).toBe(1);
            expect(extras.mismatchedPaths).toBe(1);
            expect(show.exactPaths ?? []).toEqual([]);
        });

        it("a path from the back-filled spot itself is still written", () => {
            const drill = handShow(threeSets);
            delete drill.sets[0]!.coordinates.a;
            drill.sets[2]!.paths = {
                a: bowed(
                    drill.sets[1]!.coordinates.a!,
                    drill.sets[2]!.coordinates.a!,
                ),
            };
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.mismatchedPaths).toBe(0);
            expect(show.exactPaths!.map((e) => e.startTick)).toEqual([
                5 * TICK,
            ]);
        });

        it("a path that breaks a rule is counted as dropped, and throws under test", () => {
            const drill = handShow(threeSets);
            const a = drill.sets[0]!.coordinates.a!;
            const b = drill.sets[1]!.coordinates.a!;
            // a corner at infinity: every coordinate must be finite (EP-1)
            drill.sets[1]!.paths = {
                a: {
                    from: a,
                    segments: [
                        { kind: "line", to: { x: Infinity, y: 0 }, at: 0.5 },
                        { kind: "line", to: b, at: 1 },
                    ],
                },
            };
            expect(() => drillShowToOm(drill)).toThrow(/EP-1/);
            vi.stubEnv("NODE_ENV", "production");
            try {
                const { show, extras } = drillShowToOm(drill);
                expectValid(show);
                expect(extras.droppedPaths).toBe(1);
                expect(extras.mismatchedPaths).toBe(0);
                expect(show.exactPaths ?? []).toEqual([]);
            } finally {
                vi.unstubAllEnvs();
            }
        });

        it("a path for a performer the source never places is skipped", () => {
            const drill = handShow(threeSets, {
                supplemental: [
                    { id: "s", label: "X9", drill_prefix: "X", drill_order: 9 },
                ],
            });
            drill.sets[1]!.paths = {
                s: bowed({ x: 0, y: 9 }, { x: 4, y: 9 }),
                a: bowed(
                    drill.sets[0]!.coordinates.a!,
                    drill.sets[1]!.coordinates.a!,
                ),
            };
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.unplaced).toEqual(["s"]);
            expect(show.exactPaths!.map((e) => e.marcherId)).toEqual(["1"]);
        });

        it("a prop's path is not written", () => {
            const drill = handShow(threeSets, {
                props: [
                    {
                        id: "p",
                        label: "PR1",
                        drill_prefix: "PR",
                        drill_order: 1,
                    },
                ],
            });
            drill.sets[0]!.coordinates.p = { x: 0, y: 9 };
            drill.sets[1]!.coordinates.p = { x: 4, y: 9 };
            drill.sets[1]!.paths = { p: bowed({ x: 0, y: 9 }, { x: 4, y: 9 }) };
            const { show, extras } = drillShowToOm(drill);
            expectValid(show);
            expect(extras.props.map((p) => p.sourceId)).toEqual(["p"]);
            expect(show.exactPaths ?? []).toEqual([]);
        });
    });

    it("a .drl show validates too", () => {
        const drill = parseDrlDocument(writeDrl(twoMarchersThreeSets()));
        const { show } = drillShowToOm(drill);
        expectValid(show);
        expect(show.pages.map((p) => p.name)).toEqual([
            "10",
            "11",
            "12",
            "12A",
        ]);
        expect(beatSeconds(show).length - 1).toBe(drill.totalCounts);
    });
});

describe("extras carry prop size, turns and appearance", () => {
    const NEW_KEYS = ["palette", "images", "continuity", "notCarried"] as const;

    it("a prop's turns are degrees per count with the sign flipped for the up-field y axis", async () => {
        const drill = await parseDrillPackage(
            await writeThreeDz(rigidPropShow()),
        );
        const source = drill.propTurns!["101"]!;
        expect(source.at(-1)).toBeCloseTo(90, 3);
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        const turns = extras.props[0]!.turns!;
        expect(turns).toHaveLength(source.length);
        expect(turns.at(-1)).toBeCloseTo(-90, 3);
        turns.forEach((t, k) => expect(t).toBeCloseTo(-source[k]!, 9));
        expect(Object.is(turns[0], -0)).toBe(false);
    });

    it("a merged prop's angle has its sign flipped too, and is left out when it has none", async () => {
        const vertical = await fromThreeDz(verticalPropShow());
        expect(vertical.extras.props[0]!.angle).toBeCloseTo(-90, 6);
        const rigid = await fromThreeDz(rigidPropShow());
        expect(Object.is(rigid.extras.props[0]!.angle, -0)).toBe(false);
        expect(rigid.extras.props[0]!.angle).toBeCloseTo(0, 6);
    });

    it("a prop's size is in steps, with where it came from and the markers it replaces", async () => {
        const drill = await parseDrillPackage(
            await writeThreeDz(rigidPropShow()),
        );
        const prop = drill.props[0]!;
        const grid = drill.grid;
        const { extras } = drillShowToOm(drill);
        const out = extras.props[0]!;
        expect(out.size).toEqual({
            width: prop.propSize!.width * grid.stepsPerUnitX,
            depth: prop.propSize!.depth * grid.stepsPerUnitY,
            height: prop.propSize!.height * grid.stepsPerUnitX,
        });
        expect(out.sizeSource).toBe("inferred");
        expect(out.parts).toEqual(["101", "102", "103"]);
    });

    it("a null turn stays null", () => {
        const drill = handShow(
            [
                { name: "1", startCount: 0, counts: 0 },
                { name: "2", startCount: 4, counts: 4 },
            ],
            {
                props: [
                    {
                        id: "p",
                        label: "PR1",
                        drill_prefix: "PR",
                        drill_order: 1,
                    },
                ],
                propTurns: { p: [null, 0, 30] },
            },
        );
        expect(drillShowToOm(drill).extras.props[0]!.turns).toEqual([
            null,
            0,
            -30,
        ]);
    });

    it("carries the palette, the pictures' names and roles (not bytes), and the phrases", async () => {
        const drill = await parseDrillPackage(
            await writeThreeDz(dressedShow()),
        );
        const { show, extras } = drillShowToOm(drill);
        expectValid(show);
        expect(extras.palette).toEqual(drill.palette);
        expect(extras.images).toEqual([
            { name: "banner.png", role: "prop" },
            { name: "turf.jpg", role: "ground" },
        ]);
        expect(JSON.stringify(extras.images)).not.toContain("data");
        // "Hold" is for one marker the file never placed: nobody is left, so it is dropped.
        // "Slide right" loses the prop (not a performer) and the unknown id.
        expect(extras.continuity).toEqual([
            { text: "Forward march", performerIds: [1, 2], page: "2" },
            { text: "Slide right", performerIds: [3] },
        ]);
    });

    it("a phrase's page is the page its set became; none for a set merged away or an unknown set", () => {
        const drill = handShow(
            [
                { name: "1", startCount: 0, counts: 0 },
                { name: "2", startCount: 8, counts: 8 },
                { name: "2A", startCount: 8, counts: 0 },
                { name: "3", startCount: 12, counts: 4 },
            ],
            {
                continuity: [
                    { text: "first", performerIds: ["a"], setIndex: 0 },
                    { text: "second", performerIds: ["a", "b"], setIndex: 1 },
                    { text: "merged", performerIds: ["b"], setIndex: 2 },
                    { text: "third", performerIds: ["b", "zz"], setIndex: 3 },
                    { text: "none", performerIds: ["a"] },
                    { text: "out of range", performerIds: ["a"], setIndex: 9 },
                    { text: "nobody", performerIds: ["zz"], setIndex: 1 },
                ],
                notCarried: ["FAB1", "PRP1"],
            },
        );
        const { extras } = drillShowToOm(drill);
        expect(extras.continuity).toEqual([
            { text: "first", performerIds: [1], page: "1" },
            { text: "second", performerIds: [1, 2], page: "2" },
            { text: "merged", performerIds: [2] },
            { text: "third", performerIds: [2], page: "3" },
            { text: "none", performerIds: [1] },
            { text: "out of range", performerIds: [1] },
        ]);
        expect(extras.notCarried).toEqual(["FAB1", "PRP1"]);
    });

    it("a show with none of it reads back with extras as before", async () => {
        const { extras } = await fromThreeDz(lateMarkerShow());
        for (const key of NEW_KEYS) expect(key in extras).toBe(false);
        expect(Object.keys(extras).sort()).toEqual(
            [
                "sourceIds",
                "unplaced",
                "heldSpots",
                "droppedPaths",
                "mismatchedPaths",
                "props",
            ].sort(),
        );
        const prop = extras.props[0]!;
        for (const key of ["size", "sizeSource", "parts", "angle", "turns"]) {
            expect(key in prop).toBe(false);
        }
        const plain = drillShowToOm(
            handShow([
                { name: "1", startCount: 0, counts: 0 },
                { name: "2", startCount: 4, counts: 4 },
            ]),
        ).extras;
        for (const key of NEW_KEYS) expect(key in plain).toBe(false);
        // empty lists are nothing too
        const empty = drillShowToOm(
            handShow(
                [
                    { name: "1", startCount: 0, counts: 0 },
                    { name: "2", startCount: 4, counts: 4 },
                ],
                { palette: [], images: [], continuity: [], notCarried: [] },
            ),
        ).extras;
        for (const key of NEW_KEYS) expect(key in empty).toBe(false);
    });
});

describe("drillShowToOm: file-sized props and performer changes", () => {
    const twoSets = [
        { name: "1", startCount: 0, counts: 0 },
        { name: "2", startCount: 4, counts: 4 },
    ];
    const prop = {
        id: "p",
        label: "PR1",
        drill_prefix: "PR",
        drill_order: 1,
    };

    it("a prop with a file size, a model and a picture writes all three", () => {
        const { extras } = drillShowToOm(
            handShow(twoSets, {
                props: [
                    {
                        ...prop,
                        propSize: { width: 4, depth: 2, height: 1 },
                        propSizeSource: "file",
                        propModel: 12001,
                        propImage: "tree.png",
                    },
                ],
            }),
        );
        const out = extras.props[0]!;
        expect(out.size).toEqual({ width: 6.4, depth: 3.2, height: 1.6 });
        expect(out.sizeSource).toBe("file");
        expect(out.model).toBe(12001);
        expect(out.image).toBe("tree.png");
    });

    it("a prop with no model or picture writes neither key", () => {
        const { extras } = drillShowToOm(handShow(twoSets, { props: [prop] }));
        expect("model" in extras.props[0]!).toBe(false);
        expect("image" in extras.props[0]!).toBe(false);
    });

    const changes: NonNullable<DrillShow["changes"]> = [
        { kind: "facing", performerId: "a", count: 0, degrees: 0 },
        { kind: "facing", performerId: "b", count: 2, degrees: 90 },
        {
            kind: "equipment",
            performerId: "s",
            count: 1,
            carry: "flag",
            source: "3:7",
        },
        { kind: "style", performerId: "b", count: 3, source: "2" },
        {
            kind: "animation",
            performerId: "a",
            count: 1,
            name: "Kneel 3",
            until: 4,
        },
    ];

    it("changes are written with .om performer ids, counts and fields unchanged, in order", () => {
        const drill = handShow(twoSets, {
            supplemental: [
                {
                    id: "s",
                    label: "X9",
                    drill_prefix: "X",
                    drill_order: 9,
                },
            ],
            changes,
        });
        drill.sets[1]!.coordinates.s = { x: 3, y: 3 };
        const { extras } = drillShowToOm(drill);
        // a, b, s are .om performers 1, 2, 3
        expect(extras.changes).toEqual(
            changes.map((c) => ({
                ...c,
                performerId: { a: 1, b: 2, s: 3 }[c.performerId],
            })),
        );
        expect(extras.changes!.map((c) => c.kind)).toEqual([
            "facing",
            "facing",
            "equipment",
            "style",
            "animation",
        ]);
    });

    it("a change for a performer not in the file is left out", () => {
        // s has no spot in any set, so it is not written
        const drill = handShow(twoSets, {
            supplemental: [
                { id: "s", label: "X9", drill_prefix: "X", drill_order: 9 },
            ],
            changes,
        });
        const out = drillShowToOm(drill).extras.changes!;
        expect(out).toHaveLength(4);
        expect(out.some((c) => c.kind === "equipment")).toBe(false);
        const none = drillShowToOm(
            handShow(twoSets, {
                changes: [
                    {
                        kind: "style",
                        performerId: "gone",
                        count: 0,
                        source: "1",
                    },
                ],
            }),
        ).extras;
        expect("changes" in none).toBe(false);
    });

    it("a show with no changes writes no changes key", () => {
        expect("changes" in drillShowToOm(handShow(twoSets)).extras).toBe(
            false,
        );
        expect(
            "changes" in
                drillShowToOm(handShow(twoSets, { changes: [] })).extras,
        ).toBe(false);
    });

    it("a style change round-trips its source", () => {
        const { extras } = drillShowToOm(
            handShow(twoSets, {
                changes: [
                    { kind: "style", performerId: "b", count: 2, source: "5" },
                ],
            }),
        );
        expect(extras.changes).toEqual([
            { kind: "style", performerId: 2, count: 2, source: "5" },
        ]);
    });
});
