import { describe, expect, it, vi } from "vitest";
import { createAppUpdates, type AppUpdatesDeps } from "../appUpdates";
import type { BuildName, ToServiceWorker } from "../../offline/protocol";

const one: BuildName = { id: "1", version: "0.2.1" };
const two: BuildName = { id: "2", version: "0.2.2" };

class FakeWorker extends EventTarget {
    state: ServiceWorkerState = "activated";
    sent: string[] = [];
    onActivate = () => {};
    /** Doesn't say which version it is until `answer` */
    slow = false;
    answer = () => {};
    constructor(readonly build: BuildName) {
        super();
    }
    become(state: ServiceWorkerState) {
        this.state = state;
        this.dispatchEvent(new Event("statechange"));
    }
    postMessage(message: ToServiceWorker, ports?: MessagePort[]) {
        this.sent.push(message.type);
        if (message.type === "which-build") {
            this.answer = () => ports?.[0].postMessage(this.build);
            if (!this.slow) this.answer();
        }
        if (message.type === "which-3d-files") ports?.[0].postMessage([]);
        if (message.type === "activate") this.onActivate();
    }
}

function setup({
    running = one,
    active = one,
    waiting = null as BuildName | null,
    stay = false,
} = {}) {
    const registration = Object.assign(new EventTarget(), {
        active: new FakeWorker(active),
        waiting: waiting && new FakeWorker(waiting),
        installing: null as FakeWorker | null,
        update: vi.fn(async () => {}),
    });
    const container = Object.assign(new EventTarget(), {
        register: vi.fn(async () => registration),
        getRegistration: async () => registration,
    });
    if (registration.waiting)
        registration.waiting.onActivate = () =>
            container.dispatchEvent(new Event("controllerchange"));
    const reload = vi.fn();
    const prepareReload = vi.fn<AppUpdatesDeps["prepareReload"]>(async () => ({
        go: !stay,
    }));
    const store3d = vi.fn<AppUpdatesDeps["store3d"]>(async () => true);
    const skipWait = vi.fn(async () => {});
    const updates = createAppUpdates({
        serviceWorkers: container as unknown as ServiceWorkerContainer,
        scope: "https://editor.test/",
        running,
        channel: "stable",
        onState: () => {},
        prepareReload,
        siteAnswers: async () => true,
        reload,
        store3d,
        skipWait,
    });
    return {
        updates,
        registration,
        container,
        reload,
        prepareReload,
        store3d,
        skipWait,
    };
}

/** What the browser does with a new version it found: a worker that starts downloading */
function found(
    registration: ReturnType<typeof setup>["registration"],
    build: BuildName,
) {
    const worker = new FakeWorker(build);
    worker.state = "installing";
    registration.installing = worker;
    registration.dispatchEvent(new Event("updatefound"));
    return {
        worker,
        fail: () => {
            registration.installing = null;
            worker.become("redundant");
        },
    };
}

const progressOf = (build: BuildName, source?: FakeWorker) => {
    const event = new MessageEvent("message", {
        data: {
            type: "download-progress",
            build,
            transferred: 5,
            total: 10,
            threeD: 30,
        },
    });
    if (source) Object.defineProperty(event, "source", { value: source });
    return event;
};

