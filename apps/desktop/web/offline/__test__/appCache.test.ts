import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    installBuild,
    isAppRequest,
    pruneOtherBuilds,
    storedResponse,
} from "../appCache";
import {
    drop3dFiles,
    ROOM_FOR_SHOWS,
    store3dFiles,
    WAIT_AFTER_FULL_MS,
} from "../threeD";
import { cacheNames, type AppBuild } from "../protocol";

const scope = "https://editor.test/";

/** The parts of a Cache the code uses, in memory. `room` is how many more entries fit. */
class FakeCache {
    entries = new Map<string, Response>();
    constructor(private readonly storage: { room: number }) {}
    async keys() {
        return [...this.entries.keys()].map((url) => new Request(url));
    }
    async match(url: string) {
        return this.entries.get(url)?.clone();
    }
    async put(url: string, response: Response) {
        if (this.storage.room <= 0)
            throw Object.assign(new Error("full"), {
                name: "QuotaExceededError",
            });
        this.storage.room--;
        this.entries.set(url, response);
    }
    async delete(request: string | Request) {
        const url = typeof request === "string" ? request : request.url;
        if (this.entries.has(url)) this.storage.room++;
        return this.entries.delete(url);
    }
}

const build = (id: string, ...files: string[]): AppBuild => ({
    id,
    version: id,
    files: files.map((file) => ({ url: `assets/${file}`, bytes: 10 })),
    threeD: [],
});

