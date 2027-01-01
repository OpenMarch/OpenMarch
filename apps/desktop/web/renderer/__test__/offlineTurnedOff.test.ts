import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createAppUpdates,
    removeStoredApp,
    siteServesApp,
    type AppUpdatesDeps,
} from "../appUpdates";
import {
    BUILD_META_NAME,
    type BuildName,
    type ToServiceWorker,
} from "../../offline/protocol";

const running: BuildName = { id: "1", version: "0.2.1" };
const site: BuildName = { id: "2", version: "0.2.2" };
/** A later build, with offline use on again */
const later: BuildName = { id: "3", version: "0.2.3" };

type Listener = (event: unknown) => void;
type Answerer = (message: ToServiceWorker, ports?: MessagePort[]) => void;

/** The service worker a build with offline use off serves, run as the browser runs it */
const unregistered = vi.fn(async () => true);
async function retiredScript(): Promise<Answerer> {
    const listeners: Record<string, Listener> = {};
    vi.stubGlobal("__APP_BUILD__", site);
    vi.stubGlobal("registration", { unregister: unregistered });
    vi.stubGlobal("addEventListener", (type: string, listener: Listener) => {
        listeners[type] = listener;
    });
    vi.resetModules();
    await import("../../offline/retiredServiceWorker");
    return (data, ports = []) =>
        listeners.message?.({
            data,
            ports,
            waitUntil: () => {},
        });
}

/** The one of a version that works offline */
const keeping =
    (build: BuildName): Answerer =>
    (message, ports) => {
        if (message.type === "which-build") ports?.[0].postMessage(build);
        if (message.type === "which-3d-files") ports?.[0].postMessage([]);
    };

class FakeWorker extends EventTarget {
    constructor(
        readonly postMessage: Answerer,
        public state: ServiceWorkerState = "activated",
    ) {
        super();
    }
    become(state: ServiceWorkerState) {
        this.state = state;
        this.dispatchEvent(new Event("statechange"));
    }
}

let retired: Answerer;
beforeEach(async () => {
    retired = await retiredScript();
});
afterEach(() => {
    vi.unstubAllGlobals();
});

/**
 * A window running the version its browser kept. Or `reopened`: one of a later build, opened while
 * the retired service worker is still there for an older window; it may control this one too.
 */
function openWindow(reopened?: { controlled: boolean }) {
    const registration = Object.assign(new EventTarget(), {
        active: new FakeWorker(keeping(running)) as FakeWorker | null,
        waiting: null as FakeWorker | null,
        installing: null as FakeWorker | null,
        update: vi.fn(async () => {}),
        scope: "https://editor.test/",
        unregister: vi.fn(async () => true),
    });
    if (reopened) registration.active = new FakeWorker(retired);
    const container = Object.assign(new EventTarget(), {
        controller:
            reopened && !reopened.controlled ? null : registration.active,
        register: vi.fn(async () => registration),
        /** What the browser still has for the scope: nothing once it's unregistered */
        getRegistration: vi.fn(
            async (): Promise<object | undefined> => registration,
        ),
        getRegistrations: async () => [registration],
    });
    const reload = vi.fn();
    const siteAnswers = vi.fn(async () => true);
    const prepareReload = vi.fn<AppUpdatesDeps["prepareReload"]>(async () => ({
        go: true,
    }));
    const updates = createAppUpdates({
        serviceWorkers: container as unknown as ServiceWorkerContainer,
        scope: "https://editor.test/",
        running: reopened ? later : running,
        channel: "nightly",
        onState: () => {},
        prepareReload,
        siteAnswers,
        reload,
        skipWait: async () => {},
        store3d: async () => true,
    });
    /** The browser finds the site's `sw.js` is the retired one, and it's installed */
    const find = () => {
        const worker = new FakeWorker(retired, "installing");
        registration.installing = worker;
        registration.dispatchEvent(new Event("updatefound"));
        registration.installing = null;
        registration.waiting = worker;
        worker.become("installed");
        return worker;
    };
    /** The same, and it takes over at once */
    const turnOff = () => {
        const worker = find();
        registration.waiting = null;
        registration.active = worker;
        container.controller = worker;
        worker.become("activated");
        // It has unregistered itself
        registration.update.mockRejectedValue(new TypeError("Not found"));
        container.getRegistration.mockResolvedValue(undefined);
    };
    /** The browser finds the later build's service worker, which starts its download */
    const findLater = () => {
        const worker = new FakeWorker(keeping(later), "installing");
        registration.installing = worker;
        registration.dispatchEvent(new Event("updatefound"));
        const progress = new MessageEvent("message", {
            data: {
                type: "download-progress",
                build: later,
                transferred: 5,
                total: 10,
                threeD: 0,
            },
        });
        Object.defineProperty(progress, "source", { value: worker });
        container.dispatchEvent(progress);
        return {
            finish: () => {
                registration.installing = null;
                registration.waiting = worker;
                worker.become("installed");
            },
            fail: () => {
                registration.installing = null;
                worker.become("redundant");
            },
        };
    };
    return {
        findLater,
        updates,
        registration,
        container,
        reload,
        siteAnswers,
        prepareReload,
        find,
        turnOff,
    };
}

