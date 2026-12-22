/**
 * Whether a show's folder takes the new file each save renames over the show (ADR 0018), found
 * by making one: access checks can pass while writes fail (Documents on macOS, and folders
 * Windows' Controlled folder access protects).
 */
import * as fs from "node:fs";
import { dirname } from "node:path";
import {
    folderProblemOf,
    removeWithRetry,
    tempPathBeside,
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
