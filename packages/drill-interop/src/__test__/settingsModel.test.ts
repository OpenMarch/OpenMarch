import { describe, expect, it } from "vitest";
import type { SettingsRecord } from "../settings";
import {
    DRILL_EQUIPMENT,
    equipmentNameOf,
    equipmentOf,
    propFacts,
    settingsAtStart,
    settingsChanges,
} from "../settingsModel";
import type { DrillPerformerChange } from "../types";

const GRID = { stepsPerUnitX: 1, stepsPerUnitY: 1 };
const panel: SettingsRecord = {
    markerId: "7",
    model: 12003,
    size: { a: 2.667, b: 4, c: 0 },
};

describe("propFacts", () => {
    it("turns a shape model's size into source units: a width, b height, c depth", () => {
        const facts = propFacts(panel, [], GRID)!;
        expect(facts.propSize!.width).toBeCloseTo(4.2672, 3);
        expect(facts.propSize!.height).toBeCloseTo(6.4, 3);
        expect(facts.propSize!.depth).toBe(0);
        expect(facts.propSizeSource).toBe("file");
        expect(facts.propModel).toBe(12003);
    });

    it("divides by the grid's X steps per unit", () => {
        const facts = propFacts(panel, [], {
            stepsPerUnitX: 1.6,
            stepsPerUnitY: 1,
        })!;
        expect(facts.propSize!.width).toBeCloseTo(2.667, 3);
        expect(facts.propSize!.height).toBeCloseTo(4, 3);
    });

    it("converts depth with the grid's Y factor, so the writer's Y conversion gives back the steps", () => {
        const grid = { stepsPerUnitX: 1.6, stepsPerUnitY: 2 };
        const facts = propFacts(
            { ...panel, size: { a: 2, b: 3, c: 1.25 } },
            [],
            grid,
        )!;
        // The .om writer and the desktop importer turn depth back into steps with stepsPerUnitY
        expect(facts.propSize!.depth * grid.stepsPerUnitY).toBeCloseTo(
            1.25 / 0.625,
            6,
        );
        expect(facts.propSize!.width * grid.stepsPerUnitX).toBeCloseTo(
            2 / 0.625,
            6,
        );
        expect(facts.propSize!.height * grid.stepsPerUnitX).toBeCloseTo(
            3 / 0.625,
            6,
        );
    });

    it("turns a prop the file starts turned: its width's angle from its facing", () => {
        // Facing the audience's right (+x): its width runs toward the back (-y), as atan2(dy, dx)
        expect(
            propFacts({ ...panel, facing: Math.PI / 2 }, [], GRID),
        ).toMatchObject({ propAngle: -90 });
        // Facing the back: its width runs the other way
        expect(
            propFacts({ ...panel, facing: Math.PI }, [], GRID)!.propAngle,
        ).toBe(180);
        expect(
            propFacts({ ...panel, facing: (3 * Math.PI) / 2 }, [], GRID)!
                .propAngle,
        ).toBe(90);
    });

    it("leaves a prop that faces the audience, or a facing that follows travel, unturned", () => {
        expect(propFacts({ ...panel, facing: 0 }, [], GRID)).not.toHaveProperty(
            "propAngle",
        );
        expect(propFacts(panel, [], GRID)).not.toHaveProperty("propAngle");
        expect(
            propFacts(
                { ...panel, facing: Math.PI / 2, facingMode: [0, 3] },
                [],
                GRID,
            ),
        ).not.toHaveProperty("propAngle");
    });

    it("is null for a figure", () => {
        expect(propFacts({ ...panel, model: 1000 }, [], GRID)).toBeNull();
    });

    it("is null for a shape model with no size", () => {
        expect(propFacts({ markerId: "7", model: 12003 }, [], GRID)).toBeNull();
    });

    it("names the picture its slot lists, and none for a slot the list lacks", () => {
        const slots = [{ slot: 2, name: "tree.png", kind: 1 }];
        expect(
            propFacts({ ...panel, pictureSlot: 2 }, slots, GRID)!.propImage,
        ).toBe("tree.png");
        const missing = propFacts({ ...panel, pictureSlot: 3 }, slots, GRID)!;
        expect(missing).not.toHaveProperty("propImage");
    });
});

