/**
 * The web editor's updater (ADR 0028): the page's side of the service worker that keeps the app
 * on this device (`../offline/serviceWorker.ts`). It answers the `updates:*` channels the desktop
 * app's main process does (`src/global/updates.ts`), so the title bar's update pill, Settings and
 * "Check for updates" are the same on both.
 *
 * The browser finds an update by comparing the site's `sw.js` with the one it has. The new
 * version downloads beside the running one and waits. It takes over with Update now, or once
 * every window has closed.
 */
import {
    UPDATE_IPC_CHANNELS,
    type UpdatePhase,
    type UpdateState,
} from "../../src/global/updates";
import {
    BUILD_META_NAME,
    type AppFile,
    type BuildName,
    type FromServiceWorker,
    type ToServiceWorker,
    type WorkerBuild,
} from "../offline/protocol";

/** How often an open editor looks for an update, as the desktop app does */
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** A service worker that doesn't say which version it is (an old or retired one) */
const ANSWER_TIMEOUT_MS = 3_000;
/** Update now reloads by then even if the new version never says it took over */
const TAKE_OVER_TIMEOUT_MS = 5_000;
/** A site that takes a connection but never answers */
const SITE_TIMEOUT_MS = 5_000;

/** Changes that couldn't be stored: the show's change count then, or null if it's unknown */
export type UnsavedChanges = { count: number | null };

export interface AppUpdatesDeps {
    serviceWorkers: ServiceWorkerContainer;
    /** Where the site serves the editor, an absolute URL ending in "/" */
    scope: string;
    /** The version this page is (`runningBuild`) */
    running: BuildName;
    channel: UpdateState["channel"];
    /** Tells the app about a new state */
    onState: (state: UpdateState) => void;
    /**
     * Gets the show ready for a reload. `go` is false if the person would rather stay. If they
     * chose to go on without their latest changes, `losing` says which: passed back, it isn't
     * asked again unless the show changed since.
     */
    prepareReload: (
        agreed?: UnsavedChanges,
    ) => Promise<{ go: boolean; losing?: UnsavedChanges }>;
    /**
     * Whether the site can be reached, telling the person if not. Asked before a reload that
     * needs it: once offline use is off, nothing on this device opens the editor.
     */
    siteAnswers: () => Promise<boolean>;
    reload: () => void;
    /** Keeps the 3D View's files on this device (`store3dFiles`); says whether they all are */
    store3d: (
        files: readonly AppFile[],
        onProgress: (transferred: number, total: number) => void,
    ) => Promise<boolean>;
    /** Lets a download start on a device that just ran out of room */
    skipWait: () => Promise<void>;
}

export interface AppUpdates {
    getState: () => UpdateState;
    start: () => Promise<void>;
    check: () => Promise<UpdateState>;
    /** Checks at most once an hour, for when the page comes back into view */
    checkIfDue: () => void;
    install: () => Promise<void>;
    /** A show took the room of the 3D View's files */
    dropped3d: () => void;
}

function send(worker: ServiceWorker, message: ToServiceWorker) {
    worker.postMessage(message);
}

/** Lets go of the service worker, so the next load comes from the site */
async function unregister(
    serviceWorkers: ServiceWorkerContainer,
    scope: string,
) {
    for (const registration of await serviceWorkers.getRegistrations())
        if (registration.scope === scope) await registration.unregister();
}

/** Whether the site answers with the editor's page, and not, say, a Wi-Fi sign-in page */
export function siteServesApp(
    scope: string,
    fetchPage: typeof fetch = (...args) => fetch(...args),
    timeoutMs = SITE_TIMEOUT_MS,
): Promise<boolean> {
    const answer = fetchPage(scope, { cache: "no-store" }).then(
        async (page) =>
            page.ok && (await page.text()).includes(BUILD_META_NAME),
    );
    return Promise.race([
        answer.catch(() => false),
        new Promise<boolean>((resolve) =>
            setTimeout(() => resolve(false), timeoutMs),
        ),
    ]);
}

/** What a service worker answers, or null if it doesn't */
function ask<Answer>(
    worker: ServiceWorker,
    question: ToServiceWorker,
): Promise<Answer | null> {
    return new Promise((resolve) => {
        const { port1, port2 } = new MessageChannel();
        const timer = setTimeout(() => resolve(null), ANSWER_TIMEOUT_MS);
        port1.onmessage = (event: MessageEvent<Answer>) => {
            clearTimeout(timer);
            port1.close();
            resolve(event.data);
        };
        worker.postMessage(question, [port2]);
    });
}

