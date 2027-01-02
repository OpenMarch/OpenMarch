import { beforeEach, describe, expect, it } from "vitest";
import type { UpdateReleaseNotes } from "@/global/updates";
import {
    afterLaunch,
    readWhatsNew,
    recordLaunch,
    savePendingNotes,
    markNotesSeen,
    WHATS_NEW_STORAGE_KEY,
    type SavedWhatsNew,
} from "../whatsNew";

const note = (version: string): UpdateReleaseNotes => ({
    version,
    html: `<h2>New</h2><ul><li>Change in ${version}.</li></ul>`,
});
const pending = (...versions: string[]): SavedWhatsNew => ({
    pending: versions.map(note),
});
const shownVersions = (saved: SavedWhatsNew) =>
    saved.current?.notes.map((n) => n.version);

describe("afterLaunch", () => {
    it("has unseen notes after an update they were saved for", () => {
        const saved = afterLaunch(pending("0.2.1"), "0.2.0", "0.2.1");
        expect(saved.current).toEqual({
            version: "0.2.1",
            notes: [note("0.2.1")],
            seen: false,
        });
        expect(saved.pending).toBeUndefined();
    });

    it("covers the versions an update skipped", () => {
        const saved = afterLaunch(
            pending("0.2.3", "0.2.2", "0.2.1"),
            "0.2.0",
            "0.2.3",
        );
        expect(shownVersions(saved)).toEqual(["0.2.3", "0.2.2", "0.2.1"]);
    });

    it("leaves out notes newer than the version that installed", () => {
        const saved = afterLaunch(
            pending("0.2.3", "0.2.2", "0.2.1"),
            "0.2.0",
            "0.2.2",
        );
        expect(shownVersions(saved)).toEqual(["0.2.2", "0.2.1"]);
    });

    it("shows a release's notes to someone coming from its beta", () => {
        const saved = afterLaunch(pending("0.2.0"), "0.2.0-beta.4", "0.2.0");
        expect(shownVersions(saved)).toEqual(["0.2.0"]);
    });

    it("has none when the saved notes are for another version", () => {
        // 0.2.2 installed by hand
        const saved = afterLaunch(pending("0.2.1"), "0.2.0", "0.2.2");
        expect(saved.current).toBeUndefined();
    });

    it("has none without saved notes, or on a first install", () => {
        expect(afterLaunch({}, "0.2.0", "0.2.1").current).toBeUndefined();
        expect(
            afterLaunch(pending("0.2.1"), null, "0.2.1").current,
        ).toBeUndefined();
    });

    it("has none after going back to an older version", () => {
        const updated = afterLaunch(pending("0.2.1"), "0.2.0", "0.2.1");
        const back = afterLaunch(updated, "0.2.1", "0.2.0");
        expect(back.current).toBeUndefined();
    });

    it("keeps the running version's notes, and what's waiting, on the same version", () => {
        const updated = afterLaunch(pending("0.2.1"), "0.2.0", "0.2.1");
        const later = { ...updated, ...pending("0.2.2") };
        expect(afterLaunch(later, "0.2.1", "0.2.1")).toEqual(later);
    });

    it("has none when the notes hold no list of changes", () => {
        const saved = afterLaunch(
            {
                pending: [{ version: "0.2.1", html: "<p>Test builds</p>" }],
            },
            "0.2.0",
            "0.2.1",
        );
        expect(saved.current).toBeUndefined();
    });
});

describe("the saved notes", () => {
    beforeEach(() => localStorage.clear());

    it("go from pending to shown to seen across launches", () => {
        savePendingNotes([note("0.2.1")]);

        expect(recordLaunch("0.2.0", "0.2.1")).toMatchObject({ seen: false });
        // Not dismissed yet: still unseen the next time
        expect(recordLaunch("0.2.1", "0.2.1")).toMatchObject({ seen: false });
        markNotesSeen();
        expect(recordLaunch("0.2.1", "0.2.1")).toMatchObject({ seen: true });
    });

    it("keep the running version's notes when a newer update is found", () => {
        savePendingNotes([note("0.2.1")]);
        recordLaunch("0.2.0", "0.2.1");
        savePendingNotes([note("0.2.2")]);
        expect(recordLaunch("0.2.1", "0.2.1")?.version).toBe("0.2.1");
    });

    it.each([
        "{not json",
        "null",
        "[]",
        '"0.2.1"',
        '{"pending":"0.2.1"}',
        '{"pending":[{"version":"0.2.1"}]}',
        '{"current":{"version":7,"notes":[],"seen":false}}',
    ])("count as none when they can't be read: %s", (raw) => {
        localStorage.setItem(WHATS_NEW_STORAGE_KEY, raw);
        expect(readWhatsNew()).toEqual({});
        expect(recordLaunch("0.2.0", "0.2.1")).toBeUndefined();
    });
});
