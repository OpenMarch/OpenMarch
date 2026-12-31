import { describe, expect, it } from "vitest";
import { parseDrlDocument } from "../drl";
import { twoMarchersThreeSets } from "./drlShows";
import { writeDrl, writeDrlBytes } from "./drlWriter";

/** Source y is +back; DrillShow y is +front. */
const flip = (p: { x: number; y: number }) => ({ x: p.x, y: -p.y });

describe("parseDrlDocument (synthetic files)", () => {
    it("reads the cast, the sets with their counts moved onto the set they arrive at, notes and tempo", () => {
        const show = parseDrlDocument(writeDrl(twoMarchersThreeSets()));
        expect(show.performers.map((p) => [p.label, p.section])).toEqual([
            ["T1", "Trumpet"],
            ["T2", "Alto Sax"],
        ]);
        expect(show.sets.map((s) => [s.name, s.counts, s.startCount])).toEqual([
            ["10", 0, 0],
            ["11", 8, 8],
            ["12", 4, 12],
        ]);
        expect(show.sets[0]!.notes).toBe("Ms 1-2\nall hold");
        expect(show.sets[1]!.tempo).toBe(120);
        expect(show.trailingCounts).toBe(6);
        expect(show.totalCounts).toBe(18);
        expect(show.sets[2]!.coordinates["8"]).toEqual(flip({ x: 3, y: 2 }));
        // 1 s lead-in, then 8 counts over 4 s
        expect(show.audioSync!.timestamps[0]).toBeCloseTo(1, 9);
        expect(show.audioSync!.timestamps[8]).toBeCloseTo(5, 9);
    });

    it("reads a prop with its box even when the first performer is a prop", () => {
        const base = twoMarchersThreeSets();
        const show = parseDrlDocument(
            writeDrl({
                ...base,
                performers: [
                    {
                        id: "300",
                        label: "300",
                        prop: { width: 0.5, depth: 0.025, height: 0.6 },
                        keyframes: base.sets.map(() => ({
                            at: { x: 0, y: 5 },
                        })),
                    },
                    ...base.performers,
                ],
            }),
        );
        expect(show.props).toHaveLength(1);
        expect(show.props[0]).toMatchObject({ label: "300", drill_order: 300 });
        expect(show.props[0]!.propSize!.width).toBeCloseTo(0.5, 6);
        expect(show.props[0]!.propSize!.height).toBeCloseTo(0.6, 6);
        expect(show.performers).toHaveLength(2);
    });

    it("places a performer partway along a leg at a subset, and keeps a curved walk", () => {
        const base = twoMarchersThreeSets();
        const curved = {
            ...base.performers[0]!,
            keyframes: [
                {
                    at: { x: 0, y: 0 },
                    // one leg over both subsets (4 + 4 counts): a quarter-circle-ish curve
                    legs: [
                        {
                            items: [
                                {
                                    kind: "node" as const,
                                    at: { x: 0, y: 0 },
                                    t: 0,
                                },
                                {
                                    kind: "cubic" as const,
                                    c1: { x: 0, y: 1 },
                                    c2: { x: 1, y: 2 },
                                },
                                {
                                    kind: "node" as const,
                                    at: { x: 2, y: 2 },
                                    t: 1,
                                },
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
        };
        const show = parseDrlDocument(
            writeDrl({
                ...base,
                performers: [curved, base.performers[1]!],
                sets: [
                    { tempo: 120, subsets: [{ counts: 4 }, { counts: 4 }] },
                    ...base.sets.slice(1),
                ],
            }),
        );
        expect(show.sets.map((s) => s.name)).toEqual(["10", "10A", "11", "12"]);
        // halfway through the leg by time is halfway along the curve: not on the straight line
        const mid = show.sets[1]!.coordinates["7"]!;
        expect(mid.x).toBeGreaterThan(0.2);
        expect(mid.x).toBeLessThan(1.5);
        expect(-mid.y - mid.x).toBeGreaterThan(0.2); // above the chord y = x
        // each page's walk is the piece of the curve in it, a cubic ending on the page's spot
        const into10A = show.sets[1]!.paths!["7"]!;
        expect(into10A.segments.at(-1)).toMatchObject({ kind: "cubic", at: 1 });
        expect(into10A.segments.at(-1)!.to.x).toBeCloseTo(mid.x, 6);
        const into11 = show.sets[2]!.paths!["7"]!;
        expect(into11.segments.at(-1)!.to).toEqual(flip({ x: 2, y: 2 }));
    });

    it("reads forms and names their performers", () => {
        const base = twoMarchersThreeSets();
        const show = parseDrlDocument(
            writeDrl({
                ...base,
                sets: [
                    base.sets[0]!,
                    {
                        tempo: 150,
                        subsets: [
                            {
                                counts: 4,
                                forms: [
                                    {
                                        name: "Form 0 Set 1 Subset 0",
                                        outline: [
                                            { x: 2, y: 0 },
                                            { x: 3, y: 0 },
                                        ],
                                        members: [
                                            {
                                                performerId: "7",
                                                at: { x: 2, y: 0 },
                                            },
                                            {
                                                performerId: "8",
                                                at: { x: 3, y: 0 },
                                            },
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                    base.sets[2]!,
                ],
            }),
        );
        expect(show.sets[1]!.forms).toEqual([
            {
                name: "Form 0 Set 1 Subset 0",
                kind: "curve",
                outline: [flip({ x: 2, y: 0 }), flip({ x: 3, y: 0 })],
                performerIds: ["7", "8"],
            },
        ]);
    });

    it("reads a file from the older release exactly like the same show from the newer one", () => {
        const base = twoMarchersThreeSets();
        const show = {
            ...base,
            sets: [
                { tempo: 120, subsets: [{ counts: 4 }, { counts: 4 }] },
                ...base.sets.slice(1),
            ],
        };
        const older = parseDrlDocument(
            writeDrl({ ...show, olderWriter: true }),
        );
        expect(older.sets.map((s) => [s.name, s.counts])).toEqual([
            ["10", 0],
            ["10A", 4],
            ["11", 4],
            ["12", 4],
        ]);
        expect(older).toEqual(parseDrlDocument(writeDrl(show)));
    });

    it("keeps the size of a floor that isn't a football field, and where everyone stands on it", () => {
        const base = twoMarchersThreeSets();
        const football = parseDrlDocument(writeDrl(base));
        const floor = parseDrlDocument(
            writeDrl({ ...base, floor: { halfWidth: 4, halfDepth: 2.5 } }),
        );
        expect(football.field).toEqual({
            minX: -15,
            maxX: 15,
            minY: -8,
            maxY: 8,
        });
        expect(football.grid.hashesY).toHaveLength(2);
        expect(floor.field).toEqual({
            minX: -4,
            maxX: 4,
            minY: -2.5,
            maxY: 2.5,
        });
        expect(floor.grid.sidelinesY).toEqual([-2.5, 2.5]);
        expect(floor.grid.hashesY).toEqual([]);
        expect(floor.grid.stepInches).toBe(22.5);
        expect(floor.sets).toEqual(football.sets);
    });

    it("takes a file with no usable floor size to be on a football field", () => {
        for (const half of [0, -4, 1e6]) {
            const show = parseDrlDocument(
                writeDrl({
                    ...twoMarchersThreeSets(),
                    floor: { halfWidth: half, halfDepth: half },
                }),
            );
            expect(show.field.maxX).toBe(15);
        }
    });

    it("reads straight-line forms, and the forms and sets after them", () => {
        const base = twoMarchersThreeSets();
        const ends = [
            { x: 2, y: 0 },
            { x: 3, y: 0 },
        ];
        const members = [
            { performerId: "7", at: ends[0]! },
            { performerId: "", at: ends[1]! }, // an open spot
        ];
        const line = { kind: "line" as const, outline: ends, members };
        const show = parseDrlDocument(
            writeDrl({
                ...base,
                olderWriter: true,
                sets: [
                    base.sets[0]!,
                    {
                        tempo: 150,
                        subsets: [
                            {
                                counts: 4,
                                forms: [
                                    { ...line, name: "First line" },
                                    { name: "Curve", outline: ends, members },
                                    { ...line, name: "Second line" },
                                ],
                            },
                        ],
                    },
                    base.sets[2]!,
                ],
            }),
        );
        const outline = ends.map(flip);
        expect(show.sets[1]!.forms).toEqual([
            {
                name: "First line",
                kind: "curve",
                outline,
                performerIds: ["7"],
            },
            { name: "Curve", kind: "curve", outline, performerIds: ["7"] },
            {
                name: "Second line",
                kind: "curve",
                outline,
                performerIds: ["7"],
            },
        ]);
        expect(show.sets.map((s) => s.name)).toEqual(["10", "11", "12"]);
        expect(show.sets[2]!.coordinates["8"]).toEqual(flip({ x: 3, y: 2 }));
    });

    // cspell:disable
    it("reads names written in UTF-8, accents and all", () => {
        const base = twoMarchersThreeSets();
        const names = [
            ["José", "Núñez"],
            ["Zoë", "Brontë"],
            ["Łukasz", "Żak"],
        ];
        const show = parseDrlDocument(
            writeDrlBytes({
                ...base,
                title: "Fantasía Señorial",
                performers: names.map(([firstName, lastName], i) => ({
                    id: String(i + 1),
                    label: `T${i + 1}`,
                    firstName,
                    lastName,
                    keyframes: base.performers[0]!.keyframes,
                })),
            }),
        );
        expect(show.title).toBe("Fantasía Señorial");
        expect(show.performers.map((p) => p.name)).toEqual([
            "José Núñez",
            "Zoë Brontë",
            "Łukasz Żak",
        ]);
    });

    // cspell:enable

    it("keeps everyone else's pages in place when a performer has fewer keyframes than sets", () => {
        const base = twoMarchersThreeSets();
        const short = {
            ...base.performers[0]!,
            keyframes: base.performers[0]!.keyframes.slice(0, 2),
        };
        const show = parseDrlDocument(
            writeDrl({ ...base, performers: [short, base.performers[1]!] }),
        );
        expect(show.sets.map((s) => s.name)).toEqual(["10", "11", "12"]);
        expect(show.sets[2]!.coordinates["8"]).toEqual(flip({ x: 3, y: 2 }));
        expect(show.sets[1]!.coordinates["7"]).toEqual(flip({ x: 2, y: 0 }));
    });
    it("reads facings, animations and equipment changes, each on its count", () => {
        const synth = twoMarchersThreeSets();
        const [t1, t2] = synth.performers;
        // Set 10 is reached on count 0, 11 on 8, 12 on 12
        t1!.keyframes[0] = {
            ...t1!.keyframes[0]!,
            equipment: 1901,
            changes: [
                { atCount: 0, kind: "upper", angle: 0 },
                { atCount: 0, kind: "lower", angle: 0 },
                { atCount: 0, kind: "animation", name: "" },
                { atCount: 2, kind: "animation", name: "Kneel 3" },
                { atCount: 3, kind: "upper", angle: 90 },
                { atCount: 4, kind: "animation", name: "" },
            ],
        };
        // Backwards: walking to the back sideline, facing the audience
        t1!.keyframes[1] = {
            ...t1!.keyframes[1]!,
            equipment: 1902,
            changes: [
                { atCount: 0, kind: "upper", angle: 180, fromTravel: true },
                { atCount: 0, kind: "equipment", id: 1902 },
                { atCount: 1, kind: "animation", name: "Kneel 3" },
            ],
        };
        t1!.keyframes[2] = {
            ...t1!.keyframes[2]!,
            equipment: 2030,
            changes: [{ atCount: 0, kind: "equipment", id: 2030 }],
        };
        // Facing where it walks: the audience's right, then the back
        t2!.keyframes[0] = {
            ...t2!.keyframes[0]!,
            equipment: 1961,
            changes: [
                { atCount: 0, kind: "upper", angle: 0, fromTravel: true },
            ],
        };
        t2!.keyframes[1] = {
            ...t2!.keyframes[1]!,
            changes: [{ atCount: 0, kind: "equipment", id: 2060 }],
        };

        const changes = parseDrlDocument(writeDrl(synth)).changes ?? [];
        const of = (id: string, kind: string) =>
            changes
                .filter((c) => c.performerId === id && c.kind === kind)
                .map(({ performerId: _, kind: __, ...rest }) => rest);
        expect(of("7", "facing")).toEqual([
            { count: 0, degrees: 0 },
            { count: 3, degrees: 90 },
            { count: 8, degrees: 0 },
        ]);
        expect(of("8", "facing")).toEqual([
            { count: 0, degrees: 90 },
            { count: 8, degrees: 180 },
        ]);
        expect(of("7", "animation")).toEqual([
            { count: 2, name: "Kneel 3", until: 4 },
            { count: 9, name: "Kneel 3", until: 12 },
        ]);
        // A flugelhorn after a trumpet is still a horn
        expect(of("7", "equipment")).toEqual([
            { count: 0, carry: "winds", source: "1901" },
            { count: 12, carry: "rifle", source: "2030" },
        ]);
        expect(of("8", "equipment")).toEqual([
            { count: 0, carry: "winds", source: "1961" },
            { count: 8, source: "2060" },
        ]);
        expect(changes.map((c) => c.count)).toEqual(
            [...changes.map((c) => c.count)].sort((a, b) => a - b),
        );
    });
});
