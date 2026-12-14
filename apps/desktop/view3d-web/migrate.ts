/**
 * TEMPORARY: part of the web preview of the 3D View (see README.md).
 */
import type { Database } from "sql.js";
import journal from "../electron/database/migrations/meta/_journal.json";
import { skipsExistingColumn } from "../electron/database/migrations/addColumnGuard";

const migrationSql = import.meta.glob<string>(
    "../electron/database/migrations/*.sql",
    { query: "?raw", import: "default", eager: true },
);

/**
 * Applies the app's migrations the file hasn't had, as the app does when it
 * opens a show (Drizzle compares each journal entry's `when` with the
 * newest `created_at`). Only in memory; the file is never written back.
 */
export function migrate(db: Database) {
    const result = db.exec("SELECT MAX(created_at) FROM __drizzle_migrations");
    const last = Number(result[0]?.values[0]?.[0] ?? 0);
    for (const entry of journal.entries) {
        if (entry.when <= last) continue;
        const sql =
            migrationSql[`../electron/database/migrations/${entry.tag}.sql`];
        if (!sql) throw new Error(`Missing migration ${entry.tag}`);
        const columnsOf = (table: string) =>
            (
                db.exec(`SELECT name FROM pragma_table_info('${table}')`)[0]
                    ?.values ?? []
            ).map((row) => String(row[0]));
        for (const statement of sql.split("--> statement-breakpoint")) {
            if (statement.trim() && !skipsExistingColumn(statement, columnsOf))
                db.run(statement);
        }
        db.run(
            "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
            [entry.tag, entry.when],
        );
    }
}
