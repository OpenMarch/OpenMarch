/* eslint-disable no-console -- a command-line tool: it says what it wrote */
/**
 * Records which source files each browser scenario uses, for `pnpm test:changed`: runs every
 * scenario once, about 15 minutes, and writes scenarioUse.json beside this file. Worth doing when many
 * scenarios or files are new since; one that wasn't recorded is always picked.
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { RecordedUse } from "../../e2e/browser/recordUse.mjs";
import { builtFrom, functionsUsed, scenarioUse, written } from "./recorded";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP = path.resolve(HERE, "../..");

const pnpm = (args: string[], env: Record<string, string> = {}) =>
    spawnSync("pnpm", args, {
        cwd: DESKTOP,
        env: { ...process.env, ...env },
        stdio: "inherit",
        shell: process.platform === "win32",
    }).status ?? 1;

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "scenario-use-"));
try {
    if (pnpm(["run", "build:browser"]) !== 0)
        throw new Error("The browser build failed, so nothing was recorded");
    if (pnpm(["run", "e2e:browser"], { RECORD_USE_TO: folder }) !== 0)
        console.warn(
            "Some scenarios failed. What each used is written down up to where it failed.",
        );
    const recordings = fs
        .readdirSync(folder)
        .map(
            (file) =>
                JSON.parse(
                    fs.readFileSync(path.join(folder, file), "utf8"),
                ) as RecordedUse,
        );
    if (recordings.length === 0) throw new Error("No scenario was recorded");
    const use = scenarioUse(
        functionsUsed(
            recordings,
            builtFrom(path.join(DESKTOP, "dist-browser"), DESKTOP),
        ),
    );
    fs.writeFileSync(path.join(HERE, "scenarioUse.json"), written(use));
    console.log(
        `Wrote which of ${use.scenarios.length} scenarios use each of ${Object.keys(use.files).length} files.`,
    );
} finally {
    fs.rmSync(folder, { recursive: true, force: true });
}
