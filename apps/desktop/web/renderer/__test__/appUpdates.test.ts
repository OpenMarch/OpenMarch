import { describe, expect, it, vi } from "vitest";
import { createAppUpdates } from "../appUpdates";
import type { BuildName, ToServiceWorker } from "../../offline/protocol";

const one: BuildName = { id: "1", version: "0.2.1" };
const two: BuildName = { id: "2", version: "0.2.2" };

class FakeWorker extends EventTarget {
    state: ServiceWorkerState = "activated";
    sent: string[] = [];
    onActivate = () => {};
    constructor(readonly build: BuildName) {
        super();
    }
    postMessage(message: ToServiceWorker, ports?: MessagePort[]) {
        this.sent.push(message.type);
        if (message.type === "which-build") ports?.[0].postMessage(this.build);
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
    });
    if (registration.waiting)
        registration.waiting.onActivate = () =>
            container.dispatchEvent(new Event("controllerchange"));
    const reload = vi.fn();
    const updates = createAppUpdates({
        serviceWorkers: container as unknown as ServiceWorkerContainer,
        scope: "https://editor.test/",
        running,
        channel: "stable",
        onState: () => {},
        prepareReload: async () => !stay,
        reload,
    });
    return { updates, registration, container, reload };
}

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
        const progress = (build: BuildName) =>
            container.dispatchEvent(
                new MessageEvent("message", {
                    data: {
                        type: "download-progress",
                        build,
                        transferred: 5,
                        total: 10,
                    },
                }),
            );
        progress(one);
        expect(updates.getState().phase.kind).toBe("upToDate");
        progress(two);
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
});
