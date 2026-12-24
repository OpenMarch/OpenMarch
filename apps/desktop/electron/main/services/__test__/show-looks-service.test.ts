import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readShowLooks } from "../show-looks-service";

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "show-looks-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true }));

const show = (sql: string) => {
    const file = path.join(dir, "show.dots");
    const db = new DatabaseSync(file);
    db.exec(sql);
    db.close();
    return file;
};

it("reads performers' looks, not items, and leaves the file as it was", () => {
    const file = show(`
        CREATE TABLE marchers (id INTEGER, drill_prefix TEXT, drill_order INTEGER, type TEXT);
        CREATE TABLE view3d_people (marcher_id INTEGER, json_data TEXT);
        INSERT INTO marchers VALUES (1,'G',4,'marcher'), (2,'G',5,'marcher'), (3,'P',1,'item');
        INSERT INTO view3d_people VALUES (2,'{"build":"slim"}');`);
    const before = fs.readFileSync(file);
    expect(readShowLooks(file)).toEqual([
        { id: 1, drillNumber: "G4", picks: null },
        { id: 2, drillNumber: "G5", picks: '{"build":"slim"}' },
    ]);
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    expect(fs.readdirSync(dir)).toEqual(["show.dots"]);
});

it("reads a show from before items and looks", () => {
    const file = show(`
        CREATE TABLE marchers (id INTEGER, drill_prefix TEXT, drill_order INTEGER);
        INSERT INTO marchers VALUES (7,'B',2);`);
    expect(readShowLooks(file)).toEqual([
        { id: 7, drillNumber: "B2", picks: null },
    ]);
});

it("throws on a file that isn't a show", () => {
    const file = path.join(dir, "notes.dots");
    fs.writeFileSync(file, "not a database");
    expect(() => readShowLooks(file)).toThrow();
    expect(() => readShowLooks(path.join(dir, "gone.dots"))).toThrow();
});
