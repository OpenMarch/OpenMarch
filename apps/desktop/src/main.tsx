import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import SettingsWindow from "@/settings/SettingsWindow";
import { installEditorDiagnostics } from "@/feedback/editorDiagnostics";
import "./styles/index.css";
// Load every weight the UI uses, or Chromium fakes medium/semibold/bold by smearing 400.
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import { ThemeProvider } from "./context/ThemeContext";
import * as Sentry from "@sentry/electron/renderer";
import posthog, { type PostHogConfig } from "posthog-js";
import { PostHogProvider } from "posthog-js/react";
import { TolgeeProvider } from "@tolgee/react";
import { applyAnalyticsConsent } from "@/utilities/analyticsConsent";
import {
    forgetStoredUserPaths,
    registerAnalyticsContext,
} from "@/utilities/analyticsContext";
import {
    scrubUserPaths,
    scrubUserPathsInString,
} from "@/utilities/scrubUserPaths";
import tolgee from "@/global/singletons/Tolgee";
import { installClickFocusMarker } from "@/utilities/clickFocus";
import { initEditorModeStore } from "@/stores/EditorModeStore";
import {
    installUsageEvents,
    setKnownWords,
    wordsOf,
} from "@/analytics/usageEvents";
import { isEditAction } from "@/shortcuts/definitions";
import {
    subscribeToActionRefusals,
    subscribeToActionRuns,
} from "@/shortcuts/registry";
import { initAnalyticsQuestionStore } from "@/stores/AnalyticsQuestionStore";
import { startInputModeTracking } from "@/stores/InputModeStore";
import { watchKeyboardLayout } from "@/shortcuts/keyboardLayout";
import { whenEditorMayStart } from "@/utilities/editorStart";

installClickFocusMarker();

const isSettingsWindow = window.location.hash === "#settings";

// The 3D View window loads this bundle with `?view=3d` (ADR 0010 D-3). It
// renders its own root, loaded on demand so the editor doesn't pay for
// three.js, and skips the editor's analytics and providers.
const isView3dWindow =
    new URLSearchParams(window.location.search).get("view") === "3d";

// Touch or mouse layout (<html data-input>), for every window
startInputModeTracking();
// What each key prints, for every window: Settings records shortcuts the way the editor and the
// 3D View match them (#1498)
watchKeyboardLayout();

if (isView3dWindow) {
    void mountView3dWindow();
} else {
    whenEditorMayStart(mountEditor);
}

async function mountView3dWindow() {
    const { default: View3dRoot } = await import("./view3d/window/View3dRoot");
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
        <React.StrictMode>
            <View3dRoot />
        </React.StrictMode>,
    );
}

// eslint-disable-next-line max-lines-per-function
function mountEditor() {
    // Check for Playwright session from either build-time or runtime environment
    const isPlaywrightSession =
        import.meta.env.VITE_PUBLIC_PLAYWRIGHT_SESSION ||
        window.electron?.isPlaywrightSession;

    const options: Partial<PostHogConfig> = {
        api_host: import.meta.env.VITE_PUBLIC_POSTHOG_HOST,
        capture_exceptions: true,
        debug: import.meta.env.MODE === "development",
        opt_out_capturing_by_default: true,
        disable_session_recording: isPlaywrightSession,
        disable_persistence: isPlaywrightSession,
        disable_surveys: isPlaywrightSession,
        disable_surveys_automatic_display: isPlaywrightSession,
        disable_web_experiments: isPlaywrightSession,
        session_recording: {
            // Typed text (show titles, marcher names) never goes into replays
            maskAllInputs: true,
            // Replays compress page text before `before_send` sees it, so every text node
            // passes through the scrubber here: only paths that name the user change
            maskTextSelector: "*",
            maskTextFn: (text) => scrubUserPathsInString(text),
        },
        // Error messages and older builds' page URLs are file paths that name the computer's user
        before_send: (event) => (event ? scrubUserPaths(event) : event),
    };

    if (import.meta.env.VITE_PUBLIC_POSTHOG_KEY) {
        posthog.init(import.meta.env.VITE_PUBLIC_POSTHOG_KEY, options);
        forgetStoredUserPaths(posthog);
        registerAnalyticsContext(posthog);
        // Which actions people use and where they get stuck (sent only after an opt-in)
        if (!isSettingsWindow)
            installUsageEvents(
                (event, properties, options) =>
                    posthog.capture(
                        event,
                        properties,
                        options?.sendNow ? { send_instantly: true } : undefined,
                    ),
                isEditAction,
                { subscribeToActionRuns, subscribeToActionRefusals },
            );
        // Palette searches keep only words the app's own text uses
        if (!isSettingsWindow)
            void import("../i18n/en.json").then((english) =>
                setKnownWords(wordsOf(english.default)),
            );
    }

    // The model import worker, for end-to-end tests until the import screen uses it (fork #998)
    if (isPlaywrightSession)
        void import("./showAssets/modelImport/modelImportTestApi").then((m) =>
            m.installModelImportTestApi(),
        );

    // Load saved language from electron store on app start
    window.electron
        ?.getLanguage()
        .then((savedLanguage) => {
            if (savedLanguage && savedLanguage !== "en") {
                tolgee.changeLanguage(savedLanguage);
            }
        })
        .catch((error) => {
            console.warn("Failed to load saved language:", error);
        });

    // Recent actions and errors, sent only with a bug report (fork #801)
    if (!isSettingsWindow) installEditorDiagnostics();

    // Basic or Expert (UI-19): read it and keep it in sync with the Settings window
    initEditorModeStore();
    // Whether the welcome flow still has to ask about analytics
    initAnalyticsQuestionStore();

    // Listen for language changes from other windows
    window.electron?.onSettingsChanged((change) => {
        if (typeof change.language === "string")
            void tolgee.changeLanguage(change.language);
        if (typeof change.optOutAnalytics === "boolean")
            applyAnalyticsConsent(change.optOutAnalytics);
    });

    Sentry.init({
        dsn: "https://72e6204c8e527c4cb7a680db2f9a1e0b@o4509010215239680.ingest.us.sentry.io/4509010222579712",
        enabled: false,
    });

    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
        <React.StrictMode>
            <PostHogProvider client={posthog}>
                <TolgeeProvider
                    tolgee={tolgee}
                    fallback="Loading..." // loading fallback
                >
                    <ThemeProvider>
                        {isSettingsWindow ? <SettingsWindow /> : <App />}
                    </ThemeProvider>
                </TolgeeProvider>
            </PostHogProvider>
        </React.StrictMode>,
    );

    postMessage({ payload: "removeLoading" }, "*");
}
