// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VERSION_INTERVAL_MS } from "@/utilities/webLibrary";
import { MemoryDir } from "../../worker/dir";
import { Library, withSpareRoom } from "../../worker/library";
import { dropDownloads } from "../../worker/spareRoom";
import {
    dropHalfUpdate,
    installBuild,
    pruneOtherBuilds,
    storedResponse,
} from "../appCache";
import { cacheNames, type AppBuild } from "../protocol";
import { forgetFull, ROOM_FOR_SHOWS, UPDATE_FULL } from "../room";

const scope = "https://editor.test/";
const FILE_BYTES = 10_000;
const DAY = 24 * 60 * 60 * 1000;
const SHOW_BYTES = 8 * 512;

/** One device's storage: the shows' folder and the app's caches share its bytes */
function device() {
    const shows = new MemoryDir({ limit: 1e6 });
    const { disk } = shows;
    const opened = new Map<string, Map<string, Response>>();
    const sizes = new Map<Response, number>();
    const caches = {
        async open(name: string) {
            const entries = opened.get(name) ?? new Map<string, Response>();
            opened.set(name, entries);
            const remove = (url: string) => {
                const old = entries.get(url);
                if (old) disk.limit += sizes.get(old)!;
                return entries.delete(url);
            };
            return {
                keys: async () =>
                    [...entries.keys()].map((url) => new Request(url)),
                match: async (url: string) => entries.get(url)?.clone(),
                async put(url: string, response: Response) {
                    const body = await response.arrayBuffer();
                    if (body.byteLength > disk.limit - shows.used())
                        throw new DOMException("full", "QuotaExceededError");
                    remove(url);
                    const stored = new Response(body);
                    sizes.set(stored, body.byteLength);
                    disk.limit -= body.byteLength;
                    entries.set(url, stored);
                },
                delete: async (request: string | Request) =>
                    remove(typeof request === "string" ? request : request.url),
            };
        },
    } as unknown as CacheStorage;
    const files = (store: "files" | "threeD" = "files") =>
        [...(opened.get(cacheNames(scope)[store])?.keys() ?? [])].sort();
    return { shows, disk, caches, files };
}

/** One at a time, as the browser's */
function lockManager() {
    const last = new Map<string, Promise<unknown>>();
    return {
        request(name: string, ...rest: unknown[]) {
            const use = rest.at(-1) as () => Promise<unknown>;
            const turn = (last.get(name) ?? Promise.resolve()).then(use);
            last.set(
                name,
                turn.catch(() => {}),
            );
            return turn;
        },
    } as unknown as LockManager;
}

function show(tag: number): Uint8Array {
    const bytes = new Uint8Array(SHOW_BYTES);
    bytes.set(new TextEncoder().encode("SQLite format 3\0"));
    const view = new DataView(bytes.buffer);
    view.setUint16(16, 512);
    view.setUint32(28, SHOW_BYTES / 512);
    bytes[200] = tag;
    return bytes;
}

const build = (id: string, ...files: string[]): AppBuild => ({
    id,
    version: id,
    files: files.map((file) => ({ url: `assets/${file}`, bytes: FILE_BYTES })),
    threeD: [],
});
const url = (file: string) => `${scope}assets/${file}`;

