import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type RefObject,
} from "react";
import { useAppDialogStore, type ExportTab } from "@/stores/AppDialogStore";
import { isWebBuild } from "@/utilities/webBuild";

/** Files an export made, waiting in the page for a tap on Save */
export interface WebExportFiles {
    exportDir: string;
    count: number;
}

/**
 * A PDF export tab in the web editor, where the files are saved from the dialog once they're made
 * (Electron asks for a folder instead, and carries on when the dialog closes):
 * - Save is only offered while the files match what the tab shows.
 * - Closing the dialog cancels the export.
 * - Switching tabs doesn't: the tab stays, hidden, while it has files to make or save.
 *
 * On desktop it does nothing.
 *
 * @param madeFrom everything on screen the files depend on, as one string
 * @param isCancelled set when the dialog closes
 */
export function useWebExport({
    tab,
    madeFrom,
    isExporting,
    isCancelled,
}: {
    tab: ExportTab;
    madeFrom: string;
    isExporting: boolean;
    isCancelled: RefObject<boolean>;
}) {
    const [finished, setFinished] = useState<
        (WebExportFiles & { madeFrom: string }) | null
    >(null);
    const filesToSave = finished?.madeFrom === madeFrom ? finished : null;

    const latestMadeFrom = useRef(madeFrom);
    useEffect(() => {
        latestMadeFrom.current = madeFrom;
    }, [madeFrom]);

    useEffect(() => {
        if (!isWebBuild) return;
        return () => {
            isCancelled.current = true;
        };
    }, [isCancelled]);

    const setTabKept = useAppDialogStore((s) => s.setTabKept);
    const kept = isWebBuild && (isExporting || filesToSave !== null);
    useEffect(() => {
        setTabKept(tab, kept);
        return () => setTabKept(tab, false);
    }, [tab, kept, setTabKept]);

    return {
        filesToSave,
        /** Offers the files of an export started with this `madeFrom` */
        offerFiles: useCallback(
            (files: WebExportFiles) => setFinished({ ...files, madeFrom }),
            [madeFrom],
        ),
        dropFiles: useCallback(() => setFinished(null), []),
        /** Whether what's on screen changed since an export with this `madeFrom` started */
        hasChanged: useCallback(
            () => latestMadeFrom.current !== madeFrom,
            [madeFrom],
        ),
        /** The files being made are the ones the options say */
        optionsLocked: isWebBuild && isExporting,
    };
}
