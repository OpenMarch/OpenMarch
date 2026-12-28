import { describe, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { asc, eq, sql } from "drizzle-orm";
import {
    checkExactPath,
    compileCues,
    createResolver,
    cueValueAt,
    exactPointAt,
    generatePageNames,
    TICKS_PER_BEAT,
    type ExactPath,
    type Resolver,
} from "@openmarch/core";
import {
    followGroups,
    frontSidelineUnits,
    parseDrillPackage,
    parseDrlDocument,
    type DrillPath,
    type DrillPoint,
    type DrillShow,
} from "@openmarch/drill-interop";
// Generated test shows, reached by path: the package entry does not export its test helpers
import {
    ALL_SHOWS,
    dressedShow,
    fileSizedPropsShow,
    followTailHoldShow,
    midHoldShow,
    rigidPropShow,
    spinPropShow,
    straightShow,
    supplementalFollowShow,
} from "../../../../../packages/drill-interop/src/__test__/threeDzShows";
import {
    writeThreeDz,
    type Synth3dShow,
} from "../../../../../packages/drill-interop/src/__test__/threeDzWriter";
import { twoMarchersThreeSets } from "../../../../../packages/drill-interop/src/__test__/drlShows";
import { writeDrl } from "../../../../../packages/drill-interop/src/__test__/drlWriter";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { EXACT_PATH_USER_VERSION } from "@om-electron/database/fileVersion";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import {
    pageNumberingInTransaction,
    readPageGrid,
} from "@/db-functions/timelineRipple";
import { readTimelineTables } from "@/timeline/timelineRows";
import { getCues } from "@/db-functions/cues";
import { setLocked } from "@/db-functions/lockedItems";
import { propTurns } from "@/items/propTurns";
import { compileShowCues } from "@/cues/showCues";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import { createSectionAppearances } from "@/db-functions/sectionAppearance";
import {
    CURVE_TOLERANCE_STEPS,
    paceDeviation,
    planDrillImport,
    type DrillImportPlan,
    type DrillImportNotice,
} from "../planDrillImport";
import { writeDrillImportInTransaction } from "../writeDrillImport";
import { importDrillShow, readDrillFile } from "../importDrill";
import {
    addDrillToShow,
    appendDrillInTransaction,
    planDrillAppendInTransaction,
} from "../appendDrillImport";
import { indoorFloorTemplate } from "@/global/classes/fieldTemplates/indoorFloors";
import type { PropPictureModelDeps } from "../drillPropPictures";
import type {
    ImportedModel,
    ModelSidecar,
} from "@/showAssets/modelImport/types";
import { pngHeaderOnly } from "@/showAssets/modelImport/__test__/fixtures";

const STEPS_PER_UNIT = 120 / 22.5;

const grid: DrillShow["grid"] = {
    border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
    stepsPerUnitX: STEPS_PER_UNIT,
    stepsPerUnitY: STEPS_PER_UNIT,
    stepInches: 22.5,
    sidelinesY: [-8, 8],
    hashesY: [-2.67, 2.67],
    yardLinesX: [],
    measurementSystem: "imperial",
};

const line = (pts: [number, number][]): DrillPath => ({
    from: { x: pts[0]![0], y: pts[0]![1] },
    segments: pts.slice(1).map(([x, y], i, all) => ({
        kind: "line" as const,
        to: { x, y },
        at: (i + 1) / all.length,
    })),
});

/**
 * A made-up show: three in a line follow the leader around a corner, one walks a curve and then
 * a subset, and a prop stands still.
 */
function syntheticShow(): DrillShow {
    const performer = (id: string, prefix: string, order: number) => ({
        id,
        label: `${prefix}${order}`,
        drill_prefix: prefix,
        drill_order: order,
        section: "Trumpet",
    });
    const ftlPaths = {
        t1: line([
            [0, 0],
            [1, 0],
            [2, 0],
        ]),
        t2: line([
            [1, 0],
            [2, 0],
            [3, 0],
        ]),
        t3: line([
            [2, 0],
            [3, 0],
            [3, 1],
        ]),
    };
    const start: Record<string, DrillPoint> = {
        t1: { x: 0, y: 0 },
        t2: { x: 1, y: 0 },
        t3: { x: 2, y: 0 },
        c1: { x: -6, y: -2 },
        p1: { x: 0, y: 6 },
    };
    const curve: DrillPath = {
        from: { x: -6, y: -2 },
        segments: [
            {
                kind: "cubic",
                c1: { x: -6, y: 0 },
                c2: { x: -2, y: 0 },
                to: { x: -2, y: -2 },
                at: 1,
            },
        ],
    };
    const set2 = {
        t1: { x: 2, y: 0 },
        t2: { x: 3, y: 0 },
        t3: { x: 3, y: 1 },
        c1: { x: -2, y: -2 },
        p1: { x: 0, y: 6 },
    };
    return {
        title: "Synthetic",
        performers: [
            performer("t1", "T", 1),
            performer("t2", "T", 2),
            performer("t3", "T", 3),
            { ...performer("c1", "C", 1), section: "Clarinet" },
        ],
        props: [
            {
                id: "p1",
                label: "1",
                drill_prefix: "",
                drill_order: 1,
                color: "rgb(255, 0, 0)",
                propSize: { width: 1, depth: 0.1, height: 0.5 },
            },
        ],
        supplemental: [],
        sets: [
            {
                name: "1",
                startCount: 0,
                counts: 0,
                isSubset: false,
                coordinates: start,
            },
            {
                name: "2",
                startCount: 8,
                counts: 8,
                isSubset: false,
                tempo: 120,
                notes: "Ms 1-2",
                coordinates: set2,
                paths: { ...ftlPaths, c1: curve },
                followTheLeader: followGroups(ftlPaths, start),
            },
            {
                name: "2A",
                startCount: 12,
                counts: 4,
                isSubset: true,
                tempo: 120,
                coordinates: { ...set2, c1: { x: -2, y: 1 } },
            },
        ],
        field: grid.border,
        grid,
        totalCounts: 16,
        trailingCounts: 4,
    };
}

async function importShow(db: DbConnection, show: DrillShow) {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    const plan = planDrillImport(show, {
        centerFront: [
            field.centerFrontPoint.xPixels,
            field.centerFrontPoint.yPixels,
        ],
        pixelsPerStep: field.pixelsPerStep,
        stepSizeInches: field.stepSizeInches,
        // as the import does: pages numbered from the drill's first set
        pageNumberOffset: parseInt(show.sets[0]!.name, 10) || 0,
    });
    const result = await transactionWithHistory(db, "importDrill", (tx) =>
        writeDrillImportInTransaction(tx, plan),
    );
    const resolver = createResolver((await readTimelineTables(db)).snapshot);
    const toCanvas = (p: DrillPoint): [number, number] => [
        field.centerFrontPoint.xPixels +
            p.x * STEPS_PER_UNIT * field.pixelsPerStep,
        field.centerFrontPoint.yPixels -
            (8 - p.y) * STEPS_PER_UNIT * field.pixelsPerStep,
    ];
    return { plan, result, resolver, toCanvas, pps: field.pixelsPerStep };
}

/** Where a drill path's walker is at share `f` of the move (even pace within a segment). */
function pathAt(path: DrillPath, f: number): DrillPoint {
    let from = path.from;
    let prevAt = 0;
    for (const s of path.segments) {
        if (f <= s.at + 1e-12) {
            const u = s.at > prevAt ? (f - prevAt) / (s.at - prevAt) : 1;
            if (s.kind === "line") {
                return {
                    x: from.x + (s.to.x - from.x) * u,
                    y: from.y + (s.to.y - from.y) * u,
                };
            }
            // even pace by length along the cubic
            const N = 4096;
            const pts: DrillPoint[] = [];
            const len = [0];
            for (let i = 0; i <= N; i++) {
                const t = i / N;
                const v = 1 - t;
                pts.push({
                    x:
                        v * v * v * from.x +
                        3 * v * v * t * s.c1.x +
                        3 * v * t * t * s.c2.x +
                        t * t * t * s.to.x,
                    y:
                        v * v * v * from.y +
                        3 * v * v * t * s.c1.y +
                        3 * v * t * t * s.c2.y +
                        t * t * t * s.to.y,
                });
                if (i > 0)
                    len.push(
                        len[i - 1]! +
                            Math.hypot(
                                pts[i]!.x - pts[i - 1]!.x,
                                pts[i]!.y - pts[i - 1]!.y,
                            ),
                    );
            }
            const target = u * len[N]!;
            let j = 1;
            while (j < N && len[j]! < target) j++;
            const span = len[j]! - len[j - 1]!;
            const g = span > 0 ? (target - len[j - 1]!) / span : 0;
            return {
                x: pts[j - 1]!.x + (pts[j]!.x - pts[j - 1]!.x) * g,
                y: pts[j - 1]!.y + (pts[j]!.y - pts[j - 1]!.y) * g,
            };
        }
        from = s.to;
        prevAt = s.at;
    }
    return from;
}

const stepsApart = (a: readonly number[], b: readonly number[], pps: number) =>
    Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) / pps;

/** Largest gap (steps) between each page's spots and where the resolver puts everyone. */
function worstSpotGap(
    plan: DrillImportPlan,
    resolver: Resolver,
    ids: Map<string, number>,
    pps: number,
) {
    let worst = 0;
    for (const page of plan.pages) {
        for (const [key, spot] of page.spots) {
            const at = resolver.positionAt(ids.get(key)!, page.endBeat);
            worst = Math.max(worst, stepsApart(at, spot, pps));
        }
    }
    return worst;
}

/** Facings, a kneel, a squat with no cue, and equipment for {@link syntheticShow}'s performers */
function withChanges(): DrillShow["changes"] {
    return [
        { kind: "facing", performerId: "t1", count: 0, degrees: 0 },
        { kind: "facing", performerId: "t2", count: 0, degrees: 180 },
        {
            kind: "equipment",
            performerId: "c1",
            count: 0,
            carry: "winds",
            source: "1930",
        },
        {
            kind: "animation",
            performerId: "t3",
            count: 2,
            name: "Kneel 3",
            until: 6,
        },
        { kind: "facing", performerId: "t1", count: 3, degrees: 180 },
        { kind: "facing", performerId: "t2", count: 3, degrees: 180 },
        {
            kind: "animation",
            performerId: "t3",
            count: 7,
            name: "Squat Right",
            until: 8,
        },
        { kind: "facing", performerId: "c1", count: 9, degrees: 45 },
        {
            kind: "equipment",
            performerId: "t1",
            count: 10,
            carry: "rifle",
            source: "2030",
        },
        { kind: "equipment", performerId: "t2", count: 10, source: "2060" },
    ];
}

/** Each stored cue as "beat-ordinal type value performers", its settings and its length */
async function cuesByBeat(db: DbConnection, ids: Map<string, number>) {
    const beats = await db
        .select({ id: schema.beats.id, position: schema.beats.position })
        .from(schema.beats)
        .all();
    const ordinal = new Map(
        [...beats]
            .sort((a, b) => a.position - b.position || a.id - b.id)
            .map((b, i) => [b.id, i]),
    );
    const keyOf = new Map([...ids].map(([k, id]) => [id, k]));
    return (await getCues({ db }))
        .map((c) => ({
            beat: ordinal.get(c.beatId)!,
            row: [
                `${ordinal.get(c.beatId)} ${c.type} ${c.value} ${c.marcherIds.map((m) => keyOf.get(m) ?? m).join(",")}`,
                Object.keys(c.settings).length > 0 ? c.settings : null,
                c.length,
            ],
        }))
        .sort((a, b) => a.beat - b.beat)
        .map((c) => c.row);
}

/** Each prop's outline rows (its first and every turn) by its marcher id: type, width, depth */
async function outlinesOf(db: DbConnection) {
    const items = await db.select().from(schema.items).all();
    const marcherOf = new Map(items.map((i) => [i.id, i.marcher_id]));
    const out = new Map<number, [string, number, number][]>();
    for (const g of await db.select().from(schema.item_geometry).all()) {
        const id = marcherOf.get(g.item_id)!;
        out.set(id, [
            ...(out.get(id) ?? []),
            [g.outline_type, g.width, g.depth],
        ]);
    }
    return out;
}

