/**
 * Dedicated entry for the 3D View window (`view3d.html`, ADR 0010 D-3).
 *
 * Separate from `src/main.tsx` so opening the 3D View never parses or
 * evaluates the 2D editor, analytics or Sentry, and the editor keeps its own
 * synchronous startup bundle without a dynamic-import roundtrip.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import "@/styles/index.css";
// Load every weight the UI uses, or Chromium fakes medium/semibold/bold by smearing 400.
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import { installClickFocusMarker } from "@/utilities/clickFocus";
import { startInputModeTracking } from "@/stores/InputModeStore";
import View3dRoot from "./View3dRoot";

installClickFocusMarker();
startInputModeTracking();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
        <View3dRoot />
    </React.StrictMode>,
);
