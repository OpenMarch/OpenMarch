/**
 * Where file dialogs open. Since Electron 43, a dialog without `defaultPath`
 * opens in Downloads instead of the folder the system remembered from last
 * time, so the app remembers that folder itself: the last folder a file was
 * picked or saved in, across launches.
 */
import { app } from "electron";
import Store from "electron-store";
import fs from "node:fs";
import { dirname } from "node:path";

interface DialogFolderSchema {
    /** The folder of the last file picked or saved through a dialog */
    lastFolder?: string;
}

let store: Store<DialogFolderSchema> | null = null;
function folderStore(): Store<DialogFolderSchema> {
    store ??= new Store<DialogFolderSchema>({ name: "file-dialogs" });
    return store;
}

function isFolder(folder: string | undefined): folder is string {
    if (!folder) return false;
    try {
        return fs.statSync(folder).isDirectory();
    } catch {
        return false;
    }
}

/**
 * The folder a dialog opens in: the last one used, else the folder of
 * `nearFile` (usually the open show), else Documents.
 */
export function dialogDefaultPath(options?: {
    nearFile?: string | null;
}): string {
    const near = options?.nearFile ? dirname(options.nearFile) : undefined;
    return (
        [folderStore().get("lastFolder"), near].find(isFolder) ??
        documentsFolder()
    );
}

function documentsFolder(): string {
    try {
        return app.getPath("documents");
    } catch {
        return app.getPath("home");
    }
}

/** Remembers the folder of a file the user picked or saved, for the next dialog. */
export function rememberDialogFolder(filePath: string | undefined): void {
    if (!filePath) return;
    folderStore().set("lastFolder", dirname(filePath));
}