/** Each prop's turn at beat `position`, by its marcher id, as the field draws it. */
async function turnsAt(db: DbConnection, position: number) {
    const beats = await db
        .select()
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    const items = await db.select().from(schema.items).all();
    // A prop's turn is its Facing cue, read as the field reads it
    const turns = propTurns(
        beats.map((b) => ({ id: b.id, duration: b.duration })),
        await getCues({ db }),
        items.filter((i) => i.kind === "prop").map((i) => i.marcher_id),
    );
    return new Map([...turns].map(([id, at]) => [id, at(position)]));
}

const generatedShow = async (synth: Synth3dShow) =>
    parseDrillPackage(await writeThreeDz(synth));

/**
 * Stand-ins for making prop pictures into models: any picture decodes as a small opaque one, the
 * model import takes every box (the real one runs in `drillPropPictures.test.ts`: it needs Node's
 * streams, which this environment lacks), and storing a model gives `value`. Records the files
 * imported.
 */
function pictureDeps(value: string): PropPictureModelDeps & {
    imported: string[];
} {
    const imported: string[] = [];
    return {
        imported,
        codec: {
            async decode() {
                return {
                    width: 4,
                    height: 2,
                    seeThrough: async () => false,
                    encode: async () => pngHeaderOnly(4, 2),
                    close() {},
                };
            },
        },
        async importModel(files) {
            imported.push(...files.map((f) => f.name));
            return {
                ok: true,
                report: {
                    cantImport: [],
                    needsChoice: [],
                    fixedForYou: [],
                    notes: [],
                },
                model: {
                    name: files[0]!.name,
                    parts: {
                        model: files[0]!.bytes,
                        distant: files[0]!.bytes,
                        thumbnail: new Uint8Array(),
                    },
                    sidecar: {} as ModelSidecar,
                    credits: null,
                } as ImportedModel,
            };
        },
        save: async () => value,
    };
}

/** Stands for counts 0-2, walks 3 units east over counts 2-6, stands for counts 6-8 */
const HOLD_THEN_WALK: DrillPath = {
    from: { x: 0, y: -4 },
    segments: [
        { kind: "line", to: { x: 0, y: -4 }, at: 0.25 },
        { kind: "line", to: { x: 3, y: -4 }, at: 0.75 },
        { kind: "line", to: { x: 3, y: -4 }, at: 1 },
    ],
};

/** `base` with one more trumpet, H1 (`h`), who walks {@link HOLD_THEN_WALK} over set 2 */
function withHoldingMarcher(base: DrillShow): DrillShow {
    return {
        ...base,
        performers: [
            ...base.performers,
            {
                id: "h",
                label: "H1",
                drill_prefix: "H",
                drill_order: 1,
                section: "Trumpet",
            },
        ],
        sets: base.sets.map((set, i) => ({
            ...set,
            coordinates: {
                ...set.coordinates,
                h: i === 0 ? { x: 0, y: -4 } : { x: 3, y: -4 },
            },
            ...(i === 1 ? { paths: { ...set.paths, h: HOLD_THEN_WALK } } : {}),
        })),
    };
}

/** Every exact path stored, by route id */
async function exactPathRows(db: DbConnection): Promise<ExactPath[]> {
    return (
        await db
            .select()
            .from(schema.timeline_routes)
            .orderBy(asc(schema.timeline_routes.id))
            .all()
    ).flatMap((r) =>
        r.exact_path === null ? [] : [JSON.parse(r.exact_path) as ExactPath],
    );
}

const newerVersion = (notices: readonly DrillImportNotice[]) =>
    notices.filter((n) => n.kind === "newerVersionNeeded");

async function userVersion(db: DbConnection): Promise<number> {
    const row = (await db.get(
        sql`SELECT user_version AS v FROM pragma_user_version`,
    )) as { v: number } | unknown[];
    return Number(Array.isArray(row) ? row[0] : row.v);
}

/** The planner's mapping for `show` on the open show's field: source units to canvas pixels */
async function canvasOf(db: DbConnection, show: DrillShow) {
    const field = await getFieldPropertiesInTransaction({ tx: db });
    const front = frontSidelineUnits(show.grid);
    const toFieldSteps = 22.5 / field.stepSizeInches;
    const toCanvas = (p: DrillPoint): [number, number] => [
        field.centerFrontPoint.xPixels +
            p.x * show.grid.stepsPerUnitX * toFieldSteps * field.pixelsPerStep,
        field.centerFrontPoint.yPixels -
            (front - p.y) *
                show.grid.stepsPerUnitY *
                toFieldSteps *
                field.pixelsPerStep,
    ];
    return { toCanvas, pps: field.pixelsPerStep };
}

/** The rows an import writes, table by table, to compare across undo and redo */
async function importRows(db: DbConnection): Promise<unknown[][]> {
    const tables = [
        schema.beats,
        schema.pages,
        schema.marchers,
        schema.items,
        schema.timelines,
        schema.timeline_transitions,
        schema.timeline_assignments,
        schema.timeline_slot_destinations,
        schema.timeline_routes,
        schema.timeline_lanes,
    ];
    const out: unknown[][] = [];
    for (const table of tables) out.push(await db.select().from(table).all());
    return out;
}

