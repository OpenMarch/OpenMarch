import { beforeEach, expect } from "vitest";
import { asc, inArray } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { deletePageFlags } from "@/db-functions/pageFlags";
import { readPageGrid } from "@/db-functions/timelineRipple";
import { queryClient } from "@/global/queryClient";
import Measure, { _cascadeDeleteMeasures } from "../Measure";

/** Every page's `[start, end)` in counts, home excluded */
const ranges = async (db: DbConnection) =>
    (await db.transaction(async (tx) => await readPageGrid(tx))).pages
        .filter((p) => p.id !== 0)
        .map((p) => [p.start, p.end]);

/** The show's first measure, counts 1 to 4: what the cascade delete reads of it */
const firstMeasure = async (db: DbConnection) => {
    const measure = (
        await db
            .select()
            .from(schema.measures)
            .orderBy(asc(schema.measures.id))
            .limit(1)
            .all()
    )[0]!;
    const beats = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .where(inArray(schema.beats.position, [1, 2, 3, 4]))
        .all();
    return { id: measure.id, beats } as unknown as Measure;
};

/** The show is `marchersAndPages`: home plus pages 1 to 6 of 8 counts, in measures of 4 */
describeDbTests("deleting the measure page 1 starts in", (it) => {
    beforeEach(() => queryClient.clear());

    it.for([
        {
            name: "two pages: page 2 takes page 1's 4 counts left and keeps its flag",
            flagsDeleted: [3, 4, 5, 6],
            expected: [[1, 13]],
        },
        {
            name: "three pages: page 2 takes them and page 3 keeps its counts",
            flagsDeleted: [4, 5, 6],
            expected: [
                [1, 13],
                [13, 21],
            ],
        },
    ])(
        "$name",
        async ({ flagsDeleted, expected }, { db, marchersAndPages: _ }) => {
            await deletePageFlags({ db, pageIds: new Set(flagsDeleted) });

            await _cascadeDeleteMeasures([await firstMeasure(db)]);

            expect(await ranges(db)).toEqual(expected);
        },
    );
});
