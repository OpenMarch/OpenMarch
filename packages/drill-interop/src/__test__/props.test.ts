import { createHash } from "node:crypto";
import { describe, it, expect } from "vitest";
import {
    discoverMarkers,
    isLikelyPropPosition,
    isLikelyReferenceMarker,
} from "../props";
import { parseDrillPackage } from "../package";
import type { DrillGrid } from "../types";
import {
    dressedShow,
    fileSizedPropsShow,
    followShow,
    lateMarkerShow,
    platformLineShow,
    rigidPropShow,
    spinPropShow,
} from "./threeDzShows";
import { settingsChunk, writeThreeDz, type Synth3dShow } from "./threeDzWriter";

/** The standard high-school sample grid (1.6 steps/unit, front sideline +26.25). */
const SAMPLE_GRID: DrillGrid = {
    border: { minX: -50, minY: -26.25, maxX: 50, maxY: 26.25 },
    stepsPerUnitX: 1.6,
    stepsPerUnitY: 1.6,
    stepInches: 22.5,
    sidelinesY: [-26.25, 26.25],
    hashesY: [-8.75, 8.75],
    yardLinesX: [],
    measurementSystem: "imperial",
};

describe("isLikelyReferenceMarker", () => {
    it("flags sideline and endline ticks", () => {
        expect(isLikelyReferenceMarker({ x: 0, y: 26.25 }, SAMPLE_GRID)).toBe(
            true,
        );
        expect(isLikelyReferenceMarker({ x: -20, y: 26.25 }, SAMPLE_GRID)).toBe(
            true,
        );
        expect(isLikelyReferenceMarker({ x: -50, y: 0 }, SAMPLE_GRID)).toBe(
            true,
        );
    });

    it("flags endline ticks only between the sidelines, or hugging a corner from outside", () => {
        const flags = (y: number) =>
            isLikelyReferenceMarker({ x: 50, y }, SAMPLE_GRID);
        expect(flags(20)).toBe(true);
        expect(flags(26.875)).toBe(true);
        expect(flags(-40)).toBe(false);
        expect(flags(40)).toBe(false);
    });

    it("flags sideline ticks only between the endlines, or hugging a corner from outside", () => {
        const flags = (x: number) =>
            isLikelyReferenceMarker({ x, y: 26.25 }, SAMPLE_GRID);
        expect(flags(40)).toBe(true);
        expect(flags(50.625)).toBe(true);
        expect(flags(-60)).toBe(false);
        expect(flags(60)).toBe(false);
    });

    it("flags center reference dots and near-sideline arcs", () => {
        expect(
            isLikelyReferenceMarker({ x: -3.75, y: 1.25 }, SAMPLE_GRID),
        ).toBe(true);
        expect(
            isLikelyReferenceMarker({ x: -5.2, y: 25.01 }, SAMPLE_GRID),
        ).toBe(true);
    });

    it("does not flag interior prop positions", () => {
        expect(
            isLikelyReferenceMarker({ x: 13.31, y: -6.67 }, SAMPLE_GRID),
        ).toBe(false);
        expect(isLikelyReferenceMarker({ x: -35, y: 8.75 }, SAMPLE_GRID)).toBe(
            false,
        );
        expect(isLikelyPropPosition({ x: 13.31, y: -6.67 }, SAMPLE_GRID)).toBe(
            true,
        );
        expect(isLikelyPropPosition({ x: 5, y: 22.5 }, SAMPLE_GRID)).toBe(
            false,
        );
    });

    it("does not flag a prop parked out on a yard line near a sideline", () => {
        // Yorktown: a prop on the 35, 8 steps inside the front sideline. The
        // yard-number band it used to fall in only ever holds reference ticks
        // within ~14 steps of center; this sits at 24.
        const onThe35 = { x: 15, y: 21.25 };
        expect(isLikelyReferenceMarker(onThe35, SAMPLE_GRID)).toBe(false);
        expect(isLikelyPropPosition(onThe35, SAMPLE_GRID)).toBe(true);
    });

    it("treats a prop staged behind a sideline as a prop", () => {
        // Backdrops and pit equipment legitimately stand off the field. This one
        // is on the 50, three steps in front of the front sideline — where the
        // front ensemble sets up.
        const behindTheLine = { x: 0, y: 28.125 };
        expect(isLikelyReferenceMarker(behindTheLine, SAMPLE_GRID)).toBe(false);
        expect(isLikelyPropPosition(behindTheLine, SAMPLE_GRID)).toBe(true);
    });

    it("admits a prop exactly at the off-field allowance, and none past it", () => {
        // The allowance is 6 steps past the sideline (26.25 + 6/1.6 units).
        // Inclusive, so the boundary itself is a prop.
        expect(isLikelyPropPosition({ x: 0, y: 30 }, SAMPLE_GRID)).toBe(true);
        expect(isLikelyPropPosition({ x: 0, y: 30.01 }, SAMPLE_GRID)).toBe(
            false,
        );
    });

    it("still flags reference ticks that hug a sideline from outside", () => {
        // Show R draws yard-number ticks exactly one step past the line
        // (26.25 + 0.625 units). Geometry, not props.
        expect(isLikelyReferenceMarker({ x: 10, y: 26.875 }, SAMPLE_GRID)).toBe(
            true,
        );
    });

    it("separates an outside tick from an off-field prop by ~2 steps", () => {
        // The whole window: a tick sits 1 step past the line, a staged prop 3.
        // Documented as a test because it is the tightest margin in the
        // classifier — if a show puts a prop 2 steps off a sideline, this is
        // where it will be misread.
        const oneStepOut = { x: 10, y: 26.875 };
        const threeStepsOut = { x: 0, y: 28.125 };
        expect(isLikelyReferenceMarker(oneStepOut, SAMPLE_GRID)).toBe(true);
        expect(isLikelyReferenceMarker(threeStepsOut, SAMPLE_GRID)).toBe(false);
    });
});

