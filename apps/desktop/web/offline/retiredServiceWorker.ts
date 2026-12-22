/**
 * The off switch (ADR 0028). A build with offline use turned off serves this as its `sw.js`, so
 * a browser that kept an earlier version lets go of it and loads the site again. The page removes
 * the stored files once it has loaded from the site (`renderer/appUpdates.ts`).
 */
const worker = globalThis as unknown as {
    registration: ServiceWorkerRegistration;
    skipWaiting(): Promise<void>;
    addEventListener(
        type: "install" | "activate",
        listener: (
            event: Event & { waitUntil(p: Promise<unknown>): void },
        ) => void,
    ): void;
};

worker.addEventListener("install", (event) =>
    event.waitUntil(worker.skipWaiting()),
);
worker.addEventListener("activate", (event) =>
    event.waitUntil(worker.registration.unregister()),
);

export {};
