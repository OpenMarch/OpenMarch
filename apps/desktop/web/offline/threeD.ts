/**
 * Keeps the 3D View's models and animations on this device, once the editor itself is there
 * (ADR 0028). The page does this and not the service worker: a browser stops a worker that is
 * busy for minutes, and on a slow connection this takes that long.
 *
 * Shows share the storage and come first: these files are only stored when there is room to
 * spare, and go when a show needs it.
 */
import {
    isDeviceFull,
    missingFiles,
    storeFiles,
    type AppCacheDeps,
} from "./appCache";
import { cacheNames, type AppFile } from "./protocol";

/** Left free for the person's shows: room for several with their music */
export const ROOM_FOR_SHOWS = 200e6;
/** How long a device that ran out of room is left alone, or it would download them over and over */
export const WAIT_AFTER_FULL_MS = 7 * 24 * 60 * 60 * 1000;

type Stored = Pick<AppCacheDeps, "caches" | "scope">;

export interface ThreeDDeps extends AppCacheDeps {
    storage: Pick<StorageManager, "estimate">;
    locks: LockManager;
    now?: () => number;
}

/** When the device ran out of room: a page and a worker both read it, so it's kept in a cache */
const fullNote = ({ scope }: Stored) => ({
    cache: `openmarch-app:${scope}:full`,
    url: `${scope}full`,
});

async function noteFull(deps: Stored, now: number) {
    const { cache, url } = fullNote(deps);
    await (await deps.caches.open(cache))
        .put(url, new Response(String(now)))
        .catch(() => {});
}

async function wasJustFull(deps: Stored, now: number) {
    const { cache, url } = fullNote(deps);
    const note = await (await deps.caches.open(cache)).match(url);
    return !!note && now - Number(await note.text()) < WAIT_AFTER_FULL_MS;
}

/**
 * Whether the browser says there's room for `bytes` more and some shows. Chrome says 10 GB
 * whatever is free, so there it takes a write that fails to know.
 */
async function hasRoom(storage: ThreeDDeps["storage"], bytes: number) {
    const { quota = Infinity, usage = 0 } = await storage
        .estimate()
        .catch((): StorageEstimate => ({}));
    return quota - usage >= bytes + ROOM_FOR_SHOWS;
}

/**
 * Downloads the files of `wanted` this device doesn't have, if there's room, and says whether
 * they are all here. A download cut off goes on from there the next time. One window does it at a
 * time; another waits, then finds them there.
 */
export const store3dFiles = (
    deps: ThreeDDeps,
    wanted: readonly AppFile[],
    onProgress: (transferred: number, total: number) => void,
): Promise<boolean> =>
    deps.locks.request(`openmarch-app:${deps.scope}:3d`, async () => {
        const now = (deps.now ?? Date.now)();
        const missing = await missingFiles(deps, "threeD", wanted);
        if (!missing.length) return true;
        const bytes = missing.reduce((sum, file) => sum + file.bytes, 0);
        if (
            (await wasJustFull(deps, now)) ||
            !(await hasRoom(deps.storage, bytes))
        )
            return false;
        try {
            await storeFiles(deps, "threeD", wanted, onProgress);
            return true;
        } catch (error) {
            console.warn("Couldn't keep the 3D View on this device:", error);
            if (isDeviceFull(error)) await noteFull(deps, now);
            return false;
        }
    });

/** Gives the 3D files' room to a show that needs it. Whether there were any. */
export async function drop3dFiles(
    deps: Stored,
    now = Date.now(),
): Promise<boolean> {
    const files = await deps.caches.open(cacheNames(deps.scope).threeD);
    const stored = await files.keys();
    if (!stored.length) return false;
    // One by one: deleting the whole cache frees nothing while a window has it open
    await Promise.all(stored.map((request) => files.delete(request)));
    await noteFull(deps, now);
    return true;
}
