import { expect, it } from "vitest";
import { worksOffline } from "../channels";

it.each([
    ["nightly", "main", true],
    ["nightly", "fix/something", false],
    ["nightly", "feat/web-offline-editor", true],
    // A build made by hand
    ["nightly", undefined, true],
    ["stable", "stable", false],
    ["stable", "feat/web-offline-editor", false],
    ["dev", undefined, false],
])("%s built from %s: offline %s", (channel, branch, offline) => {
    expect(worksOffline(channel, branch)).toBe(offline);
});
