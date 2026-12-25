import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import type { FolderProblem } from "@om-electron/database/atomicFile";
import { isWebBuild } from "@/utilities/webBuild";

/**
 * Why the new show can't be saved in `folder`, so Project details can say it while the folder is
 * being chosen instead of after every other step. Null while it isn't known.
 *
 * While `active`, it's checked for each folder and again when the window gets focus: the person
 * may be back from allowing OpenMarch in Windows Security. `check` asks again and resolves
 * whether to go on: false too when another folder was chosen while it waited.
 */
export function useSaveFolderProblem(folder: string, active: boolean) {
    const [found, setFound] = useState<{
        folder: string;
        problem: FolderProblem | null;
    } | null>(null);
    const latestRequest = useRef(0);
    const chosenFolder = useRef(folder);
    useLayoutEffect(() => {
        chosenFolder.current = folder;
    }, [folder]);

    const check = useCallback(async (): Promise<boolean> => {
        // A web show has no folder
        if (!folder || isWebBuild) return true;
        const request = ++latestRequest.current;
        let problem: FolderProblem | null = null;
        try {
            problem = await window.electron.getNewShowFolderProblem(folder);
        } catch (error) {
            // Saving the show checks again and says what's wrong
            console.error("Couldn't check the new show's folder:", error);
        }
        if (request === latestRequest.current) setFound({ folder, problem });
        return problem === null && chosenFolder.current === folder;
    }, [folder]);

    useEffect(() => {
        if (!active) return;
        const recheck = () => void check();
        recheck();
        window.addEventListener("focus", recheck);
        return () => window.removeEventListener("focus", recheck);
    }, [active, check]);

    return { problem: found?.folder === folder ? found.problem : null, check };
}
