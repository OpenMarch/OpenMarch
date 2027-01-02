import { expect } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { getFieldPropertiesInTransaction } from "../fieldEdits";
import { createMarchers } from "../marcher";
import type { DbTransaction } from "../types";

/** Adds `each` marchers of each section at once; how many places they stand in, and how many are off the field */
const add = async (db: DbConnection, sections: string[], each: number) => {
    await createMarchers({
        db,
        newMarchers: sections.flatMap((section, s) =>
            Array.from({ length: each }, (_, i) => ({
                section,
                drill_prefix: `P${s}`,
                drill_order: i + 1,
            })),
        ),
    });
    const homes = await db
        .select({ x: schema.marchers.home_x, y: schema.marchers.home_y })
        .from(schema.marchers)
        .all();
    const { width, height } = await getFieldPropertiesInTransaction({
        tx: db as unknown as DbTransaction,
    });
    return {
        places: new Set(homes.map(({ x, y }) => `${x},${y}`)).size,
        off: homes.filter(
            ({ x, y }) => x < 0 || x > width || y < 0 || y > height,
        ).length,
    };
};

describeDbTests("new marchers", (it) => {
    it("100 of one section, the most the form adds, each stand in their own place on the field", async ({
        db,
    }) => {
        expect(await add(db, ["Trumpet"], 100)).toEqual({
            places: 100,
            off: 0,
        });
    });

    it("sections share rows on a floor too small for a row each", async ({
        db,
    }) => {
        await db.update(schema.field_properties).set({
            json_data: JSON.stringify(
                FieldPropertiesTemplates.INDOOR_40x60_8to5,
            ),
        });
        const sections = ["Trumpet", "Mellophone", "Baritone", "Tuba"];
        expect(await add(db, sections, 12)).toEqual({ places: 48, off: 0 });
    });
});
