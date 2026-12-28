/**
 * Saves and opens a shortcuts file with the native dialogs (ADR 0024). Main only moves text: the
 * renderer writes the file's contents and parses what it opens, as untrusted input.
 */
import {
    BrowserWindow,
    dialog,
    ipcMain,
    type OpenDialogOptions,
    type SaveDialogOptions,
} from "electron";
import * as fs from "node:fs";
import { basename, join } from "node:path";
import {
    MAX_SHORTCUTS_FILE_BYTES,
    SHORTCUTS_FILE_EXTENSION,
    SHORTCUTS_FILE_NAME,
    SHORTCUTS_OPEN_FILE_CHANNEL,
    SHORTCUTS_SAVE_FILE_CHANNEL,
    failureReason,
    isShortcutsFileText,
    type ShortcutsOpenResult,
    type ShortcutsSaveResult,
} from "../../src/shortcuts/shortcutsFileProtocol";
import { dialogDefaultPath, rememberDialogFolder } from "./dialogFolder";
import { t } from "./i18n";

/** What the handlers use from Electron and the disk, so tests can stand in for the dialogs. */
export interface ShortcutsFileDeps {
    showSaveDialog: (
        options: SaveDialogOptions,
    ) => Promise<{ canceled: boolean; filePath?: string }>;
    showOpenDialog: (
        options: OpenDialogOptions,
    ) => Promise<{ canceled: boolean; filePaths: string[] }>;
    /** The folder the dialog opens in */
    defaultFolder: () => string;
    rememberFolder: (filePath: string) => void;
}

/** Opening a FIFO for reading would wait for a writer; this flag makes it return at once. */
const OPEN_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0);

/**
 * Reads at most `MAX_SHORTCUTS_FILE_BYTES` of a regular file, or undefined when it isn't one or is
 * bigger. Reads through one handle with a bound, so a device (`/dev/zero`), a FIFO or a file that
 * grows after it was checked can't make main read without end.
 */
export async function readShortcutsFileText(
    filePath: string,
): Promise<string | undefined> {
    const handle = await fs.promises.open(filePath, OPEN_FLAGS);
    try {
        if (!(await handle.stat()).isFile()) return undefined;
        const buffer = Buffer.alloc(MAX_SHORTCUTS_FILE_BYTES + 1);
        let total = 0;
        while (total < buffer.length) {
            const { bytesRead } = await handle.read(
                buffer,
                total,
                buffer.length - total,
                null,
            );
            if (bytesRead === 0) break;
            total += bytesRead;
        }
        if (total > MAX_SHORTCUTS_FILE_BYTES) return undefined;
        return buffer.subarray(0, total).toString("utf8");
    } finally {
        await handle.close();
    }
}

function filters() {
    return [
        {
            name: t("fileDialog.filters.shortcutsFile"),
            extensions: [SHORTCUTS_FILE_EXTENSION],
        },
        { name: t("fileDialog.filters.allFiles"), extensions: ["*"] },
    ];
}

/** Asks where to save, then writes `text` there. Refuses anything but a shortcuts file's text. */
export async function saveShortcutsFile(
    text: unknown,
    deps: ShortcutsFileDeps,
): Promise<ShortcutsSaveResult> {
    if (!isShortcutsFileText(text)) return { status: "refused" };
    const result = await deps.showSaveDialog({
        defaultPath: join(deps.defaultFolder(), SHORTCUTS_FILE_NAME),
        filters: filters(),
    });
    if (result.canceled || !result.filePath) return { status: "cancelled" };
    try {
        await fs.promises.writeFile(result.filePath, text, "utf8");
    } catch (error) {
        return { status: "failed", reason: failureReason(error) };
    }
    deps.rememberFolder(result.filePath);
    return { status: "saved", name: basename(result.filePath) };
}

/** Asks for a file and answers with its text, unchecked. Only a regular file within the limit is read. */
export async function openShortcutsFile(
    deps: ShortcutsFileDeps,
): Promise<ShortcutsOpenResult> {
    const result = await deps.showOpenDialog({
        defaultPath: deps.defaultFolder(),
        filters: filters(),
        properties: ["openFile"],
    });
    const filePath = result.filePaths[0];
    if (result.canceled || !filePath) return { status: "cancelled" };
    const name = basename(filePath);
    try {
        const text = await readShortcutsFileText(filePath);
        if (text === undefined) return { status: "refused", name };
        deps.rememberFolder(filePath);
        return { status: "opened", name, text };
    } catch (error) {
        return { status: "failed", reason: failureReason(error) };
    }
}

/** The dialogs belong to the window that asked: the Settings window, or the editor. */
function electronDeps(sender: Electron.WebContents): ShortcutsFileDeps {
    const parent = BrowserWindow.fromWebContents(sender);
    return {
        showSaveDialog: (options) =>
            parent
                ? dialog.showSaveDialog(parent, options)
                : dialog.showSaveDialog(options),
        showOpenDialog: (options) =>
            parent
                ? dialog.showOpenDialog(parent, options)
                : dialog.showOpenDialog(options),
        defaultFolder: () => dialogDefaultPath(),
        rememberFolder: rememberDialogFolder,
    };
}

export function registerShortcutsFileHandlers(): void {
    ipcMain.handle(SHORTCUTS_SAVE_FILE_CHANNEL, (event, text: unknown) =>
        saveShortcutsFile(text, electronDeps(event.sender)),
    );
    ipcMain.handle(SHORTCUTS_OPEN_FILE_CHANNEL, (event) =>
        openShortcutsFile(electronDeps(event.sender)),
    );
}
