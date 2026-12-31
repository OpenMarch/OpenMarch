/**
 * The web editor's service worker (ADR 0028): keeps a whole version of the app on this device
 * and answers from it, online or offline. The version changes only when the person chooses
 * Update now, or when every window has closed.
 *
 * Built on its own into `sw.js` by `vite.webOffline.mts`, which fills in `__APP_BUILD__`.
 */
import {
    installBuild,
    isAppRequest,
    pruneOtherBuilds,
    storedResponse,
} from "./appCache";
import type { AppBuild, FromServiceWorker, ToServiceWorker } from "./protocol";

declare const __APP_BUILD__: AppBuild;

/** The parts of a service worker's global scope used here (the project's types are the page's) */
interface ExtendableEvent extends Event {
    waitUntil(promise: Promise<unknown>): void;
}
interface ServiceWorkerScope {
    registration: ServiceWorkerRegistration;
    clients: {
        matchAll(options: {
            type: "window";
            includeUncontrolled: true;
        }): Promise<{ id: string; postMessage(message: unknown): void }[]>;
        claim(): Promise<void>;
    };
    skipWaiting(): Promise<void>;
    addEventListener(
        type: "install" | "activate",
        listener: (event: ExtendableEvent) => void,
    ): void;
    addEventListener(
        type: "fetch",
        listener: (
            event: ExtendableEvent & {
                request: Request;
                respondWith(response: Promise<Response>): void;
            },
        ) => void,
    ): void;
    addEventListener(
        type: "message",
        listener: (event: ExtendableEvent & MessageEvent) => void,
    ): void;
}

const worker = globalThis as unknown as ServiceWorkerScope;
const build = __APP_BUILD__;
const { id, version } = build;
const threeD = build.threeD.reduce((sum, { bytes }) => sum + bytes, 0);
const deps = {
    caches,
    fetch: (...args: Parameters<typeof fetch>) => fetch(...args),
    scope: worker.registration.scope,
    storage: navigator.storage,
    locks: navigator.locks,
};

/**
 * Storing a version and removing old ones each need the files to themselves: versions share them,
 * so a removal could take one that a version being stored counts as there. The versions' service
 * workers run side by side, so it's a lock of the browser's.
 */
const FILES_LOCK = `openmarch-app:${deps.scope}`;

const windows = () =>
    worker.clients.matchAll({ type: "window", includeUncontrolled: true });

/**
 * Older versions' files go once no window but `except` (one known to run this version) is open:
 * another could still be running one of them, and loads parts of it as they're needed. Nor while an update is being stored,
 * whose files would look unneeded.
 */
async function pruneIfAlone(except?: string) {
    if ((await windows()).some((client) => client.id !== except)) return;
    await navigator.locks.request(
        FILES_LOCK,
        { ifAvailable: true },
        async (lock) => {
            const { waiting, installing } = worker.registration;
            if (!lock || waiting || installing) return;
            await pruneOtherBuilds(deps, build);
        },
    );
}

worker.addEventListener("install", (event) => {
    event.waitUntil(
        (async () => {
            const pages = await windows();
            await navigator.locks.request(FILES_LOCK, () =>
                installBuild(deps, build, (transferred, total) => {
                    for (const page of pages)
                        page.postMessage({
                            type: "download-progress",
                            build: { id, version },
                            transferred,
                            total,
                            threeD,
                        } satisfies FromServiceWorker);
                }),
            );
        })(),
    );
});

worker.addEventListener("activate", (event) => {
    event.waitUntil(worker.clients.claim().then(() => pruneIfAlone()));
});

worker.addEventListener("fetch", (event) => {
    const { request } = event;
    if (!isAppRequest(deps.scope, request)) return;
    event.respondWith(
        storedResponse(deps, build, request).then(
            (stored) => stored ?? fetch(request),
            () => fetch(request),
        ),
    );
});

worker.addEventListener("message", (event) => {
    const message = event.data as ToServiceWorker;
    switch (message?.type) {
        case "which-build":
            event.ports[0]?.postMessage({ id, version });
            break;
        case "which-3d-files":
            event.ports[0]?.postMessage(build.threeD);
            break;
        case "activate":
            event.waitUntil(worker.skipWaiting());
            break;
        case "started":
            event.waitUntil(
                pruneIfAlone(
                    message.build === id
                        ? (event.source as { id?: string } | null)?.id
                        : undefined,
                ),
            );
            break;
    }
});
