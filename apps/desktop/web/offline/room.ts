/**
 * Shows share the device's storage with the app's own files, and come first (ADR 0028): a
 * download starts only when there is room to spare, and stops when a show needs its room.
 */

import type { AppCacheDeps } from "./appCache";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Left free for the person's shows: room for several with their music */
export const ROOM_FOR_SHOWS = 200e6;

export interface RoomDeps {
    /** What the browser says about its storage, where it says anything */
    storage?: Partial<Pick<StorageManager, "estimate">>;
    locks: LockManager;
    now?: () => number;
}

type Stored = Pick<AppCacheDeps, "caches" | "scope">;

/**
 * What stays off a device that ran out of room, and for how long: or it would be downloaded over
 * and over.
 */
interface Full {
    key: string;
    waitMs: number;
}
export const THREE_D_FULL: Full = { key: "full", waitMs: 7 * DAY_MS };
/** Shorter: updates bring fixes */
export const UPDATE_FULL: Full = { key: "full-update", waitMs: DAY_MS };

/** When the device ran out of room: a page and a worker both read it, so it's kept in a cache */
const fullNotes = ({ caches, scope }: Stored) =>
    caches.open(`openmarch-app:${scope}:full`);

export async function noteFull(deps: Stored, { key }: Full, now: number) {
    await (await fullNotes(deps))
        .put(deps.scope + key, new Response(String(now)))
        .catch(() => {});
}

export async function wasJustFull(
    deps: Stored,
    { key, waitMs }: Full,
    now: number,
) {
    const note = await (await fullNotes(deps)).match(deps.scope + key);
    if (!note) return false;
    const since = now - Number(await note.text());
    // Not from the future: the clock was set back
    return since >= 0 && since < waitMs;
}

export async function forgetFull(deps: Stored, { key }: Full) {
    await (await fullNotes(deps)).delete(deps.scope + key);
}

/**
 * Whether the browser says there's room for `bytes` more and some shows. Chrome says 10 GB
 * whatever is free, so there only a write that fails tells. The same goes for a browser that
 * doesn't say, or says it has none at all: the answer is yes.
 */
export async function hasRoom(storage: RoomDeps["storage"], bytes: number) {
    let estimate: StorageEstimate | undefined;
    try {
        estimate = await storage?.estimate?.();
    } catch {
        return true;
    }
    if (!estimate?.quota) return true;
    return estimate.quota - (estimate.usage ?? 0) >= bytes + ROOM_FOR_SHOWS;
}

/**
 * Writes a download's files for as long as its mark is there. Removing the mark, alone in `lock`,
 * stops the download: on a full device that works where writing a note may not.
 */
export const saveWhileMarked =
    (
        locks: LockManager,
        lock: string,
        isMarked: () => Promise<unknown>,
    ): ((files: Cache, url: string, response: Response) => Promise<void>) =>
    async (files, url, response) => {
        // Read first: a show that needs the room waits for the write only
        const body = await response.arrayBuffer();
        const { status, headers } = response;
        await locks.request(lock, { mode: "shared" }, async () => {
            // Or this download would take back the room a show was just given
            if (!(await isMarked())) throw new Error("A show needed the room");
            await files.put(url, new Response(body, { status, headers }));
        });
    };
