// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { app } from "electron";
import { convertFileOnOpen } from "../convertOnOpen";
import { nextBackupPath } from "../backup";
import { readUserVersion } from "../fileVersion";
import { repairDatabase } from "../repair";
import { createPageShow, migrationsFolder } from "./convertOnOpenFixtures";

/**
 * Windows opens no path of 260 characters or more unless it's set to. A show with a shorter
 * path opens, but the files OpenMarch makes from it can have longer paths than its own.
 */
describe.runIf(process.platform === "win32")("long paths on Windows", () => {
    let root: string;

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "om-long-"));
        for (const method of ["log", "debug", "error"] as const)
            vi.spyOn(console, method).mockImplementation(() => {});
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    /** Whether this computer allows SQLite longer paths */
    const longPathsWork = () => {
        const file = path.join(root, "p".repeat(262 - root.length));
        try {
            new DatabaseSync(file).close();
            return true;
        } catch {
            return false;
        } finally {
            fs.rmSync(file, { force: true });
        }
    };

    /** Converts a page-era show at `<root>/<folder>/<name>.dots` */
    const convert = async (folder: string, name: string) => {
        const built = path.join(root, "built.dots");
        await createPageShow(built, { undoTriggers: false });
        const dir = path.join(root, folder);
        fs.mkdirSync(dir, { recursive: true });
        const show = path.join(dir, `${name}.dots`);
        expect(show.length).toBeLessThan(260);
        fs.renameSync(built, show);
        const before = fs.readFileSync(show);
        const db = new DatabaseSync(show);
        try {
            const result = await convertFileOnOpen(show, db, migrationsFolder, {
                backupPath: nextBackupPath(show),
            });
            const files = fs.readdirSync(dir).sort();
            const changed = !fs.readFileSync(show).equals(before);
            return { result, files, changed, version: readUserVersion(db) };
        } finally {
            db.close();
        }
    };

    it.each([
        ["folder", () => ["f".repeat(216 - root.length - 1), "Show"]],
        ["name", () => [".", "s".repeat(236 - root.length - 6)]],
    ])("converts a show whose %s just fits", async (_, where) => {
        const [folder, name] = where();
        const { result, version } = await convert(folder!, name!);
        expect(result.status).toBe("converted");
        expect(version).toBe(8);
    });

    it.each([
        // The journal of the backup's temporary file is too long
        ["a long folder", () => ["f".repeat(217 - root.length - 1), "Show"]],
        // The temporary file is too long itself
        ["a longer folder", () => ["f".repeat(235 - root.length - 1), "Show"]],
        // The finished backup would open, but not take any changes
        ["a long name", () => [".", "s".repeat(237 - root.length - 6)]],
        // The show itself couldn't take any changes. Its backup could: file names are kept to 255
        // bytes, so its name is cut
        [
            "a long Japanese name",
            () => [".", "夏".repeat(255 - root.length - 6)],
        ],
    ])(
        "says the path is too long for %s, and leaves the show alone",
        async (_, where) => {
            const [folder, name] = where();
            const allowed = longPathsWork();
            const { result, files, changed } = await convert(folder!, name!);
            if (allowed) {
                expect(result.status).toBe("converted");
                return;
            }
            expect(result).toMatchObject({
                status: "backup-failed",
                backup: {
                    code: "path-too-long",
                    messageKey: "convertShow.backupError.pathTooLong",
                },
            });
            expect(changed).toBe(false);
            expect(files).toEqual([`${name}.dots`]);
        },
    );

    it("repairs a show with a long name", async () => {
        const userData = path.join(root, "userData");
        vi.mocked(app.getPath as (name: string) => string).mockImplementation(
            (name) => (name === "userData" ? userData : root),
        );
        (app as { getAppPath: () => string }).getAppPath = () =>
            path.resolve(__dirname, "../../..");
        const show = path.join(root, `${"s".repeat(220 - root.length)}.dots`);
        await createPageShow(show, { undoTriggers: false });

        const fixed = await repairDatabase(show);

        expect(path.basename(fixed)).toBe(
            `${path.basename(show, ".dots")} - FIXED.dots`,
        );
        const db = new DatabaseSync(fixed, { readOnly: true });
        expect(readUserVersion(db)).toBe(7);
        db.close();
    });
});
