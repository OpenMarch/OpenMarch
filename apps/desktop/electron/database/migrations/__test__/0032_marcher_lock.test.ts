// @vitest-environment node
/**
 * Migration 0032 gives marchers a lock. A file saved before it opens with everyone unlocked, the
 * front ensemble too, and ends with a new file's schema.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    createNewTimelineShow,
    withDb,
} from "../../__test__/convertOnOpenFixtures";
import { rollBackMigrationsFrom } from "../../__test__/migrationRollback";
import {
    migrateFile,
    normalizedSchema,
} from "../../legacyFork/__test__/forkFileFixtures";

describe("0032_marcher_lock", () => {
    let dir: string;
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-0032-"));
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "debug").mockImplementation(() => {});
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it("adds the column in place to a file from before it, leaving everyone unlocked", async () => {
        const file = path.join(dir, "show.dots");
        await createNewTimelineShow(file);
        const fresh = withDb(file, normalizedSchema);

        rollBackMigrationsFrom(file, 32);
        withDb(file, (db) =>
            db.exec(`
                INSERT INTO marchers (id, section, drill_prefix, drill_order) VALUES
                    (100, 'Trumpet', 'T', 1),
                    (101, 'Marimba', 'MR', 1);
            `),
        );

        await migrateFile(file);

        expect(withDb(file, normalizedSchema)).toEqual(fresh);
        expect(
            withDb(file, (db) =>
                db
                    .prepare(
                        "SELECT id, section, locked FROM marchers ORDER BY id",
                    )
                    .all()
                    .map((row) => ({ ...row })),
            ),
        ).toEqual([
            { id: 100, section: "Trumpet", locked: 0 },
            { id: 101, section: "Marimba", locked: 0 },
        ]);
    });
});
