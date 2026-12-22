/**
 * The direction changes near the playhead (fork #1682): how many of them the
 * 3D View has built (`LiveScheduler.progress`), for the overlay's ring on
 * the settings button and the count in Settings > Performers. Until a change
 * is built, or when it can't be, its performers snap into the new direction
 * on the count (`planner.ts`, the swap).
 *
 * A video export draws each frame only once the changes it and the next few
 * counts play are built (`prepareLiveChanges`), so every machine makes the
 * same video.
 */
import { create } from "zustand";

/** The changes near the playhead, by what became of them. */
export interface LiveProgress {
    /** Built and playing. */
    built: number;
    /** Still to build: their performers snap until then. */
    waiting: number;
    /** Couldn't be built: their performers snap. */
    failed: number;
    /** No room left in memory for them: their performers snap. */
    noRoom: number;
}

/** No changes near the playhead: no ring, no count. */
export const NO_LIVE_PROGRESS: LiveProgress = Object.freeze({
    built: 0,
    waiting: 0,
    failed: 0,
    noRoom: 0,
});

export const useLiveProgressStore = create<LiveProgress>(() => ({
    ...NO_LIVE_PROGRESS,
}));

export function publishLiveProgress(p: LiveProgress): void {
    const s = useLiveProgressStore.getState();
    if (
        s.built !== p.built ||
        s.waiting !== p.waiting ||
        s.failed !== p.failed ||
        s.noRoom !== p.noRoom
    )
        useLiveProgressStore.setState(p);
}

/** Every change near the playhead: built, to build, or snapping. */
export const liveTotal = (p: LiveProgress) =>
    p.built + p.waiting + p.failed + p.noRoom;

/** What a frame's changes came to (`LivePrepare`). */
export interface LiveFrame {
    /** The changes it plays that had no room: they snap in this frame. */
    noRoom: readonly string[];
    /** Every change the show plays. */
    total: number;
}

const NO_FRAME: LiveFrame = Object.freeze({ noRoom: [], total: 0 });

/** Builds the changes a frame at `showMs` and the next few counts play. */
export type LivePrepare = (showMs: number) => Promise<LiveFrame>;

let prepare: LivePrepare | null = null;

/** The performers' frame preparer, while they're drawn; null when they go. */
export function setLivePrepare(next: LivePrepare | null): void {
    prepare = next;
}

/** Waits for the changes the frame at `showMs` plays (`LivePrepare`); none when nothing builds them. */
export function prepareLiveChanges(showMs: number): Promise<LiveFrame> {
    return prepare ? prepare(showMs) : Promise.resolve(NO_FRAME);
}