describeDbTests("drill import", (it) => {
    it("draws a prop as the model its picture was made into, in the import's one undo step", async ({
        db,
    }) => {
        const tree = `library:tree@${"a".repeat(64)}`;
        const base = syntheticShow();
        const show: DrillShow = {
            ...base,
            props: [{ ...base.props[0]!, propImage: "tree.png" }],
            images: [
                {
                    name: "tree.png",
                    data: pngHeaderOnly(4, 2),
                    role: "prop",
                },
            ],
        };
        const deps = pictureDeps(tree);
        const plan = await importDrillShow(show, { pictureDeps: deps });
        expect(deps.imported).toEqual(["tree.glb"]);
        expect(plan.items.map((i) => i.model)).toEqual([tree]);
        expect(
            plan.notices.filter((n) => n.kind.startsWith("picture")),
        ).toEqual([]);
        expect(
            (await db.select().from(schema.items).all()).map((i) => i.model),
        ).toEqual([tree]);
        await performUndo(db);
        expect(await db.select().from(schema.items).all()).toEqual([]);
    });

    it("makes no model when the drill can't be planned", async ({ db }) => {
        const base = syntheticShow();
        const show: DrillShow = {
            ...base,
            props: [{ ...base.props[0]!, propImage: "tree.png" }],
            sets: [],
            images: [
                {
                    name: "tree.png",
                    data: pngHeaderOnly(4, 2),
                    role: "prop",
                },
            ],
        };
        const deps = pictureDeps(`library:tree@${"a".repeat(64)}`);
        await expect(
            importDrillShow(show, { pictureDeps: deps }),
        ).rejects.toThrow();
        expect(deps.imported).toEqual([]);
        expect(await db.select().from(schema.items).all()).toEqual([]);
    });

    it("starts a .3dz prop turned the way the file faces it", async ({
        db,
    }) => {
        const synth = fileSizedPropsShow();
        // The box faces the audience's right at count 0: its width runs toward the back
        synth.settings = synth.settings!.map((chunk) => ({
            ...chunk,
            records: chunk.records.map((r) =>
                r.markerId === "201" ? { ...r, facing: Math.PI / 2 } : r,
            ),
        }));
        const { plan, result } = await importShow(
            db,
            await generatedShow(synth),
        );
        expect(plan.items.find((i) => i.key === "201")?.rotation).toBe(-90);
        // The others face the audience, unturned
        expect(
            plan.items.filter((i) => i.key !== "201").map((i) => i.rotation),
        ).toEqual(plan.items.slice(1).map(() => 0));
        expect(
            (await turnsAt(db, 0)).get(result.marcherIds.get("201")!),
        ).toBeCloseTo(-90, 6);
    });

    it("draws a round .3dz prop as a circle as deep as it is wide, the others as rectangles", async ({
        db,
    }) => {
        // Marker 201 is shape 12006, a cylinder; the cast prop 5 is a flat panel
        const { result } = await importShow(
            db,
            await generatedShow(fileSizedPropsShow()),
        );
        const outlines = await outlinesOf(db);
        const [round] = outlines.get(result.marcherIds.get("201")!)!;
        expect(round![0]).toBe("circle");
        expect(round![2]).toBe(round![1]);
        expect(
            outlines.get(result.marcherIds.get("5")!)!.map((o) => o[0]),
        ).toEqual(["rectangle"]);
    });

    it("imports marchers, a prop, pages with subsets and notes, and every set's spots", async ({
        db,
    }) => {
        const show = syntheticShow();
        const { plan, result, resolver, pps } = await importShow(db, show);

        const marchers = await db.select().from(schema.marchers).all();
        expect(
            marchers
                .filter((m) => m.type === "marcher")
                .map((m) => `${m.drill_prefix}${m.drill_order}`),
        ).toEqual(["T1", "T2", "T3", "C1"]);
        expect(marchers.find((m) => m.drill_prefix === "C")?.section).toBe(
            "Clarinet",
        );
        const items = await db.select().from(schema.items).all();
        expect(items).toHaveLength(1);
        expect(items[0]!.color).toBe("rgba(255, 0, 0, 1)");

        const pages = await db.select().from(schema.pages).all();
        // 1, 2, 2A, and 2B: the 4-count closing hold
        expect(pages).toHaveLength(4);
        expect(pages.map((p) => p.is_subset)).toEqual([0, 0, 1, 1]);
        expect(pages[1]!.notes).toBe("Ms 1-2");
        const beats = await db.select().from(schema.beats).all();
        expect(beats).toHaveLength(17); // beat 0 + 16 counts, trailing hold included

        expect(
            worstSpotGap(plan, resolver, result.marcherIds, pps),
        ).toBeLessThan(1e-6);
        expect(result.trailCount).toBe(1);
        expect(result.routeCount).toBe(1);

        // Checked against the field itself, not the transform under test: the prop (2 units
        // in from the front sideline) is below the curve walker (10 units in), and both are
        // between the back sideline and the front one
        const field = await getFieldPropertiesInTransaction({ tx: db });
        const homeOf = (key: string) =>
            (plan.marchers.find((m) => m.key === key) ??
                plan.items.find((m) => m.key === key))!.home;
        const front = field.centerFrontPoint.yPixels;
        const back = front - (16 * 120 * field.pixelsPerStep) / 22.5;
        expect(homeOf("c1")[1]).toBeLessThan(homeOf("p1")[1]);
        for (const key of ["t1", "c1", "p1"]) {
            expect(homeOf(key)[1]).toBeGreaterThanOrEqual(back - 1e-6);
            expect(homeOf(key)[1]).toBeLessThanOrEqual(front + 1e-6);
        }
    });

    it("turns facings, kneels and equipment into cues on their counts, and says what it left out", async ({
        db,
    }) => {
        const show: DrillShow = {
            ...syntheticShow(),
            changes: withChanges(),
        };
        const { plan, result } = await importShow(db, show);
        const cues = await cuesByBeat(db, result.marcherIds);
        expect(cues).toEqual([
            // T2 starts facing back, on beat 1 (count 0: beat 0 has no count); T1 facing front
            // and C1 holding a horn are the defaults
            ["1 facing builtin:facing.back t2", null, null],
            // count 2 is beat 3: T3 kneels for the 4 counts the source plays it
            ["3 posture builtin:posture.kneel t3", null, 4],
            ["4 facing builtin:facing.back t1,t2", null, null],
            ["10 facing builtin:facing.angle c1", { degrees: 45 }, null],
            ["11 equipment builtin:equipment.rifle t1", null, null],
        ]);
        expect(result.cueCount).toBe(5);
        expect(
            plan.notices
                .filter((n) => n.kind === "animation" || n.kind === "equipment")
                .map((n) => [n.kind, n.label, n.page, n.amount]),
        ).toEqual([
            ["animation", "Squat Right", "2", 1],
            ["equipment", "2060", "2A", 1],
        ]);
        // one undo step takes the cues with the rest
        expect((await performUndo(db)).success).toBe(true);
        expect(await getCues({ db })).toEqual([]);
    });

    it("gives what the first set holds from count 0, as the editor and the 3D View compile it", async ({
        db,
    }) => {
        const sabre = (performerId: string, count: number) => ({
            kind: "equipment" as const,
            performerId,
            count,
            carry: "sabre" as const,
            instrument: "sabre" as const,
            source: "5:7000",
        });
        const flag = (performerId: string, count: number) => ({
            kind: "equipment" as const,
            performerId,
            count,
            carry: "flag" as const,
            instrument: "flag" as const,
            source: "5:5000",
        });
        const show: DrillShow = {
            ...syntheticShow(),
            changes: [
                { kind: "facing", performerId: "t2", count: 0, degrees: 180 },
                sabre("t1", 0),
                flag("t3", 0),
                sabre("t3", 4),
                flag("t1", 6),
                flag("t3", 9),
            ],
        };
        const { result } = await importShow(db, show);
        const id = (key: string) => result.marcherIds.get(key)!;
        const marchers = await db.select().from(schema.marchers).all();
        const { compiled } = compileShowCues(
            marchers,
            await db.select().from(schema.beats).all(),
            await getCues({ db }),
        );
        const held = (key: string, count: number) =>
            cueValueAt(compiled, id(key), "equipment", count);
        expect(marchers.find((m) => m.id === id("t1"))!.section).toBe("Rifle");
        expect(marchers.find((m) => m.id === id("t3"))!.section).toBe("Flag");
        // a sabre from count 0, a flag from the drill's count 6
        expect([0, 1, 5, 6, 7].map((c) => [c, held("t1", c)])).toEqual([
            [0, "builtin:equipment.sabre"],
            [1, "builtin:equipment.sabre"],
            [5, "builtin:equipment.sabre"],
            [6, "builtin:equipment.flag"],
            [7, "builtin:equipment.flag"],
        ]);
        // a flag (its section's own, no cue), a sabre from count 4, a flag again from count 9
        expect([0, 3, 4, 8, 9].map((c) => [c, held("t3", c)])).toEqual([
            [0, "builtin:equipment.flag"],
            [3, "builtin:equipment.flag"],
            [4, "builtin:equipment.sabre"],
            [8, "builtin:equipment.sabre"],
            [9, "builtin:equipment.flag"],
        ]);
        // the first set's facing holds from count 0 too
        expect(cueValueAt(compiled, id("t2"), "facing", 0)).toBe(
            "builtin:facing.back",
        );
    });

    it("turns a generated .3dz's facing and equipment into cues, and lists a visual it has no cue for", async ({
        db,
    }) => {
        const synth = straightShow();
        synth.markers[0]!.sectionName = "Trumpet";
        const show = await generatedShow({
            ...synth,
            settings: [
                {
                    count: 0,
                    records: [
                        {
                            markerId: "1",
                            model: 1000,
                            equipment: { category: 3, id: 3000 },
                        },
                    ],
                },
                { count: 2, records: [{ markerId: "1", visual: 7 }] },
                { count: 3, records: [{ markerId: "1", facing: Math.PI }] },
                {
                    count: 5,
                    records: [
                        {
                            markerId: "1",
                            equipment: { category: 4, id: 4000 },
                        },
                    ],
                },
            ],
        });
        const { plan, result } = await importShow(db, show);
        // count c is beat c + 1; facing front and a horn at the start are a trumpet's defaults
        expect(await cuesByBeat(db, result.marcherIds)).toEqual([
            ["4 facing builtin:facing.back 1", null, null],
            ["6 equipment builtin:equipment.battery 1", null, null],
        ]);
        expect(
            plan.notices
                .filter((n) => n.kind === "animation")
                .map((n) => [n.label, n.amount]),
        ).toEqual([["visual 7", 1]]);
    });

    it("cues a .3dz change on the show's last count on its last beat", async ({
        db,
    }) => {
        // No closing hold: the beats stop at count 8, the last set's
        const show = await generatedShow({
            ...straightShow(),
            settings: [
                { count: 0, records: [{ markerId: "1", model: 1000 }] },
                { count: 8, records: [{ markerId: "1", facing: Math.PI }] },
            ],
        });
        const { plan, result } = await importShow(db, show);
        expect(plan.beatDurations).toHaveLength(8);
        expect(await cuesByBeat(db, result.marcherIds)).toEqual([
            ["8 facing builtin:facing.back 1", null, null],
        ]);
    });

    it("cues a .drl change on the show's last count on its last beat", async ({
        db,
    }) => {
        const synth = twoMarchersThreeSets();
        // No counts after the last set (reached on count 12)
        synth.sets[2]!.subsets[0]!.counts = 0;
        synth.performers[0]!.keyframes[2] = {
            ...synth.performers[0]!.keyframes[2]!,
            changes: [{ atCount: 0, kind: "upper", angle: 180 }],
        };
        const show = parseDrlDocument(writeDrl(synth));
        expect(show.trailingCounts ?? 0).toBe(0);
        const { plan, result } = await importShow(db, show);
        expect(plan.beatDurations).toHaveLength(12);
        const facings = (await cuesByBeat(db, result.marcherIds)).filter((c) =>
            String(c[0]).includes(" facing "),
        );
        expect(facings).toEqual([
            ["12 facing builtin:facing.back 7", null, null],
        ]);
    });

    it("keeps a hold inside a move exactly: on its spot at every count, with no notice", async ({
        db,
    }) => {
        const show = withHoldingMarcher(syntheticShow());
        const { plan, result, resolver, toCanvas, pps } = await importShow(
            db,
            show,
        );
        expect(plan.notices.filter((n) => n.label === "H1")).toEqual([]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["h"]);
        const h = result.marcherIds.get("h")!;
        // Count c of the move is beat c + 1; every quarter count too
        for (let q = 0; q <= 32; q++) {
            const count = q / 4;
            const want = toCanvas(pathAt(HOLD_THEN_WALK, count / 8));
            expect(
                stepsApart(resolver.positionAt(h, 1 + count), want, pps),
                `count ${count}`,
            ).toBeLessThan(0.01);
        }
        // Stands for counts 0-2 and 6-8
        for (const [count, x] of [
            [1, 0],
            [2, 0],
            [4, 1.5],
            [7, 3],
        ] as const)
            expect(
                stepsApart(
                    resolver.positionAt(h, 1 + count),
                    toCanvas({ x, y: -4 }),
                    pps,
                ),
                `count ${count}`,
            ).toBeLessThan(1e-6);
        // Stored as the marcher's own exact path, on its own lane; the file is the exact-path one
        const stored = await exactPathRows(db);
        expect(stored).toHaveLength(1);
        expect(stored[0]).toEqual(plan.exactPaths[0]!.path);
        expect(result.exactPathCount).toBe(1);
        expect(await userVersion(db)).toBe(EXACT_PATH_USER_VERSION);
    });

    it("says older versions can't open a new show it stored exact paths in, and only then", async ({
        db,
    }) => {
        const exact = await importDrillShow(
            withHoldingMarcher(syntheticShow()),
        );
        expect(newerVersion(exact.notices)).toEqual([
            {
                kind: "newerVersionNeeded",
                page: "",
                label: "exact paths",
                amount: 1,
            },
        ]);
        expect(await userVersion(db)).toBe(EXACT_PATH_USER_VERSION);
    });

    it("says nothing about older versions for a new show with no exact path", async ({
        db,
    }) => {
        const plain = await importDrillShow(syntheticShow());
        expect(plain.exactPaths).toEqual([]);
        expect(newerVersion(plain.notices)).toEqual([]);
        expect(await userVersion(db)).toBeLessThan(EXACT_PATH_USER_VERSION);
    });

    it("keeps a .drl walk that holds mid-move on its spot at every count", async ({
        db,
    }) => {
        const synth = twoMarchersThreeSets();
        // T1 walks a unit east over counts 0-2, holds counts 2-6, walks a unit more by count 8
        const node = (x: number, t: number) => ({
            kind: "node" as const,
            at: { x, y: 0 },
            t,
        });
        const line = { kind: "line" as const };
        synth.performers[0]!.keyframes[0] = {
            at: { x: 0, y: 0 },
            legs: [
                {
                    items: [
                        node(0, 0),
                        line,
                        node(1, 0.25),
                        line,
                        node(1, 0.75),
                        line,
                        node(2, 1),
                    ],
                    startSubset: 0,
                    counts: 8,
                    endFraction: 1,
                },
            ],
        };
        const show = parseDrlDocument(writeDrl(synth));
        const path = show.sets[1]!.paths!["7"]!;
        // The hold is in the walk the reader gives: a segment that takes time and goes nowhere
        expect(paceDeviation(path).pause).toBe(true);
        const { plan, result, resolver } = await importShow(db, show);
        expect(plan.notices.filter((n) => n.label === "T1")).toEqual([]);
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["7"]);
        const { toCanvas, pps } = await canvasOf(db, show);
        const id = result.marcherIds.get("7")!;
        const at = (count: number) => resolver.positionAt(id, 1 + count);
        for (let count = 0; count <= 8; count++)
            expect(
                stepsApart(at(count), toCanvas(pathAt(path, count / 8)), pps),
                `count ${count}`,
            ).toBeLessThan(0.01);
        for (const count of [3, 4, 5])
            expect(stepsApart(at(count), at(2), pps)).toBeLessThan(1e-6);
        expect(stepsApart(at(2), at(0), pps)).toBeGreaterThan(1);
    });

    it("keeps a generated .3dz hold mid-move at every count, and undoes the whole import in one step", async ({
        db,
    }) => {
        const synth = midHoldShow();
        const show = await parseDrillPackage(await writeThreeDz(synth));
        const before = await importRows(db);
        const { plan, result, resolver } = await importShow(db, show);
        expect(plan.notices).toEqual([]);
        expect(plan.exactPaths).toHaveLength(1);
        const { toCanvas, pps } = await canvasOf(db, show);
        const id = result.marcherIds.get("1")!;
        synth.markers[0]!.track.forEach((p, count) =>
            expect(
                stepsApart(
                    resolver.positionAt(id, 1 + count),
                    toCanvas(p!),
                    pps,
                ),
                `count ${count}`,
            ).toBeLessThan(0.01),
        );
        const after = await importRows(db);
        expect(await exactPathRows(db)).toHaveLength(1);

        expect((await performUndo(db)).success).toBe(true);
        expect(await importRows(db)).toEqual(before);
        expect(await exactPathRows(db)).toEqual([]);
        expect((await performRedo(db)).success).toBe(true);
        expect(await importRows(db)).toEqual(after);
    });

    it("is one undo step back to the empty show, and redo brings back the same rows", async ({
        db,
    }) => {
        const before = await importRows(db);
        await importShow(db, syntheticShow());
        const after = await importRows(db);
        expect(after).not.toEqual(before);

        expect((await performUndo(db)).success).toBe(true);
        expect(await importRows(db)).toEqual(before);
        expect((await performRedo(db)).success).toBe(true);
        expect(await importRows(db)).toEqual(after);
    });

    it("stores a prop's walk that holds mid-move as its exact path, on its spot at every count", async ({
        db,
    }) => {
        const base = syntheticShow();
        // The prop stands for counts 0-2, slides 3 units east over counts 2-6, stands to 8
        const slide: DrillPath = {
            from: { x: 0, y: 6 },
            segments: [
                { kind: "line", to: { x: 0, y: 6 }, at: 0.25 },
                { kind: "line", to: { x: 3, y: 6 }, at: 0.75 },
                { kind: "line", to: { x: 3, y: 6 }, at: 1 },
            ],
        };
        const show: DrillShow = {
            ...base,
            sets: base.sets.map((set, i) =>
                i === 0
                    ? set
                    : {
                          ...set,
                          coordinates: {
                              ...set.coordinates,
                              p1: { x: 3, y: 6 },
                          },
                          ...(i === 1
                              ? { paths: { ...set.paths, p1: slide } }
                              : {}),
                      },
            ),
        };
        const { plan, result, resolver, toCanvas, pps } = await importShow(
            db,
            show,
        );
        expect(plan.exactPaths.map((e) => e.key)).toEqual(["p1"]);
        expect(plan.notices.filter((n) => n.page !== "")).toEqual([]);
        expect(result.exactPathCount).toBe(1);
        expect(await exactPathRows(db)).toEqual([plan.exactPaths[0]!.path]);
        const prop = result.marcherIds.get("p1")!;
        for (let count = 0; count <= 8; count++)
            expect(
                stepsApart(
                    resolver.positionAt(prop, 1 + count),
                    toCanvas(pathAt(slide, count / 8)),
                    pps,
                ),
                `count ${count}`,
            ).toBeLessThan(0.01);
    });

    it("turns a prop over its last page, done on its last beat, undone in the same step", async ({
        db,
    }) => {
        const tables = [
            schema.beats,
            schema.utility,
            schema.marchers,
            schema.items,
            schema.item_geometry,
            schema.section_appearances,
            schema.cues,
            schema.cue_marchers,
        ];
        const rows = async () => {
            const out: unknown[][] = [];
            for (const table of tables)
                out.push(await db.select().from(table).all());
            return out;
        };
        const before = await rows();
        const { plan, result, resolver, pps } = await importShow(
            db,
            await generatedShow(rigidPropShow()),
        );
        const prop = result.marcherIds.get("101")!;
        // One page, beats 1 to 16 (it ends on 17), the show's last: no beat is stored past the
        // show's end, so the quarter turn clockwise runs from the page's start to its last beat, a
        // count before the move arrives; halfway at half that time
        const page = plan.pages[0]!;
        expect([page.startBeat, page.endBeat]).toEqual([1, 17]);
        expect((await turnsAt(db, 0)).get(prop)).toBe(0);
        expect((await turnsAt(db, 1)).get(prop)).toBe(0);
        expect((await turnsAt(db, 8.5)).get(prop)).toBeCloseTo(45, 6);
        expect((await turnsAt(db, 15)).get(prop)).toBeLessThan(89);
        expect((await turnsAt(db, 16)).get(prop)).toBeCloseTo(90, 6);
        expect((await turnsAt(db, 17)).get(prop)).toBeCloseTo(90, 6);
        // The import stores only the beats the pages cover: beat 0 and the page's 16, none at or
        // past its end, and no turn sits past the last page's last beat
        const beats = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        expect(beats).toHaveLength(17);
        expect(plan.beatDurations).toHaveLength(16);
        // The turn is the prop's Facing cue, on the page's last beat
        const turnCue = (await getCues({ db })).find(
            (c) => c.type === "facing" && c.marcherIds.includes(prop),
        )!;
        expect(beats.findIndex((b) => b.id === turnCue.beatId)).toBe(
            page.endBeat - 1,
        );
        const utility = await db.select().from(schema.utility).get();
        expect(utility!.last_page_counts).toBe(16);
        expect(
            stepsApart(
                resolver.positionAt(prop, 17),
                page.spots.get("101")!,
                pps,
            ),
        ).toBeLessThan(1e-6);
        // Its Outline never turns: one change, at rotation 0
        const geometry = await db.select().from(schema.item_geometry).all();
        expect(geometry.map((g) => [g.outline_type, g.rotation])).toEqual([
            ["rectangle", 0],
        ]);

        expect((await performUndo(db)).success).toBe(true);
        expect(await rows()).toEqual(before);
    });

    it("spins a prop 450° over its page, never turning back", async ({
        db,
    }) => {
        const { plan, result } = await importShow(
            db,
            await generatedShow(spinPropShow()),
        );
        const prop = result.marcherIds.get("101")!;
        const page = plan.pages.at(-1)!;
        let was = -Infinity;
        for (let beat = page.startBeat; beat <= page.endBeat; beat++) {
            const rotation = (await turnsAt(db, beat)).get(prop)!;
            expect(rotation, `beat ${beat}`).toBeGreaterThanOrEqual(was);
            was = rotation;
        }
        expect((await turnsAt(db, page.endBeat - 1)).get(prop)).toBeCloseTo(
            450,
            6,
        );
        expect(was).toBeCloseTo(450, 6);
    });

    it("turns a prop over a 1-count page and a longer one, and the closing hold keeps the turn", async ({
        db,
    }) => {
        const at = (x: number) => ({ a: { x, y: 0 }, p: { x: x + 2, y: 2 } });
        const set = (
            name: string,
            startCount: number,
            counts: number,
            x: number,
        ) => ({
            name,
            startCount,
            counts,
            isSubset: false,
            coordinates: at(x),
        });
        const show: DrillShow = {
            performers: [
                {
                    id: "a",
                    label: "A1",
                    drill_prefix: "A",
                    drill_order: 1,
                    section: "Trumpet",
                },
            ],
            props: [
                {
                    id: "p",
                    label: "P1",
                    drill_prefix: "P",
                    drill_order: 1,
                    propSize: { width: 1, depth: 1, height: 0 },
                    propSizeSource: "file",
                },
            ],
            supplemental: [],
            // Set 2 is one count after set 1; set 3 four counts after; then a 3-count closing hold
            sets: [set("1", 0, 0, 0), set("2", 1, 1, 1), set("3", 5, 4, 2)],
            field: grid.border,
            grid,
            totalCounts: 8,
            trailingCounts: 3,
            propTurns: { p: [0, 30, 45, 60, 75, 90, 90, 90, 90] },
        };
        const { plan, result } = await importShow(db, show);
        const prop = result.marcherIds.get("p")!;
        expect(plan.items[0]!.turns).toEqual([
            [0, 30],
            [1, 90],
        ]);
        expect(plan.pages.map((p) => [p.startBeat, p.endBeat])).toEqual([
            [1, 2],
            [2, 6],
            [6, 9],
        ]);
        const turn = async (beat: number) =>
            (await turnsAt(db, beat)).get(prop)!;
        // The 1-count page turns over its count, not on its first click
        expect(await turn(1)).toBe(0);
        expect(await turn(1.5)).toBeCloseTo(15, 6);
        expect(await turn(2)).toBeCloseTo(30, 6);
        // The 4-count page starts from 30 and arrives at 90 on its end beat
        expect(await turn(5)).toBeGreaterThan(30);
        expect(await turn(5)).toBeLessThan(90);
        expect(await turn(6)).toBeCloseTo(90, 6);
        // The closing hold neither undoes nor delays it, and stores no count past the show
        for (const beat of [6.5, 7, 8, 9])
            expect(await turn(beat)).toBeCloseTo(90, 6);
        expect(await db.select().from(schema.beats).all()).toHaveLength(9);
    });

    it("writes section colors, continuity and set names into the show", async ({
        db,
    }) => {
        // The show already has a Trumpet appearance: it is updated, not doubled
        await createSectionAppearances({
            db,
            newItems: [
                {
                    section: "Trumpet",
                    fill_color: { r: 1, g: 2, b: 3, a: 1 },
                    visible: true,
                    label_visible: true,
                },
            ],
        });
        const before = await db.select().from(schema.section_appearances).all();
        const { result } = await importShow(
            db,
            await generatedShow(dressedShow()),
        );
        const appearances = await db
            .select()
            .from(schema.section_appearances)
            .all();
        expect(
            appearances.map((a) => [a.section, a.fill_color]).sort(),
        ).toEqual([
            ["Snare", "rgba(20, 200, 40, 1)"],
            ["Trumpet", "rgba(0, 128, 255, 1)"],
        ]);
        const pages = await db.select().from(schema.pages).all();
        expect(pages[1]!.notes).toBe("T1, T2: Forward march");
        const marchers = await db.select().from(schema.marchers).all();
        expect(
            marchers.find((m) => m.id === result.marcherIds.get("3"))!.notes,
        ).toBe("Slide right");
        const items = await db.select().from(schema.items).all();
        expect(items[0]!.color).toBe("rgba(255, 0, 0, 1)");

        expect((await performUndo(db)).success).toBe(true);
        expect(
            await db.select().from(schema.section_appearances).all(),
        ).toEqual(before);
    });

    it("follows the leader around the corner and walks the curve", async ({
        db,
    }) => {
        const show = syntheticShow();
        const { result, resolver, toCanvas, pps } = await importShow(db, show);
        const set = show.sets[1]!;
        // Halfway through the move each line member is on the spot ahead of it
        for (const [id, path] of Object.entries(set.paths!)) {
            for (const f of [0.25, 0.5, 0.75]) {
                const want = toCanvas(pathAt(path, f));
                const got = resolver.positionAt(
                    result.marcherIds.get(id)!,
                    1 + 8 * f,
                );
                expect(
                    stepsApart(got, want, pps),
                    `${id} at ${f}`,
                ).toBeLessThan(0.5);
            }
        }
        expect(
            stepsApart(
                resolver.positionAt(result.marcherIds.get("t3")!, 5),
                toCanvas({ x: 3, y: 0 }),
                pps,
            ),
        ).toBeLessThan(1e-6);
    });

    // Gitignored: licensed shows (see packages/drill-interop/.gitignore)
    for (const name of ["sample.drl", "sample.3dz"]) {
        it(`imports the gitignored real ${name}, keeping every spot and paths close`, async ({
            db,
        }) => {
            const fixture = path.resolve(
                process.cwd(),
                "../../packages/drill-interop/src/__test__/fixtures",
                name,
            );
            if (!existsSync(fixture)) return;
            const show = await readDrillFile(fixture, readFileSync(fixture));
            const { plan, result, resolver, toCanvas, pps } = await importShow(
                db,
                show,
            );
            expect(
                worstSpotGap(plan, resolver, result.marcherIds, pps),
            ).toBeLessThan(1e-6);
            // Set DRILL_IMPORT_OUT to keep the imported show, to open it in the app
            const out = process.env.DRILL_IMPORT_OUT;
            if (out) {
                await db.run(
                    sql.raw(`VACUUM INTO '${out.replace(/'/g, "''")}'`),
                );
            }

            let worst = 0;
            let worstAt = "";
            const gaps: number[] = [];
            show.sets.forEach((set, i) => {
                const page = plan.pages[i - 1];
                if (!page || !set.paths) return;
                for (const [id, path] of Object.entries(set.paths)) {
                    for (const f of [
                        0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875,
                    ]) {
                        const want = toCanvas(pathAt(path, f));
                        const got = resolver.positionAt(
                            result.marcherIds.get(id)!,
                            page.startBeat +
                                (page.endBeat - page.startBeat) * f,
                        );
                        const gap = stepsApart(got, want, pps);
                        gaps.push(gap);
                        if (gap > worst) {
                            worst = gap;
                            worstAt = `${set.name} ${id} ${f}`;
                        }
                    }
                }
            });
            gaps.sort((a, b) => a - b);
            // Every spot is exact; between spots the routes and trails stay within a quarter step
            if (gaps.length > 0) {
                const p95 = gaps[Math.floor(gaps.length * 0.95)]!;
                expect(p95, worstAt).toBeLessThan(0.25);
            }
            expect(worst, worstAt).toBeLessThan(0.25);
            if (name.endsWith(".drl"))
                expect(result.trailCount).toBeGreaterThan(0);

            // Every walk stored as an exact path (ADR 0018) keeps the source's timing: no rule
            // broken, and within a hundredth of a step at every eighth of the move
            expect(await exactPathRows(db)).toHaveLength(
                plan.exactPaths.length,
            );
            let worstExact = 0;
            for (const e of plan.exactPaths) {
                expect(checkExactPath(e.path)).toEqual([]);
                const page = plan.pages[e.pageIndex]!;
                const set = show.sets[page.setIndex]!;
                const counts = page.endBeat - page.startBeat;
                for (const f of [0.125, 0.25, 0.5, 0.75, 0.875]) {
                    const got = exactPointAt(
                        e.path,
                        Math.round(f * counts * TICKS_PER_BEAT),
                    );
                    const want = toCanvas(
                        pathAt(
                            set.paths![e.key]!,
                            Math.round(f * counts * TICKS_PER_BEAT) /
                                (counts * TICKS_PER_BEAT),
                        ),
                    );
                    worstExact = Math.max(
                        worstExact,
                        stepsApart(got, want, pps),
                    );
                }
            }
            expect(worstExact).toBeLessThan(0.01);

            // The cues compile as the 3D View compiles them: every value known and fitting.
            // A kneel the source plays while walking is hidden there, and only flagged
            if (!name.endsWith(".drl")) return;
            expect(result.cueCount).toBeGreaterThan(0);
            const beats = await db
                .select()
                .from(schema.beats)
                .orderBy(schema.beats.position)
                .all();
            const marchers = await db.select().from(schema.marchers).all();
            const compiled = compileCues({
                beats: beats.map((b) => ({ id: b.id, duration: b.duration })),
                marchers: marchers.map((m) => ({
                    id: m.id,
                    section: m.section,
                    carries: sectionCueCarry(m.section),
                })),
                cues: await getCues({ db }),
                travels: (id, c) =>
                    stepsApart(
                        resolver.positionAt(id, c),
                        resolver.positionAt(id, c + 1),
                        pps,
                    ) > 1e-6,
            });
            expect(
                compiled.flags
                    .filter((f) => f.kind !== "standing_only_while_moving")
                    .map((f) => f.kind),
            ).toEqual([]);
        });
    }
});