describe("settingsAtStart", () => {
    it("is empty when the file has no settings", () => {
        expect(settingsAtStart(undefined).size).toBe(0);
    });

    it("takes the first chunk's record, not a later model change", () => {
        const start = settingsAtStart([
            { count: 0, records: [panel] },
            { count: 5, records: [{ markerId: "7", model: 1000 }] },
        ]);
        expect(start.get("7")).toEqual(panel);
    });

    it("takes a marker that first appears later from its first record with a model", () => {
        const late: SettingsRecord = {
            markerId: "9",
            model: 12006,
            size: { a: 1, b: 1, c: 1 },
        };
        const start = settingsAtStart([
            { count: 0, records: [panel] },
            { count: 3, records: [{ markerId: "9", facing: 1 }] },
            { count: 4, records: [late] },
            { count: 6, records: [{ markerId: "9", model: 1001 }] },
        ]);
        expect(start.get("9")).toEqual(late);
    });

    it("takes each marker's first record with a model when the count-0 chunk was rejected", () => {
        // The first chunk read is a later delta: its records are not the start
        const start = settingsAtStart([
            { count: 4, records: [{ markerId: "7", facing: 1 }] },
            { count: 6, records: [{ markerId: "7", model: 1001 }] },
        ]);
        expect(start.get("7")).toEqual({ markerId: "7", model: 1001 });
    });
});

