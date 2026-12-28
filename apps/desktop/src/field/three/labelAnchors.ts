/**
 * Where the labels layer anchors each label as drawn, published so what reads through React memos
 * (the order lane, which keeps its numbers off the labels) learns when a label left its usual place.
 * The layer moves anchors per frame without a React signal (a label whose caret points through it,
 * or a figure's reach, puts it on the other side of its dot). The `version` goes up only when a
 * label moved against its own spot: marchers walking with their labels in place change nothing.
 */

/** A label that moved less than this off its spot, in field units, hasn't (it's float noise) */
const MOVED = 1e-3;

export interface LabelAnchors {
    /** The anchors as last drawn (x, y per marcher, field units; never written by readers) */
    readonly current: Float64Array | null;
    /** Goes up when how far a label sits off its spot changed, or the anchors were cleared */
    readonly version: number;
    /**
     * Publish the anchors drawn for marchers standing at `spots`. Copied into buffers kept here, so
     * nothing is allocated unless how many are drawn changed.
     */
    publish(anchors: ArrayLike<number>, spots: ArrayLike<number>): void;
    /** How far marcher `i`'s label moved off its spot; nothing without anchors for them */
    movedAt(i: number): { x: number; y: number };
    /** Forget the anchors: the layer unmounted or the show changed */
    clear(): void;
    /** `listener` runs whenever `version` goes up; returns the way to stop */
    subscribe(listener: () => void): () => void;
}

export function createLabelAnchors(): LabelAnchors {
    let buffer = new Float64Array(0);
    let moved = new Float64Array(0);
    let has = false;
    let version = 0;
    const listeners = new Set<() => void>();
    const bump = () => {
        version += 1;
        listeners.forEach((l) => l());
    };
    return {
        get current() {
            return has ? buffer : null;
        },
        get version() {
            return version;
        },
        publish(anchors, spots) {
            let changed = false;
            if (buffer.length !== anchors.length) {
                // The offsets dropped here were read: forgetting one is a change
                changed = moved.some((off) => off !== 0);
                buffer = new Float64Array(anchors.length);
                moved = new Float64Array(anchors.length);
            }
            for (let i = 0; i < anchors.length; i++) {
                buffer[i] = anchors[i]!;
                const off = anchors[i]! - spots[i]!;
                if (Math.abs(off - moved[i]!) <= MOVED) continue;
                moved[i] = off;
                changed = true;
            }
            has = true;
            if (changed) bump();
        },
        movedAt(i) {
            return { x: moved[i * 2] ?? 0, y: moved[i * 2 + 1] ?? 0 };
        },
        clear() {
            if (!has) return;
            has = false;
            const any = moved.some((off) => off !== 0);
            moved.fill(0);
            if (any) bump();
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

/** Subscribing to nothing, for a field with no labels layer to read */
export const noLabelAnchorsSubscribe = () => () => {};
export const noLabelAnchorsVersion = () => 0;
