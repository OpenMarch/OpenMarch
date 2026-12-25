import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(scripts, "snap-channels.sh");

const channelsFor = async (tag) =>
    (await run("bash", [script, tag])).stdout.trim();

test("a final release goes to every channel, stable first", async () => {
    assert.equal(await channelsFor("v0.2.0"), "stable,candidate,beta,edge");
    assert.equal(await channelsFor("1.10.3"), "stable,candidate,beta,edge");
});

test("a beta goes to beta and edge, never stable", async () => {
    assert.equal(await channelsFor("v0.2.0-beta.9"), "beta,edge");
    assert.equal(await channelsFor("v0.2.0-beta"), "beta,edge");
});

test("a release candidate goes to candidate and below", async () => {
    assert.equal(await channelsFor("v0.2.0-rc.1"), "candidate,beta,edge");
});

test("any other prerelease goes to edge only", async () => {
    assert.equal(await channelsFor("v0.2.0-alpha.3"), "edge");
    assert.equal(await channelsFor("v0.2.0-nightly.20261213"), "edge");
    // "betas" isn't "beta"
    assert.equal(await channelsFor("v0.2.0-betas.1"), "edge");
});

test("anything that isn't a version tag is refused", async () => {
    for (const tag of ["nightly", "v0.2", "refs/tags/v0.2.0", "v0.2.0 beta"]) {
        await assert.rejects(channelsFor(tag), /isn't a version tag/);
    }
});

// electron-builder reads the channels from `snapcraft.publish` only. Anywhere else (such as
// `snapcraft.core24.publish`) they're ignored without an error and the Snap goes to edge only.
test("the release passes the channels where electron-builder reads them", async () => {
    const read = (file) => readFile(path.join(scripts, "..", file), "utf8");
    const workflow = await read(".github/workflows/desktop-release.yaml");
    assert.match(workflow, /"-c\.snapcraft\.publish\.channels=\$CHANNELS"/);

    const config = await read("apps/desktop/electron-builder.json5");
    // `publish` directly inside `snapcraft`: eight spaces, as prettier formats it
    assert.match(
        config,
        /^ {4}snapcraft: \{\n(?: {8}.*\n)* {8}publish: \{\n {12}provider: "snapStore"/m,
    );
});
