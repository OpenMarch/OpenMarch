import { afterEach, expect } from "vitest";
import { asc } from "drizzle-orm";
import { FieldProperties, TICKS_PER_BEAT } from "@openmarch/core";
import {
    exactPlayer,
    linearAt,
    readOpenMarchShow,
    showStateAt,
    toOpenMarchJson,
    validateOpenMarchData,
    type OpenMarchShowData,
} from "@openmarch/schema";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import type { DB } from "@/global/database/db";
import { FieldPropertiesSchema } from "@/components/field/fieldPropertiesSchema";
import { createCues, type NewCueArgs } from "@/db-functions/cues";
import { createItems } from "@/db-functions/items";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import { acquireExportResolver } from "@/timeline/timelineExport";
import { readTimelinePageSnapshot } from "@/timeline/timelinePagePositions";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { exportOpenMarchShow } from "../dots-to-om";
import { exportExactPaths, stepAxesOf, toSteps } from "../exact-paths-export";
import { buildNewParts, readNewPartRows } from "../new-parts-export";
import { worstGapToApp } from "./exactPathPlayback";
import { SAMPLE_SHOWS } from "./sampleShows";

/**
 * Exports end at the show's end, the last page's (docs/timeline/endless-counts.md rules 4, 5 and
 * 9), the phone's `.om` included: a move or cue that starts past it is left out, one that runs
 * across it stops there, and a reader holds everyone on the last set after it. A show with
 * nothing past its end exports as before.
 */

afterEach(() => stopTimelineResolver());

const exportShow = async (db: DbConnection) =>
    (await exportOpenMarchShow(db as unknown as DB)).show;

const axesOf = async (db: DbConnection) => {
    const row = await db.query.field_properties.findFirst();
    return stepAxesOf(
        new FieldProperties(
            FieldPropertiesSchema.parse(JSON.parse(row!.json_data)),
        ),
    );
};

const showEndBeatOf = async (db: DbConnection) => {
    const { pages } = await readShowTiming(db);
    const last = [...pages].sort((a, b) => a.order - b.order).at(-1)!;
    return pageEndBeat(last);
};

const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all()
    ).map((b) => b.id);

const facing = (
    beatId: number,
    marcherIds: number[],
    value: string,
    transition: number | null,
    settings?: Record<string, unknown>,
): NewCueArgs => ({
    type: "facing",
    beatId,
    value: `builtin:facing.${value}`,
    marcherIds,
    transition,
    ...(settings && { settings }),
});

const visibleOff = (beatId: number, marcherIds: number[]): NewCueArgs => ({
    type: "visible",
    beatId,
    value: "builtin:visible.off",
    marcherIds,
});

const lastPageId = (show: OpenMarchShowData) =>
    [...show.pages].sort((a, b) => a.startBeatIndex - b.startBeatIndex).at(-1)!
        .id;

