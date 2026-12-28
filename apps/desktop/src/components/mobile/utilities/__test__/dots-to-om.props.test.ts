import fs from "fs";
import path from "path";
import { afterEach, expect } from "vitest";
import { asc, eq, sql } from "drizzle-orm";
import { FieldProperties } from "@openmarch/core";
import {
    readOpenMarchShow,
    safeValidateOpenMarchData,
    toOpenMarchFile,
    toOpenMarchJson,
    type OpenMarchShowData,
} from "@openmarch/schema";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { createCues } from "@/db-functions/cues";
import type { DB } from "@/global/database/db";
import { FieldPropertiesSchema } from "@/components/field/fieldPropertiesSchema";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { TRAVEL_TOLERANCE } from "../track-keys";
import { exportOpenMarchShow } from "../dots-to-om";
import { stepAxesOf } from "../exact-paths-export";
import { compareWithApp, type ParityReport } from "./showParity";
import { SAMPLE_SHOWS } from "./sampleShows";

/**
 * Props, Facing and Visible in the `.om` export (schema 0.4.0): sample shows built with the
 * app's database functions are exported, written as the phone gets them, read back as a reader
 * reads them, and played with the schema's `showStateAt`. That is compared with the app's own
 * resolvers (`showParity.ts`) every 10 ticks and on every page start: positions, facing,
 * visibility, and each prop's center, turn, size and footprint points.
 *
 * To keep the shows and their exports (`<name>.dots` and `<name>.new.om`, plain JSON):
 *
 *     OM_PROPS_SAMPLES_DIR=/some/dir pnpm --dir apps/desktop exec vitest run \
 *         src/components/mobile/utilities/__test__/dots-to-om.props.test.ts
 */

const SAMPLES_DIR = process.env.OM_PROPS_SAMPLES_DIR ?? "";

afterEach(() => stopTimelineResolver());

const axesOf = async (db: DbConnection) => {
    const row = await db.query.field_properties.findFirst();
    return stepAxesOf(
        new FieldProperties(
            FieldPropertiesSchema.parse(JSON.parse(row!.json_data)),
        ),
    );
};

/** The file as the phone gets it, read back as a reader reads it */
async function asPhoneReadsIt(show: OpenMarchShowData) {
    const bytes = await toOpenMarchFile(show, { compressed: false });
    const read = readOpenMarchShow(JSON.parse(new TextDecoder().decode(bytes)));
    if (!read.success) throw read.error;
    return read;
}

/** Steps for places, degrees for turns, 1e-6 of a step for sizes (all far below what's drawn) */
const expectParity = (report: ParityReport) => {
    const at = (w: { value: number; at: string }) => `${w.value} (${w.at})`;
    expect(
        report.performerPosition.value,
        at(report.performerPosition),
    ).toBeLessThan(0.01);
    expect(
        report.performerFacing.value,
        at(report.performerFacing),
    ).toBeLessThan(1e-6);
    expect(report.performerVisible.value, at(report.performerVisible)).toBe(0);
    expect(report.propCenter.value, at(report.propCenter)).toBeLessThan(0.01);
    expect(report.propFacing.value, at(report.propFacing)).toBeLessThan(1e-6);
    expect(report.propSize.value, at(report.propSize)).toBeLessThan(1e-6);
    expect(report.propFootprint.value, at(report.propFootprint)).toBeLessThan(
        0.01,
    );
    expect(report.propVisible.value, at(report.propVisible)).toBe(0);
};

