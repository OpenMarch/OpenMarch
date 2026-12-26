/* eslint-disable no-console -- a command-line script: it reports progress */
// Starts a packaged app and checks that it has every package its main process loads.
//
//   node scripts/check-packaged-app.mjs release/<version>/linux-unpacked/<executable> [app args]
//
// The e2e tests run the built code next to the repo's node_modules, where every package is
// there. An installer only carries package.json's `dependencies`, so a package missing from that
// list would first fail on a user's machine. Run from apps/desktop; Linux needs a display.
import fs from "node:fs";
import { builtinModules, createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { _electron: electron } = require("playwright");

const executablePath = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || !fs.existsSync(executablePath))
    throw new Error(`no packaged app at "${process.argv[2] ?? ""}"`);

const { dependencies } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const builtin = new Set(builtinModules);

/** The packages the built main process, workers and preloads load by name */
const loaded = new Set();
for (const file of fs.readdirSync("dist-electron", { recursive: true })) {
    if (!file.endsWith(".js")) continue;
    const code = fs.readFileSync(path.join("dist-electron", file), "utf8");
    for (const [, id] of code.matchAll(
        /\brequire\(\s*["'`]([^."'`][^"'`]*)["'`]\s*\)/g,
    ))
        if (id in dependencies && !builtin.has(id)) loaded.add(id);
}
if (loaded.size === 0) throw new Error("dist-electron loads no packages");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "openmarch-packaged-"));
const app = await electron.launch({
    executablePath,
    args: [
        `--user-data-dir=${path.join(home, "user-data")}`,
        "--no-sandbox",
        "--no-audio",
        ...process.argv.slice(3),
    ],
    env: { ...process.env, HOME: home, PLAYWRIGHT_SESSION: "true" },
});
try {
    const window = await app.firstWindow();
    await window.locator("#root > *").first().waitFor({ timeout: 60_000 });
    const missing = await app.evaluate(
        async ({ app: main }, ids) => {
            const { createRequire: from } =
                process.getBuiltinModule("node:module");
            const load = from(`${main.getAppPath()}/dist-electron/main/x.js`);
            const failed = [];
            for (const id of ids)
                try {
                    load(id);
                } catch (error) {
                    failed.push(`${id}: ${error}`);
                }
            return failed;
        },
        [...loaded],
    );
    if (missing.length > 0)
        throw new Error(
            `the packaged app can't load:\n  ${missing.join("\n  ")}\nIs each one in package.json's dependencies?`,
        );
    console.log(
        `The packaged app starts and loads ${[...loaded].sort().join(", ")}`,
    );
} finally {
    await app.close();
    fs.rmSync(home, { recursive: true, force: true });
}
