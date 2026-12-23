import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/**
 * What the views keep between edits is for drawing. An edit decides and checks from the database,
 * inside its own transaction, so nothing that writes may import the modules that keep it.
 */

const SRC = path.resolve(__dirname, "../..");
const WRITERS = ["db-functions", "commands", "agents", "drillImport"];
const VIEW_STATE =
    /["'/](useTimelineTracks|useTimelineSelectionHost|useBasicRows|timelineRowsEpoch|timelineViewsCheck)["']/;

const filesIn = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory())
            return entry.name === "__test__" ? [] : filesIn(file);
        return /\.tsx?$/.test(entry.name) ? [file] : [];
    });

it("nothing that writes imports the rows and tracks the views keep", () => {
    const files = WRITERS.flatMap((dir) => filesIn(path.join(SRC, dir)));
    expect(files.length).toBeGreaterThan(100);
    const importing = files.filter((file) =>
        VIEW_STATE.test(fs.readFileSync(file, "utf8")),
    );
    expect(importing.map((file) => path.relative(SRC, file))).toEqual([]);
});