describe("an update on a nearly full device", () => {
    let on: ReturnType<typeof device>;
    let locks: LockManager;
    /** The version the site serves */
    let served: string;
    /** Files whose download doesn't end until they're let go */
    let held: Map<string, Promise<void>>;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
        const address = String(input);
        await held.get(address);
        return new Response(
            address === scope ? served : new Uint8Array(FILE_BYTES),
        );
    });
    /** What the browser says of its storage: nothing, as some don't */
    let storage: { estimate: () => Promise<StorageEstimate> } | undefined;
    let now: number;
    const dropped3d = vi.fn();
    const deps = () => ({
        caches: on.caches,
        fetch,
        scope,
        locks,
        storage,
        now: () => now,
    });

    beforeEach(() => {
        on = device();
        locks = lockManager();
        served = "one";
        held = new Map();
        storage = undefined;
        now = 1e12;
        dropped3d.mockClear();
        fetch.mockClear();
    });

    const one = build("one", "a.js");
    const two = build("two", "a.js", "b.js", "c.js");
    const outcome = (version: AppBuild) =>
        installBuild(deps(), version).then(
            () => "stored",
            (error: Error) => error.message,
        );
    const page = (version: AppBuild) =>
        storedResponse(deps(), version, {
            url: scope,
            mode: "navigate",
            method: "GET",
        });
    /** Puts the 3D View's files on the device */
    const add3dFiles = async () => {
        const cache = await on.caches.open(cacheNames(scope).threeD);
        await cache.put(url("body.glb"), new Response(new Uint8Array(10_000)));
    };

    /** A show with three versions, saved again on the device as it now is */
    async function library() {
        let clock = 1_000_000;
        const shows = await Library.open(
            withSpareRoom(on.shows, () => dropDownloads(deps(), dropped3d)),
            { now: () => clock, newId: () => "show" },
        );
        await shows.addShow("Opener", show(0), { backedUp: false });
        for (let i = 1; i <= 3; i++) {
            clock += VERSION_INTERVAL_MS;
            await shows.saveShow("show", show(i));
        }
        return {
            versions: () => shows.current.shows[0].versions.length,
            save: async (tag: number) => {
                clock += 1000;
                await shows.saveShow("show", show(tag));
                expect((await shows.readShow("show"))[200]).toBe(tag);
            },
        };
    }

    function hold(file: string) {
        let letGo!: () => void;
        held.set(url(file), new Promise((resolve) => (letGo = resolve)));
        return letGo;
    }

    it("goes before a save drops any of the show's versions, and stops", async () => {
        await installBuild(deps(), one);
        const shows = await library();
        served = "two";
        const letGo = hold("c.js");
        const ended = outcome(two);
        await vi.waitFor(() =>
            expect(on.files()).toEqual([url("a.js"), url("b.js")]),
        );
        // The update took what room there was
        on.disk.limit = on.shows.used() + 10;
        await shows.save(9);
        expect(shows.versions()).toBe(3);
        expect(on.files()).toEqual([url("a.js")]);
        // Nor does it take the room back
        letGo();
        expect(await ended).toBe("A show needed the room");
        expect(on.files()).toEqual([url("a.js")]);
    });

    /** `two`, cut off after `b.js` */
    async function cutOff() {
        fetch.mockImplementationOnce(
            async () => new Response(new Uint8Array(FILE_BYTES)),
        );
        fetch.mockRejectedValueOnce(new TypeError("offline"));
        expect(await outcome(two)).toBe("offline");
        expect(on.files()).toContain(url("b.js"));
    }

    it("gives up what an earlier try stored, also once it has gone on", async () => {
        await installBuild(deps(), one);
        const shows = await library();
        served = "two";
        await cutOff();
        fetch.mockClear();
        const letGo = hold("c.js");
        const ended = outcome(two);
        await vi.waitFor(() =>
            expect(fetch).toHaveBeenLastCalledWith(url("c.js")),
        );
        on.disk.limit = on.shows.used() + 10;
        await shows.save(9);
        expect(shows.versions()).toBe(3);
        letGo();
        expect(await ended).toBe("A show needed the room");
        expect(on.files()).toEqual([url("a.js")]);
        expect(await page(one)).toBeDefined();
    });

    it("stops when only its page is missing", async () => {
        served = "two";
        let letGo!: () => void;
        held.set(scope, new Promise((resolve) => (letGo = resolve)));
        const ended = outcome(two);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
        expect(await dropHalfUpdate(deps())).toBe(true);
        letGo();
        expect(await ended).toBe("A show needed the room");
        expect(await page(two)).toBeUndefined();
    });

    it("isn't whole when a tab closed while a save took its files", async () => {
        await installBuild(deps(), one);
        served = "two";
        let letGo!: () => void;
        held.set(scope, new Promise((resolve) => (letGo = resolve)));
        const ended = outcome(two);
        await vi.waitFor(() =>
            expect(fetch).toHaveBeenLastCalledWith(scope, expect.anything()),
        );
        await vi.waitFor(() => expect(on.files()).toHaveLength(3));
        // The tab got as far as the files, not the list
        const files = await on.caches.open(cacheNames(scope).files);
        await files.delete(url("b.js"));
        await files.delete(url("c.js"));
        letGo();
        expect(await ended).toMatch("was removed meanwhile");
        expect(await page(two)).toBeUndefined();
        expect(await outcome(two)).toBe("stored");
        expect(on.files()).toEqual(["a.js", "b.js", "c.js"].map(url));
    });

    it("stays whole once it waits, whatever a show needs", async () => {
        await installBuild(deps(), one);
        const shows = await library();
        // An older try at another version left a file it shares, and one it doesn't
        fetch.mockImplementationOnce(
            async () => new Response(new Uint8Array(FILE_BYTES)),
        );
        fetch.mockImplementationOnce(
            async () => new Response(new Uint8Array(FILE_BYTES)),
        );
        fetch.mockRejectedValueOnce(new TypeError("offline"));
        await outcome(build("skipped", "a.js", "b.js", "old.js", "older.js"));
        served = "two";
        expect(await outcome(two)).toBe("stored");
        const whole = ["a.js", "b.js", "c.js"].map(url);
        expect(on.files()).toEqual(whole);
        on.disk.limit = on.shows.used() + 10;
        await shows.save(9);
        expect(on.files()).toEqual(whole);
        expect(await dropHalfUpdate(deps())).toBe(false);
        expect(await page(one)).toBeDefined();
        expect(await page(two)).toBeDefined();
    });

    it("stays whole beside a half-downloaded one, the only one a save takes", async () => {
        await installBuild(deps(), one);
        const shows = await library();
        served = "two";
        await installBuild(deps(), two);
        served = "three";
        fetch.mockImplementationOnce(
            async () => new Response(new Uint8Array(FILE_BYTES)),
        );
        fetch.mockRejectedValueOnce(new TypeError("offline"));
        await outcome(build("three", "b.js", "d.js", "e.js"));
        expect(on.files()).toContain(url("d.js"));
        on.disk.limit = on.shows.used() + 10;
        await shows.save(9);
        expect(shows.versions()).toBe(3);
        expect(on.files()).toEqual(["a.js", "b.js", "c.js"].map(url));
        expect(await page(two)).toBeDefined();
    });

    it("goes before the 3D View's files, which go too if that isn't enough", async () => {
        await installBuild(deps(), one);
        const shows = await library();
        await add3dFiles();
        served = "two";
        await cutOff();
        on.disk.limit = on.shows.used() + 10;
        await shows.save(9);
        expect(on.files("threeD")).toEqual([url("body.glb")]);
        expect(dropped3d).not.toHaveBeenCalled();

        now += DAY;
        on.disk.limit = 1e6;
        await cutOff();
        on.disk.limit = on.shows.used() + 10 - FILE_BYTES;
        await shows.save(10);
        expect(on.files()).toEqual([url("a.js")]);
        expect(on.files("threeD")).toEqual([]);
        expect(dropped3d).toHaveBeenCalledOnce();
        expect(shows.versions()).toBe(3);
    });

    it("downloads only with room for what's left of it and some shows", async () => {
        await installBuild(deps(), one);
        served = "two";
        const quota = 1e9;
        let usage = quota - ROOM_FOR_SHOWS - 2 * FILE_BYTES + 1;
        storage = { estimate: async () => ({ quota, usage }) };
        fetch.mockClear();
        expect(await outcome(two)).toMatch("No room for version two");
        expect(fetch).not.toHaveBeenCalled();
        expect(await page(one)).toBeDefined();
        usage--;
        await cutOff();
        usage += FILE_BYTES;
        expect(await outcome(two)).toBe("stored");
    });

    it.each<[string, () => Promise<StorageEstimate>]>([
        ["fails", () => Promise.reject(new Error("no"))],
        [
            "throws",
            () => {
                throw new Error("no");
            },
        ],
        ["says nothing", async () => ({})],
        ["says 0", async () => ({ quota: 0, usage: 0 })],
    ])("downloads when the browser's estimate %s", async (_what, estimate) => {
        storage = { estimate };
        expect(await outcome(one)).toBe("stored");
    });

    describe("once it ran out of room", () => {
        const waits = async () => {
            fetch.mockClear();
            expect(await outcome(two)).toMatch("just full");
            expect(fetch).not.toHaveBeenCalled();
        };
        const room = () => (on.disk.limit = 1e6);

        beforeEach(async () => {
            await installBuild(deps(), one);
            served = "two";
        });

        it("waits a day after its own write failed", async () => {
            on.disk.limit = on.shows.used() + FILE_BYTES + 500;
            expect(await outcome(two)).toBe("full");
            expect(on.files()).toEqual([url("a.js")]);
            room();
            now += DAY - 1;
            await waits();
            now++;
            expect(await outcome(two)).toBe("stored");
        });

        it("waits a day after a save took its room, until then or a retry", async () => {
            const shows = await library();
            await cutOff();
            on.disk.limit = on.shows.used() + 10;
            await shows.save(9);
            room();
            await waits();
            await forgetFull(deps(), UPDATE_FULL);
            expect(await outcome(two)).toBe("stored");
        });

        it("forgets it once a version is whole", async () => {
            on.disk.limit = on.shows.used() + FILE_BYTES + 500;
            await outcome(two);
            room();
            // Everything it needs is here already but its page
            served = "again";
            expect(await outcome(build("again", "a.js"))).toBe("stored");
            served = "two";
            expect(await outcome(two)).toBe("stored");
        });

        it("doesn't wait for a clock that was set back", async () => {
            on.disk.limit = on.shows.used() + FILE_BYTES + 500;
            await outcome(two);
            room();
            now -= 365 * DAY;
            expect(await outcome(two)).toBe("stored");
        });

        it("doesn't wait after a save that had none of it to remove", async () => {
            expect(await dropHalfUpdate(deps())).toBe(false);
            expect(await outcome(two)).toBe("stored");
        });

        it("nor after one while only its page is missing", async () => {
            served = "again";
            const again = build("again", "a.js");
            fetch.mockRejectedValueOnce(new TypeError("offline"));
            expect(await outcome(again)).toBe("offline");
            expect(await dropHalfUpdate(deps())).toBe(false);
            served = "two";
            expect(await outcome(two)).toBe("stored");
        });
    });

    it("leaves nothing behind when its page doesn't fit", async () => {
        await installBuild(deps(), one);
        served = "two";
        await cutOff();
        const list = `${scope}?half-downloaded`;
        const pages = await on.caches.open(cacheNames(scope).pages);
        const open = on.caches.open.bind(on.caches);
        let listedAtPage: boolean | undefined;
        on.caches.open = async (name) => {
            const cache = await open(name);
            const put = cache.put.bind(cache);
            cache.put = async (key, response) => {
                if (key !== `${scope}?build=two`) return put(key, response);
                listedAtPage = !!(await pages.match(list));
                throw new DOMException("full", "QuotaExceededError");
            };
            return cache;
        };
        expect(await outcome(two)).toBe("full");
        // With its page stored first, a crash in between would leave a whole version on the list
        expect(listedAtPage).toBe(false);
        expect(on.files()).toEqual([url("a.js")]);
        expect(await dropHalfUpdate(deps())).toBe(false);
    });

    describe("when the editor is reopened", () => {
        const three = build("three", "a.js", "b.js", "d.js");
        const list = `${scope}?half-downloaded`;

        beforeEach(async () => {
            await installBuild(deps(), one);
            served = "two";
        });

        it("goes on from the files it has", async () => {
            await cutOff();
            await pruneOtherBuilds(deps(), one);
            expect(on.files()).toEqual(["a.js", "b.js"].map(url));
            fetch.mockClear();
            expect(await outcome(two)).toBe("stored");
            expect(fetch.mock.calls.map(([address]) => address)).toEqual([
                url("c.js"),
                scope,
            ]);
            // Whole now, both keep every file
            expect(await dropHalfUpdate(deps())).toBe(false);
            expect(on.files()).toEqual(["a.js", "b.js", "c.js"].map(url));
            expect(await page(one)).toBeDefined();
            expect(await page(two)).toBeDefined();
        });

        it("still gives a save its room first", async () => {
            const shows = await library();
            await cutOff();
            await pruneOtherBuilds(deps(), one);
            on.disk.limit = on.shows.used() + 10;
            await shows.save(9);
            expect(shows.versions()).toBe(3);
            expect(on.files()).toEqual([url("a.js")]);
        });

        it("loses the files its list can't name, and the list", async () => {
            await cutOff();
            const pages = await on.caches.open(cacheNames(scope).pages);
            await pages.put(list, new Response("{"));
            await pruneOtherBuilds(deps(), one);
            expect(on.files()).toEqual([url("a.js")]);
            expect(await pages.match(list)).toBeUndefined();
            expect(await page(one)).toBeDefined();
        });

        it("gives up the files the next version doesn't need", async () => {
            // Two files stored, of which `three` needs one
            const skipped = build("skipped", "a.js", "b.js", "c.js", "e.js");
            held.set(url("e.js"), Promise.reject(new TypeError("offline")));
            expect(await outcome(skipped)).toBe("offline");
            await pruneOtherBuilds(deps(), one);
            expect(on.files()).toEqual(["a.js", "b.js", "c.js"].map(url));

            served = "three";
            held.set(url("d.js"), Promise.reject(new TypeError("offline")));
            expect(await outcome(three)).toBe("offline");
            await pruneOtherBuilds(deps(), one);
            expect(on.files()).toEqual(["a.js", "b.js"].map(url));
            expect(await dropHalfUpdate(deps())).toBe(true);
            expect(on.files()).toEqual([url("a.js")]);
        });

        it("counts the room of the files it gives up", async () => {
            await cutOff();
            served = "four";
            const quota = 1e9;
            const others = quota - ROOM_FOR_SHOWS - 2 * FILE_BYTES;
            storage = {
                estimate: async () => ({
                    quota,
                    usage: others + on.files().length * FILE_BYTES,
                }),
            };
            expect(await outcome(build("four", "a.js", "d.js"))).toBe("stored");
            expect(on.files()).toEqual(["a.js", "d.js"].map(url));
        });

        it("never has a stored file no list names", async () => {
            await cutOff();
            served = "four";
            const open = on.caches.open.bind(on.caches);
            on.caches.open = async (name) => {
                const cache = await open(name);
                const put = cache.put.bind(cache);
                cache.put = async (key, response) => {
                    await put(key, response);
                    // The browser stops here, once the new list is written
                    if (key === list) throw new Error("stopped");
                };
                return cache;
            };
            const four = build("four", "a.js", "d.js");
            expect(await outcome(four)).toBe("stopped");
            const pages = await on.caches.open(cacheNames(scope).pages);
            const listed = await (await pages.match(list))!.json();
            for (const file of on.files())
                expect([url("a.js"), ...listed]).toContain(file);
        });
    });

    it("goes on past a damaged list, and removes nothing it might name", async () => {
        await installBuild(deps(), one);
        served = "two";
        for (const damaged of ["{", "7", JSON.stringify([url("a.js"), 7])]) {
            const pages = await on.caches.open(cacheNames(scope).pages);
            await pages.put(`${scope}?half-downloaded`, new Response(damaged));
            expect(await dropHalfUpdate(deps())).toBe(false);
            await forgetFull(deps(), UPDATE_FULL);
            await pages.put(`${scope}?half-downloaded`, new Response(damaged));
            expect(await outcome(two)).toBe("stored");
            expect(on.files()).toContain(url("a.js"));
        }
    });
});

describe("making room for a save", () => {
    it("goes on to the 3D files when the update's can't be removed", async () => {
        const on = device();
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const cache = await on.caches.open(cacheNames(scope).threeD);
        await cache.put(url("body.glb"), new Response("x"));
        const open = on.caches.open.bind(on.caches);
        on.caches.open = async (name) => {
            if (name === cacheNames(scope).pages) throw new Error("broken");
            return open(name);
        };
        const dropped3d = vi.fn();
        const deps = { caches: on.caches, scope, locks: lockManager() };
        expect(await dropDownloads(deps, dropped3d)).toBe(true);
        expect(dropped3d).toHaveBeenCalledOnce();
        expect(await dropDownloads(deps, dropped3d)).toBe(false);
        expect(dropped3d).toHaveBeenCalledOnce();
        warn.mockRestore();
    });
});
