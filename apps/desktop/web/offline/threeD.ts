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
import {
    hasRoom,
    noteFull,
    saveWhileMarked,
    THREE_D_FULL,
    wasJustFull,
    type RoomDeps,
} from "./room";

type Stored = Pick<AppCacheDeps, "caches" | "scope">;
type Shared = Stored & { locks: LockManager };

export type ThreeDDeps = AppCacheDeps & RoomDeps;

/** There while a download goes on. Removing it stops the download (`saveWhileMarked`). */
const underWay = ({ scope }: Stored) => ({
    cache: `openmarch-app:${scope}:3d-under-way`,
    url: `${scope}3d-under-way`,
});

/** Held while a file is written, and alone to start or remove them all: never for a download */
const writing = ({ scope }: Stored) => `openmarch-app:${scope}:3d-write`;

/** Where every window hears that the files went, so it stops saying they're here */
export const dropped3dChannel = (scope: string) =>
    `openmarch-app:${scope}:3d-dropped`;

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
        if (!(await hasRoom(deps.storage, bytes))) return false;
        const mark = underWay(deps);
        const marks = await deps.caches.open(mark.cache);
        try {
            // As one step, or a show that needs the room in between would find nothing to stop
            const started = await deps.locks.request(
                writing(deps),
                async () => {
                    if (await wasJustFull(deps, THREE_D_FULL, now))
                        return false;
                    await marks.put(mark.url, new Response());
                    return true;
                },
            );
            if (!started) return false;
            await storeFiles(deps, "threeD", wanted, onProgress, {
                save: saveWhileMarked(deps.locks, writing(deps), () =>
                    marks.match(mark.url),
                ),
            });
            await marks.delete(mark.url);
            return true;
        } catch (error) {
            console.warn("Couldn't keep the 3D View on this device:", error);
            // Its room may be what the note needs
            await marks.delete(mark.url);
            if (isDeviceFull(error)) await noteFull(deps, THREE_D_FULL, now);
            return false;
        }
    });

/**
 * Gives the 3D files' room to a show that needs it, and stops a download of them that is under
 * way. Whether there were any.
 */
export const drop3dFiles = (deps: Shared, now = Date.now()): Promise<boolean> =>
    deps.locks.request(writing(deps), async () => {
        const { cache, url } = underWay(deps);
        await (await deps.caches.open(cache)).delete(url);
        const files = await deps.caches.open(cacheNames(deps.scope).threeD);
        const stored = await files.keys();
        // One by one: deleting the whole cache frees nothing while a window has it open
        await Promise.all(stored.map((request) => files.delete(request)));
        await noteFull(deps, THREE_D_FULL, now);
        return stored.length > 0;
    });
