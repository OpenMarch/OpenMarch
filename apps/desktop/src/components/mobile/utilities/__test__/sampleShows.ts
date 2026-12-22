/**
 * Sample shows for the `.om` props and cues export, built with the app's own database
 * functions on the `marchersAndPages` show (76 performers; page 0, then pages of 8 counts: page
 * k ends on beat 1 + 8k). Between them they have curved paths (an arc and a drawn smooth path),
 * a tarp (rectangle), a round platform, an arc backdrop filled to its chord, a polygon, an open
 * freehand line, built-in models (a marimba and a speaker), props that move, turn and resize,
 * a turn that cuts into the one before it, a bass drum facing side 2 from the start, and
 * performers with Facing and Visible cues.
 */
import { and, asc, eq } from "drizzle-orm";
import { schema, type DbConnection } from "@/test/base";
import {
    createItems,
    setItemGeometry,
    updateItems,
} from "@/db-functions/items";
import { createCues, type NewCueArgs } from "@/db-functions/cues";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { setMovePath } from "@/db-functions/timelineCommands";
import { drawRoute } from "@/db-functions/timelineRoutes";
import { acquireExportResolver } from "@/timeline/timelineExport";

const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all()
    ).map((b) => b.id);

const timelineOver = async (db: DbConnection, start: number, end: number) =>
    (
        await db
            .select({ id: schema.timelines.id })
            .from(schema.timelines)
            .where(
                and(
                    eq(schema.timelines.start_beat, start),
                    eq(schema.timelines.end_beat, end),
                ),
            )
            .all()
    )[0]!.id;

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

const visible = (beatId: number, marcherIds: number[], on: boolean) => ({
    type: "visible",
    beatId,
    value: on ? "builtin:visible.on" : "builtin:visible.off",
    marcherIds,
});

/**
 * "props-stage": a tarp that moves, turns and grows; a round platform that turns twice, the
 * second turn cutting into the first; an arc backdrop hidden until page 2; a marimba (equipment,
 * a built-in model) turned by its stored rotation. Marcher 1 walks an arc; marchers 2 to 5 have
 * Facing and Visible cues; marcher 6 is a bass drum (side 2 from the start).
 */
export async function buildPropsStage(db: DbConnection): Promise<void> {
    const beats = await beatIds(db);
    const [tarp, platform, backdrop, marimba] = await createItems({
        db,
        newItems: [
            {
                kind: "prop",
                name: "Tarp",
                surfaceType: "floor",
                home: [500, 300],
                beatId: beats[1]!,
                geometry: { outlineType: "rectangle", width: 10, depth: 5 },
            },
            {
                kind: "prop",
                name: "Platform",
                surfaceType: "platform",
                home: [900, 250],
                beatId: beats[1]!,
                geometry: { outlineType: "circle", width: 3, depth: 3 },
            },
            {
                kind: "prop",
                name: "Backdrop",
                home: [700, 120],
                beatId: beats[1]!,
                geometry: {
                    outlineType: "arc",
                    width: 8,
                    depth: 2,
                    customOutline: {
                        points: [
                            { x: -0.5, y: 0.5 },
                            { x: 0, y: -0.5 },
                            { x: 0.5, y: 0.5 },
                        ],
                    },
                },
            },
            {
                kind: "equipment",
                name: "Marimba",
                model: "pit/marimba-5.0",
                home: [800, 520],
                beatId: beats[1]!,
                geometry: {
                    outlineType: "rectangle",
                    width: 2.5,
                    depth: 1,
                    rotation: 20,
                },
            },
        ],
    });
    await updateItems({
        db,
        modifiedItems: [
            { itemId: tarp!.id, color: "rgba(40, 90, 160, 1)" },
            { itemId: platform!.id, color: "rgba(200, 120, 30, 0.8)" },
        ],
    });

    // Moves over pages 1 and 2 (beats 1 to 17): the tarp across the field, marcher 1 on an arc
    const resolver = await acquireExportResolver(db);
    const [x1, y1] = resolver.positionAt(1, 1);
    await moveMarchersInTarget({
        db,
        target: { kind: "range", start: 1, end: 17 },
        moves: [
            { marcherId: tarp!.marcher_id, x: 800, y: 340 },
            { marcherId: platform!.marcher_id, x: 950, y: 300 },
            { marcherId: 1, x: x1 + 180, y: y1 },
        ],
    });
    await setMovePath({
        db,
        timelineId: await timelineOver(db, 1, 17),
        style: "arc",
    });

    // The tarp grows deeper over 5 counts landing on beat 25; the marimba turns over 3 to beat 30
    await setItemGeometry({
        db,
        itemId: tarp!.id,
        beatId: beats[25]!,
        geometry: {
            outlineType: "rectangle",
            width: 10,
            depth: 10,
            transitionLength: 5,
        },
    });
    await setItemGeometry({
        db,
        itemId: marimba!.id,
        beatId: beats[30]!,
        geometry: {
            outlineType: "rectangle",
            width: 2.5,
            depth: 1,
            rotation: 60,
            transitionLength: 3,
        },
    });

    // A bass drum: side 2 from the start, without a cue
    await db
        .update(schema.marchers)
        .set({ section: "Bass Drum" })
        .where(eq(schema.marchers.id, 6))
        .run();

    await createCues({
        db,
        newCues: [
            // Props: the tarp turns a quarter over 4 counts; the platform turns left, then
            // back to the front starting before the first turn has landed
            facing(beats[12]!, [tarp!.marcher_id], "angle", 4, { degrees: 90 }),
            facing(beats[20]!, [platform!.marcher_id], "turnLeft", 3),
            facing(beats[22]!, [platform!.marcher_id], "front", 4),
            visible(beats[1]!, [backdrop!.marcher_id], false),
            visible(beats[17]!, [backdrop!.marcher_id], true),
            // Performers
            facing(beats[9]!, [2], "back", 3),
            facing(beats[5]!, [3], "angle", null, { degrees: 45 }),
            facing(beats[30]!, [4, 2], "turnRight", 8),
            facing(beats[40]!, [6], "front", 2),
            visible(beats[16]!, [5], false),
            visible(beats[33]!, [5], true),
        ],
    });
}