/** The synthetic show with the clarinet swapped for a tuba the first show doesn't have. */
function secondShow(): DrillShow {
    const show = syntheticShow();
    const swap = <T>(r: Record<string, T> | undefined) => {
        if (!r) return r;
        const out: Record<string, T> = {};
        for (const [k, v] of Object.entries(r)) out[k === "c1" ? "x1" : k] = v;
        return out;
    };
    return {
        ...show,
        performers: show.performers.map((p) =>
            p.id === "c1"
                ? {
                      ...p,
                      id: "x1",
                      label: "X1",
                      drill_prefix: "X",
                      section: "Tuba",
                  }
                : p,
        ),
        sets: show.sets.map((set) => ({
            ...set,
            coordinates: swap(set.coordinates)!,
            paths: swap(set.paths),
        })),
    };
}

describeDbTests("drill import into an existing show", (it) => {
    it("keeps a part's opening lettered page lettered", async ({ db }) => {
        // The show ends on 1B, and the next part opens 1C, 1D, 2. The sets are titled with
        // measures, as most are: the letter is the file's own
        const next = secondShow();
        next.firstSetNumber = 1;
        next.firstSetLetter = "C";
        const names: [string, boolean][] = [
            ["21-28", false],
            ["29-32", true],
            ["33-40", false],
        ];
        next.sets = names.map(([name, isSubset], i) => ({
            ...next.sets[i]!,
            name,
            isSubset,
        }));
        await importShow(db, syntheticShow());
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, next, { leadInCounts: 8 }),
        );
        expect(result.firstPage).toBe("1C");
        // The last is the closing hold after set 2
        expect(result.plan.pages.map((p) => p.isSubset)).toEqual([
            true,
            true,
            false,
            true,
        ]);
    });

    describe("numbering a part added to a show", () => {
        /** One marcher through `sets`, as the file writes them: `setNumber` is the header's */
        const part = async (
            setNumber: number,
            sets: Synth3dShow["sets"],
            trailingFrames = 0,
        ) =>
            parseDrillPackage(
                await writeThreeDz({
                    setNumber,
                    sets,
                    trailingFrames,
                    markers: [
                        {
                            id: "1",
                            kind: "cast",
                            label: "T1",
                            track: Array.from(
                                { length: sets.at(-1)!.count + 1 },
                                (_, x) => ({ x, y: 0 }),
                            ),
                        },
                    ],
                }),
            );
        const pageNames = async (db: DbConnection) => {
            const { pageNumberOffset, firstPageLetter } =
                await pageNumberingInTransaction(db);
            const subset = new Map(
                (await db.select().from(schema.pages).all()).map((p) => [
                    p.id,
                    !!p.is_subset,
                ]),
            );
            return generatePageNames(
                (await readPageGrid(db)).pages.map((p) => subset.get(p.id)!),
                pageNumberOffset,
                firstPageLetter,
            );
        };
        /** The page names once `next` is added after `show`, and what the dialog says first */
        const added = async (
            db: DbConnection,
            show: DrillShow,
            next: DrillShow,
        ) => {
            await importShow(db, show);
            const { firstPage } = await planDrillAppendInTransaction(db, next, {
                leadInCounts: 8,
            });
            await transactionWithHistory(db, "importDrill", (tx) =>
                appendDrillInTransaction(tx, next, { leadInCounts: 8 }),
            );
            return { firstPage, names: await pageNames(db) };
        };
        const endsOn1 = () =>
            part(0, [
                { name: "", count: 0 },
                { name: "", count: 8 },
            ]);
        const endsOn1A = () =>
            part(0, [
                { name: "", count: 0 },
                { name: "", count: 8 },
                { name: "", count: 16, isSubset: true },
            ]);
        /** Opens 1A, 1B, 2: a header of 2 with a lettered first set */
        const opensOn1A = (name = "") =>
            part(2, [
                { name, count: 0, letter: 1 },
                { name: "", count: 8, isSubset: true },
                { name: "", count: 16 },
            ]);

        for (const name of ["1A", "", "21-28"])
            it(`keeps the opening letter with the first set titled "${name}"`, async ({
                db,
            }) => {
                expect(
                    await added(db, await endsOn1(), await opensOn1A(name)),
                ).toEqual({
                    firstPage: "1A",
                    names: ["0", "1", "1A", "1B", "2"],
                });
            });

        it("keeps the numbers right when the part opens on the page the show ends on", async ({
            db,
        }) => {
            expect(
                await added(db, await endsOn1A(), await opensOn1A()),
            ).toEqual({
                firstPage: "1B",
                names: ["0", "1", "1A", "1B", "1C", "2"],
            });
        });

        it("keeps the numbers right when the show's closing hold has the letter", async ({
            db,
        }) => {
            const show = await part(
                0,
                [
                    { name: "", count: 0 },
                    { name: "", count: 8 },
                ],
                8,
            );
            expect(await added(db, show, await opensOn1A())).toEqual({
                firstPage: "1B",
                names: ["0", "1", "1A", "1B", "1C", "2"],
            });
        });

        it("letters the opening page added before a first set that is later", async ({
            db,
        }) => {
            // The part's own sets are 2 and 3
            const next = await part(2, [
                { name: "", count: 4 },
                { name: "", count: 12 },
            ]);
            expect(await added(db, await endsOn1(), next)).toEqual({
                firstPage: "1A",
                names: ["0", "1", "1A", "2", "3"],
            });
        });

        it("keeps the numbers right when that later first set is lettered", async ({
            db,
        }) => {
            // The part's own sets are 1B and 2, so its opening page is 1A
            const next = await part(2, [
                { name: "", count: 4, letter: 2 },
                { name: "", count: 12 },
            ]);
            expect(await added(db, await endsOn1(), next)).toEqual({
                firstPage: "1A",
                names: ["0", "1", "1A", "1B", "2"],
            });
        });

        it("gives a part that opens on another number the show's next one", async ({
            db,
        }) => {
            const next = await part(6, [
                { name: "", count: 0, letter: 1 },
                { name: "", count: 8 },
            ]);
            expect(await added(db, await endsOn1(), next)).toEqual({
                firstPage: "2",
                names: ["0", "1", "2", "3"],
            });
        });

        it("letters a first set that repeats the show's last number without a letter", async ({
            db,
        }) => {
            // The show ends on 13 and the part opens on a plain 13
            await db.delete(schema.workspace_settings);
            await db.insert(schema.workspace_settings).values({
                id: 1,
                json_data: JSON.stringify({ pageNumberOffset: 12 }),
            });
            const show = await part(12, [
                { name: "", count: 0 },
                { name: "", count: 8 },
            ]);
            const next = await part(13, [
                { name: "", count: 0 },
                { name: "", count: 8 },
                { name: "", count: 16 },
            ]);
            expect(await added(db, show, next)).toEqual({
                firstPage: "13A",
                names: ["12", "13", "13A", "14", "15"],
            });
        });

        it("letters a repeated first set that is later, and the opening page before it", async ({
            db,
        }) => {
            // The part's own sets are 1 and 2; its opening page is one the reader adds
            const next = await part(1, [
                { name: "", count: 4 },
                { name: "", count: 12 },
            ]);
            expect(await added(db, await endsOn1(), next)).toEqual({
                firstPage: "1A",
                names: ["0", "1", "1A", "1B", "2"],
            });
        });

        it("keeps the numbers right after a show that moves past its last set", async ({
            db,
        }) => {
            // Everyone walks on to count 16, so the reader adds a page the file never numbers
            const show = await parseDrillPackage(
                await writeThreeDz({
                    setNumber: 0,
                    sets: [
                        { name: "", count: 0 },
                        { name: "", count: 8 },
                    ],
                    markers: [
                        {
                            id: "1",
                            kind: "cast",
                            label: "T1",
                            track: Array.from({ length: 17 }, (_, x) => ({
                                x,
                                y: 0,
                            })),
                        },
                    ],
                }),
            );
            const next = await part(2, [
                { name: "", count: 0, letter: 1 },
                { name: "", count: 8 },
            ]);
            expect(await added(db, show, next)).toEqual({
                firstPage: "1B",
                names: ["0", "1", "1A", "1B", "2"],
            });
        });

        for (const [opens, names] of [
            [0, ["0", "0A", "1"]],
            [1, ["0", "1", "2"]],
        ] as const)
            it(`adds a part that opens on ${opens} to a new show with only its opening page`, async ({
                db,
            }) => {
                const next = await part(opens, [
                    { name: "", count: 0 },
                    { name: "", count: 8 },
                ]);
                await transactionWithHistory(db, "importDrill", (tx) =>
                    appendDrillInTransaction(tx, next, { leadInCounts: 8 }),
                );
                expect(await pageNames(db)).toEqual(names);
            });
    });

    it("gives a locked marcher the drill's moves on the pages it adds, still locked", async ({
        db,
    }) => {
        const first = await importShow(db, syntheticShow());
        const t1 = first.result.marcherIds.get("t1")!;
        await setLocked({ db, marcherIds: [t1], locked: true });
        const { plan } = await planDrillAppendInTransaction(db, secondShow(), {
            leadInCounts: 8,
        });
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, secondShow(), { leadInCounts: 8 }),
        );
        expect(result.marcherIds.get("t1")).toBe(t1);
        const resolver = createResolver(
            (await readTimelineTables(db)).snapshot,
        );
        for (const { plan: pages, ids } of [
            { plan: first.plan, ids: first.result.marcherIds },
            { plan, ids: result.marcherIds },
        ])
            expect(worstSpotGap(pages, resolver, ids, first.pps)).toBeLessThan(
                1e-6,
            );
        const row = await db
            .select()
            .from(schema.marchers)
            .where(eq(schema.marchers.id, t1))
            .get();
        expect(row!.locked).toBe(true);
    });

    it("adds the drill after the last page, matching marchers by drill number", async ({
        db,
    }) => {
        const first = await importShow(db, syntheticShow());
        const before = await db.select().from(schema.pages).all();
        const { plan, notices, refusals } = await planDrillAppendInTransaction(
            db,
            secondShow(),
            { leadInCounts: 8 },
        );
        expect(refusals).toEqual([]);
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, secondShow(), { leadInCounts: 8 }),
        );
        const resolver = createResolver(
            (await readTimelineTables(db)).snapshot,
        );
        const pps = first.pps;

        // the drill's first set is a new page after the old last one, then every set after it
        const pages = await db.select().from(schema.pages).all();
        expect(pages.length).toBe(before.length + plan.pages.length);
        expect(plan.pages[0]!.startBeat).toBe(first.plan.pages.at(-1)!.endBeat);
        expect(plan.pages[0]!.endBeat - plan.pages[0]!.startBeat).toBe(8);

        // the trumpets are the same marchers, on every new spot; the old pages are untouched
        // the prop is the show's own, by name, not a second one
        expect(result.marcherIds.get("p1")).toBe(
            first.result.marcherIds.get("p1"),
        );
        expect((await db.select().from(schema.items).all()).length).toBe(1);
        for (const k of ["t1", "t2", "t3"])
            expect(result.marcherIds.get(k)).toBe(
                first.result.marcherIds.get(k),
            );
        expect(
            worstSpotGap(plan, resolver, result.marcherIds, pps),
        ).toBeLessThan(1e-6);
        expect(
            worstSpotGap(first.plan, resolver, first.result.marcherIds, pps),
        ).toBeLessThan(1e-6);

        // the clarinet isn't in the new drill and holds; the tuba is new
        const c1 = first.result.marcherIds.get("c1")!;
        const end = plan.pages.at(-1)!.endBeat;
        expect(
            stepsApart(
                resolver.positionAt(c1, end),
                first.plan.pages.at(-1)!.spots.get("c1")!,
                pps,
            ),
        ).toBeLessThan(1e-6);
        expect(result.marcherIds.has("x1")).toBe(true);
        expect(
            notices
                .filter((n) => n.kind === "added" || n.kind === "absent")
                .map((n) => [n.kind, n.label, n.page]),
        ).toEqual([
            // The drill opens on 1 as the show, ending on 1B, does
            ["added", "X1", "1C"],
            ["absent", "C1", "1C"],
        ]);
        // every notice names a new page, numbered on from the show's own (0, 1, 1A, 1B), or none
        // when it is about the whole drill
        for (const n of notices)
            expect(["1C", "2", "2A", "2B", ""]).toContain(n.page);

        // one undo step back to the first show
        expect((await performUndo(db)).success).toBe(true);
        expect(await db.select().from(schema.pages).all()).toEqual(before);
    });

    it("says older versions can't open the show once, when an added drill stores its first exact paths", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const plain = await addDrillToShow(db, secondShow(), {
            leadInCounts: 8,
        });
        expect(newerVersion(plain.notices)).toEqual([]);
        expect(await userVersion(db)).toBeLessThan(EXACT_PATH_USER_VERSION);

        const add = () =>
            addDrillToShow(db, withHoldingMarcher(secondShow()), {
                leadInCounts: 8,
            });
        const first = await add();
        expect(newerVersion(first.notices)).toHaveLength(1);
        expect(await userVersion(db)).toBe(EXACT_PATH_USER_VERSION);
        // Older versions already couldn't open it
        const second = await add();
        expect(second.exactPathCount).toBeGreaterThan(0);
        expect(newerVersion(second.notices)).toEqual([]);
    });

    it("keeps an added drill's hold inside a move exactly, and undoes the add in one step", async ({
        db,
    }) => {
        const first = await importShow(db, withHoldingMarcher(syntheticShow()));
        expect(await exactPathRows(db)).toHaveLength(1);
        const before = await importRows(db);
        const result = await addDrillToShow(
            db,
            withHoldingMarcher(secondShow()),
            { leadInCounts: 8 },
        );
        // The show's own H1 walks the added drill's hold too
        const h = result.marcherIds.get("h")!;
        expect(h).toBe(first.result.marcherIds.get("h"));
        expect(result.plan.exactPaths.map((e) => [e.pageIndex, e.key])).toEqual(
            [[1, "h"]],
        );
        expect(result.exactPathCount).toBe(1);
        expect(await exactPathRows(db)).toHaveLength(2);
        const resolver = createResolver(
            (await readTimelineTables(db)).snapshot,
        );
        const start = result.plan.pages[1]!.startBeat;
        for (let count = 0; count <= 8; count++)
            expect(
                stepsApart(
                    resolver.positionAt(h, start + count),
                    first.toCanvas(pathAt(HOLD_THEN_WALK, count / 8)),
                    first.pps,
                ),
                `count ${count}`,
            ).toBeLessThan(0.01);

        expect((await performUndo(db)).success).toBe(true);
        expect(await importRows(db)).toEqual(before);
    });

    it("keeps a matched marcher's section, and gives a marcher it adds its instrument's", async ({
        db,
    }) => {
        const show = await importShow(db, syntheticShow());
        const sabre = (performerId: string) => ({
            kind: "equipment" as const,
            performerId,
            count: 0,
            carry: "sabre" as const,
            instrument: "sabre" as const,
            source: "5:7000",
        });
        const drill = { ...secondShow(), changes: [sabre("t1"), sabre("x1")] };
        const { notices } = await planDrillAppendInTransaction(db, drill, {
            leadInCounts: 8,
        });
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, drill, { leadInCounts: 8 }),
        );
        const sectionOf = async (key: string) =>
            (
                await db
                    .select({ section: schema.marchers.section })
                    .from(schema.marchers)
                    .where(eq(schema.marchers.id, result.marcherIds.get(key)!))
                    .get()
            )?.section;
        expect(await sectionOf("t1")).toBe("Trumpet");
        expect(await sectionOf("x1")).toBe("Rifle");
        // both hold a sabre from the drill's first set: a cue names it, so nothing to say
        const first = (await cuesByBeat(db, result.marcherIds)).filter((c) =>
            String(c[0]).includes("equipment"),
        );
        expect(first.map((c) => c[0])).toEqual([
            `${show.plan.pages.at(-1)!.endBeat} equipment builtin:equipment.sabre t1,x1`,
        ]);
        expect(
            notices
                .filter((n) => n.kind !== "added" && n.kind !== "absent")
                .map((n) => n.kind),
        ).toEqual([]);
    });

    it("gives picks to the performers it adds, and leaves a matched guard as it was", async ({
        db,
    }) => {
        // T1 and X1 as G1, in both shows, and G2, only in the drill added
        const asGuard = (show: DrillShow): DrillShow => ({
            ...show,
            performers: show.performers.map((p) => {
                const order = ["t1", "x1"].indexOf(p.id) + 1;
                return order === 0
                    ? p
                    : {
                          ...p,
                          label: `G${order}`,
                          drill_prefix: "G",
                          drill_order: order,
                          section: undefined,
                      };
            }),
        });
        await importShow(db, asGuard(syntheticShow()));
        const drill = asGuard(secondShow());
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, drill, {
                leadInCounts: 8,
                castPicks: { G: { start: "rifle" } },
            }),
        );
        const equipment = (await cuesByBeat(db, result.marcherIds))
            .map((c) => String(c[0]))
            .filter((c) => c.includes("equipment"));
        expect(equipment).toHaveLength(1);
        expect(equipment[0]).toMatch(/equipment\.rifle x1$/);
    });

    it("brings the drill's cues along, on its new counts, keeping its performers' starting state", async ({
        db,
    }) => {
        const first = await importShow(db, syntheticShow());
        const end = first.plan.pages.at(-1)!.endBeat;
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(
                tx,
                { ...syntheticShow(), changes: withChanges() },
                { leadInCounts: 8 },
            ),
        );
        const shift = end + 8 - 1;
        const cues = await cuesByBeat(db, result.marcherIds);
        expect(cues.map((c) => c[0])).toEqual([
            // the state at the first set, from the lead-in's first count: the show may have
            // left T1 facing elsewhere, and C1 holding something else
            `${end} facing builtin:facing.front t1`,
            `${end} facing builtin:facing.back t2`,
            `${end} equipment builtin:equipment.winds c1`,
            `${3 + shift} posture builtin:posture.kneel t3`,
            `${4 + shift} facing builtin:facing.back t1,t2`,
            `${10 + shift} facing builtin:facing.angle c1`,
            `${11 + shift} equipment builtin:equipment.rifle t1`,
        ]);
    });

    it("turns only the props it adds, and leaves the show's section colors alone", async ({
        db,
    }) => {
        const first = await importShow(db, syntheticShow());
        const sections = await db
            .select()
            .from(schema.section_appearances)
            .all();
        const turning = await generatedShow(rigidPropShow());
        const { plan, notices } = await planDrillAppendInTransaction(
            db,
            turning,
            { leadInCounts: 8 },
        );
        // The new prop's size is a guess; the show's own prop isn't in this drill
        expect(notices.filter((n) => n.kind === "sizeInferred")).toEqual([
            { kind: "sizeInferred", page: "", label: "props", amount: 1 },
        ]);
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, turning, { leadInCounts: 8 }),
        );
        const added = result.marcherIds.get("101")!;
        const own = first.result.marcherIds.get("p1")!;
        // The new prop stands unturned through the lead-in, then turns over the drill's page
        const leadIn = plan.pages[0]!;
        // The drill's last page is the show's: its turn is done on that page's last beat
        const end = plan.pages.at(-1)!.endBeat;
        expect((await turnsAt(db, leadIn.endBeat)).get(added)).toBe(0);
        expect((await turnsAt(db, end - 2)).get(added)).toBeLessThan(90);
        expect((await turnsAt(db, end - 1)).get(added)).toBeCloseTo(90, 6);
        expect((await turnsAt(db, end)).get(own)).toBe(0);

        // Added again, the prop is the show's own by name: it keeps its size, so no notice
        const again = await planDrillAppendInTransaction(db, turning, {
            leadInCounts: 8,
        });
        expect(again.notices.some((n) => n.kind === "sizeInferred")).toBe(
            false,
        );

        const dressed = await generatedShow(dressedShow());
        await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, dressed, { leadInCounts: 4 }),
        );
        expect(
            await db.select().from(schema.section_appearances).all(),
        ).toEqual(sections);
    });

    it("dresses a pit prop as its built-in model, in a new show and an added drill", async ({
        db,
    }) => {
        const modelOf = async (marcherId: number) =>
            (await db.select().from(schema.items).all()).find(
                (i) => i.marcher_id === marcherId,
            )?.model;
        const first = await generatedShow(fileSizedPropsShow());
        first.props.find((p) => p.id === "201")!.propModel = 12204;
        const made = await importShow(db, first);
        expect(await modelOf(made.result.marcherIds.get("201")!)).toBe(
            "pit/marimba-4.3",
        );
        // The cast prop the file sizes as a flat panel stays a block
        expect(await modelOf(made.result.marcherIds.get("5")!)).toBeNull();
        const added = await generatedShow(rigidPropShow());
        added.props[0]!.propModel = 12211;
        // A name the show's props don't have, so it is added, not matched to one
        added.props[0]!.label = "Small keyboard";
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, added, { leadInCounts: 8 }),
        );
        expect(await modelOf(result.marcherIds.get("101")!)).toBe(
            "pit/xylophone-3.5",
        );
    });

    it("counts only the stand-in props an added drill adds, not one matched to the show's own", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const base = syntheticShow();
        const [p1] = base.props;
        const drill: DrillShow = {
            ...base,
            props: [
                // Matched by name to the show's prop, which keeps its look
                { ...p1!, propModel: 12207 },
                { ...p1!, id: "p2", label: "Riser", propModel: 12410 },
            ],
        };
        const { notices, matched } = await planDrillAppendInTransaction(
            db,
            drill,
            { leadInCounts: 4 },
        );
        expect(matched.has("p1")).toBe(true);
        expect(notices.filter((n) => n.kind === "propsStandIn")).toEqual([
            {
                kind: "propsStandIn",
                page: "",
                label: "podium2Tier",
                amount: 1,
            },
        ]);
    });

    it("brings a podium in as equipment, unlocked, and matches it by name in the next drill", async ({
        db,
    }) => {
        const base = syntheticShow();
        const drill: DrillShow = {
            ...base,
            propTurns: undefined,
            props: [
                {
                    ...base.props[0]!,
                    label: "DM podium",
                    propModel: 12406,
                    propSize: undefined,
                    propSizeSource: undefined,
                    propAngle: 90,
                },
            ],
        };
        const { result } = await importShow(db, drill);
        const podiumId = result.marcherIds.get("p1")!;
        const items = await db.select().from(schema.items).all();
        expect(items.find((i) => i.marcher_id === podiumId)).toMatchObject({
            kind: "equipment",
            model: "pit/podium-tower-4ft",
            surface_type: null,
            color: null,
            locked: false,
        });
        // Equipment keeps its turn in its Outline
        const [outline] = await db.select().from(schema.item_geometry).all();
        expect(outline!.rotation).toBe(90);

        const added = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, drill, { leadInCounts: 8 }),
        );
        expect(added.marcherIds.get("p1")).toBe(podiumId);
        expect(await db.select().from(schema.items).all()).toHaveLength(
            items.length,
        );
    });

    /** The made-up show's cast standing still, with a four-foot podium at `at` */
    const withPodium = (
        at: DrillPoint,
        spots: Record<string, DrillPoint> = {},
        prop: Partial<DrillShow["props"][number]> = {},
    ): DrillShow => {
        const base = syntheticShow();
        const everyone = {
            t1: { x: 0, y: 0 },
            t2: { x: 1, y: 0 },
            t3: { x: 2, y: 0 },
            c1: { x: -8, y: 5 },
            ...spots,
            p1: at,
        };
        return {
            ...base,
            props: [
                {
                    ...base.props[0]!,
                    label: "DM podium",
                    propModel: 12406,
                    propSize: undefined,
                    propSizeSource: undefined,
                    ...prop,
                },
            ],
            sets: base.sets.map(
                ({ paths: _, followTheLeader: __, ...set }) => ({
                    ...set,
                    coordinates: everyone,
                }),
            ),
        };
    };
    const podiumKind = async (db: DbConnection, drill: DrillShow) => {
        const { plan, notices } = await planDrillAppendInTransaction(
            db,
            drill,
            { leadInCounts: 8 },
        );
        const standIns = notices.filter((n) => n.kind === "propsStandIn");
        return [plan.items[0]!.kind, standIns.length];
    };

    it("keeps an added podium a block when the show's own marchers would be lifted onto it", async ({
        db,
    }) => {
        await importShow(db, { ...syntheticShow(), props: [] });
        // Off everyone's way
        expect(await podiumKind(db, withPodium({ x: 9, y: -5 }))).toEqual([
            "equipment",
            0,
        ]);
        // C1 crosses it in the show, before the drill
        expect(await podiumKind(db, withPodium({ x: -2, y: -0.5 }))).toEqual([
            "prop",
            1,
        ]);
        // C1 crosses it walking in, from (-2, 1) to (-8, 5)
        expect(await podiumKind(db, withPodium({ x: -5, y: 3 }))).toEqual([
            "prop",
            1,
        ]);
        // C1 isn't in the drill, and holds where the show leaves them
        const { performers, ...rest } = withPodium({ x: -2, y: 1 });
        expect(
            await podiumKind(db, {
                ...rest,
                performers: performers.filter((p) => p.id !== "c1"),
            }),
        ).toEqual(["prop", 1]);
        // The one who stands on it may
        const on = { x: -2, y: 1 };
        expect(await podiumKind(db, withPodium(on, { c1: on }))).toEqual([
            "equipment",
            0,
        ]);
    });

    it("puts the picture on an added podium that comes in as a block", async ({
        db,
    }) => {
        await importShow(db, { ...syntheticShow(), props: [] });
        const banner = "app-asset://models/banner.glb";
        const added = async (at: DrillPoint) => {
            const deps = pictureDeps(banner);
            const result = await addDrillToShow(
                db,
                {
                    ...withPodium(at, {}, { propImage: "banner.png" }),
                    images: [
                        {
                            name: "banner.png",
                            data: pngHeaderOnly(4, 2),
                            role: "prop",
                        },
                    ],
                },
                { leadInCounts: 8, pictureDeps: deps },
            );
            const item = await db
                .select()
                .from(schema.items)
                .where(
                    eq(schema.items.marcher_id, result.marcherIds.get("p1")!),
                )
                .get();
            await performUndo(db);
            return [item!.kind, item!.model, deps.imported.length];
        };
        // C1 crosses it in the show, so it's a block and wears the picture
        expect(await added({ x: -2, y: -0.5 })).toEqual(["prop", banner, 1]);
        // Off everyone's way it's the built-in podium, which takes none
        expect(await added({ x: 9, y: -5 })).toEqual([
            "equipment",
            "pit/podium-tower-4ft",
            0,
        ]);
    });

    it("matches a podium only to a podium, and a locked one that stays put", async ({
        db,
    }) => {
        const at = { x: 9, y: -5 };
        const { result } = await importShow(db, withPodium(at));
        const podiumId = result.marcherIds.get("p1")!;
        const matchOf = async (drill: DrillShow) =>
            (
                await planDrillAppendInTransaction(db, drill, {
                    leadInCounts: 8,
                })
            ).matched.get("p1");
        // A flat that only shares its name
        expect(
            await matchOf(withPodium(at, {}, { propModel: 12001 })),
        ).toBeUndefined();
        await db.update(schema.items).set({ locked: true });
        expect(await matchOf(withPodium(at))).toBe(podiumId);
        expect(await matchOf(withPodium({ x: 6, y: -5 }))).toBeUndefined();
    });

    it("adds a round prop as a circle, its turns too, as a new show does", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const turning = await generatedShow(rigidPropShow());
        turning.props[0]!.propModel = 12006;
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, turning, { leadInCounts: 8 }),
        );
        const prop = result.marcherIds.get("101")!;
        const rows = (await outlinesOf(db)).get(prop)!;
        // One Outline, a circle as deep as it is wide; its turn is its Facing cue
        expect(rows).toHaveLength(1);
        const [type, width, depth] = rows[0]!;
        expect(type).toBe("circle");
        expect(depth).toBe(width);
        const beats = await db.select().from(schema.beats).all();
        expect(
            Math.abs((await turnsAt(db, beats.length - 1)).get(prop) ?? 0),
        ).toBeGreaterThan(1);
    });

    it("matches a .3dz cast member that is a prop to the show's prop of its name, never to a marcher", async ({
        db,
    }) => {
        const first = await importShow(
            db,
            await generatedShow(fileSizedPropsShow()),
        );
        const marchersBefore = await db.select().from(schema.marchers).all();
        const again = await generatedShow(fileSizedPropsShow());
        const { notices, matched } = await planDrillAppendInTransaction(
            db,
            again,
            { leadInCounts: 4 },
        );
        // P1 (cast id 5) is the show's own prop by name; no performer is new or missing
        expect(matched.get("5")).toBe(first.result.marcherIds.get("5"));
        expect(
            notices.filter((n) => n.kind === "added" || n.kind === "absent"),
        ).toEqual([]);
        await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, again, { leadInCounts: 4 }),
        );
        expect(await db.select().from(schema.marchers).all()).toHaveLength(
            marchersBefore.length,
        );
    });

    it("names an added prop with no label by the drill number it gets after the show's props", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const base = syntheticShow();
        const drill: DrillShow = {
            ...base,
            props: base.props.map((p) => ({
                ...p,
                label: "",
                propImage: "tree.png",
            })),
            images: [
                { name: "tree.png", data: new Uint8Array(1), role: "prop" },
            ],
        };
        const { notices } = await planDrillAppendInTransaction(db, drill, {
            leadInCounts: 4,
        });
        const named = notices.find((n) => n.kind === "pictureNotApplied");
        expect(named?.label).toBe("PROP2");

        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, drill, { leadInCounts: 4 }),
        );
        const added = (await db.select().from(schema.marchers).all()).find(
            (m) => m.id === result.marcherIds.get("p1"),
        );
        expect(`${added?.drill_prefix}${added?.drill_order}`).toBe(
            named?.label,
        );
    });

    it("draws an added prop as its picture's model, but keeps the show's own prop of that name as it is", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const tree = `library:tree@${"a".repeat(64)}`;
        const base = syntheticShow();
        const panel = {
            id: "p2",
            label: "Panel A",
            drill_prefix: "",
            drill_order: 2,
            propSize: { width: 1, depth: 0.1, height: 0.5 },
            propSizeSource: "file" as const,
            propImage: "tree.png",
        };
        const drill: DrillShow = {
            ...base,
            // p1 is the show's own prop "1", matched by name; it wears a picture of its own
            props: [{ ...base.props[0]!, propImage: "cloud.png" }, panel],
            sets: base.sets.map((s) => ({
                ...s,
                coordinates: { ...s.coordinates, p2: { x: 4, y: 6 } },
            })),
            images: [
                {
                    name: "tree.png",
                    data: pngHeaderOnly(4, 2),
                    role: "prop",
                },
                {
                    name: "cloud.png",
                    data: pngHeaderOnly(4, 2),
                    role: "prop",
                },
            ],
        };
        const pictureNotices = (notices: { kind: string; label: string }[]) =>
            notices
                .filter((n) => n.kind === "pictureNotApplied")
                .map((n) => n.label);

        // Without its model the added prop is named; the matched one keeps its own look
        const planned = await planDrillAppendInTransaction(db, drill, {
            leadInCounts: 4,
        });
        expect(planned.matched.has("p1")).toBe(true);
        expect(pictureNotices(planned.notices)).toEqual(["Panel A"]);

        // Only the added prop's picture is made into a model
        const deps = pictureDeps(tree);
        const result = await addDrillToShow(db, drill, {
            leadInCounts: 4,
            pictureDeps: deps,
        });
        expect(deps.imported).toEqual(["tree.glb"]);
        expect(pictureNotices(result.notices)).toEqual([]);
        // Only the prop the drill added counts, not the one matched to the show's own
        expect(result.notices.filter((n) => n.kind === "propsModeled")).toEqual(
            [{ kind: "propsModeled", page: "", label: "props", amount: 1 }],
        );
        const models = new Map(
            (await db.select().from(schema.items).all()).map((i) => [
                i.marcher_id,
                i.model,
            ]),
        );
        expect(models.get(result.marcherIds.get("p1")!)).toBeNull();
        expect(models.get(result.marcherIds.get("p2")!)).toBe(tree);
        // One undo step takes the whole drill away
        await performUndo(db);
        expect(
            (await db.select().from(schema.items).all()).map((i) => i.model),
        ).toEqual([null]);
    });

    it("adds a .3dz cast prop as a prop even when the show has a marcher of its drill number", async ({
        db,
    }) => {
        // The same show where P1 is a performer (model 1000, no size): a marcher P1
        const asMarcher = fileSizedPropsShow();
        asMarcher.settings = asMarcher.settings!.map((chunk) => ({
            ...chunk,
            records: chunk.records.map((r) =>
                r.markerId === "5" ? { markerId: "5", model: 1000 } : r,
            ),
        }));
        const first = await importShow(db, await generatedShow(asMarcher));
        const p1 = first.result.marcherIds.get("5")!;
        expect(
            (await db.select().from(schema.marchers).all()).find(
                (m) => m.id === p1,
            )?.type,
        ).toBe("marcher");

        const drill = await generatedShow(fileSizedPropsShow());
        const { notices, matched, plan } = await planDrillAppendInTransaction(
            db,
            drill,
            { leadInCounts: 4 },
        );
        expect(matched.has("5")).toBe(false);
        expect(plan.marchers.map((m) => m.key)).not.toContain("5");
        // The show's marcher P1 isn't in the drill: it holds
        expect(
            notices
                .filter((n) => n.kind === "added" || n.kind === "absent")
                .map((n) => [n.kind, n.label]),
        ).toEqual([["absent", "P1"]]);
        const itemsBefore = (await db.select().from(schema.items).all()).length;
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, drill, { leadInCounts: 4 }),
        );
        expect(result.marcherIds.get("5")).not.toBe(p1);
        const items = await db.select().from(schema.items).all();
        // P1 is new; PR1 is the show's own by name
        expect(items.length).toBe(itemsBefore + 1);
        expect(items.map((i) => i.marcher_id)).toContain(
            result.marcherIds.get("5"),
        );
    });

    it("keeps the show's last turn on its own last page when a drill is added after it", async ({
        db,
    }) => {
        const first = await importShow(
            db,
            await generatedShow(rigidPropShow()),
        );
        const prop = first.result.marcherIds.get("101")!;
        const ownEnd = first.plan.pages.at(-1)!.endBeat;
        const after = await generatedShow(straightShow());
        const { plan } = await planDrillAppendInTransaction(db, after, {
            leadInCounts: 4,
        });
        await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, after, { leadInCounts: 4 }),
        );
        // Turned by the end of its own last page, and held from there through the added drill
        expect((await turnsAt(db, ownEnd - 2)).get(prop)).toBeLessThan(90);
        for (let beat = ownEnd - 1; beat <= plan.pages.at(-1)!.endBeat; beat++)
            expect(
                (await turnsAt(db, beat)).get(prop),
                `beat ${beat}`,
            ).toBeCloseTo(90, 6);
    });

    it("stores no beat past the last page's end, imported or added after a show", async ({
        db,
    }) => {
        /** Beats stored, and the position the last page ends on */
        const ends = async () => {
            const beats = await db
                .select()
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
            const pages = await db.select().from(schema.pages).all();
            const lastStart = Math.max(
                ...pages.map((p) =>
                    beats.findIndex((b) => b.id === p.start_beat),
                ),
            );
            const utility = await db.select().from(schema.utility).get();
            return {
                stored: beats.length,
                lastPageEnd: lastStart + utility!.last_page_counts!,
            };
        };
        const first = await importShow(db, await generatedShow(straightShow()));
        expect(first.plan.pages.at(-1)!.endBeat).toBe(9);
        expect(await ends()).toEqual({ stored: 9, lastPageEnd: 9 });

        const added = await generatedShow(straightShow());
        await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, added, { leadInCounts: 4 }),
        );
        // 4 lead-in counts and the added drill's 8: still nothing past the end
        expect(await ends()).toEqual({ stored: 21, lastPageEnd: 21 });
    });

    it("cues an added .3dz's change on its last count on the last stored beat", async ({
        db,
    }) => {
        await importShow(db, await generatedShow(straightShow()));
        const added = await generatedShow({
            ...straightShow(),
            settings: [
                { count: 0, records: [{ markerId: "1", model: 1000 }] },
                { count: 8, records: [{ markerId: "1", facing: Math.PI }] },
            ],
        });
        const result = await transactionWithHistory(db, "importDrill", (tx) =>
            appendDrillInTransaction(tx, added, { leadInCounts: 4 }),
        );
        // 9 beats of the show, 4 lead-in counts and the drill's 8: beat ordinals 0–20
        expect((await db.select().from(schema.beats).all()).length).toBe(21);
        expect((await cuesByBeat(db, result.marcherIds)).at(-1)).toEqual([
            "20 facing builtin:facing.back 1",
            null,
            null,
        ]);
    });

    it("refuses before writing when a move runs past the show's last page", async ({
        db,
    }) => {
        const first = await importShow(db, syntheticShow());
        const end = first.plan.pages.at(-1)!.endBeat;
        await db
            .insert(schema.timelines)
            .values({ start_beat: end - 1, end_beat: end + 4 });
        const { refusals } = await planDrillAppendInTransaction(
            db,
            secondShow(),
            { leadInCounts: 8 },
        );
        expect(refusals.length).toBe(1);
        await expect(
            transactionWithHistory(db, "importDrill", (tx) =>
                appendDrillInTransaction(tx, secondShow(), { leadInCounts: 8 }),
            ),
        ).rejects.toThrow();
        // Nor is any prop's picture made into a model first
        const pictured: DrillShow = {
            ...secondShow(),
            images: [
                {
                    name: "tree.png",
                    data: pngHeaderOnly(4, 2),
                    role: "prop",
                },
            ],
        };
        // A prop the show doesn't have, so its picture would be made into a model
        pictured.props = pictured.props.map((p) => ({
            ...p,
            label: "Panel A",
            propImage: "tree.png",
        }));
        const deps = pictureDeps(`library:tree@${"a".repeat(64)}`);
        await expect(
            addDrillToShow(db, pictured, {
                leadInCounts: 8,
                pictureDeps: deps,
            }),
        ).rejects.toThrow();
        expect(deps.imported).toEqual([]);
    });
});

