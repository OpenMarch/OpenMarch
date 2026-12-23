/**
 * Reads performers' looks from another show file, for the 3D View's "Copy
 * looks from another show". The file is only read, never converted or
 * migrated, so a show from an older version works as it is. Used by the main
 * process and the web worker.
 */
import { DatabaseSync } from "node:sqlite";
import type { ShowLook } from "@/view3d/core/marchers/copyLooks";

/** @throws when the file isn't a show */
export function readShowLooks(sourcePath: string): ShowLook[] {
    const db = new DatabaseSync(sourcePath, { readOnly: true });
    try {
        const has = (sql: string) => db.prepare(sql).get() !== undefined;
        // Shows from before these had neither items nor looks
        const items = has(
            "SELECT 1 FROM pragma_table_info('marchers') WHERE name = 'type'",
        );
        const people = has(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'view3d_people'",
        );
        const rows = db
            .prepare(
                `SELECT m.id, m.drill_prefix, m.drill_order,
                    ${people ? "p.json_data" : "NULL"} AS picks
                FROM marchers m
                ${people ? "LEFT JOIN view3d_people p ON p.marcher_id = m.id" : ""}
                ${items ? "WHERE m.type IS NOT 'item'" : ""}`,
            )
            .all();
        return rows.map((row) => ({
            id: Number(row.id),
            drillNumber: `${String(row.drill_prefix)}${String(row.drill_order)}`,
            picks: typeof row.picks === "string" ? row.picks : null,
        }));
    } finally {
        db.close();
    }
}