describe("discoverMarkers", () => {
    /** One frame per set boundary, all markers static. */
    const framesFor = (
        markers: { id: string; formGroupId?: string; x: number; y: number }[],
    ) =>
        [0, 1].map(() => ({
            records: new Map(
                markers.map((m) => [
                    m.id,
                    {
                        id: m.id,
                        symbol: "X",
                        point: { x: m.x, y: m.y },
                        formGroupId: m.formGroupId,
                    },
                ]),
            ),
        }));

    it("keeps a placed group whole when only some members read as props", () => {
        // A platform line crossing the field: the middle unit lands on the
        // center reference dot's coordinates and the far end runs past the
        // prop-margin band, but all seven were placed as one object.
        const line = [
            { x: -30, y: 21.25 },
            { x: -22.5, y: 16.25 },
            { x: -15, y: 11.25 },
            { x: -7.5, y: 6.25 },
            { x: 0, y: 1.25 },
            { x: 7.5, y: -3.75 },
            { x: 15, y: -8.75 },
        ].map((p, i) => ({ id: String(100 + i), formGroupId: "abc", ...p }));

        const { props } = discoverMarkers(
            framesFor(line),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
        );
        expect(props).toHaveLength(7);
    });

    it("a shape marker on reference geometry is a prop on the field and dropped outside it", () => {
        const markers = [
            { id: "500", x: 0, y: 1.25 }, // center dots, on the field
            { id: "501", x: 0, y: 26.25 }, // on the sideline
            { id: "502", x: 10, y: 26.875 }, // a tick one step outside
        ];
        const { props } = discoverMarkers(
            framesFor(markers),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
            new Set(["500", "501", "502"]),
        );
        expect(props.map((p) => p.id)).toEqual(["500", "501"]);
    });

    it("keeps a shape marker far outside a sideline, where no reference tick stands", () => {
        const markers = [
            { id: "510", x: 0, y: 33 }, // a podium about 11 steps in front, on the 50
            { id: "511", x: 20, y: -33 }, // and one behind the back sideline
            { id: "512", x: 50, y: 40 }, // and one level with an endline
        ];
        const found = (shapeIds: Set<string>) =>
            discoverMarkers(
                framesFor(markers),
                new Set<string>(),
                SAMPLE_GRID,
                [0, 1],
                shapeIds,
            ).props.map((p) => p.id);
        expect(found(new Set(["510", "511", "512"]))).toEqual([
            "510",
            "511",
            "512",
        ]);
        // Position alone still drops them
        expect(found(new Set())).toEqual([]);
    });

    it("keeps a shape marker beside the field, level with a sideline", () => {
        const { props } = discoverMarkers(
            framesFor([{ id: "513", x: 60, y: 26.25 }]),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
            new Set(["513"]),
        );
        expect(props.map((p) => p.id)).toEqual(["513"]);
    });

    it("a prop by its settings alone does not carry its creation group", () => {
        const markers = [
            { id: "600", formGroupId: "g", x: 0, y: 1.25 },
            { id: "601", formGroupId: "g", x: 0, y: 26.25 },
        ];
        const { props } = discoverMarkers(
            framesFor(markers),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
            new Set(["600"]),
        );
        expect(props.map((p) => p.id)).toEqual(["600"]);
    });

    it("a shape marker that reads as a prop by position still carries its group", () => {
        const markers = [
            { id: "700", formGroupId: "h", x: 13.31, y: -6.67 },
            { id: "701", formGroupId: "h", x: 0, y: 26.25 },
        ];
        const { props } = discoverMarkers(
            framesFor(markers),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
            new Set(["700"]),
        );
        expect(props.map((p) => p.id)).toEqual(["700", "701"]);
    });

    it("a supplemental marker with a shape model is a prop", () => {
        const pages = [0, 1].map(() => ({
            records: new Map([
                ["800", { id: "800", symbol: "s", point: { x: 50, y: 40 } }],
            ]),
        }));
        const found = discoverMarkers(
            pages,
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
            new Set(["800"]),
        );
        expect(found.props.map((p) => p.id)).toEqual(["800"]);
        expect(found.supplemental).toEqual([]);
    });

    it("still drops a group where nothing reads as a prop", () => {
        // Sideline ticks placed as one action.
        const ticks = [-20, -17.5, -15, -12.5].map((x, i) => ({
            id: String(200 + i),
            formGroupId: "def",
            x,
            y: 26.25,
        }));

        const { props } = discoverMarkers(
            framesFor(ticks),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
        );
        expect(props).toHaveLength(0);
    });

    it("does not spread a verdict between separate groups", () => {
        const markers = [
            { id: "300", formGroupId: "prop", x: 13.31, y: -6.67 },
            { id: "301", formGroupId: "ref", x: 0, y: 1.25 },
        ];

        const { props } = discoverMarkers(
            framesFor(markers),
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
        );
        expect(props.map((p) => p.id)).toEqual(["300"]);
    });

    it("keeps groups apart whose ids differ only in the second byte", () => {
        // A reference tick on the sideline and a moving prop, ids equal but for byte 1
        const ids = { tick: "0001aabbccddeeff", prop: "0002aabbccddeeff" };
        const pages = [0, 1].map((frame) => ({
            records: new Map([
                [
                    "400",
                    {
                        id: "400",
                        symbol: "X",
                        point: { x: 0, y: 26.25 },
                        formGroupId: ids.tick,
                    },
                ],
                [
                    "401",
                    {
                        id: "401",
                        symbol: "X",
                        point: { x: 13.31 + 6 * frame, y: -6.67 },
                        formGroupId: ids.prop,
                    },
                ],
            ]),
        }));

        const { props } = discoverMarkers(
            pages,
            new Set<string>(),
            SAMPLE_GRID,
            [0, 1],
        );
        expect(props.map((p) => p.id)).toEqual(["401"]);
    });
});