/**
 * "props-lines": a polygon riser that moves and shrinks while it turns, an open freehand rope
 * line, an ellipse, and a speaker (a built-in model) that moves; marcher 10 walks a drawn smooth
 * path; a block of performers turns to the back mid-move and one leaves the field for good.
 */
export async function buildPropsLines(db: DbConnection): Promise<void> {
    const beats = await beatIds(db);
    const [riser, rope, pool, speaker] = await createItems({
        db,
        newItems: [
            {
                kind: "prop",
                name: "Riser",
                surfaceType: "platform",
                home: [600, 400],
                beatId: beats[1]!,
                geometry: {
                    outlineType: "polygon",
                    width: 6,
                    depth: 4,
                    customOutline: {
                        points: [
                            { x: -0.5, y: 0.5 },
                            { x: 0.5, y: 0.5 },
                            { x: 0.3, y: -0.5 },
                            { x: -0.3, y: -0.5 },
                        ],
                    },
                },
            },
            {
                kind: "prop",
                name: "Rope",
                surfaceType: "obstacle",
                home: [1000, 200],
                beatId: beats[1]!,
                geometry: {
                    outlineType: "freehand",
                    width: 12,
                    depth: 2,
                    customOutline: {
                        points: [
                            { x: -0.5, y: 0 },
                            { x: -0.2, y: -0.5 },
                            { x: 0.1, y: 0.5 },
                            { x: 0.5, y: 0 },
                        ],
                        closed: false,
                    },
                },
            },
            {
                kind: "prop",
                name: "Pool",
                surfaceType: "floor",
                home: [400, 150],
                beatId: beats[1]!,
                geometry: { outlineType: "circle", width: 6, depth: 3 },
            },
            {
                kind: "equipment",
                name: "Speaker",
                model: "pit/speaker-tall",
                home: [300, 520],
                beatId: beats[1]!,
                geometry: { outlineType: "rectangle", width: 0.6, depth: 0.5 },
            },
        ],
    });
    void rope;
    const resolver = await acquireExportResolver(db);
    const [x10, y10] = resolver.positionAt(10, 17);
    await moveMarchersInTarget({
        db,
        target: { kind: "range", start: 17, end: 33 },
        moves: [
            { marcherId: riser!.marcher_id, x: 760, y: 420 },
            { marcherId: speaker!.marcher_id, x: 340, y: 560 },
            { marcherId: 10, x: x10 + 240, y: y10 },
        ],
    });
    await drawRoute({
        db,
        timelineId: await timelineOver(db, 17, 33),
        marcherId: 10,
        points: [
            { at: [x10 + 80, y10 - 90], tension: 1 },
            { at: [x10 + 170, y10 + 60], tension: 1 },
        ],
    });
    // The riser shrinks over 6 counts landing on beat 30, while it turns (below)
    await setItemGeometry({
        db,
        itemId: riser!.id,
        beatId: beats[30]!,
        geometry: {
            outlineType: "polygon",
            width: 3,
            depth: 2,
            transitionLength: 6,
            customOutline: {
                points: [
                    { x: -0.5, y: 0.5 },
                    { x: 0.5, y: 0.5 },
                    { x: 0.3, y: -0.5 },
                    { x: -0.3, y: -0.5 },
                ],
            },
        },
    });
    await createCues({
        db,
        newCues: [
            facing(beats[28]!, [riser!.marcher_id], "angle", 6, {
                degrees: -135,
            }),
            facing(beats[44]!, [pool!.marcher_id], "side1", null),
            facing(beats[21]!, [11, 12, 13, 14], "back", 4),
            facing(beats[37]!, [11, 12, 13, 14], "angle", 2, { degrees: 200 }),
            visible(beats[25]!, [15], false),
        ],
    });
}

export const SAMPLE_SHOWS = {
    "props-stage": buildPropsStage,
    "props-lines": buildPropsLines,
} as const;
