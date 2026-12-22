import type { WorkingCopyStatus } from "@om-electron/database/workingCopy/WorkingCopySession";

/** What Save now found: changes to write, nothing waiting, or no show to save */
export type SaveNowResult = "saving" | "alreadySaved" | "noShow";

/** The parts of `window.electron` Save now asks */
export interface SaveNowHost {
    databaseIsReady: () => Promise<boolean>;
    workingCopy?: {
        getStatus: () => Promise<WorkingCopyStatus | null>;
        saveNow: () => Promise<void>;
    };
}

/**
 * Save now (Cmd/Ctrl+S, fork #1491). A show edited through a working copy (ADR 0018) is written
 * to its file unless that already holds every change; the title bar's save state shows the
 * write. A show edited in place always holds every change. The caller says "Saved" for
 * `alreadySaved`, so the key always answers.
 *
 * `saving` means the write was asked for, not that it worked: the main process answers once it
 * tries, whatever the outcome, so a failed write shows only in the title bar's save state.
 */
export async function saveShowNow(
    host: SaveNowHost = window.electron,
): Promise<SaveNowResult> {
    if (!(await host.databaseIsReady())) return "noShow";
    // A host without working copies answers nothing, or has no handler to ask
    const status = await host.workingCopy
        ?.getStatus()
        .catch((): WorkingCopyStatus | null => null);
    if (!status) return "alreadySaved";
    if (status.state === "closed") return "noShow";
    if (status.state === "saved") return "alreadySaved";
    await host.workingCopy?.saveNow();
    return "saving";
}