describe("props from the file's settings", () => {
    const read = async (source: Synth3dShow) =>
        parseDrillPackage(await writeThreeDz(source));

    it("a cast member and a non-cast marker with a shape model and a size are props", async () => {
        const show = await read(fileSizedPropsShow());
        expect(show.performers.map((p) => p.id)).toEqual(["1", "2", "3", "4"]);
        expect(show.props.map((p) => p.id).sort()).toEqual(["201", "5"]);
        for (const prop of show.props) {
            expect(prop.propSizeSource).toBe("file");
        }
    });

    it("a cast prop keeps its label, section and color, and gets its size, model and picture", async () => {
        const show = await read(fileSizedPropsShow());
        const prop = show.props.find((p) => p.id === "5")!;
        expect(prop).toMatchObject({
            label: "P1",
            section: "Scenery",
            color: "rgb(0, 128, 255)",
            propModel: 12003,
            propImage: "tree.png",
        });
        expect(prop.propSize!.width).toBeCloseTo(2.667 / 0.625 / 1.6, 6);
        expect(prop.propSize!.height).toBeCloseTo(4 / 0.625 / 1.6, 6);
        expect(prop.propSize!.depth).toBe(0);
    });

    it("a non-cast shape marker on a reference tick outside the field stays dropped", async () => {
        const show = await read(fileSizedPropsShow());
        expect(show.props.map((p) => p.id)).not.toContain("202");
        expect(show.tracks!["202"]).toBeUndefined();
    });

    it("continuity no longer lists the cast prop", async () => {
        const show = await read(fileSizedPropsShow());
        expect(show.continuity).toEqual([
            { text: "Forward march", performerIds: ["1"], setIndex: 1 },
        ]);
    });

    it("a picture the package does not hold is not named", async () => {
        const source = fileSizedPropsShow();
        const show = await read({
            ...source,
            images: source.images!.filter((i) => i.name !== "tree.png"),
        });
        const prop = show.props.find((p) => p.id === "5")!;
        expect(prop).not.toHaveProperty("propImage");
        expect(prop.propSizeSource).toBe("file");
    });

    it("a show whose only VIS2 has a bad record length infers its props as before", async () => {
        const bad = settingsChunk([
            { markerId: "101", model: 12000, size: { a: 1, b: 1, c: 1 } },
        ]);
        bad[2 + 8] = 74;
        const source = rigidPropShow();
        const show = await read({
            ...source,
            extraChunks: [{ tag: "VIS2", payload: bad }],
        });
        const before = await read(source);
        expect(show.notCarried).toEqual(["VIS2"]);
        expect({ ...show, notCarried: undefined }).toEqual(before);
    });
});

