/**
 * Opens real `.dots` files at versions 7 to 10 through the same steps as the
 * main process's `setActiveDb` (setDbPath, version decision, migrations), and
 * checks that 7 and 8 open and keep their version, a parked fork-only floor
 * file (9) opens and is written as 8, and 10 is refused without a single byte
 * of the file changing (ADR 0012 §6).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
    closePersistentConnection,
    connect,
    setDbPath,
} from "../database.services";
import { getOrm } from "../db";
import {
    DrizzleMigrationService,
    FIRST_TIMELINE_MIGRATION_TAG,
} from "../services/DrizzleMigrationService";
import {
    applyFileVersionDecision,
    FILE_TOO_NEW_STATUS,
    readUserVersion,
} from "../fileVersion";

const migrationsFolder = path.resolve(__dirname, "../migrations");

const sha256 = (filePath: string) =>
    createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");

/** Every file next to `filePath` (catches stray -wal/-journal files). */
const siblings = (filePath: string) =>
    fs.readdirSync(path.dirname(filePath)).sort();

const userVersionOf = (filePath: string) => {
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
        return readUserVersion(db);
    } finally {
        db.close();
    }
};

/** A migrated, initialized show file, as the app creates one, then set to `version`. */
async function createShowFile(filePath: string, version: number) {
    const db = new DatabaseSync(filePath);
    try {
        applyFileVersionDecision(db, true);
        const orm = getOrm(db);
        await new DrizzleMigrationService(orm, db).applyPendingMigrations(
            migrationsFolder,
        );
        await DrizzleMigrationService.initializeDatabase(orm, db);
        db.prepare(`PRAGMA user_version = ${version}`).run();
    } finally {
        db.close();
    }
}

/** The database steps of `setActiveDb` in `electron/main/index.ts`. */
async function openLikeSetActiveDb(filePath: string, isNewFile = false) {
    const resCode = setDbPath(filePath, isNewFile);
    if (resCode !== 200) return resCode;
    const db = connect();
    try {
        const orm = getOrm(db);
        const migrator = new DrizzleMigrationService(orm, db);
        applyFileVersionDecision(db, isNewFile);
        await migrator.applyPendingMigrations(migrationsFolder);
        if (isNewFile) {
            await DrizzleMigrationService.initializeDatabase(orm, db);
        }
    } finally {
        db.close();
    }
    return resCode;
}

