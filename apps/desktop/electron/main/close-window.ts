/** What File ▸ Close (Cmd+W, Ctrl+W elsewhere) does in the window in front. */
export type CloseAction = "closeShow" | "closeWindow" | "nothing";

/**
 * File ▸ Close closes the window in front, except the editor: closing the editor quits the
 * app, so there it closes the open show and goes back to the launch page instead. On the launch
 * page, and while a new show is being set up, it does nothing.
 */
export function closeActionFor({
    isEditor,
    showOpen,
    newShowDraft,
}: {
    /** The window in front is the editor */
    isEditor: boolean;
    /** A show is open in the editor */
    showOpen: boolean;
    /** The new show steps are open (their show is a draft until they finish) */
    newShowDraft: boolean;
}): CloseAction {
    if (!isEditor) return "closeWindow";
    return showOpen && !newShowDraft ? "closeShow" : "nothing";
}
