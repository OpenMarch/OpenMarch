/**
 * A way for anything in the window to ask the scene to keep drawing for a
 * while: input handlers, the performers when their meshes change, the camera
 * while it eases. The scene's `DrawWhenNeeded` registers the waker; before
 * that, requests do nothing (the scene draws its first frames anyway).
 */
type Waker = (ms: number) => void;

let current: Waker | null = null;
let currentLit: Waker | null = null;

/** Registers the scene's waker (and optional lit/shadow waker); returns a remover. */
export function registerDrawWaker(waker: Waker, litWaker?: Waker): () => void {
    current = waker;
    currentLit = litWaker ?? waker;
    return () => {
        if (current === waker) current = null;
        if (currentLit === (litWaker ?? waker)) currentLit = null;
    };
}

/** Keep drawing for at least `ms` from now. */
export function requestDraw(ms: number): void {
    current?.(ms);
}

/**
 * Keep drawing AND refresh the sun shadow map for at least `ms` from now.
 * Use when async shadow-casting geometry mounts or swaps (3D marchers, props,
 * front ensemble models) while the show may be paused.
 */
export function requestLitDraw(ms: number): void {
    (currentLit ?? current)?.(ms);
}