const offered = { kind: "downloaded", version: "0.2.2" };

describe("an open editor whose channel turned offline use off", () => {
    it("is offered the site's version, and stores the show before reloading into it", async () => {
        const { updates, turnOff, reload, prepareReload } = openWindow();
        await updates.start();
        expect(updates.getState().phase.kind).toBe("upToDate");
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        expect(reload).not.toHaveBeenCalled();
        prepareReload.mockResolvedValueOnce({ go: false });
        await updates.install();
        expect(reload).not.toHaveBeenCalled();
        await updates.install();
        expect(reload).toHaveBeenCalledOnce();
    });

    it("no longer says it's ready offline", async () => {
        const { updates, turnOff } = openWindow();
        await updates.start();
        await vi.waitFor(() =>
            expect(updates.getState().offline?.kind).toBe("ready"),
        );
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        updates.dropped3d();
        expect(updates.getState().offline).toBeUndefined();
    });

    it("keeps the offer at later checks", async () => {
        const { updates, turnOff } = openWindow();
        await updates.start();
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        expect((await updates.check()).phase).toEqual(offered);
    });

    it("is offered it when the check that found it then fails", async () => {
        const { updates, turnOff, registration } = openWindow();
        await updates.start();
        registration.update.mockImplementationOnce(async () => {
            turnOff();
            await new Promise((resolve) => setTimeout(resolve, 20));
            throw new TypeError("Not found");
        });
        expect((await updates.check()).phase).toEqual(offered);
        expect(updates.getState().phase).toEqual(offered);
    });

    it("is offered it by the check that finds it, still being installed", async () => {
        const { updates, registration } = openWindow();
        await updates.start();
        registration.update.mockImplementationOnce(async () => {
            registration.installing = new FakeWorker(retired, "installing");
        });
        expect((await updates.check()).phase).toEqual(offered);
    });

    it("is offered it at the next check when the service worker didn't answer at first", async () => {
        const { updates, turnOff } = openWindow();
        await updates.start();
        const answering = retired;
        let silent = true;
        retired = (message, ports) => {
            if (!silent) answering(message, ports);
        };
        turnOff();
        silent = false;
        expect((await updates.check()).phase).toEqual(offered);
    });

    it("is offered it after another window dropped the service worker first", async () => {
        const { updates, container, registration } = openWindow();
        await updates.start();
        // The browser has let go, but this page's old registration still looks alive
        registration.update.mockRejectedValue(new TypeError("Not found"));
        container.getRegistration.mockResolvedValue(undefined);
        const worker = new FakeWorker(retired, "installing");
        const fresh = Object.assign(new EventTarget(), {
            active: null as FakeWorker | null,
            waiting: null as FakeWorker | null,
            installing: worker as FakeWorker | null,
        });
        container.register.mockResolvedValue(fresh as typeof registration);
        expect((await updates.check()).phase).toEqual(offered);
        // It controls no window, so once it unregisters itself nothing is left of it
        fresh.installing = null;
        fresh.waiting = worker;
        worker.become("installed");
        fresh.waiting = null;
        worker.become("activated");
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(updates.getState().phase).toEqual(offered);
    });

    it("is offered it when registering again only brings the old service worker back", async () => {
        const { updates, container, registration } = openWindow();
        await updates.start();
        container.getRegistration.mockResolvedValue(undefined);
        // Registering it doesn't look at the site; an update does
        registration.update.mockImplementation(async () => {
            if (container.register.mock.calls.length < 2)
                throw new TypeError("Not found");
            registration.installing = new FakeWorker(retired, "installing");
        });
        expect((await updates.check()).phase).toEqual(offered);
    });

    it("keeps the offer when the service worker no longer answers", async () => {
        const { updates, turnOff } = openWindow();
        await updates.start();
        const answering = retired;
        let silent = false;
        retired = (message, ports) => {
            if (!silent) answering(message, ports);
        };
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        silent = true;
        vi.useFakeTimers();
        try {
            const checked = updates.check();
            await vi.advanceTimersByTimeAsync(20_000);
            expect((await checked).phase).toEqual(offered);
        } finally {
            vi.useRealTimers();
        }
    });

    it("isn't reloaded over an edit made while it let go of the service worker", async () => {
        const { updates, turnOff, reload, registration, prepareReload } =
            openWindow();
        await updates.start();
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        const losing = { count: 4 };
        prepareReload
            .mockResolvedValueOnce({ go: true, losing })
            .mockImplementationOnce(async () => {
                expect(registration.unregister).toHaveBeenCalledOnce();
                return { go: false };
            });
        await updates.install();
        expect(prepareReload.mock.calls).toEqual([[], [losing]]);
        expect(reload).not.toHaveBeenCalled();
        expect(updates.getState().phase).toEqual(offered);
    });

    it("is offered it when the switch came before the updater started", async () => {
        const { updates, container, registration } = openWindow();
        container.controller = new FakeWorker(retired);
        // Unregistered, so the browser has nothing for this page any more
        registration.active = null;
        await updates.start();
        expect(updates.getState().phase).toEqual(offered);
        expect(updates.getState().offline).toBeUndefined();
    });

    it("is offered it in the window that first stored the app", async () => {
        const { updates, container, turnOff } = openWindow();
        container.controller = null;
        const first = updates.start();
        await first;
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
    });

    it("keeps the offer while a later version downloads, then offers that one", async () => {
        const { updates, turnOff, findLater, registration, container } =
            openWindow();
        await updates.start();
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        findLater().fail();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        const download = findLater();
        expect(updates.getState().phase).toEqual(offered);
        download.finish();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual({
                kind: "downloaded",
                version: "0.2.3",
            }),
        );
        // The normal update path: it takes over, and stays registered
        const { waiting } = registration;
        const activate = vi.fn(() =>
            container.dispatchEvent(new Event("controllerchange")),
        );
        registration.waiting = Object.assign(waiting!, {
            postMessage: activate,
        });
        await updates.install();
        expect(activate).toHaveBeenCalledWith({ type: "activate" });
        expect(registration.unregister).not.toHaveBeenCalled();
    });

    it("reloads from the site though the old service worker hasn't let go yet", async () => {
        const { updates, find, registration, reload } = openWindow();
        await updates.start();
        // Chrome can keep the retired one waiting for minutes, and a reload with it
        find();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        await updates.install();
        expect(registration.unregister).toHaveBeenCalledOnce();
        expect(reload).toHaveBeenCalledOnce();
        expect(
            registration.unregister.mock.invocationCallOrder[0],
        ).toBeLessThan(reload.mock.invocationCallOrder[0]);
    });

    it("isn't reloaded while the site can't be reached: nothing is stored to open", async () => {
        const { updates, turnOff, reload, siteAnswers } = openWindow();
        await updates.start();
        turnOff();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual(offered),
        );
        siteAnswers.mockResolvedValueOnce(false);
        await updates.install();
        expect(reload).not.toHaveBeenCalled();
        expect(updates.getState().phase).toEqual(offered);
        await updates.install();
        expect(reload).toHaveBeenCalledOnce();
    });
});

