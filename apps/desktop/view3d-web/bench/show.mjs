// TEMPORARY, fork only (see README.md). The benchmark's show: the bundled
// demo with its band repeated to `performers` (each copy a step and a half
// off its source, with its own slots in every move; `makeStressShow` from
// the field benchmark), trimmed to exactly that many.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeStressShow } from "../../e2e/browser/render/stressShow.mts";

const MIGRATIONS = new URL(
    "../../electron/database/migrations/",
    import.meta.url,
);

/**
 * Brings `file` to this tree's schema before the bench copies its band.
 * The bundled demo was converted to the timeline model by a build whose
 * migrations were later renumbered: its `__drizzle_migrations` stops before
 * `0017_timeline_model` although it has the timeline tables, so the web
 * preview's migrate (`host.ts`, the same rule as the app's) runs 0017 again
 * and fails ("table timeline_assignments already exists"). Here each pending
 * statement runs on its own and one that only re-creates what exists
 * (`already exists`, `duplicate column name`) is skipped; anything else
 * fails the run. Every migration is then recorded, so the page applies none.
 * Triggers and views are dropped around it, as the app's migrator drops
 * triggers.
 */
function migrateTolerant(file) {
    // As sql.js and the app run migrations: foreign keys off
    const db = new DatabaseSync(file, { enableForeignKeyConstraints: false });
    const last = Number(
        db
            .prepare("SELECT max(created_at) AS m FROM __drizzle_migrations")
            .get().m ?? 0,
    );
    const { entries } = JSON.parse(
        fs.readFileSync(new URL("meta/_journal.json", MIGRATIONS), "utf8"),
    );
    const skipped = [];
    // As the app does (`dropAllTriggers`): a table rebuild would fire the
    // triggers, and a rename checks the views.
    const dependents = db
        .prepare(
            "SELECT type, name, sql FROM sqlite_master WHERE type IN ('trigger', 'view') AND sql IS NOT NULL ORDER BY type DESC",
        )
        .all();
    db.exec("BEGIN");
    for (const t of dependents)
        db.exec(`DROP ${t.type.toUpperCase()} IF EXISTS "${t.name}"`);
    for (const e of entries) {
        if (e.when <= last) continue;
        const sql = fs.readFileSync(
            new URL(`${e.tag}.sql`, MIGRATIONS),
            "utf8",
        );
        for (const statement of sql.split("--> statement-breakpoint")) {
            if (!statement.trim()) continue;
            try {
                db.exec(statement);
            } catch (error) {
                if (!/already exists|duplicate column name/.test(error.message))
                    throw new Error(`${e.tag}: ${error.message}`);
                skipped.push(`${e.tag}: ${error.message}`);
            }
        }
        db.prepare(
            "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
        ).run(e.tag, e.when);
    }
    // Them back, where their tables still exist and a migration didn't make
    // its own.
    for (const t of dependents)
        try {
            db.exec(t.sql);
        } catch {
            skipped.push(`${t.type} ${t.name} not restored`);
        }
    db.exec("COMMIT");
    db.close();
    return skipped;
}

/**
 * Writes the show to `dir` (reused when it exists) and returns its path and
 * performer count.
 */
export function benchShow(src, dir, performers) {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = fs.statSync(src).mtimeMs.toFixed(0);
    const dst = path.join(dir, `bench-${performers}-${stamp}.dots`);
    if (!fs.existsSync(dst)) {
        const probe = new DatabaseSync(src, { readOnly: true });
        const n = probe.prepare("SELECT count(*) AS n FROM marchers").get().n;
        probe.close();
        const copies = Math.max(1, Math.ceil(performers / n));
        const migrated = `${dst}.migrated`;
        fs.copyFileSync(src, migrated);
        migrateTolerant(migrated);
        const tmp = `${dst}.stress`;
        fs.rmSync(tmp, { force: true });
        makeStressShow(migrated, tmp, copies);
        fs.rmSync(migrated);
        const db = new DatabaseSync(tmp);
        db.exec("PRAGMA foreign_keys = ON");
        db.exec("BEGIN");
        db.prepare(
            "DELETE FROM marchers WHERE id NOT IN (SELECT id FROM marchers ORDER BY id LIMIT ?)",
        ).run(performers);
        db.exec("COMMIT");
        for (const { name } of db
            .prepare(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'history_%' AND name <> 'history_stats'",
            )
            .all())
            db.exec(`DELETE FROM "${name}"`);
        db.exec("VACUUM");
        db.close();
        fs.renameSync(tmp, dst);
    }
    const db = new DatabaseSync(dst, { readOnly: true });
    const count = db.prepare("SELECT count(*) AS n FROM marchers").get().n;
    db.close();
    return { file: dst, performers: count };
}