describeDbTests("dots-to-om props, Facing and Visible", (it) => {
    for (const [name, build] of Object.entries(SAMPLE_SHOWS)) {
        it(`${name}: plays on a reader as the app shows it`, async ({
            db,
            marchersAndPages: _,
        }) => {
            await build(db);
            const exported = await exportOpenMarchShow(db as unknown as DB);
            expect(exported.simplified).toEqual([]);
            expect(safeValidateOpenMarchData(exported.show).success).toBe(true);
            const read = await asPhoneReadsIt(exported.show);
            expect(read.skipped).toEqual([]);

            const show = read.data;
            expect(show.props!.items.length).toBe(4);
            // Every prop on every page (PR-3)
            expect(show.props!.coordinates.length).toBe(
                show.pages.length * show.props!.items.length,
            );
            expect(show.facing!.length).toBeGreaterThan(0);
            expect(show.visible!.length).toBeGreaterThan(0);

            const report = await compareWithApp({
                db,
                show,
                axes: await axesOf(db),
                step: 10,
            });
            expectParity(report);

            if (SAMPLES_DIR) {
                fs.mkdirSync(SAMPLES_DIR, { recursive: true });
                const dots = path.join(SAMPLES_DIR, `${name}.dots`);
                fs.rmSync(dots, { force: true });
                await db.run(
                    sql.raw(`VACUUM INTO '${dots.replace(/'/g, "''")}'`),
                );
                fs.writeFileSync(
                    path.join(SAMPLES_DIR, `${name}.new.om`),
                    toOpenMarchJson(exported.show),
                );
                fs.writeFileSync(
                    path.join(SAMPLES_DIR, `${name}.parity.json`),
                    JSON.stringify(report, null, 2),
                );
            }
        }, 300_000);
    }

    it("Direction of travel: performers and props turn on a reader as in the app", async ({
        db,
        marchersAndPages: _,
    }) => {
        await SAMPLE_SHOWS["props-lines"](db);
        const items = await db.query.items.findMany();
        const props = items
            .filter((i) => i.kind === "prop")
            .map((i) => i.marcher_id);
        const performers = (await db.query.marchers.findMany())
            .map((m) => m.id)
            .filter((id) => !items.some((i) => i.marcher_id === id));
        await db.delete(schema.cues);
        const beats = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position));
        const cue = (at: number, value: string, transition: number | null) => ({
            type: "facing",
            beatId: beats[at]!.id,
            value: `builtin:facing.${value}`,
            settings: {},
            length: null,
            transition,
            marcherIds: [...performers, ...props],
        });
        await createCues({
            db,
            newCues: [cue(1, "travel", null), cue(40, "turnLeft", 3)] as never,
        });
        const { show, simplified } = await exportOpenMarchShow(
            db as unknown as DB,
        );
        expect(simplified).toEqual([]);
        const read = await asPhoneReadsIt(show);
        // more than the one key the turn left alone would write
        expect(
            Math.max(...read.data.facing!.map((f) => f.keys.length)),
        ).toBeGreaterThan(2);
        const report = await compareWithApp({
            db,
            show: read.data,
            axes: await axesOf(db),
            step: 10,
        });
        expect(
            report.performerFacing.value,
            report.performerFacing.at,
        ).toBeLessThan(TRAVEL_TOLERANCE + 0.01);
        expect(report.propFacing.value, report.propFacing.at).toBeLessThan(
            TRAVEL_TOLERANCE + 0.01,
        );
    }, 300_000);

    it("props-stage: the tracks say what the cues say", async ({
        db,
        marchersAndPages: _,
    }) => {
        await SAMPLE_SHOWS["props-stage"](db);
        const { show } = await exportOpenMarchShow(db as unknown as DB);
        const facingOf = (id: string) =>
            show.facing!.find((f) => f.marcherId === id)?.keys;
        // Marcher 2 turns to the back over 3 counts landing on beat 9 (tick 4320)
        expect(facingOf("2")![0]).toEqual({
            tick: 9 * 480,
            easeTicks: 2 * 480,
            degrees: 180,
        });
        // The bass drum faces side 2 from the start, without a cue
        expect(facingOf("6")![0]).toEqual({
            tick: 0,
            easeTicks: 0,
            degrees: 90,
        });
        // Nobody else has a facing entry
        expect(show.facing!.map((f) => f.marcherId).sort()).toEqual([
            "2",
            "3",
            "4",
            "6",
        ]);
        expect(show.visible).toEqual([
            {
                marcherId: "5",
                keys: [
                    { tick: 16 * 480, easeTicks: 0, visible: false },
                    { tick: 33 * 480, easeTicks: 0, visible: true },
                ],
            },
        ]);
        // Each prop is labelled with the name it was given (D5)
        expect(show.props!.items.map((p) => p.label)).toEqual([
            "Tarp",
            "Platform",
            "Backdrop",
            "Marimba",
        ]);
        const tarp = show.props!.items[0]!;
        expect(tarp.fillRgba).toBe("rgba(40, 90, 160, 0.6)");
        // Without a color of its own, a prop is filled faintly in the theme's line color, a
        // model's silhouette fainter still, as the field fills them (D4)
        expect(show.props!.items[1]!.fillRgba).toBe("rgba(200, 120, 30, 0.48)");
        expect(show.props!.items[2]!.fillRgba).toBe("rgba(0, 0, 0, 0.25)");
        expect(show.props!.items[3]!.fillRgba).toBe("rgba(0, 0, 0, 0.12)");
        expect(tarp.rings).toEqual([
            {
                points: [
                    [-0.5, 0.5],
                    [0.5, 0.5],
                    [0.5, -0.5],
                    [-0.5, -0.5],
                ],
                closed: true,
            },
        ]);
        // A quarter turn anticlockwise over 4 counts, landing on beat 12
        expect(tarp.facing).toEqual([
            { tick: 12 * 480, easeTicks: 3 * 480, degrees: 90 },
        ]);
        // 10 m by 5 m, then 10 m deep over 5 counts landing on beat 25
        expect(tarp.size).toHaveLength(2);
        expect(tarp.size[1]!.tick).toBe(25 * 480);
        expect(tarp.size[1]!.easeTicks).toBe(4 * 480);
        // The backdrop is hidden from the start (count 0 is beat 0 to 1) until page 2
        const backdrop = show.props!.items[2]!;
        expect(backdrop.visible).toEqual([
            { tick: 0, easeTicks: 0, visible: false },
            { tick: 17 * 480, easeTicks: 0, visible: true },
        ]);
        expect(backdrop.rings[0]!.points.length).toBe(25);
        // The marimba is its model's silhouette, at its real size, turned by its rotation
        const marimba = show.props!.items[3]!;
        expect(marimba.size).toHaveLength(1);
        expect(marimba.facing![0]).toEqual({
            tick: 0,
            easeTicks: 0,
            degrees: -20,
        });
        expect(marimba.visible).toBeUndefined();
    });

    it("a show with no props or cues has none of the new fields", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { show, simplified } = await exportOpenMarchShow(
            db as unknown as DB,
        );
        expect(simplified).toEqual([]);
        expect(show.props).toBeUndefined();
        expect(show.facing).toBeUndefined();
        expect(show.visible).toBeUndefined();
    });

    it("a bass drum faces side 2 on phones, cue or no cue, like any other facing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await db
            .update(schema.marchers)
            .set({ section: "Bass Drum" })
            .where(eq(schema.marchers.id, 6))
            .run();
        // No cue at all: the bass drum's side 2 is written, and no one else's facing
        const before = await exportOpenMarchShow(db as unknown as DB);
        expect(before.show.facing).toEqual([
            { marcherId: "6", keys: [{ tick: 0, easeTicks: 0, degrees: 90 }] },
        ]);
        stopTimelineResolver();

        // A Facing cue for another performer adds theirs; the bass drum's stays the same
        const beats = await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        await createCues({
            db,
            newCues: [
                {
                    type: "facing",
                    beatId: beats[3]!.id,
                    value: "builtin:facing.back",
                    marcherIds: [2],
                    transition: null,
                },
            ],
        });
        const after = await exportOpenMarchShow(db as unknown as DB);
        expect(after.show.facing!.map((f) => f.marcherId).sort()).toEqual([
            "2",
            "6",
        ]);
        expect(
            after.show.facing!.find((f) => f.marcherId === "6")!.keys,
        ).toEqual([{ tick: 0, easeTicks: 0, degrees: 90 }]);
    });
});
