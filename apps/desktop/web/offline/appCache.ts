/**
 * Keeps versions of the app on this device, for the service worker (`serviceWorker.ts`).
 *
 * A version is its page (index.html) and the files it names. File names hold their content's
 * hash, so versions share the files they have in common and an update downloads only what
 * changed. The page is stored last: a version is whole once its page is there.
 */
import { cacheNames, type AppBuild, type AppFile } from "./protocol";
import {
    forgetFull,
    hasRoom,
    noteFull,
    saveWhileMarked,
    UPDATE_FULL,
    wasJustFull,
    type RoomDeps,
} from "./room";

export interface AppCacheDeps {
    caches: CacheStorage;
    fetch: typeof fetch;
    /** The service worker's scope, an absolute URL ending in "/" */
    scope: string;
}

const PARALLEL_DOWNLOADS = 6;

export const isDeviceFull = (error: unknown) =>
    error instanceof Error && error.name === "QuotaExceededError";

const pageKey = (scope: string, id: string) => `${scope}?build=${id}`;

const fileUrls = (scope: string, files: readonly AppFile[]) =>
    files.map(({ url, bytes }) => ({ url: new URL(url, scope).href, bytes }));

/** Where files are kept: the editor's, or the 3D View's */
type Store = "files" | "threeD";

/** The files of `wanted` this device doesn't have, by their full address */
export async function missingFiles(
    { caches, scope }: Omit<AppCacheDeps, "fetch">,
    store: Store,
    wanted: readonly AppFile[],
): Promise<AppFile[]> {
    const files = await caches.open(cacheNames(scope)[store]);
    const have = new Set((await files.keys()).map((request) => request.url));
    return fileUrls(scope, wanted).filter(({ url }) => !have.has(url));
}

interface StoreOptions {
    /** Done once every file is there, as part of the whole */
    finish?: () => Promise<void>;
    /** How a file is written, for one that has to mind something else */
    save?: (files: Cache, url: string, response: Response) => Promise<void>;
}

/**
 * Downloads the files of `wanted` this device doesn't have, then does `finish`. If it fails, the
 * files already downloaded are kept, so the next try goes on from there. If the device is full,
 * this try's are removed: the room is better left to the person's shows.
 */
export async function storeFiles(
    deps: AppCacheDeps,
    store: Store,
    wanted: readonly AppFile[],
    onProgress: (transferred: number, total: number) => void,
    {
        finish = async () => {},
        save = (files, url, response) => files.put(url, response),
    }: StoreOptions = {},
): Promise<void> {
    const { caches, fetch, scope } = deps;
    const files = await caches.open(cacheNames(scope)[store]);
    const missing = await missingFiles(deps, store, wanted);
    const total = missing.reduce((sum, { bytes }) => sum + bytes, 0);
    let transferred = 0;
    const attempted: string[] = [];
    onProgress(0, total);

    const queue = [...missing];
    let failed = false;
    const download = async () => {
        while (!failed) {
            const next = queue.shift();
            if (!next) return;
            try {
                let response = await fetch(next.url);
                // The browser may keep a "not found" from the middle of a deploy for as long as
                // the file itself (a year), so ask the site
                if (!response.ok)
                    response = await fetch(next.url, { cache: "reload" });
                if (!response.ok || response.redirected)
                    throw new Error(`${next.url} answered ${response.status}`);
                attempted.push(next.url);
                await save(files, next.url, response);
            } catch (error) {
                failed = true;
                throw error;
            }
            transferred += next.bytes;
            onProgress(transferred, total);
        }
    };

    try {
        const results = await Promise.allSettled(
            Array.from({ length: PARALLEL_DOWNLOADS }, download),
        );
        const errors = results.flatMap((result) =>
            result.status === "rejected" ? [result.reason] : [],
        );
        // A full device is the one that matters when downloads fail for several reasons
        if (errors.length) throw errors.find(isDeviceFull) ?? errors[0];

        // Never call them all there on the strength of what was there at the start
        const [gone] = await missingFiles(deps, store, wanted);
        if (gone) throw new Error(`${gone.url} was removed meanwhile`);
        await finish();
    } catch (error) {
        if (isDeviceFull(error))
            await Promise.all(attempted.map((url) => files.delete(url)));
        throw error;
    }
}

type Stored = Pick<AppCacheDeps, "caches" | "scope">;

/**
 * The files stored for a version that isn't whole yet, as a list of addresses beside the pages.
 * No whole version needs any of them. It's there from the start of a download, and stays after
 * one that failed, until a version is whole or a save takes them. A try for another version gives
 * up the files that one doesn't need, so there is never more than one version's worth.
 */
const halfUpdate = async ({ caches, scope }: Stored) => {
    const pages = await caches.open(cacheNames(scope).pages);
    const key = `${scope}?half-downloaded`;
    return {
        key,
        /** Empty for a damaged one, so a save removes nothing on a guess */
        read: async (): Promise<string[] | undefined> => {
            const list = await pages.match(key);
            if (!list) return undefined;
            const urls: unknown = await list.json().catch(() => []);
            return Array.isArray(urls) &&
                urls.every((url) => typeof url === "string")
                ? urls
                : [];
        },
        write: (urls: string[]) =>
            pages.put(key, new Response(JSON.stringify(urls))),
        remove: () => pages.delete(key),
    };
};

/** Held while a file is written, and alone to change the list: never for a download */
const writing = (scope: string) => `openmarch-app:${scope}:write`;

/**
 * Downloads what the editor of `build` needs, then its page, if there's room. Shows come first:
 * `dropHalfUpdate` stops it. After that, or after filling the device, it waits (`UPDATE_FULL`).
 */
