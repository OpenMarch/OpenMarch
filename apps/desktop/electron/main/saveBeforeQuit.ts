/* eslint-disable no-console */
/**
 * The first step of quitting or restarting for an update, while the window is still visible:
 * publishes the open show and releases its working copy (ADR 0018). A failed publish can ask the
 * person, and they can keep the app open instead. Opening another show uses its thumbnail step
 * (`updatePreview`) too.
 *
 * `electron/main/index.ts` passes in the window's part, so tests drive it directly.
 */
import { isSqlProxySuspended } from "../database/database.services";
import type { WorkingCopySession } from "../database/workingCopy/WorkingCopySession";
import { quitCancelled } from "./convertWorkerHost";

/**
 * How long quitting or opening another show waits for the thumbnail. Drawing takes well under a
 * second; a window that hangs or crashed never answers, and the show then keeps its old thumbnail.
 */
const PREVIEW_TIMEOUT_MS = 1000;

export interface PreviewDeps {
    /** Asks the renderer to draw the open show's Recent Files thumbnail. */
    requestPreview: () => Promise<string>;
    /** Stores a show's Recent Files thumbnail. */
    recordPreview: (showPath: string, svg: string) => void;
}

export interface SaveBeforeQuitDeps extends PreviewDeps {
    /**
     * Publishes and releases the open working copy; false if the person cancelled.
     * `beforeRelease` runs after the publish, while the show's database is still open.
     */
    endWorkingCopy: (
        beforeRelease: (session: WorkingCopySession) => Promise<void>,
    ) => Promise<boolean>;
}

/** Returns false when the person kept the app open; the show is then still open. */
export async function saveBeforeQuit(
    deps: SaveBeforeQuitDeps,
): Promise<boolean> {
    const proceed = await deps
        // Saved first: a window that doesn't answer must not hold up the save. Drawing reads the
        // database, so it comes before the working copy is released.
        .endWorkingCopy((session) => updatePreview(session, deps))
        .catch((error) => {
            console.error("Error saving before quitting:", error);
            return true;
        });
    if (!proceed) {
        quitCancelled();
        return false;
    }
    return true;
}

/** The renderer answers with an error message when it can't draw the show (yet). */
export const isPreviewSvg = (answer: string) => answer.includes("<svg");

/**
 * Before the open show is released, on a quit or as another show opens: updates its Recent Files
 * thumbnail. The renderer saves what is still being typed before it answers. It never throws and
 * doesn't wait long; without a drawing, the show keeps its old thumbnail.
 */
export async function updatePreview(
    session: Pick<WorkingCopySession, "showPath">,
    deps: PreviewDeps,
): Promise<void> {
    const svg = await drawPreview(deps);
    if (!svg) return;
    try {
        // The session's path: the person may have saved the show elsewhere just now
        deps.recordPreview(session.showPath, svg);
    } catch (error) {
        console.error("Error storing the thumbnail:", error);
    }
}

/** The thumbnail, or null when the renderer couldn't draw it in time. */
async function drawPreview(deps: PreviewDeps): Promise<string | null> {
    // The window still has the page of the show before this one, until it has reloaded. Its reads
    // are refused meanwhile, so it couldn't draw this show
    if (isSqlProxySuspended()) return null;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new Error("The window didn't answer in time")),
            PREVIEW_TIMEOUT_MS,
        );
    });
    try {
        const answer = await Promise.race([deps.requestPreview(), timeout]);
        return isPreviewSvg(answer) ? answer : null;
    } catch (error) {
        console.error("Error getting the thumbnail before closing:", error);
        return null;
    } finally {
        clearTimeout(timer);
    }
}