describeDbTests("dots-to-om past the show's end", (it) => {
    it("cuts moves and cues at the show's end, and a reader holds on the last set", async ({
        db,
        marchersAndPages: _,
    }) => {
        const end = await showEndBeatOf(db);
        const endTick = end * TICKS_PER_BEAT;
        const [tarp] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Tarp",
                    surfaceType: "floor",
                    home: [500, 300],
                    beatId: (await beatIds(db))[1]!,
                    geometry: { outlineType: "rectangle", width: 10, depth: 5 },
                },
            ],
        });
        const prop = tarp!.marcher_id;
        const before = await acquireExportResolver(db);
        const [x1, y1] = before.positionAt(1, end);
        const [x2, y2] = before.positionAt(2, end);
        const [px, py] = before.positionAt(prop, end);
        // Marcher 1 and the tarp walk across the end; marcher 2 walks only after it
        await moveMarchersInTarget({
            db,
            target: { kind: "range", start: end - 4, end: end + 4 },
            moves: [
                { marcherId: 1, x: x1 + 96, y: y1 },
                { marcherId: prop, x: px + 120, y: py + 60 },
            ],
        });
        await moveMarchersInTarget({
            db,
            target: { kind: "range", start: end, end: end + 8 },
            moves: [{ marcherId: 2, x: x2 + 96, y: y2 + 48 }],
        });
        const beats = await beatIds(db);
        expect(beats.length).toBeGreaterThan(end + 8);
        expect(await showEndBeatOf(db)).toBe(end);
        await createCues({
            db,
            newCues: [
                // A turn across the end (lands on end + 1 over 5 counts), one wholly past it
                facing(beats[end + 1]!, [4], "back", 5),
                facing(beats[end + 4]!, [3], "back", 2),
                visibleOff(beats[end + 2]!, [5]),
                // The tarp turns and hides only past the end
                facing(beats[end + 2]!, [prop], "angle", null, { degrees: 90 }),
                visibleOff(beats[end + 3]!, [prop]),
            ],
        });

        const show = await exportShow(db);
        expect(() => validateOpenMarchData(show)).not.toThrow();
        const read = readOpenMarchShow(JSON.parse(toOpenMarchJson(show)));
        if (!read.success) throw read.error;
        expect(read.skipped).toEqual([]);

        // No exact path runs past the end; the one across it stops there
        const allPaths = [
            ...(show.exactPaths ?? []),
            ...(show.props?.exactPaths ?? []),
        ];
        for (const entry of allPaths)
            expect(entry.endTick).toBeLessThanOrEqual(endTick);
        // Uncut, marcher 2 walks from the end, and marcher 1 and the tarp across it
        const axes = await axesOf(db);
        const uncut = await exportExactPaths(
            (await readTimelinePageSnapshot(db)).walks!,
            [1, 2, prop],
            axes,
        );
        const uncutOf = (id: number) =>
            uncut.filter((e) => e.marcherId === String(id));
        expect(uncutOf(2).some((e) => e.startTick === endTick)).toBe(true);
        expect(uncutOf(1).some((e) => e.endTick > endTick)).toBe(true);
        expect(uncutOf(prop).some((e) => e.endTick > endTick)).toBe(true);
        expect(show.exactPaths!.filter((e) => e.marcherId === "2")).toEqual(
            uncutOf(2).filter((e) => e.startTick < endTick),
        );
        const crossing = show.exactPaths!.find(
            (e) => e.marcherId === "1" && e.endTick === endTick,
        )!;
        expect(crossing.startTick).toBe((end - 4) * TICKS_PER_BEAT);
        const propCrossing = show.props!.exactPaths!.find(
            (e) => e.marcherId === String(prop),
        )!;
        expect(propCrossing.endTick).toBe(endTick);

        // Where the cut paths stop is where the app has them at the end: the last set
        const app = await acquireExportResolver(db);
        const last = lastPageId(show);
        const lastSet = (id: number) =>
            show.coordinates.find(
                (c) => c.marcherId === String(id) && c.pageId === last,
            )!;
        const [cx, cy] = exactPlayer(crossing.path).pointAt(
            crossing.endTick - crossing.startTick,
        );
        const [ax, ay] = toSteps(axes, ...app.positionAt(1, end));
        expect(Math.hypot(cx - ax, cy - ay)).toBeLessThan(0.01);
        expect(
            Math.hypot(cx - lastSet(1).xSteps, cy - lastSet(1).ySteps),
        ).toBeLessThan(0.01);
        const propSet = show.props!.coordinates.find(
            (c) => c.propId === String(prop) && c.pageId === last,
        )!;
        const [qx, qy] = exactPlayer(propCrossing.path).pointAt(
            propCrossing.endTick - propCrossing.startTick,
        );
        expect(
            Math.hypot(qx - propSet.xSteps, qy - propSet.ySteps),
        ).toBeLessThan(0.01);
        // Marcher 2 hadn't moved by the end
        expect(lastSet(2).xSteps).toBeCloseTo(toSteps(axes, x2, y2)[0], 9);
        expect(lastSet(2).ySteps).toBeCloseTo(toSteps(axes, x2, y2)[1], 9);

        // Up to the end, the file plays as the app does
        const { worst, at } = worstGapToApp({ show, app, axes, endTick });
        expect(worst, at).toBeLessThan(0.01);

        // Cues: nothing starts past the end; the turn across it stops partway, at the end
        const facingOf = (id: number) =>
            show.facing?.find((f) => f.marcherId === String(id));
        expect(facingOf(3)).toBeUndefined();
        expect(show.visible?.find((v) => v.marcherId === "5")).toBeUndefined();
        const turn = facingOf(4)!;
        expect(turn.keys.at(-1)!.tick).toBeLessThanOrEqual(endTick);
        const atEnd = linearAt(turn.keys, endTick, (k) => k.degrees, 0);
        expect(Math.abs(atEnd)).toBeGreaterThan(0);
        expect(Math.abs(atEnd)).toBeLessThan(180);
        const tarpItem = show.props!.items.find((p) => p.id === String(prop))!;
        expect(tarpItem.facing).toBeUndefined();
        expect(tarpItem.visible).toBeUndefined();
        for (const track of [...(show.facing ?? []), ...(show.visible ?? [])])
            for (const key of track.keys)
                expect(key.tick).toBeLessThanOrEqual(endTick);
        for (const item of show.props!.items)
            for (const key of [
                ...item.size,
                ...(item.facing ?? []),
                ...(item.visible ?? []),
            ])
                expect(key.tick).toBeLessThanOrEqual(endTick);

        // After the end a reader holds everyone where they are at the end, on the last set
        const lastStoredTick = beats.length * TICKS_PER_BEAT;
        const held = showStateAt(read.data, endTick, read);
        for (const p of held.performers) {
            const set = lastSet(Number(p.id));
            expect(
                Math.hypot(p.xSteps - set.xSteps, p.ySteps - set.ySteps),
            ).toBeLessThan(0.01);
        }
        for (let tick = endTick; tick <= lastStoredTick; tick += 120) {
            const state = showStateAt(read.data, tick, read);
            expect(state.performers).toEqual(held.performers);
            expect(state.props).toEqual(held.props);
        }
    });

    for (const [name, build] of Object.entries(SAMPLE_SHOWS))
        it(`${name}: nothing past the end, so cutting at the end changes nothing`, async ({
            db,
            marchersAndPages: _,
        }) => {
            await build(db);
            const end = await showEndBeatOf(db);
            const snapshot = await readTimelinePageSnapshot(db);
            const axes = await axesOf(db);
            const ids = (
                await db
                    .select({ id: schema.marchers.id })
                    .from(schema.marchers)
            ).map((m) => m.id);
            const whole = await exportExactPaths(snapshot.walks!, ids, axes);
            expect(whole.length).toBeGreaterThan(0);
            expect(
                await exportExactPaths(snapshot.walks!, ids, axes, {
                    showEndTick: end * TICKS_PER_BEAT,
                }),
            ).toEqual(whole);

            const rows = await readNewPartRows(db);
            const itemIds = new Set(rows.items.map((i) => i.marcher_id));
            const timing = await db
                .select()
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
            const input = {
                rows,
                performers: ids
                    .filter((id) => !itemIds.has(id))
                    .map((id) => ({
                        id,
                        section: "Snare",
                        label: `S${id}`,
                    })),
                beats: timing.map((b) => ({
                    id: b.id,
                    position: b.position,
                    duration: b.duration,
                })),
                positionRows: [],
                pageIds: [],
                walks: undefined,
                axes,
            };
            const parts = await buildNewParts(input);
            expect(parts.facing ?? parts.props).toBeDefined();
            expect(await buildNewParts({ ...input, showEndBeat: end })).toEqual(
                parts,
            );
        });
});