export async function installBuild(
    deps: AppCacheDeps & RoomDeps,
    build: AppBuild,
    onProgress: (transferred: number, total: number) => void = () => {},
): Promise<void> {
    const { caches, fetch, scope, locks, storage, now = Date.now } = deps;
    const half = await halfUpdate(deps);
    const needed = new Set(fileUrls(scope, build.files).map(({ url }) => url));
    // As one step, or files a show has removed in between would be missing from the list
    await locks.request(writing(scope), async () => {
        const before = (await half.read()) ?? [];
        // Before they leave the list, or a crash in between would leave files no one looks for
        const files = await caches.open(cacheNames(scope).files);
        for (const url of before) if (!needed.has(url)) await files.delete(url);
        const missing = await missingFiles(deps, "files", build.files);
        const bytes = missing.reduce((sum, file) => sum + file.bytes, 0);
        if (missing.length) {
            if (await wasJustFull(deps, UPDATE_FULL, now()))
                throw new Error("The device was just full");
            if (!(await hasRoom(storage, bytes)))
                throw new Error(
                    `No room for version ${build.id} beside the shows`,
                );
        }
        await half.write([
            ...new Set([
                ...before.filter((url) => needed.has(url)),
                ...missing.map(({ url }) => url),
            ]),
        ]);
    });
    await storeFiles(deps, "files", build.files, onProgress, {
        save: saveWhileMarked(locks, writing(scope), half.read),
        finish: async () => {
            const page = await fetch(scope, { cache: "no-store" });
            // A deploy can land between the service worker and the page: a page of another
            // version names files this one doesn't have
            if (!page.ok || !(await page.clone().text()).includes(build.id))
                throw new Error(`The site isn't serving version ${build.id}`);
            const pages = await caches.open(cacheNames(scope).pages);
            await locks.request(writing(scope), async () => {
                const listed = await half.read();
                if (!listed) throw new Error("A show needed the room");
                // A tab closed in the middle of taking them leaves the list
                const [gone] = await missingFiles(deps, "files", build.files);
                if (gone) throw new Error(`${gone.url} was removed meanwhile`);
                // Off the list before the version is whole: a crash in between must not leave
                // a whole one that can be taken apart
                await half.remove();
                try {
                    await pages.put(pageKey(scope, build.id), page);
                } catch (error) {
                    // Off the list, no save would find them any more
                    const files = await caches.open(cacheNames(scope).files);
                    await Promise.all(listed.map((url) => files.delete(url)));
                    throw error;
                }
                await forgetFull(deps, UPDATE_FULL).catch(() => {});
            });
        },
    }).catch(async (error) => {
        if (isDeviceFull(error)) await noteFull(deps, UPDATE_FULL, now());
        throw error;
    });
}

/**
 * Gives a half-downloaded version's room to a show that needs it, and stops its download if it's
 * under way. Whole versions, the running one and an update that waits, keep all their files.
 * Whether there was anything to give.
 */
export const dropHalfUpdate = (
    deps: Stored & Pick<RoomDeps, "locks" | "now">,
): Promise<boolean> =>
    deps.locks.request(writing(deps.scope), async () => {
        const half = await halfUpdate(deps);
        const listed = await half.read();
        if (!listed?.length) return false;
        const files = await deps.caches.open(cacheNames(deps.scope).files);
        const removed = await Promise.all(
            listed.map((url) => files.delete(url)),
        );
        await half.remove();
        await noteFull(deps, UPDATE_FULL, (deps.now ?? Date.now)());
        return removed.includes(true);
    });

/**
 * The stored answer to a request, or undefined to let it go to the network. Opening the editor
 * always gets this version's page, whatever the query; other pages (`auth-done.html`) aren't kept.
 */
export async function storedResponse(
    { caches, scope }: Omit<AppCacheDeps, "fetch">,
    build: Pick<AppBuild, "id">,
    request: Pick<Request, "url" | "mode" | "method">,
): Promise<Response | undefined> {
    const names = cacheNames(scope);
    if (request.mode === "navigate") {
        const url = new URL(request.url);
        if (url.origin + url.pathname !== scope) return undefined;
        const pages = await caches.open(names.pages);
        return pages.match(pageKey(scope, build.id));
    }
    for (const store of [names.files, names.threeD]) {
        const files = await caches.open(store);
        const stored = await files.match(request.url, { ignoreVary: true });
        if (stored) return stored;
    }
    return undefined;
}

/** Whether the service worker looks a request up at all */
export function isAppRequest(
    scope: string,
    request: Pick<Request, "url" | "method">,
): boolean {
    return request.method === "GET" && request.url.startsWith(scope);
}

/**
 * Removes the pages and files only other versions need, but for a half-downloaded one's files: its
 * next try goes on from them. With a damaged list they go too, as nothing else would find them.
 */
export async function pruneOtherBuilds(
    { caches, scope }: Omit<AppCacheDeps, "fetch">,
    build: AppBuild,
): Promise<void> {
    const names = cacheNames(scope);
    const half = await halfUpdate({ caches, scope });
    const listed = (await half.read()) ?? [];
    for (const store of ["files", "threeD"] as const) {
        const keep = new Set([
            ...fileUrls(scope, build[store]).map(({ url }) => url),
            ...(store === "files" ? listed : []),
        ]);
        const files = await caches.open(names[store]);
        for (const request of await files.keys())
            if (!keep.has(request.url)) await files.delete(request);
    }
    const keepPages = [pageKey(scope, build.id)];
    if (listed.length) keepPages.push(half.key);
    const pages = await caches.open(names.pages);
    for (const request of await pages.keys())
        if (!keepPages.includes(request.url)) await pages.delete(request);
}