describe("the stored app", () => {
    const storage = { room: Infinity };
    let opened: Map<string, FakeCache>;
    let caches: CacheStorage;
    /** The version the site serves, and files it fails to */
    let served: string;
    let broken: Set<string>;
    const fetched: string[] = [];
    /** Files the browser remembers as "not found", until asked to go past its own cache */
    let missed: Set<string>;
    const fetch = vi.fn(
        async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            if (missed.has(url) && init?.cache !== "reload")
                return new Response(null, { status: 404 });
            fetched.push(url);
            if (broken.has(url)) throw new TypeError("Failed to fetch");
            return new Response(url === scope ? `<html>${served}</html>` : url);
        },
    );
    const deps = () => ({ caches, fetch, scope });
    const files = (store: "files" | "threeD" = "files") => [
        ...(opened.get(cacheNames(scope)[store])?.entries.keys() ?? []),
    ];
    const navigate = (url: string) =>
        ({ url, mode: "navigate", method: "GET" }) as const;

    beforeEach(() => {
        storage.room = Infinity;
        opened = new Map();
        caches = {
            open: async (name: string) => {
                if (!opened.has(name)) opened.set(name, new FakeCache(storage));
                return opened.get(name);
            },
        } as unknown as CacheStorage;
        served = "one";
        broken = new Set();
        missed = new Set();
        fetched.length = 0;
    });

    it("answers any address of the editor with the stored version's page", async () => {
        const one = build("one", "a.js");
        await installBuild(deps(), one);
        served = "two";
        for (const url of [scope, `${scope}?view=3d&show=x`]) {
            const page = await storedResponse(deps(), one, navigate(url));
            expect(await page?.text()).toContain("one");
        }
    });

    it("leaves other pages to the site", async () => {
        const one = build("one", "a.js");
        await installBuild(deps(), one);
        expect(
            await storedResponse(
                deps(),
                one,
                navigate(`${scope}auth-done.html`),
            ),
        ).toBeUndefined();
    });

    it("downloads only the files an update changed", async () => {
        await installBuild(deps(), build("one", "a.js", "b.js"));
        fetched.length = 0;
        served = "two";
        const progress = vi.fn();
        await installBuild(deps(), build("two", "a.js", "c.js"), progress);
        expect(fetched).toEqual([`${scope}assets/c.js`, scope]);
        expect(progress).toHaveBeenLastCalledWith(10, 10);
    });

    it("goes on from the files it has after a failed download", async () => {
        broken.add(`${scope}assets/b.js`);
        const one = build("one", "a.js", "b.js");
        await expect(installBuild(deps(), one)).rejects.toThrow();
        expect(
            await storedResponse(deps(), one, navigate(scope)),
        ).toBeUndefined();
        broken.clear();
        fetched.length = 0;
        await installBuild(deps(), one);
        expect(fetched).toEqual([`${scope}assets/b.js`, scope]);
    });

    it("doesn't call a version whole when a file it had was removed meanwhile", async () => {
        await installBuild(deps(), build("one", "a.js"));
        served = "two";
        const removing = (async (url: string) => {
            await (
                await caches.open(cacheNames(scope).files)
            ).delete(`${scope}assets/a.js`);
            return fetch(url);
        }) as unknown as typeof globalThis.fetch;
        const two = build("two", "a.js", "b.js");
        await expect(
            installBuild({ ...deps(), fetch: removing }, two),
        ).rejects.toThrow("a.js was removed meanwhile");
        // The next check gets it again
        await installBuild(deps(), two);
        expect(files()).toEqual(
            expect.arrayContaining([`${scope}assets/a.js`]),
        );
    });

    it("asks the site again for a file the browser remembers as missing", async () => {
        missed.add(`${scope}assets/a.js`);
        await installBuild(deps(), build("one", "a.js"));
        expect(files()).toEqual([`${scope}assets/a.js`]);
    });

    it("keeps the running version and drops the new files when the device is full", async () => {
        const one = build("one", "a.js");
        await installBuild(deps(), one);
        served = "two";
        storage.room = 1;
        await expect(
            installBuild(deps(), build("two", "a.js", "b.js", "c.js")),
        ).rejects.toThrow("full");
        expect(files()).toEqual([`${scope}assets/a.js`]);
        expect(
            await storedResponse(deps(), one, navigate(scope)),
        ).toBeDefined();
    });

    it("drops the new files when another download failed before the device filled up", async () => {
        storage.room = 1;
        broken.add(`${scope}assets/a.js`);
        await expect(
            installBuild(deps(), build("one", "a.js", "b.js", "c.js")),
        ).rejects.toThrow("full");
        expect(files()).toEqual([]);
    });

    it("refuses a page of another version, from a deploy in between", async () => {
        served = "two";
        await expect(
            installBuild(deps(), build("one", "a.js")),
        ).rejects.toThrow("isn't serving version one");
    });

    it("removes what only older versions need", async () => {
        const one = build("one", "a.js", "b.js");
        await installBuild(deps(), one);
        served = "two";
        const two = build("two", "b.js", "c.js");
        await installBuild(deps(), two);
        await pruneOtherBuilds(deps(), two);
        expect(files().sort()).toEqual([
            `${scope}assets/b.js`,
            `${scope}assets/c.js`,
        ]);
        expect(
            await storedResponse(deps(), one, navigate(scope)),
        ).toBeUndefined();
        expect(
            await storedResponse(deps(), two, navigate(scope)),
        ).toBeDefined();
    });

    describe("the 3D View's files", () => {
        const wanted = build("", "body.glb", "clips.glb").files;
        const urls = wanted.map(({ url }) => scope + url);
        let now: number;
        let estimate: StorageEstimate;
        /** One at a time, as the browser's */
        let last: Map<string, Promise<unknown>>;
        const locks = {
            request: (name: string, ...rest: unknown[]) => {
                const use = rest.at(-1) as () => Promise<unknown>;
                const turn = (last.get(name) ?? Promise.resolve()).then(use);
                last.set(
                    name,
                    turn.catch(() => {}),
                );
                return turn;
            },
        } as unknown as LockManager;
        const store = () =>
            store3dFiles(
                {
                    ...deps(),
                    storage: { estimate: async () => estimate },
                    locks,
                    now: () => now,
                },
                wanted,
                () => {},
            );
        beforeEach(() => {
            last = new Map();
            now = 0;
            estimate = {};
            vi.spyOn(console, "warn").mockImplementation(() => {});
        });
        afterEach(() => void vi.restoreAllMocks());

        it("answer the 3D View, and stay for an update that still needs them", async () => {
            const one = { ...build("one", "a.js"), threeD: wanted };
            await installBuild(deps(), one);
            // They aren't part of what makes a version whole
            expect(files("threeD")).toEqual([]);
            expect(await store()).toBe(true);
            served = "two";
            const two = {
                ...build("two", "b.js"),
                threeD: wanted.slice(0, 1),
            };
            await installBuild(deps(), two);
            await pruneOtherBuilds(deps(), two);
            expect(files("threeD")).toEqual([urls[0]]);
            const answer = await storedResponse(deps(), two, {
                url: urls[0],
                mode: "cors",
                method: "GET",
            });
            expect(await answer?.text()).toBe(urls[0]);
        });

        it("are left on the site when shows would be short of room", async () => {
            const quota = 1e9;
            const usage = quota - ROOM_FOR_SHOWS - 19;
            estimate = { quota, usage };
            expect(await store()).toBe(false);
            expect(fetched).toEqual([]);
            estimate = { quota, usage: usage - 1 };
            expect(await store()).toBe(true);
            // Already there, they need no more room
            estimate = { quota, usage: quota };
            expect(await store()).toBe(true);
        });

        it("go on from where a lost connection cut them off", async () => {
            broken.add(urls[1]);
            expect(await store()).toBe(false);
            broken.clear();
            fetched.length = 0;
            expect(await store()).toBe(true);
            expect(fetched).toEqual([urls[1]]);
        });

        it("download once for two windows", async () => {
            expect(await Promise.all([store(), store()])).toEqual([true, true]);
            expect(fetched).toHaveLength(2);
        });

        it("make room again on a device that is full after all, and wait a week", async () => {
            storage.room = 1;
            expect(await store()).toBe(false);
            expect(files("threeD")).toEqual([]);
            storage.room = Infinity;
            fetched.length = 0;
            now = WAIT_AFTER_FULL_MS - 1;
            expect(await store()).toBe(false);
            expect(fetched).toEqual([]);
            now = WAIT_AFTER_FULL_MS;
            expect(await store()).toBe(true);
        });

        it("go when a show needs the room, and the editor's stay", async () => {
            await installBuild(deps(), build("one", "a.js"));
            await store();
            expect(await drop3dFiles({ ...deps(), locks }, now)).toBe(true);
            expect(files("threeD")).toEqual([]);
            expect(files()).toEqual([`${scope}assets/a.js`]);
            expect(await store()).toBe(false);
            // Nothing left to give
            expect(await drop3dFiles({ ...deps(), locks }, now)).toBe(false);
        });

        it("don't start once a show has taken their room", async () => {
            const cache = await caches.open(cacheNames(scope).threeD);
            await cache.put(urls[0], new Response());
            // The show needs the room just as the download is about to leave its marker
            let dropped: Promise<boolean> | undefined;
            const open = caches.open.bind(caches);
            caches.open = async (name) => {
                const opened = await open(name);
                if (!name.endsWith("3d-under-way") || dropped) return opened;
                const put = opened.put.bind(opened);
                opened.put = async (...args) => {
                    dropped = drop3dFiles({ ...deps(), locks }, now);
                    await new Promise((resolve) => setTimeout(resolve, 20));
                    return put(...args);
                };
                return opened;
            };
            expect(await store()).toBe(false);
            expect(await dropped).toBe(true);
            expect(files("threeD")).toEqual([]);
        });

        it("don't take back the room a show was given while they download", async () => {
            const site = fetch.getMockImplementation()!;
            let answer!: () => void;
            const slow = new Promise<void>((resolve) => (answer = resolve));
            fetch.mockImplementation(async (input, init) => {
                if (String(input) === urls[1]) await slow;
                return site(input, init);
            });
            try {
                const storing = store();
                await vi.waitFor(() =>
                    expect(files("threeD")).toEqual([urls[0]]),
                );
                // Doesn't wait for the download, and works with no room for a note
                storage.room = -3;
                expect(await drop3dFiles({ ...deps(), locks }, now)).toBe(true);
                storage.room = Infinity;
                answer();
                expect(await storing).toBe(false);
                expect(files("threeD")).toEqual([]);
            } finally {
                fetch.mockImplementation(site);
            }
        });
    });

    it("looks up only this site's reads", () => {
        const get = (url: string) => ({ url, method: "GET" });
        expect(isAppRequest(scope, get(`${scope}assets/a.js`))).toBe(true);
        expect(isAppRequest(scope, get("https://clerk.test/x.js"))).toBe(false);
        expect(isAppRequest(scope, { url: scope, method: "POST" })).toBe(false);
    });
});