describe("settingsChanges", () => {
    const figure = (markerId: string, more: Partial<SettingsRecord> = {}) => ({
        markerId,
        model: 1000,
        visual: 0,
        equipment: { category: 1, id: 1 },
        style: 1,
        facingMode: [257, 258] as [number, number],
        facing: 0,
        ...more,
    });
    const opts = (
        more: Partial<Parameters<typeof settingsChanges>[1]> = {},
    ): Parameters<typeof settingsChanges>[1] => ({
        performerIds: new Set(["1", "2"]),
        travelDegrees: () => null,
        setCounts: [0, 16, 32],
        ...more,
    });
    const ofKind = (
        changes: DrillPerformerChange[],
        kind: DrillPerformerChange["kind"],
    ) => changes.filter((c) => c.kind === kind);

    it("gives the state at count 0, then a half turn at count 8", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                { count: 8, records: [{ markerId: "1", facing: Math.PI }] },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(changes).toEqual([
            { kind: "facing", performerId: "1", count: 0, degrees: 0 },
            {
                kind: "equipment",
                performerId: "1",
                count: 0,
                carry: "none",
                source: "1:1",
            },
            { kind: "facing", performerId: "1", count: 8, degrees: 180 },
        ]);
    });

    it("emits nothing for an unchanged delta or one that restates the facing in force", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1", { facing: Math.PI / 2 })] },
                { count: 4, records: [{ markerId: "1" }] },
                {
                    count: 6,
                    records: [{ markerId: "1", facing: Math.PI / 2 + 1e-6 }],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(changes.filter((c) => c.count > 0)).toEqual([]);
        expect(ofKind(changes, "facing")).toEqual([
            { kind: "facing", performerId: "1", count: 0, degrees: 90 },
        ]);
    });

    it("lands a negative counts byte |N| earlier, but never on count 0 or on or before the change before", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                {
                    count: 1,
                    records: [
                        { markerId: "1", facing: Math.PI, facingCounts: 3 },
                    ],
                },
                {
                    count: 32,
                    records: [{ markerId: "1", facing: 0, facingCounts: -3 }],
                },
                {
                    count: 34,
                    records: [
                        {
                            markerId: "1",
                            facing: (3 * Math.PI) / 2,
                            facingCounts: -40,
                        },
                    ],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        const facings = ofKind(changes, "facing").map((c) => [
            c.count,
            c.kind === "facing" && c.degrees,
        ]);
        // One state at count 0; -40 at 34 lands just after the change at 29, not on count 0
        expect(facings).toEqual([
            [0, 0],
            [1, 180],
            [29, 0],
            [30, 270],
        ]);
        expect(facings.filter(([count]) => count === 0)).toHaveLength(1);
        expect(facings.at(-1)![1]).toBe(270);
    });

    it("lands a performer's first change after count 0 no earlier than count 1", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                {
                    count: 3,
                    records: [
                        { markerId: "2", facing: Math.PI, facingCounts: -9 },
                    ],
                },
            ],
            opts(),
        );
        expect(ofKind(changes, "facing")).toEqual([
            { kind: "facing", performerId: "1", count: 0, degrees: 0 },
            { kind: "facing", performerId: "2", count: 1, degrees: 180 },
        ]);
    });

    it("keeps one count-0 change, strictly increasing counts and the last record's value for any mix of counts bytes", () => {
        // [record count, facing in quarter turns, counts byte, style]
        const sequences: [number, number, number | undefined, number][][] = [
            [
                [4, 1, -8, 2],
                [6, 2, -1, 3],
                [7, 3, -20, 1],
                [12, 0, 4, 2],
            ],
            [
                [1, 2, -1, 3],
                [2, 1, -2, 2],
                [3, 3, -3, 3],
            ],
            [
                [16, 1, -16, 2],
                [16, 2, -2, 3],
                [17, 3, 2, 4],
                [40, 0, -30, 1],
                [41, 2, -100, 5],
            ],
            [
                [8, 2, undefined, 2],
                [9, 1, -1, 2],
                [10, 2, -5, 9],
            ],
        ];
        for (const sequence of sequences) {
            const settings = [
                { count: 0, records: [figure("1")] },
                ...sequence.map(([count, quarter, counts, style]) => ({
                    count,
                    records: [
                        {
                            markerId: "1",
                            facing: (quarter * Math.PI) / 2,
                            facingCounts: counts,
                            style,
                            styleCounts: counts,
                        },
                    ],
                })),
            ];
            const changes = settingsChanges(
                settings,
                opts({ performerIds: new Set(["1"]) }),
            );
            const last = sequence.at(-1)!;
            for (const [kind, final] of [
                ["facing", last[1] * 90],
                ["style", String(last[3])],
            ] as const) {
                const of = ofKind(changes, kind);
                const counts = of.map((c) => c.count);
                expect(counts.filter((c) => c === 0).length).toBeLessThan(2);
                counts
                    .slice(1)
                    .forEach((c, k) => expect(c).toBeGreaterThan(counts[k]!));
                const value = (c: DrillPerformerChange) =>
                    c.kind === "facing"
                        ? c.degrees
                        : c.kind === "style"
                          ? c.source
                          : undefined;
                expect(value(of.at(-1)!)).toBe(final);
            }
            expect(
                ofKind(changes, "facing").filter((c) => c.count === 0),
            ).toHaveLength(1);
        }
    });

    it("takes a follow-travel facing's direction at the count it lands on", () => {
        const travel = (_id: string, count: number) => (count < 16 ? 90 : 180);
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                {
                    count: 18,
                    records: [
                        {
                            markerId: "1",
                            facingMode: [0, 3],
                            facing: 1.4,
                            facingCounts: -4,
                        },
                    ],
                },
            ],
            opts({ performerIds: new Set(["1"]), travelDegrees: travel }),
        );
        expect(ofKind(changes, "facing").at(-1)).toEqual({
            kind: "facing",
            performerId: "1",
            count: 14,
            degrees: 90,
        });
    });

    it("rounds to a tenth of a degree and treats a free-angle mode as absolute", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        figure("1", { facingMode: [257, 259], facing: 1 }),
                    ],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(ofKind(changes, "facing")).toEqual([
            { kind: "facing", performerId: "1", count: 0, degrees: 57.3 },
        ]);
    });

    it("resolves a mode that follows travel from the move's direction, and skips it with no travel", () => {
        const travel = (id: string, count: number) =>
            id === "1" && count < 16 ? 90 : null;
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1"), figure("2")] },
                {
                    count: 4,
                    records: [
                        { markerId: "1", facingMode: [0, 3], facing: 1.4 },
                        { markerId: "2", facingMode: [0, 3], facing: 1.4 },
                    ],
                },
                {
                    count: 8,
                    records: [
                        { markerId: "1", facingMode: [13, 1], facing: 4.6 },
                    ],
                },
                {
                    count: 20,
                    records: [{ markerId: "1", facing: 0.2 }],
                },
            ],
            opts({ travelDegrees: travel }),
        );
        expect(
            ofKind(changes, "facing")
                .filter((c) => c.count > 0)
                .map((c) => [
                    c.performerId,
                    c.count,
                    c.kind === "facing" && c.degrees,
                ]),
        ).toEqual([
            ["1", 4, 90],
            ["1", 8, 270],
        ]);
    });

    it("maps equipment ids to carries and instruments and names the source", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        figure("1", { equipment: { category: 3, id: 3001 } }),
                        figure("2", { equipment: { category: 5, id: 5002 } }),
                    ],
                },
                {
                    count: 16,
                    records: [
                        { markerId: "1", equipment: { category: 4, id: 4002 } },
                        { markerId: "2", equipment: { category: 2, id: 2001 } },
                    ],
                },
            ],
            opts(),
        );
        expect(ofKind(changes, "equipment")).toEqual([
            {
                kind: "equipment",
                performerId: "1",
                count: 0,
                carry: "winds",
                instrument: "baritone",
                source: "3:3001",
            },
            {
                kind: "equipment",
                performerId: "2",
                count: 0,
                carry: "flag",
                instrument: "flag",
                source: "5:5002",
            },
            {
                kind: "equipment",
                performerId: "1",
                count: 16,
                carry: "battery",
                instrument: "bass drum",
                source: "4:4002",
            },
            {
                kind: "equipment",
                performerId: "2",
                count: 16,
                carry: "winds",
                instrument: "piccolo",
                source: "2:2001",
            },
        ]);
    });

    it("tells the guard's flags, rifles and sabres apart by the id's thousands", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        figure("1", { equipment: { category: 5, id: 5000 } }),
                    ],
                },
                {
                    count: 4,
                    records: [
                        { markerId: "1", equipment: { category: 5, id: 6000 } },
                    ],
                },
                {
                    count: 8,
                    records: [
                        { markerId: "1", equipment: { category: 0, id: 7000 } },
                    ],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(
            ofKind(changes, "equipment").map(
                (c) =>
                    c.kind === "equipment" && [c.count, c.carry, c.instrument],
            ),
        ).toEqual([
            [0, "flag", "flag"],
            [4, "rifle", "rifle"],
            [8, "sabre", "sabre"],
        ]);
    });

    it("tells batons, air blades, drum major batons and the small guard props from flags, rifles and sabres", () => {
        const ids = [5014, 6002, 7002, 5024, 5025, 5027, 5026, 6001, 7001];
        const changes = settingsChanges(
            ids.map((id, i) => ({
                count: i * 4,
                records: [
                    i === 0
                        ? figure("1", { equipment: { category: 5, id } })
                        : { markerId: "1", equipment: { category: 5, id } },
                ],
            })),
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(
            ofKind(changes, "equipment").map(
                (c) =>
                    c.kind === "equipment" && [
                        c.source,
                        c.carry,
                        c.instrument,
                        equipmentNameOf(c.source),
                    ],
            ),
        ).toEqual([
            // A baton has a section (the twirlers) but no Equipment cue
            ["5:5014", undefined, "baton", "baton"],
            ["5:6002", undefined, undefined, "air blade"],
            ["5:7002", undefined, "drum major baton", "drum major baton"],
            ["5:5024", undefined, undefined, "small sphere"],
            ["5:5025", undefined, undefined, "small prism"],
            ["5:5027", undefined, undefined, "small box"],
            ["5:5026", "flag", "flag", "flag"],
            ["5:6001", "rifle", "rifle", "rifle"],
            ["5:7001", "sabre", "sabre", "sabre"],
        ]);
    });

    it("reads every equipment id from the source application's asset index, and nothing else", () => {
        const known = (category: number, id: number) =>
            equipmentOf({ category, id });
        expect(known(2, 2001)).toMatchObject({ instrument: "piccolo" });
        expect(known(3, 3002)).toMatchObject({ instrument: "tuba" });
        expect(known(3, 3004)).toMatchObject({ instrument: "tuba" });
        expect(equipmentNameOf("3:3002")).toBe("contra");
        expect(equipmentNameOf("3:3004")).toBe("sousaphone");
        // No French horn section: a horn all the same
        expect(known(3, 3006)).toEqual({ carry: "winds", source: "3:3006" });
        expect(equipmentNameOf("3:3006")).toBe("French horn");
        expect(known(4, 4007)).toMatchObject({ instrument: "cymbals" });
        expect(known(4, 4008)).toEqual({ carry: "battery", source: "4:4008" });
        expect(equipmentNameOf("4:4008")).toBe("marching xylophone");
        expect(known(4, 4009)).toMatchObject({ instrument: "snare" });
        expect(known(1, 1)).toEqual({ carry: "none", source: "1:1" });
        // Ids the index doesn't list, or listed under another category, are unknown
        for (const [category, id] of [
            [4, 4010],
            [5, 5500],
            [5, 6004],
            [1, 2],
            [2, 3000],
        ] as const) {
            expect(known(category, id)).toEqual({
                source: `${category}:${id}`,
            });
            expect(equipmentNameOf(`${category}:${id}`)).toBeUndefined();
        }
        expect(DRILL_EQUIPMENT).toHaveLength(61);
        expect(new Set(DRILL_EQUIPMENT.map((e) => e.id)).size).toBe(61);
    });

    it("emits a switch between two instruments of one carry, but not between two ids of one instrument", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        figure("1", { equipment: { category: 3, id: 3001 } }),
                        figure("2", { equipment: { category: 5, id: 5000 } }),
                    ],
                },
                {
                    count: 4,
                    records: [
                        { markerId: "1", equipment: { category: 3, id: 3005 } },
                        { markerId: "2", equipment: { category: 5, id: 5019 } },
                    ],
                },
            ],
            opts(),
        );
        expect(
            ofKind(changes, "equipment").map(
                (c) =>
                    c.kind === "equipment" && [
                        c.performerId,
                        c.count,
                        c.instrument,
                    ],
            ),
        ).toEqual([
            ["1", 0, "baritone"],
            ["2", 0, "flag"],
            ["1", 4, "trombone"],
        ]);
    });

    it("plays a visual until the end of its move, or until a change back to visual 0", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1"), figure("2")] },
                {
                    count: 4,
                    records: [
                        { markerId: "1", visual: 5, visualCounts: 2 },
                        { markerId: "2", visual: 9, visualCounts: 0 },
                    ],
                },
                {
                    count: 10,
                    records: [{ markerId: "2", visual: 0, visualCounts: 0 }],
                },
            ],
            opts(),
        );
        expect(ofKind(changes, "animation")).toEqual([
            {
                kind: "animation",
                performerId: "1",
                count: 4,
                name: "visual 5",
                until: 16,
            },
            {
                kind: "animation",
                performerId: "2",
                count: 4,
                name: "visual 9",
                until: 10,
            },
        ]);
    });

    it("gives a march style at the start only when it is not the show's commonest, then each change", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        figure("1", { style: 1 }),
                        figure("2", { style: 1 }),
                        figure("3", { style: 1000 }),
                    ],
                },
                {
                    count: 12,
                    records: [
                        { markerId: "1", style: 3, styleCounts: -4 },
                        { markerId: "2", style: 1, styleCounts: 2 },
                    ],
                },
            ],
            opts({ performerIds: new Set(["1", "2", "3"]) }),
        );
        expect(ofKind(changes, "style")).toEqual([
            { kind: "style", performerId: "3", count: 0, source: "1000" },
            { kind: "style", performerId: "1", count: 8, source: "3" },
        ]);
    });

    it("leaves a category-0 equipment delta with an id of 8000 or above unknown, and reads a flag's id as a flag", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                {
                    count: 8,
                    records: [
                        { markerId: "1", equipment: { category: 0, id: 8003 } },
                    ],
                },
                {
                    count: 12,
                    records: [
                        { markerId: "1", equipment: { category: 0, id: 5004 } },
                    ],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(ofKind(changes, "equipment").slice(1)).toEqual([
            { kind: "equipment", performerId: "1", count: 8, source: "0:8003" },
            {
                kind: "equipment",
                performerId: "1",
                count: 12,
                carry: "flag",
                instrument: "flag",
                source: "5:5004",
            },
        ]);
    });

    it("plays a restated visual once, ending where it would have", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                {
                    count: 4,
                    records: [{ markerId: "1", visual: 5, visualCounts: 0 }],
                },
                {
                    count: 8,
                    records: [{ markerId: "1", visual: 5, visualCounts: 2 }],
                },
                {
                    count: 10,
                    records: [{ markerId: "1", visual: 0, visualCounts: 0 }],
                },
            ],
            opts({ performerIds: new Set(["1"]) }),
        );
        expect(ofKind(changes, "animation")).toEqual([
            {
                kind: "animation",
                performerId: "1",
                count: 4,
                name: "visual 5",
                until: 10,
            },
        ]);
    });

    it("reads a later style 0 with a counts byte as unchanged unless 0 is a style at count 0", () => {
        const delta = {
            count: 8,
            records: [{ markerId: "1", style: 0, styleCounts: 0 }],
        };
        const without = settingsChanges(
            [{ count: 0, records: [figure("1"), figure("2")] }, delta],
            opts(),
        );
        expect(ofKind(without, "style")).toEqual([]);
        const withZero = settingsChanges(
            [
                {
                    count: 0,
                    records: [figure("1"), figure("2", { style: 0 })],
                },
                delta,
            ],
            opts(),
        );
        expect(ofKind(withZero, "style")).toEqual([
            { kind: "style", performerId: "2", count: 0, source: "0" },
            { kind: "style", performerId: "1", count: 8, source: "0" },
        ]);
    });

    it("compares a performer who appears after count 0 with the show's commonest style", () => {
        const changes = settingsChanges(
            [
                { count: 0, records: [figure("1")] },
                { count: 4, records: [figure("2"), figure("3", { style: 7 })] },
            ],
            opts({ performerIds: new Set(["1", "2", "3"]) }),
        );
        expect(ofKind(changes, "style")).toEqual([
            { kind: "style", performerId: "3", count: 4, source: "7" },
        ]);
    });

    it("gives nothing for a marker that is not a performer", () => {
        const changes = settingsChanges(
            [
                {
                    count: 0,
                    records: [
                        {
                            markerId: "7",
                            model: 12003,
                            size: { a: 1, b: 1, c: 0 },
                            facing: 1,
                            equipment: { category: 1, id: 1 },
                        },
                    ],
                },
                {
                    count: 4,
                    records: [{ markerId: "7", facing: 2, visual: 4 }],
                },
            ],
            opts(),
        );
        expect(changes).toEqual([]);
    });
});
