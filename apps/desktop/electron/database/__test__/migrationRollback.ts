// cspell:ignore Millis (drizzle's `folderMillis`)
/**
 * Turns a fully migrated test file back into one from before a migration. Drizzle applies only
 * migrations newer than the last one a file records, so a test of migration N on a file from
 * before it has to undo N and every later one; opening the file then applies them all again, as
 * it would for a real older file.
 *
 * Each migration from 0017 on registers how a test rolls it back here. Before 0017 a file is
 * upstream's 0016, so both rollbacks restore what they changed from a file built with upstream's
 * migrations 0000-0016.
 */
import { DatabaseSync } from "node:sqlite";
import * as fs from "fs";
import * as path from "path";
import { migrationsFolder, withDb } from "./convertOnOpenFixtures";
import { readTaggedMigrations } from "../services/DrizzleMigrationService";

type Journal = { entries: { idx: number; tag: string; when: number }[] };
export const journal: Journal = JSON.parse(
    fs.readFileSync(path.join(migrationsFolder, "meta/_journal.json"), "utf-8"),
);
export const migrationAt = (idx: number) =>
    journal.entries.find((e) => e.idx === idx)!;

/** The tables and indexes of a file at upstream's 0016, by name. */
function upstream0016Schema(): Map<
    string,
    { type: string; tbl: string; sql: string }
> {
    const db = new DatabaseSync(":memory:");
    try {
        const last = migrationAt(16).when;
        for (const m of readTaggedMigrations(migrationsFolder))
            if (m.folderMillis <= last)
                for (const statement of m.sql) {
                    // As the migration service runs them: a table rebuild would cascade
                    db.exec("PRAGMA foreign_keys = OFF");
                    db.exec(statement);
                }
        return new Map(
            (
                db
                    .prepare(
                        "SELECT type, name, tbl_name AS tbl, sql FROM sqlite_schema WHERE sql IS NOT NULL",
                    )
                    .all() as {
                    type: string;
                    name: string;
                    tbl: string;
                    sql: string;
                }[]
            ).map((r) => [r.name, r]),
        );
    } finally {
        db.close();
    }
}

const dropTables = (db: DatabaseSync, tables: readonly string[]) => {
    for (const table of tables) db.exec(`DROP TABLE ${table}`);
};

/** Drops every trigger: they name columns a rollback removes. The migration service recreates them. */
const dropTriggers = (db: DatabaseSync) => {
    const triggers = db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger'")
        .all() as { name: string }[];
    for (const { name } of triggers) db.exec(`DROP TRIGGER \`${name}\``);
};

/** Rebuilds `table` as upstream's 0016 has it, keeping its rows and its indexes. */
const restoreUpstreamTable = (db: DatabaseSync, table: string) => {
    const schema = upstream0016Schema();
    const create = schema.get(table)!.sql;
    const columns = new Set(
        (
            db.prepare("SELECT name FROM pragma_table_info(?)").all(table) as {
                name: string;
            }[]
        ).map((c) => c.name),
    );
    // Other tables name this one; set it aside without rewriting them
    db.exec("PRAGMA legacy_alter_table = ON");
    db.exec(`ALTER TABLE \`${table}\` RENAME TO \`${table}_rollback\``);
    db.exec("PRAGMA legacy_alter_table = OFF");
    db.exec(create);
    const kept = (
        db.prepare("SELECT name FROM pragma_table_info(?)").all(table) as {
            name: string;
        }[]
    )
        .map((c) => c.name)
        .filter((c) => columns.has(c))
        .map((c) => `\`${c}\``)
        .join(", ");
    db.exec(
        `INSERT INTO \`${table}\` (${kept}) SELECT ${kept} FROM \`${table}_rollback\``,
    );
    db.exec(`DROP TABLE \`${table}_rollback\``);
    for (const object of schema.values())
        if (object.type === "index" && object.tbl === table)
            db.exec(object.sql);
};

/** Pieces of `timeline_transitions`' DDL that 0024 added, removed again by its rollback */
const ROUTE_DDL_PIECES = [
    "\t`route_id` integer,\n",
    "\tFOREIGN KEY (`route_id`) REFERENCES `timeline_routes`(`id`) ON UPDATE no action ON DELETE restrict,\n",
    `,\n\tCONSTRAINT "timeline_transitions_route_id_type_check" CHECK(route_id IS NULL OR typeof(route_id) = 'integer'),\n\tCONSTRAINT "timeline_transitions_route_check" CHECK(path_style <> 'route' OR (route_id IS NOT NULL AND dest_shape_id IS NULL AND slot_count = 1))`,
];

