import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dialogDefaultPath, rememberDialogFolder } from "../dialogFolder";

const { storeData, documents } = vi.hoisted(() => ({
    storeData: new Map<string, unknown>(),
    documents: { path: "" },
}));

vi.mock("electron-store", () => ({
    default: class {
        get(key: string) {
            return storeData.get(key);
        }
        set(key: string, value: unknown) {
            storeData.set(key, value);
        }
    },
}));
vi.mock("electron", () => ({
    app: { getPath: () => documents.path },
}));

describe("dialogFolder", () => {
    let root: string;

    beforeEach(() => {
        storeData.clear();
        root = fs.mkdtempSync(path.join(os.tmpdir(), "dialog-folder-"));
        documents.path = path.join(root, "Documents");
        fs.mkdirSync(documents.path);
    });
    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it("opens in Documents when nothing was used yet and no show is open", () => {
        expect(dialogDefaultPath()).toBe(documents.path);
        expect(dialogDefaultPath({ nearFile: "" })).toBe(documents.path);
    });

    it("opens next to the open show when nothing was used yet", () => {
        const shows = path.join(root, "Shows");
        fs.mkdirSync(shows);
        expect(
            dialogDefaultPath({ nearFile: path.join(shows, "Show.dots") }),
        ).toBe(shows);
    });

    it("opens in the folder of the last file picked or saved", () => {
        const music = path.join(root, "Music");
        const shows = path.join(root, "Shows");
        fs.mkdirSync(music);
        fs.mkdirSync(shows);
        rememberDialogFolder(path.join(music, "song.mp3"));

        expect(
            dialogDefaultPath({ nearFile: path.join(shows, "Show.dots") }),
        ).toBe(music);
    });

    it("skips a remembered folder that no longer exists", () => {
        rememberDialogFolder(path.join(root, "Gone", "song.mp3"));
        expect(dialogDefaultPath()).toBe(documents.path);
    });
});
