// @vitest-environment node
// cspell:words mkfifo
/**
 * The desktop side of exporting and importing shortcuts (`shortcutsFile.ts`, ADR 0024): what main
 * writes and reads, with the native dialogs stood in for. The file itself is real.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    MAX_SHORTCUTS_FILE_BYTES,
    SHORTCUTS_FILE_NAME,
} from "../../../src/shortcuts/shortcutsFileProtocol";
import {
    parseShortcutsFile,
    serializeShortcutsFile,
} from "../../../src/shortcuts/shortcutsFile";
import {
    openShortcutsFile,
    saveShortcutsFile,
    type ShortcutsFileDeps,
} from "../shortcutsFile";

vi.mock("electron", () => ({
    app: { getPath: () => os.tmpdir() },
    BrowserWindow: class {},
    dialog: {},
    ipcMain: {},
}));
vi.mock("electron-store", () => ({
    default: class {
        get() {
            return undefined;
        }
        set() {}
    },
}));
vi.mock("../i18n", () => ({ t: (key: string) => key }));

describe("shortcuts file in main", () => {
    let folder: string;
    let deps: ShortcutsFileDeps & {
        showSaveDialog: ReturnType<typeof vi.fn>;
        showOpenDialog: ReturnType<typeof vi.fn>;
        rememberFolder: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), "shortcuts-file-"));
        deps = {
            showSaveDialog: vi.fn(),
            showOpenDialog: vi.fn(),
            defaultFolder: () => folder,
            rememberFolder: vi.fn(),
        };
    });
    afterEach(() => {
        fs.rmSync(folder, { recursive: true, force: true });
    });

    it("suggests openmarch-shortcuts.json and writes the text where the person chose", async () => {
        const target = path.join(folder, "mine.json");
        deps.showSaveDialog.mockResolvedValue({
            canceled: false,
            filePath: target,
        });
        const text = serializeShortcutsFile({ nextPage: ["K"] });

        expect(await saveShortcutsFile(text, deps)).toEqual({
            status: "saved",
            name: "mine.json",
        });
        expect(deps.showSaveDialog.mock.calls[0][0]).toMatchObject({
            defaultPath: path.join(folder, SHORTCUTS_FILE_NAME),
            filters: [
                {
                    name: "fileDialog.filters.shortcutsFile",
                    extensions: ["json"],
                },
                { name: "fileDialog.filters.allFiles", extensions: ["*"] },
            ],
        });
        expect(fs.readFileSync(target, "utf8")).toBe(text);
        expect(deps.rememberFolder).toHaveBeenCalledWith(target);
    });

    it("writes nothing when the person cancels", async () => {
        deps.showSaveDialog.mockResolvedValue({ canceled: true });
        expect(await saveShortcutsFile("{}", deps)).toEqual({
            status: "cancelled",
        });
        expect(fs.readdirSync(folder)).toEqual([]);
    });

    it.each([
        ["nothing", undefined],
        ["a number", 3],
        ["an object", { version: 1 }],
        [
            "text too big to be shortcuts",
            "x".repeat(MAX_SHORTCUTS_FILE_BYTES + 1),
        ],
        // Under the limit in UTF-16 units, over it in UTF-8 bytes (as on disk)
        ["text too big in bytes", "é".repeat(MAX_SHORTCUTS_FILE_BYTES / 2 + 1)],
    ])("refuses %s without asking where to save", async (_, text) => {
        expect(await saveShortcutsFile(text, deps)).toEqual({
            status: "refused",
        });
        expect(deps.showSaveDialog).not.toHaveBeenCalled();
    });

    it("reports a write that fails", async () => {
        deps.showSaveDialog.mockResolvedValue({
            canceled: false,
            filePath: path.join(folder, "missing", "mine.json"),
        });
        // The error's code only: its message names the path
        expect(await saveShortcutsFile("{}", deps)).toEqual({
            status: "failed",
            reason: "ENOENT",
        });
        expect(deps.rememberFolder).not.toHaveBeenCalled();
    });

    it("answers with the chosen file's name and text, which parse back to the same overrides", async () => {
        const overrides = { nextPage: ["K"], lastPage: ["$mod+Shift+E"] };
        const target = path.join(folder, "from-school.json");
        fs.writeFileSync(target, serializeShortcutsFile(overrides));
        deps.showOpenDialog.mockResolvedValue({
            canceled: false,
            filePaths: [target],
        });

        const result = await openShortcutsFile(deps);
        expect(result).toMatchObject({
            status: "opened",
            name: "from-school.json",
        });
        const parsed =
            result.status === "opened" &&
            parseShortcutsFile(result.text, "windows");
        expect(parsed && parsed.ok && parsed.imported.overrides).toEqual(
            overrides,
        );
        expect(deps.showOpenDialog.mock.calls[0][0]).toMatchObject({
            defaultPath: folder,
            properties: ["openFile"],
        });
        expect(deps.rememberFolder).toHaveBeenCalledWith(target);
    });

    it("answers cancelled when no file is chosen", async () => {
        deps.showOpenDialog.mockResolvedValue({
            canceled: true,
            filePaths: [],
        });
        expect(await openShortcutsFile(deps)).toEqual({ status: "cancelled" });
    });

    const picks = (target: string) =>
        deps.showOpenDialog.mockResolvedValue({
            canceled: false,
            filePaths: [target],
        });

    it("doesn't read a file too big to be shortcuts", async () => {
        const target = path.join(folder, "huge.json");
        fs.writeFileSync(target, "x".repeat(MAX_SHORTCUTS_FILE_BYTES + 1));
        picks(target);
        expect(await openShortcutsFile(deps)).toEqual({
            status: "refused",
            name: "huge.json",
        });
    });

    it("reads a file right at the limit", async () => {
        const target = path.join(folder, "full.json");
        fs.writeFileSync(target, "x".repeat(MAX_SHORTCUTS_FILE_BYTES));
        picks(target);
        const result = await openShortcutsFile(deps);
        expect(result.status === "opened" && result.text.length).toBe(
            MAX_SHORTCUTS_FILE_BYTES,
        );
    });

    it("refuses something that isn't a regular file, without reading it", async () => {
        picks(folder);
        expect(await openShortcutsFile(deps)).toEqual({
            status: "refused",
            name: path.basename(folder),
        });
    });

    it.skipIf(process.platform === "win32")(
        "refuses a FIFO without waiting for a writer",
        async () => {
            const fifo = path.join(folder, "pipe.json");
            execFileSync("mkfifo", [fifo]);
            picks(fifo);
            expect(await openShortcutsFile(deps)).toEqual({
                status: "refused",
                name: "pipe.json",
            });
        },
    );

    it.skipIf(!fs.existsSync("/dev/zero"))(
        "refuses an endless device",
        async () => {
            picks("/dev/zero");
            expect(await openShortcutsFile(deps)).toEqual({
                status: "refused",
                name: "zero",
            });
        },
    );

    it("reports a file it can't read by its error code, not a path", async () => {
        picks(path.join(folder, "gone.json"));
        expect(await openShortcutsFile(deps)).toEqual({
            status: "failed",
            reason: "ENOENT",
        });
    });
});