describe("a generated show with no settings", () => {
    /** The parse with each picture's bytes as a length and no audio */
    const parse = async (source: Synth3dShow) => {
        const show = await parseDrillPackage(await writeThreeDz(source));
        return {
            ...show,
            images: show.images?.map((i) => ({ ...i, data: i.data.length })),
            surface: show.surface && {
                ...show.surface,
                data: show.surface.data.length,
            },
            audio: undefined,
        };
    };

    /** JSON with every object's keys sorted, so the digest does not depend on key order */
    const canonical = (value: unknown) =>
        JSON.stringify(value, (_, v: unknown) =>
            v && typeof v === "object" && !Array.isArray(v)
                ? Object.fromEntries(
                      Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)),
                  )
                : v,
        );

    // Pinned before the reader read `VIS2`: a show without one must parse exactly as it did. A
    // sha256 of the whole parse, so any change to it fails here.
    it.each([
        [
            "dressedShow",
            dressedShow,
            "a95a7a87dae526f4f8f72954c254fae18c4b1fd16ac75cd4f7c63e7256cc9667",
        ],
        [
            "lateMarkerShow",
            lateMarkerShow,
            "b8f1c142a9835c51a30156686d1c0ae66bef2b1065f357c5a719e1203ad92414",
        ],
        [
            "rigidPropShow",
            rigidPropShow,
            "f93a9c8b374e2a0e109122cb76bc5e5a3f10bfdb91abd959dd4c75be79a5654b",
        ],
        [
            "platformLineShow",
            platformLineShow,
            "9132fddf28289e48b9ef2e28f81bd60d28878c65bc71c832d75ef2ce1f77594c",
        ],
        [
            "spinPropShow",
            spinPropShow,
            "ba4f0f251f8418f53b8d5063d3832e600243661c2467ab1cb6196af3e371e0c0",
        ],
        [
            "followShow",
            followShow,
            "7b3744f6de1b6f460281c56c021a59829b99af7d6aa391ebf7fcd8ff998e3a48",
        ],
    ] as const)(
        "%s parses as it did before settings were read",
        async (_name, build, digest) => {
            // The first set's number and the drill's step were read later than these digests
            const { firstSetNumber: _, grid, ...rest } = await parse(build());
            const { stepInches: __, ...gridBefore } = grid;
            const json = canonical({ ...rest, grid: gridBefore });
            expect(createHash("sha256").update(json).digest("hex")).toBe(
                digest,
            );
        },
    );
});