/** Rebuilds `timeline_transitions` as it was before 0024 (no routes), keeping its rows and ids. */
export const rollBackRoutesSchema = (db: DatabaseSync) => {
    let { sql } = db
        .prepare(
            "SELECT sql FROM sqlite_schema WHERE name = 'timeline_transitions'",
        )
        .get() as { sql: string };
    for (const piece of ROUTE_DDL_PIECES) {
        if (!sql.includes(piece))
            throw new Error(
                `timeline_transitions has no ${piece} to roll back`,
            );
        sql = sql.replace(piece, "");
    }
    sql = sql
        .replace("'follow_the_leader', 'route')", "'follow_the_leader')")
        // 0027 (trails) let a trail route stand in for the shape: back to 0017's I-T5
        .replace(
            "CHECK(dest_shape_id IS NOT NULL OR route_id IS NOT NULL OR path_style",
            "CHECK(dest_shape_id IS NOT NULL OR path_style",
        )
        // SQLite stores a renamed table's name in double quotes; 0017 wrote it in backticks
        .replace(
            /CREATE TABLE [`"]timeline_transitions[`"]/,
            "CREATE TABLE `timeline_transitions`",
        );
    // Set the table aside without rewriting the tables that name it, then create it under its own
    // name, so its text is exactly what 0017 made
    db.exec("PRAGMA legacy_alter_table = ON");
    db.exec(
        "ALTER TABLE timeline_transitions RENAME TO timeline_transitions_rollback",
    );
    db.exec("PRAGMA legacy_alter_table = OFF");
    db.exec(sql);
    const columns = (
        db
            .prepare(
                "SELECT name FROM pragma_table_info('timeline_transitions')",
            )
            .all() as { name: string }[]
    )
        .map((c) => `\`${c.name}\``)
        .join(", ");
    db.exec(
        `INSERT INTO timeline_transitions (${columns}) SELECT ${columns} FROM timeline_transitions_rollback`,
    );
    db.exec("DROP TABLE timeline_transitions_rollback");
    db.exec(
        "CREATE INDEX `timeline_idx_tr_shape` ON `timeline_transitions` (`dest_shape_id`)",
    );
    db.exec(
        "CREATE INDEX `timeline_idx_tr_timeline` ON `timeline_transitions` (`timeline_id`)",
    );
    dropTables(db, ["timeline_routes"]);
};

const PAGE_ERA_TABLES = [
    "marcher_pages",
    "midsets",
    "pathways",
    "shape_page_marchers",
    "shape_pages",
    "shapes",
];

const ROLLBACKS: Record<number, (db: DatabaseSync) => void> = {
    // The fork's schema, collapsed (ADR 0011): its tables, and the columns it adds to marchers
    // (homes, type), beats (tempo holds and changes) and measures (numbers, meters)
    17: (db) => {
        dropTriggers(db);
        dropTables(db, [
            "item_geometry",
            "items",
            "tempo_settings",
            "timeline_assignments",
            "timeline_change_log",
            "timeline_held_marks",
            "timeline_shape_recipe_marchers",
            "timeline_shape_recipes",
            "timeline_slot_destinations",
            "timeline_transitions",
            "timeline_routes",
            "timeline_shapes",
            "timelines",
            "view3d_cameras",
            "view3d_venue",
        ]);
        db.exec("DROP VIEW IF EXISTS timeline_commit_violations");
        db.exec("DROP VIEW IF EXISTS timeline_held_violations");
        for (const table of ["marchers", "beats", "measures"])
            restoreUpstreamTable(db, table);
    },
    // The page-era drop: the tables come back empty, as upstream's 0016 has them
    18: (db) => {
        const schema = upstream0016Schema();
        for (const table of PAGE_ERA_TABLES) db.exec(schema.get(table)!.sql);
        for (const object of schema.values())
            if (object.type === "index" && PAGE_ERA_TABLES.includes(object.tbl))
                db.exec(object.sql);
    },
    // Imported silk Artwork (fork #973): its table and the undo triggers on it
    19: (db) => {
        dropTriggers(db);
        dropTables(db, ["view3d_silk_artwork"]);
    },
    // An item's built-in 3D model and lock. Its history triggers name the columns
    20: (db) => {
        for (const suffix of ["it", "ut", "dt"])
            db.exec(`DROP TRIGGER IF EXISTS \`items_${suffix}\``);
        db.exec("ALTER TABLE items DROP COLUMN model");
        db.exec("ALTER TABLE items DROP COLUMN locked");
        db.exec("ALTER TABLE items DROP COLUMN from_preset");
    },
    // A Held mark's hold style (ADR 0015 D-5): the column goes. The history triggers name it
    21: (db) => {
        dropTriggers(db);
        db.exec("ALTER TABLE timeline_held_marks DROP COLUMN style");
    },
    // Performer cues (ADR 0015 D-9): the two tables go, with their history triggers
    22: (db) => {
        dropTriggers(db);
        dropTables(db, ["cue_marchers", "cues"]);
    },
    // The show asset store (fork #997): two tables, no triggers
    23: (db) => {
        dropTables(db, ["show_assets", "show_asset_blobs"]);
    },
    // Routes, pathways step 1 (ADR 0016). The schema is left as it is: older migrations' tests
    // write timeline rows through this build's schema, which has `route_id`. Re-running 0024 on
    // it is safe (it runs twice in a conversion too); rolling back 0017 drops its table.
    // `rollBackRoutesSchema` restores the real older schema for 0024's own test.
    24: () => {},
    // Lanes, pathways step 24 (ADR 0017): a new table, dropped (its indexes and triggers go with
    // it). Re-running 0025 is safe (IF NOT EXISTS; it runs twice in a conversion too).
    25: (db) => db.exec("DROP TABLE IF EXISTS timeline_lanes"),
    // Adjust, pathways step 3b: the column goes, once what reads it is off the table
    26: (db) =>
        db.exec(`
            DROP VIEW IF EXISTS timeline_route_violations;
            DROP TRIGGER IF EXISTS timeline_log_lanes_ins;
            DROP TRIGGER IF EXISTS timeline_log_lanes_upd;
            DROP TRIGGER IF EXISTS timeline_log_lanes_del;
            DROP TRIGGER IF EXISTS timeline_lanes_ut;
            DROP TRIGGER IF EXISTS timeline_lanes_dt;
            ALTER TABLE timeline_lanes DROP COLUMN adjust;
        `),
    // Trails, pathways step 4: only a CHECK on `timeline_transitions` changed (I-T5′). The schema
    // is left as it is, as for 0024: re-running 0027 rebuilds the table and copies every row.
    // 0027's own test restores the older CHECK itself.
    27: () => {},
    // Route sources, pathways step 3c: a new table only
    28: (db) => dropTables(db, ["timeline_route_sources"]),
    // Exact paths (ADR 0018 step 3): the column goes, once the change-log and history triggers
    // that name it are off the table (they are rebuilt on open)
    29: (db) =>
        db.exec(`
            DROP TRIGGER IF EXISTS timeline_log_routes_ins;
            DROP TRIGGER IF EXISTS timeline_log_routes_upd;
            DROP TRIGGER IF EXISTS timeline_log_routes_del;
            DROP TRIGGER IF EXISTS timeline_routes_ut;
            DROP TRIGGER IF EXISTS timeline_routes_dt;
            ALTER TABLE timeline_routes DROP COLUMN exact_path;
        `),
    // Performer figures (ADR 0019): a new table only.
    30: (db) => dropTables(db, ["performer_figures"]),
    // Camera sequences and their shots (ADR 0021): shots first, they name the sequences
    31: (db) => dropTables(db, ["cinema_shots", "cinema_sequences"]),
    // A marcher's lock: the column goes. The history triggers name it
    32: (db) => {
        dropTriggers(db);
        db.exec("ALTER TABLE marchers DROP COLUMN locked");
    },
    // How groups look in the 3D View (ADR 0010): a new table only.
    33: (db) => dropTables(db, ["view3d_looks"]),
    // Looks picked for performers (ADR 0010): a new table only.
    34: (db) => dropTables(db, ["view3d_people"]),
};

/**
 * Undoes migration `idx` and every later one the file has taken, newest first. A page-era file
 * hasn't taken the timeline-only migrations until it converts, so those are left alone.
 */
export function rollBackMigrationsFrom(filePath: string, idx: number) {
    withDb(filePath, (db) => {
        const taken = new Set(
            (
                db
                    .prepare("SELECT created_at FROM __drizzle_migrations")
                    .all() as { created_at: number }[]
            ).map((row) => Number(row.created_at)),
        );
        const later = journal.entries
            .filter((e) => e.idx >= idx && taken.has(e.when))
            .sort((a, b) => b.idx - a.idx);
        db.exec("PRAGMA foreign_keys = OFF");
        for (const entry of later) {
            const rollBack = ROLLBACKS[entry.idx];
            if (!rollBack) {
                throw new Error(
                    `No rollback for migration ${entry.tag}: add one to migrationRollback.ts`,
                );
            }
            rollBack(db);
            db.prepare(
                "DELETE FROM __drizzle_migrations WHERE created_at = ?",
            ).run(entry.when);
        }
    });
}
