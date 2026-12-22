import { afterEach, expect } from "vitest";
import {
    EXACT_DEFAULT_TOLERANCE,
    FieldProperties,
    TICKS_PER_BEAT,
} from "@openmarch/core";
import { safeValidateOpenMarchData } from "@openmarch/schema";
import { describeDbTests, type DbConnection } from "@/test/base";
import type { DB } from "@/global/database/db";
import { FieldPropertiesSchema } from "@/components/field/fieldPropertiesSchema";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { setExactPath } from "@/db-functions/timelineExactPaths";
import { splitTimelineAtBeat } from "@/db-functions/timelineSplitAtBeat";
import { exactPathFromSamples } from "@/pathways/recordedPath";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import { acquireExportResolver } from "@/timeline/timelineExport";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { toOpenMarchSchema } from "../dots-to-om";
import { stepAxesOf } from "../exact-paths-export";
import { worstGapToApp } from "./exactPathPlayback";

/**
 * Recorded takes (Record mode, a stored exact path) in the `.om` export: the file validates with
 * `@openmarch/schema`, and a reader playing it (EP-R2, straight lines where it has no path) keeps
 * every performer within a billionth of a step of the app's `positionAt` at every tick: the export
 * copies the stored path (EP-C6) instead of sampling it again. Also after the take's end spot
 * moves (EP-F stretches the path), after the move is split, and for a take that starts mid-page
 * and ends in the next page.
 */

afterEach(() => stopTimelineResolver());

/** A copied path plays as the app does, to rounding (a sampled one is within 1/100 of a step) */
const STEP_TOLERANCE = 1e-9;
/** One sample every 7 ticks, about 70 per count, as a take records */
const SAMPLE_EVERY = 7;

type Walk = (share: number, x0: number, y0: number) => [number, number];

const fieldProperties = async (db: DbConnection) => {
    const row = await db.query.field_properties.findFirst();
    return new FieldProperties(
        FieldPropertiesSchema.parse(JSON.parse(row!.json_data)),
    );
};

const pageEnds = async (db: DbConnection) => {
    const { pages } = await readShowTiming(db);
    return [...pages].sort((a, b) => a.order - b.order).map(pageEndBeat);
};

/** Moves marcher 1 over [start, end] to `endXY` and stores a take of `walk` as its exact path. */
async function recordTake(
    db: DbConnection,
    start: number,
    end: number,
    endXY: [number, number],
    walk: Walk,
) {
    const before = await acquireExportResolver(db);
    const [x0, y0] = before.positionAt(1, start);
    await moveMarchersInTarget({
        db,
        target: { kind: "range", start, end },
        moves: [{ marcherId: 1, x: endXY[0], y: endXY[1] }],
    });
    const timeline = (await db.query.timelines.findMany()).find(
        (t) => t.start_beat === start && t.end_beat === end,
    )!;
    const ticks = Math.round((end - start) * TICKS_PER_BEAT);
    const samples = [];
    for (let tick = 0; tick < ticks; tick += SAMPLE_EVERY) {
        const [x, y] = walk(tick / ticks, x0, y0);
        samples.push({ tick, x, y });
    }
    samples.push({ tick: ticks, x: endXY[0], y: endXY[1] });
    const path = exactPathFromSamples(samples, ticks, EXACT_DEFAULT_TOLERANCE);
    expect(path).not.toBeNull();
    await setExactPath({
        db,
        timelineId: timeline.id,
        marcherId: 1,
        path: path!,
    });
    return timeline;
}

/** Exports the show, validates it, and plays it against the app. */
async function exportAndPlay(db: DbConnection) {
    const show = await toOpenMarchSchema(db as unknown as DB);
    const valid = safeValidateOpenMarchData(show);
    expect(valid.success).toBe(true);
    const ends = await pageEnds(db);
    const { worst, at } = worstGapToApp({
        show,
        app: await acquireExportResolver(db),
        axes: stepAxesOf(await fieldProperties(db)),
        endTick: Math.max(...ends) * TICKS_PER_BEAT,
    });
    const paths = show.exactPaths!.filter((e) => e.marcherId === "1");
    return { paths, worst, at };
}

describeDbTests("recorded takes in the .om export", (it) => {
    it("plays a take with holds and a wiggle, after moving its end and after a split", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ends = await pageEnds(db);
        const start = ends[2]!;
        const end = ends[3]!;
        const before = await acquireExportResolver(db);
        const [x0, y0] = before.positionAt(1, start);
        const endXY: [number, number] = [x0 + 150, y0 + 40];
        // Stands for a fifth, wiggles, stands again, then walks to the end
        const hold: [number, number] = [x0 + 80, y0 + 25 * Math.sin(9)];
        const timeline = await recordTake(db, start, end, endXY, (f) => {
            if (f < 0.2) return [x0, y0];
            if (f < 0.5) {
                const g = (f - 0.2) / 0.3;
                return [x0 + 80 * g, y0 + 25 * Math.sin(g * 9)];
            }
            if (f < 0.6) return hold;
            const g = (f - 0.6) / 0.4;
            return [
                hold[0] + (endXY[0] - hold[0]) * g,
                hold[1] + (endXY[1] - hold[1]) * g,
            ];
        });

        const recorded = await exportAndPlay(db);
        expect(recorded.paths.length).toBeGreaterThan(0);
        expect(recorded.worst, recorded.at).toBeLessThan(STEP_TOLERANCE);

        await moveMarchersInTarget({
            db,
            target: { kind: "range", start, end },
            moves: [{ marcherId: 1, x: endXY[0] + 30, y: endXY[1] - 50 }],
        });
        const moved = await exportAndPlay(db);
        expect(moved.paths.length).toBeGreaterThan(0);
        expect(moved.worst, moved.at).toBeLessThan(STEP_TOLERANCE);

        await splitTimelineAtBeat({
            db,
            timelineId: timeline.id,
            beat: Math.round(start + (end - start) * 0.37),
        });
        const split = await exportAndPlay(db);
        expect(split.worst, split.at).toBeLessThan(STEP_TOLERANCE);
    });

    it("plays a take that starts mid-page and ends in the next page", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ends = await pageEnds(db);
        const start = ends[2]! + 2;
        const end = ends[3]! + 3;
        const before = await acquireExportResolver(db);
        const [x0, y0] = before.positionAt(1, start);
        const endXY: [number, number] = [x0 - 90, y0 + 70];
        await recordTake(db, start, end, endXY, (f) => [
            x0 + (endXY[0] - x0) * f + 20 * Math.sin(f * 7),
            y0 + (endXY[1] - y0) * f,
        ]);

        const { paths, worst, at } = await exportAndPlay(db);
        expect(paths.length).toBeGreaterThan(0);
        expect(worst, at).toBeLessThan(STEP_TOLERANCE);
    });
});