describe("opening files by format version", () => {
    let tempDir: string;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "openmarch-version-"));
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "debug").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        closePersistentConnection();
        setDbPath("", false);
        fs.rmSync(tempDir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it.each([7, 8])("opens a file at %i and keeps its version", async (v) => {
        const filePath = path.join(tempDir, `show-${v}.dots`);
        await createShowFile(filePath, v);

        expect(await openLikeSetActiveDb(filePath)).toBe(200);
        expect(userVersionOf(filePath)).toBe(v);

        // Opening twice doesn't drift either.
        expect(await openLikeSetActiveDb(filePath)).toBe(200);
        expect(userVersionOf(filePath)).toBe(v);
    });

    it("opens a parked floor-model file (9) and writes it as 8", async () => {
        const filePath = path.join(tempDir, "show-9.dots");
        await createShowFile(filePath, 9);

        expect(await openLikeSetActiveDb(filePath)).toBe(200);
        expect(userVersionOf(filePath)).toBe(8);
    });

    it("refuses a file at 15 and leaves its bytes unchanged", async () => {
        const filePath = path.join(tempDir, "show-15.dots");
        await createShowFile(filePath, 15);
        const hashBefore = sha256(filePath);
        const mtimeBefore = fs.statSync(filePath).mtimeMs;
        const filesBefore = siblings(filePath);

        expect(await openLikeSetActiveDb(filePath)).toBe(FILE_TOO_NEW_STATUS);

        expect(sha256(filePath)).toBe(hashBefore);
        expect(fs.statSync(filePath).mtimeMs).toBe(mtimeBefore);
        expect(siblings(filePath)).toEqual(filesBefore);
        expect(userVersionOf(filePath)).toBe(15);
    });

    it("refuses a much newer file too", async () => {
        const filePath = path.join(tempDir, "show-1000.dots");
        await createShowFile(filePath, 1000);
        const hashBefore = sha256(filePath);

        expect(await openLikeSetActiveDb(filePath)).toBe(FILE_TOO_NEW_STATUS);
        expect(sha256(filePath)).toBe(hashBefore);
    });

    it("creates a new file at 8", async () => {
        const filePath = path.join(tempDir, "new.dots");

        expect(await openLikeSetActiveDb(filePath, true)).toBe(200);
        expect(userVersionOf(filePath)).toBe(8);
    });

    describe("a file holding an order mark saved before #1099", () => {
        /** A show file at `version` with an order mark (Set order) in no move. */
        async function showWithOrderMark(version: number) {
            const filePath = path.join(tempDir, `order-${version}.dots`);
            await createShowFile(filePath, version);
            const db = new DatabaseSync(filePath);
            try {
                db.prepare(
                    "INSERT INTO timeline_shape_recipes (timeline_id, kind, kind_version, params, order_mode) VALUES (NULL, 'order', 1, '{}', 'keep')",
                ).run();
            } finally {
                db.close();
            }
            return filePath;
        }

        it("opens at 8 and is written as 21, so 0.2.0-beta.5 and older refuse it", async () => {
            const filePath = await showWithOrderMark(8);
            expect(await openLikeSetActiveDb(filePath)).toBe(200);
            expect(userVersionOf(filePath)).toBe(21);
            // And opens again at 21
            expect(await openLikeSetActiveDb(filePath)).toBe(200);
            expect(userVersionOf(filePath)).toBe(21);
        });

        it("opens at 14 and keeps 14, which 0.2.0-beta.6 and beta.7 still open", async () => {
            const filePath = await showWithOrderMark(14);
            expect(await openLikeSetActiveDb(filePath)).toBe(200);
            expect(userVersionOf(filePath)).toBe(14);
        });
    });

    describe("migration service", () => {
        it.each([7, 8])(
            "runs migrations on a file at %i without changing its version",
            async (v) => {
                const db = new DatabaseSync(path.join(tempDir, `m-${v}.dots`));
                try {
                    db.prepare(`PRAGMA user_version = ${v}`).run();
                    const migrator = new DrizzleMigrationService(
                        getOrm(db),
                        db,
                    );
                    await migrator.applyPendingMigrations(migrationsFolder);
                    // A page-era file (7) stops before the timeline-only migrations, which
                    // run in its conversion; a timeline file (8) gets all of them.
                    const sql = fs
                        .readdirSync(migrationsFolder)
                        .filter((f) => f.endsWith(".sql"));
                    const pageEra = sql.filter(
                        (f) => f < `${FIRST_TIMELINE_MIGRATION_TAG}.sql`,
                    ).length;
                    expect(migrator.getAppliedMigrations().length).toBe(
                        v === 7 ? pageEra : sql.length,
                    );
                    const marcherPages = db
                        .prepare(
                            "SELECT 1 FROM sqlite_master WHERE name = 'marcher_pages'",
                        )
                        .get();
                    expect(!!marcherPages).toBe(v === 7);
                    expect(readUserVersion(db)).toBe(v);
                } finally {
                    db.close();
                }
            },
        );

        it("refuses a file at 15 with a message to update, without migrating", async () => {
            const db = new DatabaseSync(path.join(tempDir, "m-15.dots"));
            try {
                db.prepare("PRAGMA user_version = 15").run();
                const migrator = new DrizzleMigrationService(getOrm(db), db);
                await expect(
                    migrator.applyPendingMigrations(migrationsFolder),
                ).rejects.toThrow(/newer version of OpenMarch/);
                const tables = db
                    .prepare(
                        "SELECT name FROM sqlite_master WHERE type = 'table'",
                    )
                    .all();
                expect(tables).toEqual([]);
                expect(readUserVersion(db)).toBe(15);
            } finally {
                db.close();
            }
        });

        it("still refuses a pre-0.0.10 file (version 0) as before", async () => {
            const db = new DatabaseSync(path.join(tempDir, "m-0.dots"));
            try {
                const migrator = new DrizzleMigrationService(getOrm(db), db);
                await expect(
                    migrator.applyPendingMigrations(migrationsFolder),
                ).rejects.toThrow(/0\.0\.10/);
                expect(readUserVersion(db)).toBe(0);
            } finally {
                db.close();
            }
        });
    });
});