/** Every generated show, and the two whose follow groups the planner must not draw as is. */
const ROUND_TRIP_SHOWS: [string, () => Synth3dShow][] = [
    ...ALL_SHOWS,
    ["supplementalFollowShow", supplementalFollowShow],
    ["followTailHoldShow", followTailHoldShow],
];

/** Notices that say a move's timing or shape between its sets isn't kept. */
const LOSSY_NOTICES = new Set(["pause", "pace", "curve"]);

/** The worst gap, in steps, between where the app puts a show's marchers and where it put them. */
interface RoundTripGap {
    /**
     * No drawn path; drawn paths all stored exactly; some kept as routes or trails, with no lossy
     * notice; or a lossy notice
     */
    kind: "straight" | "exact" | "kept" | "reported";
    /** Worst gap on the first and last count of each move */
    endpoints: number;
    /** Worst gap on any count */
    anyCount: number;
}

// Spec J: a generated .3dz through the importer's plan and the timeline resolver, compared with
// the generated positions at every count
describeDbTests("drill added to a show on another field", (it) => {
    it("names the performers the drill puts off the show's field", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        // T1 walks 90 ft to the side: on the football field, but off a floor 140 ft wide;
        // everyone else stays within 60 ft of center and 90 ft of the front
        const wide = secondShow();
        wide.sets = wide.sets.map((set, i) =>
            i === 1
                ? {
                      ...set,
                      coordinates: {
                          ...set.coordinates,
                          t1: { x: 9, y: 0 },
                      },
                  }
                : set,
        );
        const onFootballField = await planDrillAppendInTransaction(db, wide, {
            leadInCounts: 8,
        });
        expect(onFootballField.offField).toEqual([]);

        const floor = indoorFloorTemplate(
            { depthFeet: 120, widthFeet: 140 },
            30,
        );
        await db
            .update(schema.field_properties)
            .set({ json_data: JSON.stringify(floor) });
        const onFloor = await planDrillAppendInTransaction(db, wide, {
            leadInCounts: 8,
        });
        expect(onFloor.offField).toEqual(["T1"]);
        // A warning, not a refusal: the drill can still be added and fixed
        expect(onFloor.refusals).toEqual([]);
    });

    it("names a performer who is off the show's field only at the drill's first set", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const floor = indoorFloorTemplate(
            { depthFeet: 120, widthFeet: 140 },
            30,
        );
        await db
            .update(schema.field_properties)
            .set({ json_data: JSON.stringify(floor) });
        const show = secondShow();
        show.sets = show.sets.map((set, i) => ({
            ...set,
            coordinates: {
                ...set.coordinates,
                t1: { x: i === 0 ? 9 : 0, y: 0 },
            },
        }));
        const { offField } = await planDrillAppendInTransaction(db, show, {
            leadInCounts: 8,
        });
        expect(offField).toEqual(["T1"]);
    });

    it("stays quiet about performers who stand off the drill's own field too", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        // T1 stands 15 ft in front of the front sideline, as a front ensemble does
        const pit = secondShow();
        pit.sets = pit.sets.map((set) => ({
            ...set,
            coordinates: { ...set.coordinates, t1: { x: 0, y: 9.5 } },
        }));
        const sameField = await planDrillAppendInTransaction(db, pit, {
            leadInCounts: 8,
        });
        expect(sameField.offField).toEqual([]);
    });

    it("counts a performer on the edge of the show's field as on it", async ({
        db,
    }) => {
        await importShow(db, syntheticShow());
        const floor = indoorFloorTemplate(
            { depthFeet: 120, widthFeet: 140 },
            30,
        );
        await db
            .update(schema.field_properties)
            .set({ json_data: JSON.stringify(floor) });
        const at = async (feet: number) => {
            const show = secondShow();
            show.sets = show.sets.map((set) => ({
                ...set,
                coordinates: {
                    ...set.coordinates,
                    t1: { x: feet / 10, y: 0 },
                },
            }));
            return (
                await planDrillAppendInTransaction(db, show, {
                    leadInCounts: 8,
                })
            ).offField;
        };
        // The floor's side edge is 70 ft from center; its steps are 2.5 ft
        expect(await at(71)).toEqual([]);
        expect(await at(74)).toEqual(["T1"]);
    });
});

