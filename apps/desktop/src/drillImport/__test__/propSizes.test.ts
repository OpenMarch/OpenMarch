import { expect } from "vitest";
import { parseDrillPackage } from "@openmarch/drill-interop";
// Generated test shows, reached by path: the package entry does not export its test helpers
import { writeThreeDz } from "../../../../../packages/drill-interop/src/__test__/threeDzWriter";
import { describeDbTests, schema } from "@/test/base";
import { importDrillShow } from "../importDrill";

/** A show of one marcher and one prop of shape `model` the file sizes `a`×`b`×`c` yards */
function propShow(size: { a: number; b: number; c: number }, model = 12000) {
    const still = (x: number, y: number) =>
        Array.from({ length: 9 }, () => ({ x, y }));
    return writeThreeDz({
        markers: [
            { id: "1", kind: "cast", label: "T1", track: still(0, 0) },
            { id: "101", kind: "prop", track: still(15, 0) },
        ],
        sets: [
            { name: "1", count: 0 },
            { name: "2", count: 8 },
        ],
        settings: [
            {
                count: 0,
                records: [
                    { markerId: "1", model: 1000 },
                    { markerId: "101", model, size },
                ],
            },
        ],
    });
}

describeDbTests("drill props the file sizes badly", (it) => {
    for (const [name, size, model] of [
        ["a box of no width", { a: 0, b: 1, c: 1 }, 12000],
        ["a box of a negative width", { a: -2, b: 1, c: 1 }, 12000],
        ["a box of a negative height", { a: 2, b: -1, c: 1 }, 12000],
        ["a podium of no size", { a: 0, b: 0, c: 0 }, 12406],
        ["a ramp of no width", { a: 0, b: 1, c: 1 }, 12404],
        ["a sphere of a negative height", { a: 1, b: -1, c: 1 }, 12008],
    ] as const) {
        it(`imports a drill with ${name}`, async ({ db }) => {
            const show = await parseDrillPackage(await propShow(size, model));
            await importDrillShow(show);
            expect(
                await db.select().from(schema.item_geometry).all(),
            ).toHaveLength(1);
        });
    }
});
