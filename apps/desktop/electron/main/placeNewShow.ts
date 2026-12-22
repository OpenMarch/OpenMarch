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
    publishFile,
    removeNowOrLater,
    type PublishOptions,
} from "../database/atomicFile";
import type { NewShowSaveProblem } from "./newShowSaveStatus";

export type PlaceNewShowResult =
    | { ok: true }
    | {
          ok: false;
          /** Null when it's none of the problems the wizard can explain. */
          problem: NewShowSaveProblem | null;
          step: Step;
          errorCode: string;
          error: unknown;
      };

const errorCodeOf = (error: unknown): string =>
    (error as NodeJS.ErrnoException)?.code ??
    ((error as Error)?.cause as NodeJS.ErrnoException)?.code ??
    "";

/** Whether `folder`, or the nearest folder above it, exists. False for a missing drive. */
function hasExistingAncestor(folder: string): boolean {
    for (let current = folder; ; current = dirname(current)) {
        if (fs.existsSync(current)) return true;
        if (dirname(current) === current) return false;
    }
}

type Step = "makeFolder" | "writeCopy" | "replace";

function problemOf(
    error: unknown,
    step: Step,
    folder: string,
    platform?: NodeJS.Platform,
): NewShowSaveProblem | null {
    if (step === "makeFolder")
        return folderProblemOf(error, hasExistingAncestor(folder), platform);
    if (error instanceof FolderRefusedError) return error.problem;
    if (error instanceof RenameRetriesExhaustedError) return "targetInUse";
    return null;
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
    const folder = dirname(target);
    let step: Step = "makeFolder";
    try {
        await fs.promises.mkdir(folder, { recursive: true });
        step = "writeCopy";
        await publishFile(draft, target, {
            ...options,
            beforeRename: async (tempPath) => {
                await options.beforeRename?.(tempPath);
                step = "replace";
            },
        });
    } catch (error) {
        return {
            ok: false,
            problem: problemOf(error, step, folder, options.platform),
            step,
            errorCode: errorCodeOf(error),
            error,
        };
    }
    await removeNowOrLater(draft);
    return { ok: true };
}