describeDbTests("drill import round trip of generated .3dz shows", (it) => {
    const gaps: Record<string, RoundTripGap> = {};

    for (const [name, make] of ROUND_TRIP_SHOWS) {
        it(`${name} arrives where it was generated`, async ({ db }) => {
            const synth = make();
            const show = await parseDrillPackage(await writeThreeDz(synth));
            const { plan, result, resolver } = await importShow(db, show);

            // The same mapping the planner is given: source units to canvas pixels
            const field = await getFieldPropertiesInTransaction({ tx: db });
            const front = frontSidelineUnits(show.grid);
            const toFieldSteps = 22.5 / field.stepSizeInches;
            const toCanvas = (p: DrillPoint): [number, number] => [
                field.centerFrontPoint.xPixels +
                    p.x *
                        show.grid.stepsPerUnitX *
                        toFieldSteps *
                        field.pixelsPerStep,
                field.centerFrontPoint.yPixels -
                    (front - p.y) *
                        show.grid.stepsPerUnitY *
                        toFieldSteps *
                        field.pixelsPerStep,
            ];
            /** Pixels as eight-to-five steps, the unit of the generated tracks */
            const pxToSteps = (px: number) =>
                px / field.pixelsPerStep / toFieldSteps;

            const boundaries = new Set(synth.sets.map((s) => s.count));
            const fitted = plan.routes.length + plan.trails.length > 0;
            const kind: RoundTripGap["kind"] = plan.notices.some((n) =>
                LOSSY_NOTICES.has(n.kind),
            )
                ? "reported"
                : fitted
                  ? "kept"
                  : plan.exactPaths.length > 0
                    ? "exact"
                    : "straight";
            const gap: RoundTripGap = { kind, endpoints: 0, anyCount: 0 };
            let worstAt = "";
            for (const marcher of plan.marchers) {
                const generated = synth.markers.find(
                    (m) => m.id === marcher.key,
                )!;
                const id = result.marcherIds.get(marcher.key)!;
                for (const [count, p] of generated.track.entries()) {
                    if (!p) continue;
                    // Count k is beat position k + 1: beat 0 is page 0's
                    const [x, y] = resolver.positionAt(id, count + 1);
                    const [wx, wy] = toCanvas(p);
                    const steps = pxToSteps(Math.hypot(x - wx, y - wy));
                    if (steps > gap.anyCount) {
                        gap.anyCount = steps;
                        worstAt = `${marcher.key} count ${count}`;
                    }
                    if (boundaries.has(count)) {
                        gap.endpoints = Math.max(gap.endpoints, steps);
                    }
                }
            }
            gaps[name] = gap;

            expect(result.marcherIds.size).toBe(
                plan.marchers.length + plan.items.length,
            );
            if (kind === "straight" || kind === "exact") {
                expect(gap.anyCount, worstAt).toBeLessThanOrEqual(0.01);
            } else if (kind === "kept") {
                expect(gap.anyCount, worstAt).toBeLessThanOrEqual(
                    CURVE_TOLERANCE_STEPS,
                );
            }
            expect(gap.endpoints, worstAt).toBeLessThanOrEqual(0.01);
        });
    }

    it("records the worst gap of every show", () => {
        // Set DRILL_ROUND_TRIP_OUT to a file path to keep the gaps as JSON
        const out = process.env.DRILL_ROUND_TRIP_OUT;
        if (out) writeFileSync(out, JSON.stringify(gaps, null, 2));
        expect(Object.keys(gaps).sort()).toEqual(
            ROUND_TRIP_SHOWS.map(([n]) => n).sort(),
        );
        for (const gap of Object.values(gaps)) {
            expect(Number.isFinite(gap.anyCount)).toBe(true);
            expect(gap.anyCount).toBeGreaterThanOrEqual(gap.endpoints);
        }
        // Every generated walk is kept: exactly, or by a route or trail within the tolerance
        expect(
            Object.entries(gaps)
                .filter(([, g]) => g.kind === "reported")
                .map(([name]) => name),
        ).toEqual([]);
    });
});
