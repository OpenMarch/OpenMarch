import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const script = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "snap-channels.sh",
);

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
