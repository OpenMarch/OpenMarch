/**
 * Puts the new-show wizard's finished draft where the person chose to save it.
 *
 * The draft goes in like any other save (ADR 0018): a temp file beside the target, renamed over
 * it. So a show already at that path is there until the new one replaces it in one step, and a
 * sync app or antivirus that holds it for a moment is waited out.
 *
 * Writing the temp file also shows whether the folder takes new files at all (`FolderProblem`).
 * No retry helps when it doesn't, so that is reported at once.
 */
import * as fs from "node:fs";
import { dirname } from "node:path";
import {
    FolderRefusedError,
    RenameRetriesExhaustedError,
    folderProblemOf,
    nearestExistingFolder,
    publishFile,
    removeNowOrLater,
    type PublishOptions,
} from "../database/atomicFile";
import { withoutPaths } from "../database/logSafe";
import type { NewShowSaveProblem } from "./newShowSaveStatus";

export type PlaceNewShowResult =
    | { ok: true }
    | {
          ok: false;
          cancelled?: undefined;
          /** Null when it's none of the problems the wizard can explain. */
          problem: NewShowSaveProblem | null;
          step: Step;
          errorCode: string;
          error: unknown;
      }
    /**
     * The person discarded the new show meanwhile ({@link cancelNewShowPlacement}). `saved` when
     * that came too late to stop it: the show is at the chosen path.
     */
    | { ok: false; cancelled: true; saved: boolean };

const errorCodeOf = (error: unknown): string =>
    (error as NodeJS.ErrnoException)?.code ??
    ((error as Error)?.cause as NodeJS.ErrnoException)?.code ??
    "";

type Step = "makeFolder" | "writeCopy" | "replace";

function problemOf(
    error: unknown,
    step: Step,
    folder: string,
    platform?: NodeJS.Platform,
): NewShowSaveProblem | null {
    if (step === "makeFolder")
        return folderProblemOf(
            error,
            nearestExistingFolder(folder) !== null,
            platform,
        );
    if (error instanceof FolderRefusedError) return error.problem;
    if (error instanceof RenameRetriesExhaustedError) return "targetInUse";
    return null;
}

type Placement = { cancelled: boolean; done: Promise<PlaceNewShowResult> };

const running = new Set<Placement>();

/**
 * Stops a new show that is being saved, because the person discarded it: a program can hold the
 * show it replaces for seconds, and it mustn't be replaced after they said no. A replacement
 * already under way can't be stopped, so this waits until it's over; nothing changes after.
 */
export async function cancelNewShowPlacement(): Promise<void> {
    for (const placement of running) placement.cancelled = true;
    await Promise.all([...running].map((placement) => placement.done));
}

/**
 * Saves the draft at `target`, replacing a show already there, then deletes the draft. When it
 * can't, the draft and any show at `target` are left as they were.
 */
export async function placeNewShow(
    draft: string,
    target: string,
    options: PublishOptions = {},
): Promise<PlaceNewShowResult> {
    const placement = { cancelled: false } as Placement;
    placement.done = place(draft, target, options, () => placement.cancelled);
    running.add(placement);
    try {
        const result = await placement.done;
        return placement.cancelled
            ? { ok: false, cancelled: true, saved: result.ok }
            : result;
    } finally {
        running.delete(placement);
    }
}

/** {@link placeNewShow} itself. Never rejects. */
async function place(
    draft: string,
    target: string,
    options: PublishOptions,
    cancelled: () => boolean,
): Promise<PlaceNewShowResult> {
    const folder = dirname(target);
    const rename = options.rename ?? fs.promises.rename;
    let step: Step = "makeFolder";
    let replaced = false;
    try {
        await fs.promises.mkdir(folder, { recursive: true });
        step = "writeCopy";
        await publishFile(draft, target, {
            ...options,
            beforeRename: async (tempPath) => {
                await options.beforeRename?.(tempPath);
                step = "replace";
                if (cancelled()) throw new Error("The new show was discarded");
            },
            rename: async (from, to) => {
                await rename(from, to);
                replaced = true;
            },
            shouldRetry: async () =>
                !cancelled() && ((await options.shouldRetry?.()) ?? true),
        });
    } catch (error) {
        if (!replaced)
            return {
                ok: false,
                problem: problemOf(error, step, folder, options.platform),
                step,
                errorCode: errorCodeOf(error),
                error,
            };
        // The show is saved; only flushing the folder failed
        console.warn(
            "Couldn't flush the new show's folder:",
            withoutPaths(error),
        );
    }
    await removeNowOrLater(draft);
    return { ok: true };
}