// eslint-disable-next-line max-lines-per-function -- one updater, one closure over its state
export function createAppUpdates(deps: AppUpdatesDeps): AppUpdates {
    const { serviceWorkers } = deps;
    const runningId = deps.running.id;
    let registration: ServiceWorkerRegistration | null = null;
    let state: UpdateState = {
        currentVersion: deps.running.version,
        channel: deps.channel,
        phase: { kind: "idle" },
        needsMoveToApplications: false,
        automaticDownload: true,
    };
    let lastCheck = 0;
    /** The person asked for the check that's running, so its download says so */
    let requested = false;
    let downloadStarted = 0;
    let installing = false;
    /** How many downloads have failed, so a check can tell that its own did */
    let failures = 0;
    /** What the first visit downloaded before the 3D files, so its percentage goes on from there */
    let editorBytes = 0;
    let storing3d: Promise<void> | null = null;
    /**
     * The site's version while the newest service worker is the retired one: the site turned
     * offline use off after this page loaded, and may no longer have its files.
     */
    let siteBuild: BuildName | null = null;
    /** Service workers known to be the retired one, which stores nothing */
    const retired = new WeakSet<ServiceWorker>();
    /**
     * The service worker that was there when this page loaded. If it's the retired one, which
     * answers no requests, the page came from the site after it, so its version is older.
     */
    let foundHere = serviceWorkers.controller;
    const followed = new WeakSet<EventTarget>();

    const set = (change: Partial<UpdateState>) => {
        state = { ...state, ...change };
        // Nothing opens the editor offline any more, whatever a download that was under way says
        if (siteBuild) state = { ...state, offline: undefined };
        deps.onState(state);
    };
    const setPhase = (phase: UpdatePhase) => set({ phase });

    /** Which version a service worker holds, or null if it doesn't say */
    const buildOf = async (worker: ServiceWorker) => {
        const build = await ask<WorkerBuild>(worker, { type: "which-build" });
        if (build?.retired) retired.add(worker);
        return build;
    };

    const newest = () => registration?.waiting ?? registration?.active;
    /** Whether a whole version is on this device. Not for the first download, until it's done. */
    const isStored = () => {
        const worker = newest();
        return !!worker && !retired.has(worker);
    };
    const offlineReady = (threeD: boolean) => {
        const before = state.offline;
        if (before?.kind === "ready" && before.threeD === threeD) return;
        set({
            offline: {
                kind: "ready",
                threeD,
                justFinished:
                    before?.kind === "ready"
                        ? before.justFinished
                        : before !== undefined,
            },
        });
    };

    /** Once the editor is stored: the 3D View's files too, unless they already are */
    const keep3d = () =>
        (storing3d ??= (async () => {
            // The retired one can still be active, with a later version waiting
            if (registration?.active) await buildOf(registration.active);
            const worker = [registration?.active, registration?.waiting].find(
                (one) => one && !retired.has(one),
            );
            const files =
                worker &&
                (await ask<AppFile[]>(worker, { type: "which-3d-files" }));
            offlineReady(
                !!files &&
                    (await deps.store3d(files, (transferred, total) => {
                        // Offline, a try ends before it has anything to show
                        if (!transferred) return;
                        const done = editorBytes + transferred;
                        set({
                            offline: {
                                kind: "downloading",
                                percent: (done / (editorBytes + total)) * 100,
                            },
                        });
                    })),
            );
        })()
            .catch((error) => {
                console.error("Couldn't keep the 3D View:", error);
                offlineReady(false);
            })
            .finally(() => (storing3d = null)));

    /** Offers the version stored on this device if it's another one, or else says `otherwise` */
    const offerStored = async (otherwise: () => UpdatePhase) => {
        // The retired service worker unregisters itself, and then only controls this page
        const latest = () => {
            const found = registration?.installing;
            if (found && retired.has(found)) return found;
            return newest() ?? serviceWorkers.controller;
        };
        let worker: ReturnType<typeof latest>;
        let stored: WorkerBuild | null;
        // Another version can finish downloading before this one answers
        do {
            worker = latest();
            stored = worker ? await buildOf(worker) : null;
        } while (worker !== latest());
        // Nothing new from a retired one older than this page, nor from an earlier version's that
        // only controls this page
        if (stored?.retired ? worker === foundHere : !newest()) stored = null;
        // That, or no answer, changes nothing: the retired one can be gone by the time it's asked
        if (stored) siteBuild = stored.retired ? stored : null;
        const other = stored ?? siteBuild;
        setPhase(
            other && other.id !== runningId
                ? { kind: "downloaded", version: other.version }
                : otherwise(),
        );
    };

    /** What's stored on this device, once nothing is downloading */
    const readStored = () =>
        offerStored(() =>
            lastCheck
                ? { kind: "upToDate", checkedAt: lastCheck }
                : { kind: "idle" },
        );

    /**
     * Quiet unless the person asked for it: the running version still works, and the next check
     * tries again. An update that was already waiting is still ready.
     */
    const downloadFailed = () =>
        offerStored(() =>
            requested
                ? { kind: "error", message: "The download failed" }
                : { kind: "idle" },
        );

    const follow = (worker: ServiceWorker) => {
        if (followed.has(worker)) return;
        followed.add(worker);
        // One that was stored also ends up redundant, once a newer version replaces it
        let stored = false;
        worker.addEventListener("statechange", () => {
            if (worker.state === "installed" || worker.state === "activated") {
                stored = true;
                void keep3d();
                void readStored();
            } else if (worker.state === "redundant" && !stored) {
                failures++;
                if (!isStored()) set({ offline: { kind: "failed" } });
                void downloadFailed();
            }
        });
    };

    /** Asks the browser to keep the app here. It looks at the site's sw.js too. */
    const register = async () => {
        const found = await serviceWorkers.register(
            new URL("sw.js", deps.scope),
            { scope: deps.scope, updateViaCache: "none" },
        );
        registration = found;
        if (!followed.has(found)) {
            followed.add(found);
            found.addEventListener("updatefound", () => {
                if (found.installing) follow(found.installing);
            });
        }
        if (found.installing) follow(found.installing);
        // Registering brings back a retired one that an older window still holds
        const there = newest();
        if (there) await buildOf(there);
        if (isStored()) {
            // Until it's known: a later visit has nothing new to say
            if (!state.offline) offlineReady(false);
            void keep3d();
        } else if (found.installing)
            set({ offline: { kind: "downloading", percent: 0 } });
    };

    /** The browser drops a registration whose first download failed: it has to start over */
    const isRegistered = () => !!(newest() || registration?.installing);
    /** Another window can have unregistered it, which this page's registration doesn't show */
    const isDropped = async () =>
        (await serviceWorkers.getRegistration(deps.scope))?.scope !==
        deps.scope;

    const onProgress = (message: FromServiceWorker) => {
        const { build, transferred, total } = message;
        // The first download is about offline use, not an update
        if (registration && !isStored()) {
            editorBytes = total;
            const all = total + message.threeD;
            const percent = all ? (transferred / all) * 100 : 100;
            set({ offline: { kind: "downloading", percent } });
            return;
        }
        const percent = total ? (transferred / total) * 100 : 100;
        if (build.id === runningId) return;
        if (state.phase.kind !== "downloading") downloadStarted = Date.now();
        const seconds = Math.max((Date.now() - downloadStarted) / 1000, 0.1);
        setPhase({
            kind: "downloading",
            version: build.version,
            requested,
            percent,
            bytesPerSecond: transferred / seconds,
            transferred,
            total,
        });
    };

    const check = async (asked: boolean): Promise<UpdateState> => {
        requested = asked;
        const failuresBefore = failures;
        const before = state.phase;
        if (asked && before.kind !== "downloading")
            setPhase({ kind: "checking" });
        // The person may have made room; a check of our own waits
        if (asked)
            await deps
                .skipWait()
                .catch((error) =>
                    console.warn("Couldn't skip the wait:", error),
                );
        try {
            const again = !isRegistered() || (await isDropped());
            if (again) await register();
            // Registering can bring the old one back without a look at the site
            if (!again || (newest() && !registration?.installing)) {
                await registration?.update();
                if (isStored()) void keep3d();
            }
            lastCheck = Date.now();
        } catch (error) {
            // Offline, or the site is down
            if (!isRegistered()) set({ offline: { kind: "failed" } });
            // Also once the retired service worker has unregistered itself, when it's still offered
            if (state.phase.kind !== "downloading")
                await offerStored(() =>
                    state.phase.kind !== "checking"
                        ? state.phase
                        : before.kind === "downloaded"
                          ? before
                          : {
                                kind: "error",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error),
                            },
                );
            return state;
        }
        const found = registration?.installing;
        const build = found ? await buildOf(found) : null;
        if (failures > failuresBefore || found?.state === "redundant") {
            await downloadFailed();
        } else if (
            build &&
            !build.retired &&
            build.id !== runningId &&
            isStored() &&
            registration?.installing === found
        ) {
            // Its progress may have come first
            if (state.phase.kind !== "downloading")
                onProgress({
                    type: "download-progress",
                    build,
                    transferred: 0,
                    total: 0,
                    threeD: 0,
                });
        } else await readStored();
        return state;
    };

    return {
        getState: () => state,
        async start() {
            serviceWorkers.addEventListener("message", (event) => {
                const message = event.data as FromServiceWorker;
                // Progress can arrive after its download failed
                const sender = event.source as ServiceWorker | null;
                if (sender && sender.state !== "installing") return;
                if (message?.type === "download-progress") onProgress(message);
            });
            setInterval(() => void check(false), CHECK_EVERY_MS);
            try {
                await register();
            } catch (error) {
                set({ offline: { kind: "failed" } });
                throw error;
            }
            lastCheck = navigator.onLine ? Date.now() : 0;
            foundHere ??= newest() ?? null;
            if (registration?.active)
                send(registration.active, {
                    type: "started",
                    build: runningId,
                });
            // None at all if the browser found the retired one before, which then let go
            if (!registration?.installing) await readStored();
            // Registering doesn't look at the site when it brings a retired one back
            if (foundHere && retired.has(foundHere)) await check(false);
        },
        check: () => check(true),
        checkIfDue() {
            if (Date.now() - lastCheck >= CHECK_EVERY_MS) void check(false);
            // Cut off by a lost connection, it can go on now
            else if (isStored()) void keep3d();
        },
        dropped3d() {
            // A download under way ends by itself, and says so
            if (state.offline?.kind === "ready") offlineReady(false);
        },
        async install() {
            if (installing || state.phase.kind !== "downloaded") return;
            installing = true;
            try {
                const fromSite = siteBuild !== null;
                if (fromSite && !(await deps.siteAnswers())) return;
                const { go, losing } = await deps.prepareReload();
                if (!go) return;
                // The retired service worker can wait minutes for the old one to finish, and the
                // reload with it
                if (fromSite) await unregister(serviceWorkers, deps.scope);
                const waiting = fromSite ? null : registration?.waiting;
                // No one waiting: another window already updated, and this page is behind
                if (waiting)
                    await new Promise<void>((resolve) => {
                        serviceWorkers.addEventListener(
                            "controllerchange",
                            () => resolve(),
                            { once: true },
                        );
                        setTimeout(resolve, TAKE_OVER_TIMEOUT_MS);
                        send(waiting, { type: "activate" });
                    });
                // An edit made while the new version took over
                if (
                    (waiting || fromSite) &&
                    !(await deps.prepareReload(losing)).go
                ) {
                    await readStored();
                    return;
                }
                deps.reload();
            } finally {
                installing = false;
            }
        },
    };
}

