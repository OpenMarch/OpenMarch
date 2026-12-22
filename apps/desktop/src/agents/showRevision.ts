import { subscribeHistoryChanges } from "@/db-functions/history";

/**
 * The open show's revision (fork #1600): a number that goes up with every change that can be
 * undone, and with every undo and redo, from the person or an agent. Playback, the selection and
 * view changes don't move it, and neither do the app's own writes outside the history.
 *
 * Every result carries it in `show.revision`. A write may name the revision it read as
 * `expect_revision`; when the show has changed since, the call is refused with `stale_revision`
 * and the agent reads again. Like a code editor refusing to save over a file changed on disk, the
 * check is coarse: any change counts, wherever it was. It is made just before the tool runs, so an
 * edit that lands in that moment isn't caught.
 *
 * In memory in the renderer only. The count starts with the first agent call; only the
 * difference between two reads matters.
 */

let revision = 0;
let listening = false;

/** The open show's revision now */
export function showRevision(): number {
    if (!listening) {
        listening = true;
        subscribeHistoryChanges(() => {
            revision++;
        });
    }
    return revision;
}
