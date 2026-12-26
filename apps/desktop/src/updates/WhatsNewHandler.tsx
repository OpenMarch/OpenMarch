import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { version as currentVersion } from "../../package.json";
import tolgee from "@/global/singletons/Tolgee";
import { siteUrl } from "@/global/siteUrl";
import type { UpdateState } from "@/global/updates";
import { shouldShowWelcomeFlow } from "@/components/welcome/welcomeFlowSteps";
import { useAnalyticsQuestionStore } from "@/stores/AnalyticsQuestionStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { shouldShowUpdateNotification } from "@/utilities/updateNotification";
import { isWebBuild } from "@/utilities/webBuild";
import { pendingVersion } from "./useUpdateState";
import {
    LAST_VERSION_STORAGE_KEY,
    recordLaunch,
    savePendingNotes,
} from "./whatsNew";
import { useWhatsNewStore } from "./whatsNewStore";

/**
 * Set when setup was on screen, so What's new waits for the next launch. Session storage
 * outlasts the reload each opened show makes, and ends with the window.
 */
const WAIT_STORAGE_KEY = "openmarch:whatsNewWaits";

/**
 * Records this launch and returns the running version's saved notes. A new version without any
 * (web, Snap, nightlies, installed by hand) gets a notice with a link to the release page.
 */
function startVersion(updatesItself: boolean) {
    const previousVersion = localStorage.getItem(LAST_VERSION_STORAGE_KEY);
    const notes = updatesItself
        ? recordLaunch(previousVersion, currentVersion)
        : undefined;
    localStorage.setItem(LAST_VERSION_STORAGE_KEY, currentVersion);
    if (notes) return notes;
    if (!shouldShowUpdateNotification(previousVersion, currentVersion))
        return undefined;
    toast.info(tolgee.t("app.updated", { version: currentVersion }), {
        duration: 10_000,
        action: {
            label: tolgee.t("app.releaseNotes"),
            onClick: () =>
                window.electron.openExternal(siteUrl("/download/#releases")),
        },
    });
    return undefined;
}

/**
 * What's new after an update (#782): saves the notes of the update being fetched and, on the
 * first launch after it installs, opens them under the title bar's version. Mounted once at the
 * top of the app.
 */
export default function WhatsNewHandler() {
    const [launched, setLaunched] = useState(false);
    const settled = useRef(false);

    useEffect(() => {
        const updates = isWebBuild ? undefined : window.electron?.updates;
        if (!updates) {
            startVersion(false);
            return;
        }
        let live = true;
        let recorded = false;
        let savedFor: string | undefined;

        const receive = (state: UpdateState) => {
            const updatesItself = state.phase.kind !== "unsupported";
            // First, before a newer update's notes replace the ones this version came with
            if (!recorded) {
                recorded = true;
                const notes = startVersion(updatesItself);
                if (notes) {
                    useWhatsNewStore.setState({ notes });
                    setLaunched(true);
                }
            }
            // Once a version: a download reports its progress many times a second
            const version = pendingVersion(state);
            if (!updatesItself || !version || version === savedFor) return;
            if (!state.releaseNotes?.length) return;
            savedFor = version;
            savePendingNotes(state.releaseNotes);
        };
        // Until the updater exists there is no state; it sends the first one when it starts
        const unsubscribe = updates.onState(receive);
        updates
            .getState()
            .then((state) => {
                if (live && state) receive(state);
            })
            // No updater to ask: as where the app doesn't update itself
            .catch(() => {
                if (!live || recorded) return;
                recorded = true;
                startVersion(false);
            });
        return () => {
            live = false;
            unsubscribe();
        };
    }, []);

    const modeLoaded = useEditorModeStore((s) => s.loaded);
    const mode = useEditorModeStore((s) => s.mode);
    const analytics = useAnalyticsQuestionStore((s) => s.status);
    useEffect(() => {
        // Decided once a load, when it's known whether setup shows
        if (settled.current || !launched) return;
        if (!modeLoaded || analytics === "loading") return;
        settled.current = true;
        if (shouldShowWelcomeFlow({ loaded: modeLoaded, mode, analytics }))
            sessionStorage.setItem(WAIT_STORAGE_KEY, "1");
        const { notes, open, show } = useWhatsNewStore.getState();
        const waits = sessionStorage.getItem(WAIT_STORAGE_KEY) !== null;
        if (notes && !notes.seen && !open && !waits) show({ byItself: true });
    }, [launched, modeLoaded, mode, analytics]);

    return null;
}
