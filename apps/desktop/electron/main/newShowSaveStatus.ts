/**
 * What `finalizeNewShowDraft` returns when the new show couldn't be put where the person chose,
 * so the new-show wizard can say why. In its own module so the renderer can import it without
 * `fs`. Any other failure returns -1.
 */
export const NEW_SHOW_SAVE_STATUS = {
    /** Windows refused new files in a folder that exists (Controlled folder access). */
    blockedByWindows: 451,
    /** The person's account can't write in the folder. */
    folderNotWritable: 452,
    /** The show already at that path couldn't be replaced: another program holds it. */
    targetInUse: 453,
} as const;

export type NewShowSaveProblem = keyof typeof NEW_SHOW_SAVE_STATUS;