describe("the web editor's updater", () => {
    it("has nothing to say when the stored version is the running one", async () => {
        const { updates } = setup();
        await updates.start();
        expect(updates.getState().phase.kind).toBe("upToDate");
    });

    it("offers a version that waits, and hands over before reloading", async () => {
        const { updates, registration, reload } = setup({ waiting: two });
        await updates.start();
        expect(updates.getState()).toMatchObject({
            currentVersion: "0.2.1",
            phase: { kind: "downloaded", version: "0.2.2" },
        });
        await updates.install();
        expect(registration.waiting?.sent).toContain("activate");
        expect(reload).toHaveBeenCalledOnce();
    });

    it("stays when the person keeps the show open", async () => {
        const { updates, registration, reload } = setup({
            waiting: two,
            stay: true,
        });
        await updates.start();
        await updates.install();
        expect(registration.waiting?.sent).not.toContain("activate");
        expect(reload).not.toHaveBeenCalled();
    });

    it("offers a reload to a page another window's update left behind", async () => {
        const { updates, reload } = setup({ active: two });
        await updates.start();
        expect(updates.getState().phase.kind).toBe("downloaded");
        await updates.install();
        expect(reload).toHaveBeenCalledOnce();
    });

    it("shows an update's download, and not the first visit's", async () => {
        const { updates, container } = setup();
        await updates.start();
        container.dispatchEvent(progressOf(one));
        expect(updates.getState().phase.kind).toBe("upToDate");
        container.dispatchEvent(progressOf(two));
        expect(updates.getState().phase).toMatchObject({
            kind: "downloading",
            requested: false,
            percent: 50,
        });
    });

    it("never calls a check that failed up to date", async () => {
        const { updates, registration } = setup();
        await updates.start();
        registration.update.mockRejectedValueOnce(new TypeError("offline"));
        expect((await updates.check()).phase.kind).toBe("error");
        // Found, but its download failed at once
        registration.update.mockImplementationOnce(async () => {
            const found = new FakeWorker(two);
            found.state = "redundant";
            registration.installing = found;
            setTimeout(() => (registration.installing = null));
        });
        expect((await updates.check()).phase.kind).toBe("error");
    });

    it("skips a full device's wait only when the person asks", async () => {
        const { updates, registration, skipWait } = setup();
        await updates.start();
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 60 * 60 * 1000);
        updates.checkIfDue();
        await vi.waitFor(() =>
            expect(registration.update).toHaveBeenCalledOnce(),
        );
        expect(skipWait).not.toHaveBeenCalled();
        vi.mocked(Date.now).mockRestore();
        skipWait.mockRejectedValueOnce(new Error("no storage"));
        const phase = (await updates.check()).phase.kind;
        expect(skipWait).toHaveBeenCalledOnce();
        expect(phase).toBe("upToDate");
        expect(skipWait.mock.invocationCallOrder[0]).toBeLessThan(
            registration.update.mock.invocationCallOrder[1],
        );
    });

    it("still offers a ready update when a newer one fails to download", async () => {
        const { updates, registration } = setup({ waiting: two });
        await updates.start();
        let newer: ReturnType<typeof found>;
        registration.update.mockImplementationOnce(async () => {
            newer = found(registration, { id: "3", version: "0.2.3" });
        });
        expect((await updates.check()).phase.kind).toBe("downloading");
        newer!.fail();
        await vi.waitFor(() =>
            expect(updates.getState().phase).toEqual({
                kind: "downloaded",
                version: "0.2.2",
            }),
        );
    });

    it("ignores progress that arrives after its download failed", async () => {
        const { updates, registration, container } = setup();
        await updates.start();
        let update: ReturnType<typeof found>;
        registration.update.mockImplementationOnce(async () => {
            update = found(registration, two);
        });
        await updates.check();
        update!.fail();
        await vi.waitFor(() =>
            expect(updates.getState().phase.kind).toBe("error"),
        );
        container.dispatchEvent(progressOf(two, update!.worker));
        expect(updates.getState().phase.kind).toBe("error");
    });

    it("starts over after the first download failed", async () => {
        const { updates, registration, container } = setup();
        registration.active = null as unknown as FakeWorker;
        const first = found(registration, one);
        await updates.start();
        first.fail();
        await updates.check();
        expect(container.register).toHaveBeenCalledTimes(2);
        expect(registration.update).not.toHaveBeenCalled();
    });

    it("doesn't reload over an edit made during the update that couldn't be saved", async () => {
        const { updates, reload, prepareReload } = setup({ waiting: two });
        await updates.start();
        prepareReload
            .mockResolvedValueOnce({ go: true })
            .mockResolvedValueOnce({ go: false });
        await updates.install();
        expect(reload).not.toHaveBeenCalled();
        expect(updates.getState().phase.kind).toBe("downloaded");
    });

    it("asks again only about edits made since the person agreed to lose some", async () => {
        const { updates, prepareReload } = setup({ waiting: two });
        await updates.start();
        const losing = { count: 4 };
        prepareReload.mockResolvedValueOnce({ go: true, losing });
        await updates.install();
        expect(prepareReload.mock.calls).toEqual([[], [losing]]);
    });

    it("offers an update that finished while the running version was slow to answer", async () => {
        const { updates, registration } = setup();
        await updates.start();
        registration.active.slow = true;
        const checked = updates.check();
        await vi.waitFor(() =>
            expect(registration.active.sent.at(-1)).toBe("which-build"),
        );
        const { worker } = found(registration, two);
        registration.installing = null;
        registration.waiting = worker;
        worker.become("installed");
        await vi.waitFor(() =>
            expect(updates.getState().phase.kind).toBe("downloaded"),
        );
        registration.active.answer();
        expect((await checked).phase.kind).toBe("downloaded");
    });

    /** A first visit whose editor has downloaded, with its 3D files to come */
    async function firstVisit() {
        const all = setup();
        const { updates, registration, container, store3d } = all;
        let progress!: (transferred: number, total: number) => void;
        let finish!: (whole: boolean) => void;
        store3d.mockImplementation((_files, onProgress) => {
            progress = onProgress;
            return new Promise((resolve) => (finish = resolve));
        });
        registration.active = null as unknown as FakeWorker;
        const first = found(registration, one);
        await updates.start();
        container.dispatchEvent(progressOf(one, first.worker));
        expect(updates.getState().offline).toEqual({
            kind: "downloading",
            percent: 12.5,
        });
        registration.installing = null;
        registration.active = first.worker;
        first.worker.become("activated");
        await vi.waitFor(() => expect(store3d).toHaveBeenCalledOnce());
        return { ...all, progress, finish };
    }

    it("counts the editor and the 3D files as one download, ready once both are here", async () => {
        const { updates, progress, finish } = await firstVisit();
        expect(updates.getState().offline?.kind).toBe("downloading");
        progress(10, 30);
        expect(updates.getState().offline).toEqual({
            kind: "downloading",
            percent: 50,
        });
        finish(true);
        await vi.waitFor(() =>
            expect(updates.getState().offline).toEqual({
                kind: "ready",
                threeD: true,
                justFinished: true,
            }),
        );
    });

    it("says the 3D files are missing, and tries again when the page comes back", async () => {
        const { updates, finish, store3d } = await firstVisit();
        finish(false);
        await vi.waitFor(() =>
            expect(updates.getState().offline).toEqual({
                kind: "ready",
                threeD: false,
                justFinished: true,
            }),
        );
        store3d.mockResolvedValue(true);
        updates.checkIfDue();
        await vi.waitFor(() =>
            expect(updates.getState().offline).toMatchObject({ threeD: true }),
        );
    });

    it("stops saying the 3D files are here once a show took their room", async () => {
        const { updates, store3d } = setup();
        await updates.start();
        await vi.waitFor(() =>
            expect(updates.getState().offline).toMatchObject({ threeD: true }),
        );
        updates.dropped3d();
        expect(updates.getState().offline).toMatchObject({
            kind: "ready",
            threeD: false,
        });
        expect(store3d).toHaveBeenCalledOnce();
    });

    it("doesn't start a download's ring when it opens offline without the 3D files", async () => {
        const { updates, store3d } = setup();
        store3d.mockImplementation(async (_files, onProgress) => {
            onProgress(0, 30);
            return false;
        });
        await updates.start();
        await vi.waitFor(() => expect(store3d).toHaveBeenCalled());
        expect(updates.getState().offline).toEqual({
            kind: "ready",
            threeD: false,
            justFinished: false,
        });
    });

    it("says when the first download failed", async () => {
        const { updates, registration } = setup();
        registration.active = null as unknown as FakeWorker;
        const first = found(registration, one);
        await updates.start();
        first.fail();
        expect(updates.getState().offline).toEqual({ kind: "failed" });
    });

    it("has nothing new to say about offline use on a later visit", async () => {
        const { updates } = setup();
        await updates.start();
        await vi.waitFor(() =>
            expect(updates.getState().offline).toEqual({
                kind: "ready",
                threeD: true,
                justFinished: false,
            }),
        );
    });
});
