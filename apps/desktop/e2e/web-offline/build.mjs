// Builds what the offline checks serve (README.md): the nightly web editor with offline use off,
// moved here, then the one with it on, in dist-web/. Extra arguments: "off" or "on" for one only.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const desktop = path.resolve(import.meta.dirname, "../..");
const built = path.join(desktop, "dist-web");
const off = path.join(import.meta.dirname, "dist", "offline-off");
const only = process.argv[2];

/** `branch` is the one Cloudflare would build: only main's keeps itself (web/offline/channels.ts) */
const build = (branch) =>
    execSync("pnpm run web:build", {
        cwd: desktop,
        stdio: "inherit",
        env: {
            ...process.env,
            WEB_CHANNEL: "nightly",
            WORKERS_CI_BRANCH: branch,
        },
    });

if (only !== "on") {
    build("preview");
    fs.rmSync(off, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(off), { recursive: true });
    fs.renameSync(built, off);
}
if (only !== "off") build("main");
