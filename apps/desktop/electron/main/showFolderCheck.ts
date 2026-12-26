/**
 * Whether a show's folder takes the new file each save renames over the show (ADR 0018), found
 * by making one: access checks can pass while writes fail (Documents on macOS, and folders
 * Windows' Controlled folder access protects).
 */
import * as fs from "node:fs";
import { dirname, join } from "node:path";
import {
    folderProblemOf,
    nearestExistingFolder,
    removeNowOrLater,
    removeWithRetry,
    tempPathBeside,
    type FolderProblem,
} from "../database/atomicFile";
import { withoutPaths } from "../database/logSafe";

/**
 * Whether a show that can be read may open through a working copy.
 *
 * It may when Windows blocks its folder: the person sees their show, edits are kept in the
 * working copy, and the title bar says what's wrong and offers Save As. Any other folder that
 * can't be written to refuses the open, as before.
 */
export function folderAllowsOpen(
    showPath: string,
    platform: NodeJS.Platform = process.platform,
): boolean {
    const probe = tempPathBeside(showPath);
    try {
        fs.writeFileSync(probe, "", { flag: "wx" });
    } catch (error) {
        console.error("Can't write beside the show:", withoutPaths(error));
        return (
            folderProblemOf(
                error,
                fs.existsSync(dirname(showPath)),
                platform,
            ) === "blockedByWindows"
        );
    }
    void removeWithRetry(probe);
    return true;
}

/**
 * Why a new show couldn't be saved in `folder`, for the wizard to say when the folder is chosen.
 * Null when it can, and when the folder isn't the problem. Saving makes a folder that's missing,
 * so for one the test is whether a folder can be made in the nearest one that exists.
 *
 * Only a first answer: Windows can change its mind, so saving the show still checks. Async
 * because macOS holds the write while it asks whether OpenMarch may use Documents.
 */
export async function newShowFolderProblem(
    folder: string,
    platform: NodeJS.Platform = process.platform,
): Promise<FolderProblem | null> {
    const existing = folder ? nearestExistingFolder(folder) : null;
    if (!existing) return null;
    const missing = existing !== folder;
    const probe = tempPathBeside(join(existing, "New show.dots"));
    try {
        if (missing) await fs.promises.mkdir(probe);
        else await fs.promises.writeFile(probe, "", { flag: "wx" });
    } catch (error) {
        console.warn("Can't save a new show there:", withoutPaths(error));
        return folderProblemOf(error, fs.existsSync(existing), platform);
    }
    // Nothing else would clean it up: opening a show only looks for temp files with its own name
    void removeNowOrLater(
        probe,
        missing ? { remove: (path) => fs.promises.rmdir(path) } : {},
    );
    return null;
}