describe("a window opened once offline use is on again, beside one from before", () => {
    it.each([{ controlled: false }, { controlled: true }])(
        "isn't offered the older version, and stores its own ($controlled)",
        async (reopened) => {
            const { updates, registration, findLater } = openWindow(reopened);
            let download!: ReturnType<typeof findLater>;
            registration.update.mockImplementation(async () => {
                download ??= findLater();
            });
            await updates.start();
            // Registering only brought the retired one back, so it looks at the site itself
            expect(registration.update).toHaveBeenCalledOnce();
            expect(updates.getState().phase.kind).toBe("upToDate");
            expect(updates.getState().offline).toEqual({
                kind: "downloading",
                percent: 50,
            });
            download.finish();
            await vi.waitFor(() =>
                expect(updates.getState().offline).toMatchObject({
                    kind: "ready",
                    threeD: true,
                }),
            );
            expect(updates.getState().phase.kind).toBe("upToDate");
        },
    );
});

it("doesn't say it's ready offline while only the retired service worker is there", async () => {
    const { updates } = openWindow({ controlled: true });
    await updates.start();
    expect(updates.getState().offline).toBeUndefined();
});

it("removes everything the app kept, and nothing else, once offline use is off", async () => {
    const scope = "https://editor.test/";
    const names = new Set([
        `openmarch-app:${scope}:files`,
        `openmarch-app:${scope}:full`,
        `openmarch-app:${scope}:3d-under-way`,
        `openmarch-app:${scope}x/:files`,
        "shows",
    ]);
    await removeStoredApp(
        {
            getRegistrations: async () => [],
        } as unknown as ServiceWorkerContainer,
        {
            keys: async () => [...names],
            delete: async (name: string) => names.delete(name),
        } as unknown as CacheStorage,
        scope,
    );
    expect([...names]).toEqual([`openmarch-app:${scope}x/:files`, "shows"]);
});

