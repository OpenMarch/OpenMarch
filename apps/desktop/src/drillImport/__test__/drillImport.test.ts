import { expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import {
    checkExactPath,
    compileCues,
    createResolver,
    cueValueAt,
    exactPointAt,
    TICKS_PER_BEAT,
    type Resolver,
} from "@openmarch/core";
import {
    followGroups,
    type DrillPath,
    type DrillPoint,
    type DrillShow,
} from "@openmarch/drill-interop";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import { readTimelineTables } from "@/timeline/timelineRows";
import { getCues } from "@/db-functions/cues";
import { compileShowCues } from "@/cues/showCues";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import { planDrillImport, type DrillImportPlan } from "../planDrillImport";
import { writeDrillImportInTransaction } from "../writeDrillImport";
import { readDrillFile } from "../importDrill";
import {
    appendDrillInTransaction,
    planDrillAppendInTransaction,
} from "../appendDrillImport";

const STEPS_PER_UNIT = 120 / 22.5;

const grid: DrillShow["grid"] = {
    border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
    stepsPerUnitX: STEPS_PER_UNIT,
    stepsPerUnitY: STEPS_PER_UNIT,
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

describeDbTests("drill import", (it) => {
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
        const equipment = (
            performerId: string,
            count: number,
            carry: "sabre" | "flag",
        ) => ({
            kind: "equipment" as const,
            performerId,
            count,
            carry,
            source: carry === "sabre" ? "7000" : "5000",
        });
        const show: DrillShow = {
            ...syntheticShow(),
            changes: [
                { kind: "facing", performerId: "t2", count: 0, degrees: 180 },
                equipment("t1", 0, "sabre"),
                equipment("t3", 0, "flag"),
                equipment("t3", 4, "sabre"),
                equipment("t1", 6, "flag"),
                equipment("t3", 9, "flag"),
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
        // a sabre from count 0, a flag from the drill's count 6
        expect([0, 1, 5, 6, 7].map((c) => [c, held("t1", c)])).toEqual([
            [0, "builtin:equipment.sabre"],
            [1, "builtin:equipment.sabre"],
            [5, "builtin:equipment.sabre"],
            [6, "builtin:equipment.flag"],
            [7, "builtin:equipment.flag"],
        ]);
        // a flag from count 0, a sabre from count 4, a flag again from count 9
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

    it("flags a hold inside a move, which a move can't keep yet, and still arrives on time", async ({
        db,
    }) => {
        const base = syntheticShow();
        // h stands for counts 1-2, walks 3 units over counts 3-6, stands for counts 7-8
        const holdThenWalk: DrillPath = {
            from: { x: 0, y: -4 },
            segments: [
                { kind: "line", to: { x: 0, y: -4 }, at: 0.25 },
                { kind: "line", to: { x: 3, y: -4 }, at: 0.75 },
                { kind: "line", to: { x: 3, y: -4 }, at: 1 },
            ],
        };
        const show: DrillShow = {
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
                ...(i === 1
                    ? { paths: { ...set.paths, h: holdThenWalk } }
                    : {}),
            })),
        };
        const { plan, result, resolver, toCanvas, pps } = await importShow(
            db,
            show,
        );
        // A marcher who joins a move partway finishes with the move (spec D-12), and a row that
        // ends early stops short, so holds inside a move wait for exact paths or late-join
        // timing (D-25). Until then the walk is even over the move, and the hold is reported.
        expect(plan.notices).toContainEqual(
            expect.objectContaining({ kind: "pause", page: "2", label: "H1" }),
        );
        const h = result.marcherIds.get("h")!;
        for (const [beat, x] of [
            [1, 0],
            [5, 1.5],
            [9, 3],
        ] as const) {
            expect(
                stepsApart(
                    resolver.positionAt(h, beat),
                    toCanvas({ x, y: -4 }),
                    pps,
                ),
                `beat ${beat}`,
            ).toBeLessThan(1e-6);
        }
    });

    it("is one undo step back to the empty show, and redo brings back the same rows", async ({
        db,
    }) => {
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
        const rows = async () => {
            const out: unknown[][] = [];
            for (const table of tables)
                out.push(await db.select().from(table).all());
            return out;
        };
        const before = await rows();
        await importShow(db, syntheticShow());
        const after = await rows();
        expect(after).not.toEqual(before);

        expect((await performUndo(db)).success).toBe(true);
        expect(await rows()).toEqual(before);
        expect((await performRedo(db)).success).toBe(true);
        expect(await rows()).toEqual(after);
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

            // Every drawn walk also converts to an exact path (ADR 0018) that keeps the source's
            // timing: no rule broken, and within a hundredth of a step at every eighth of the move
            expect(plan.exactPaths.length).toBe(
                show.sets.reduce(
                    (n, s) => n + Object.keys(s.paths ?? {}).length,
                    0,
                ),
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
            ["added", "X1", "2"],
            ["absent", "C1", "2"],
        ]);
        // every notice names a new page, numbered on from the show's own (0, 1, 1A, 1B)
        for (const n of notices)
            expect(["2", "3", "3A", "3B"]).toContain(n.page);

        // one undo step back to the first show
        expect((await performUndo(db)).success).toBe(true);
        expect(await db.select().from(schema.pages).all()).toEqual(before);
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
    });
});
