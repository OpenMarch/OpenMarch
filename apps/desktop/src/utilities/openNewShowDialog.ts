import { queryClient } from "@/global/queryClient";
import { invalidateDatabaseReadyQueries } from "@/hooks/useDatabaseReady";

export const NEW_SHOW_DIALOG_SESSION_KEY = "openmarch:openNewShowDialog";
export const OPEN_NEW_SHOW_DIALOG_EVENT = "open-new-show-dialog";

/**
 * Opens the new-show dialog on the start page. With a show open, closes it first: the close
 * carries the request, so one that is cancelled or fails leaves nothing to open the dialog later.
 */
export async function requestOpenNewShowDialog(): Promise<void> {
    const dbReady = await window.electron.databaseIsReady();
    if (dbReady) {
        await invalidateDatabaseReadyQueries(queryClient);
        await window.electron.closeCurrentFile({ forNewShow: true });
    } else {
        window.dispatchEvent(new CustomEvent(OPEN_NEW_SHOW_DIALOG_EVENT));
    }
}

export function shouldOpenNewShowDialogFromSession(): boolean {
    return sessionStorage.getItem(NEW_SHOW_DIALOG_SESSION_KEY) === "1";
}

export function clearNewShowDialogSessionFlag(): void {
    sessionStorage.removeItem(NEW_SHOW_DIALOG_SESSION_KEY);
}
