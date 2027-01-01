/**
 * The off switch (ADR 0028). A build with offline use turned off serves this as its `sw.js`, so
 * a browser that kept an earlier version lets go of it and loads the site again. The page removes
 * the stored files once it has loaded from the site (`renderer/appUpdates.ts`).
 *
 * Windows that are open then still run the earlier version, whose files the site may no longer
 * have. This says which version the site has, and they offer it as an update.
 */
import type { BuildName, ToServiceWorker, WorkerBuild } from "./protocol";

/** Filled in by `vite.webOffline.mts` */
declare const __APP_BUILD__: BuildName;

const worker = globalThis as unknown as {
    registration: ServiceWorkerRegistration;
    skipWaiting(): Promise<void>;
    addEventListener(
        type: "install" | "activate",
        listener: (
            event: Event & { waitUntil(p: Promise<unknown>): void },
        ) => void,
    ): void;
    addEventListener(
        type: "message",
        listener: (
            event: MessageEvent<ToServiceWorker> & {
                waitUntil(p: Promise<unknown>): void;
            },
        ) => void,
    ): void;
};

worker.addEventListener("install", (event) =>
    event.waitUntil(worker.skipWaiting()),
);
worker.addEventListener("activate", (event) =>
    event.waitUntil(worker.registration.unregister()),
);
worker.addEventListener("message", (event) => {
    const type = event.data?.type;
    // Update now, in a page from before it knew of this one. The browser can keep this one waiting
    // for minutes, and the page's reload with it, unless the registration goes first.
    if (type === "activate") event.waitUntil(worker.registration.unregister());
    if (type === "which-build")
        event.ports[0]?.postMessage({
            ...__APP_BUILD__,
            retired: true,
        } satisfies WorkerBuild);
});