it("keeps the 3D files of a stored version that waits behind the retired one", async () => {
    const { updates, registration } = openWindow({ controlled: true });
    registration.waiting = new FakeWorker(keeping(later), "installed");
    await updates.start();
    await vi.waitFor(() =>
        expect(updates.getState().offline).toMatchObject({ threeD: true }),
    );
});

it("lets go at once for a version that asks the retired service worker to take over", () => {
    unregistered.mockClear();
    retired({ type: "activate" });
    expect(unregistered).toHaveBeenCalledOnce();
});

describe("whether the site serves the editor", () => {
    const page = `<meta name="${BUILD_META_NAME}" content="2">`;
    const ask = (answer: typeof fetch) =>
        siteServesApp("https://editor.test/", answer, 20);

    it("knows its page from a Wi-Fi sign-in page, an error and no connection", async () => {
        expect(await ask(async () => new Response(page))).toBe(true);
        expect(await ask(async () => new Response("Sign in"))).toBe(false);
        expect(await ask(async () => new Response(page, { status: 500 }))).toBe(
            false,
        );
        expect(await ask(() => Promise.reject(new TypeError("offline")))).toBe(
            false,
        );
    });

    it("gives up on a site that never answers", async () => {
        expect(await ask(() => new Promise(() => {}))).toBe(false);
    });
});
