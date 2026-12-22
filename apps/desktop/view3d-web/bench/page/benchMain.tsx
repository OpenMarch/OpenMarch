/**
 * TEMPORARY, fork only (see ../../README.md). Entry of the benchmark page,
 * a second page of the web preview build that only `view3d-web/bench`
 * builds and opens. It does what `main.tsx` does, except that it opens the
 * show at `?show=<url>` with the venue in `?venue=<json>`, and installs the
 * measuring hooks (`hook.ts`) before the 3D View mounts. Nothing in `src/`
 * knows about it.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import "../../styles.css";
import { host } from "../../host";
import { installBench } from "./hook";

const rootElement = document.getElementById("root") as HTMLElement;

async function start() {
    const params = new URLSearchParams(window.location.search);
    const showUrl = params.get("show");
    if (!showUrl) throw new Error("bench: no ?show=");
    installBench(host);
    window.view3d = host.api;
    const response = await fetch(showUrl);
    if (!response.ok) throw new Error(`${showUrl}: ${response.status}`);
    await host.open(new Uint8Array(await response.arrayBuffer()), "bench");
    const venue = params.get("venue");
    if (venue) host.api.requestVenueChange(JSON.parse(venue));

    const url = new URL(window.location.href);
    url.searchParams.set("view", "3d");
    url.searchParams.set("theme", "dark");
    window.history.replaceState(null, "", url);

    const { default: View3dRoot } = await import("@/view3d/window/View3dRoot");
    ReactDOM.createRoot(rootElement).render(
        <React.StrictMode>
            <View3dRoot />
        </React.StrictMode>,
    );
}

start().catch((error: unknown) => {
    console.error(error);
    (window as { __benchError?: string }).__benchError = String(error);
});