/** Answers the desktop updater's channels from `updates`, or with no state without one */
export function registerUpdateHandlers(
    handleInPage: (
        channel: string,
        handler: (...args: any[]) => unknown,
    ) => void,
    updates: AppUpdates | null,
) {
    handleInPage(
        UPDATE_IPC_CHANNELS.getState,
        () => updates?.getState() ?? null,
    );
    handleInPage(UPDATE_IPC_CHANNELS.check, () => updates?.check() ?? null);
    // Updates download by themselves; asking again looks again
    handleInPage(UPDATE_IPC_CHANNELS.download, async () => {
        await updates?.check();
    });
    handleInPage(UPDATE_IPC_CHANNELS.install, () => updates?.install());
    handleInPage(UPDATE_IPC_CHANNELS.moveToApplications, () => false);
}

/**
 * A build with offline use off: lets go of the service worker and files an earlier build left.
 * This page came from the site, or its service worker is already the retired one.
 */
export async function removeStoredApp(
    serviceWorkers: ServiceWorkerContainer,
    caches: CacheStorage,
    scope: string,
): Promise<void> {
    await unregister(serviceWorkers, scope);
    for (const name of await caches.keys())
        if (name.startsWith(`openmarch-app:${scope}:`))
            await caches.delete(name);
}
