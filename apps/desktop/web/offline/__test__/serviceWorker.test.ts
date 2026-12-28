import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { pruneOtherBuilds } from "../appCache";

vi.mock("../appCache", () => ({
    installBuild: vi.fn(),
    isAppRequest: vi.fn(),
    storedResponse: vi.fn(),
    pruneOtherBuilds: vi.fn(async () => {}),
}));

const listeners: Record<string, (event: unknown) => void> = {};
let windows: { id: string }[] = [];
const registration = {
    scope: "https://editor.test/",
    waiting: null as object | null,
};
/** Whether another version's service worker is storing its files */
let locked = false;
const request = vi.fn(
    async (
        _name: string,
        options: { ifAvailable?: boolean },
        use: (lock: object | null) => Promise<void>,
    ) => use(options.ifAvailable && locked ? null : {}),
);

beforeAll(async () => {
    vi.stubGlobal("__APP_BUILD__", {
        id: "2",
        version: "0.2.2",
        files: [],
        threeD: [],
    });
    vi.stubGlobal("caches", {});
    vi.stubGlobal("registration", registration);
    vi.stubGlobal("navigator", { locks: { request } });
    vi.stubGlobal("clients", { matchAll: async () => windows });
    vi.stubGlobal(
        "addEventListener",
        (type: string, listener: (event: unknown) => void) => {
            listeners[type] = listener;
        },
    );
    await import("../serviceWorker");
});
afterAll(() => {
    vi.unstubAllGlobals();
});
beforeEach(() => {
    vi.mocked(pruneOtherBuilds).mockClear();
    locked = false;
    registration.waiting = null;
});

const started = async (build: string) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.message({
        data: { type: "started", build },
        source: { id: "page" },
        ports: [],
        waitUntil: (promise: Promise<unknown>) => (done = promise),
    });
    await done;
};

it("removes older versions' files once its own page is the only window", async () => {
    windows = [{ id: "page" }];
    await started("2");
    expect(pruneOtherBuilds).toHaveBeenCalledOnce();
});

it("keeps them while the page that started runs an older version", async () => {
    windows = [{ id: "page" }];
    await started("1");
    expect(pruneOtherBuilds).not.toHaveBeenCalled();
});

it("keeps them while another window is open", async () => {
    windows = [{ id: "page" }, { id: "other" }];
    await started("2");
    expect(pruneOtherBuilds).not.toHaveBeenCalled();
});

it("keeps them while an update is being stored, or is ready", async () => {
    windows = [{ id: "page" }];
    locked = true;
    await started("2");
    locked = false;
    registration.waiting = {};
    await started("2");
    expect(pruneOtherBuilds).not.toHaveBeenCalled();
});
