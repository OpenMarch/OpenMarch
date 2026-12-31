import { describe, expect, it } from "vitest";
// Generated test shows, reached by path: the package entry does not export its test helpers
import { straightShow } from "../../../../../packages/drill-interop/src/__test__/threeDzShows";
import {
    writeThreeDj,
    writeThreeDz,
} from "../../../../../packages/drill-interop/src/__test__/threeDzWriter";
import { readDrillFile } from "../importDrill";

describe("readDrillFile", () => {
    it("reads a bare .3dj document", async () => {
        const show = await readDrillFile(
            "/drills/show.3dj",
            await writeThreeDj(straightShow()),
        );
        expect(show.performers.length).toBeGreaterThan(0);
        expect(show.sets.length).toBeGreaterThan(0);
    });

    it("goes by the file's first bytes, so a renamed file still reads", async () => {
        const fromPackage = await readDrillFile(
            "/drills/show.3dz",
            await writeThreeDz(straightShow()),
        );
        const documentNamedPackage = await readDrillFile(
            "/drills/show.3dz",
            await writeThreeDj(straightShow()),
        );
        const packageNamedDocument = await readDrillFile(
            "/drills/show.3dj",
            await writeThreeDz(straightShow()),
        );
        expect(documentNamedPackage.sets).toEqual(fromPackage.sets);
        expect(packageNamedDocument.sets).toEqual(fromPackage.sets);
    });

    it("refuses a drill with no sets when it is picked, not once the show is being made", async () => {
        const empty = await writeThreeDj({ ...straightShow(), sets: [] });
        await expect(readDrillFile("/drills/show.3dj", empty)).rejects.toThrow(
            "The drill has no sets",
        );
    });
});
