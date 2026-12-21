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

/**
 * Whether each frame followed straight on from the one before: `DrawWhenNeeded`
 * notes, every frame, whether it asked for the next frame at once (`noteChained`).
 * A frame after a pause, a battery cap's wait or a wake-up is not a measure of
 * how fast the GPU draws, so Automatic quality counts only chained frames
 * (`followsChained`). A paused show with a still camera draws nothing, so it
 * samples nothing either.
 */
const chain = { frame: Number.NaN, asked: false, askedBefore: false };

/**
 * `DrawWhenNeeded`, every frame: whether it asked for the next frame at once.
 * `frame` identifies the frame (React Three Fiber's clock time, the same for
 * every `useFrame` of one frame).
 */
export function noteChained(frame: number, askedNextAtOnce: boolean): void {
    if (chain.frame !== frame) chain.askedBefore = chain.asked;
    chain.frame = frame;
    chain.asked = askedNextAtOnce;
}

/** Whether frame `frame` was asked for at once by the frame before it. */
export function followsChained(frame: number): boolean {
    return chain.frame === frame ? chain.askedBefore : chain.asked;
}
