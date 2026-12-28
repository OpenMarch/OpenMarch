/**
 * The automatic quality fallback (P5.1, design.md §9): after 3 seconds below
 * 30 fps the window switches to `low` quality once, logs it, and never
 * switches back on its own. It never switches while the show plays or its
 * playhead is dragged: a decision reached then waits for that to stop
 * (`useQualityFallback.ts`).
 *
 * {@link stepQualityFallback} is the pure part. It averages the frame rate
 * over short windows, so one slow frame doesn't count, and treats a frame
 * longer than {@link MAX_COUNTED_FRAME_S} as a pause (a hidden window, a kit
 * build) rather than as slowness. A pause restarts the measurement, but a
 * decision already reached stands: only playback that has caught up
 * ({@link CAUGHT_UP_AFTER_S}) takes it back. It mutates the state it is given instead of
 * returning a new one, so calling it every frame allocates nothing.
 */

/** Below this average frame rate, a sample window counts as slow. */
export const FALLBACK_MIN_FPS = 30;
/** Seconds of consecutive slow windows before switching to `low`. */
export const FALLBACK_AFTER_S = 3;
/** Seconds of consecutive fast windows that take back a decision still waiting. */
export const CAUGHT_UP_AFTER_S = 1.5;
/** The frame rate is averaged over windows this long, in seconds. */
export const FALLBACK_SAMPLE_S = 0.5;
/**
 * A frame longer than this, in seconds, is a pause or a one-off stall, not a
 * sign of a slow GPU. It restarts the measurement.
 */
export const MAX_COUNTED_FRAME_S = 1;

export interface QualityFallbackState {
    /** Seconds in the current sample window. */
    sampleSeconds: number;
    /** Frames in the current sample window. */
    sampleFrames: number;
    /** Seconds of consecutive slow sample windows. */
    slowSeconds: number;
    /** {@link FALLBACK_AFTER_S} was reached: the switch is due, if it had to wait. */
    due: boolean;
    /** Seconds of consecutive fast sample windows since. */
    fastSeconds: number;
    /** True once the fallback has fired; it never fires again. */
    fired: boolean;
}

/** @param due - a switch is due already, from before the scene was built again */
export function createQualityFallbackState(due = false): QualityFallbackState {
    return {
        sampleSeconds: 0,
        sampleFrames: 0,
        slowSeconds: 0,
        due,
        fastSeconds: 0,
        fired: false,
    };
}

/** Starts measuring again, for example after the scene was rebuilt. A switch that is due stays due. */
export function resetQualityFallback(state: QualityFallbackState): void {
    state.sampleSeconds = 0;
    state.sampleFrames = 0;
    state.slowSeconds = 0;
    state.fastSeconds = 0;
}

/**
 * Feeds one frame's duration into the fallback.
 *
 * @param state - from {@link createQualityFallbackState}; updated in place
 * @param dtSeconds - the time since the previous frame
 * @param moving - the show plays or is dragged: only measure. `state.due` then says
 * whether the playback was too slow, until it has caught up
 * @returns true exactly once: on the frame that completes 3 seconds below
 * 30 fps. The caller then switches to `low`.
 */
export function stepQualityFallback(
    state: QualityFallbackState,
    dtSeconds: number,
    moving = false,
): boolean {
    if (state.fired) return false;
    if (!(dtSeconds > 0)) return false;
    if (dtSeconds > MAX_COUNTED_FRAME_S) {
        resetQualityFallback(state);
        return false;
    }
    state.sampleSeconds += dtSeconds;
    state.sampleFrames += 1;
    if (state.sampleSeconds < FALLBACK_SAMPLE_S) return false;

    const fps = state.sampleFrames / state.sampleSeconds;
    // The epsilons absorb rounding in the sum of sample windows.
    if (fps < FALLBACK_MIN_FPS) {
        state.slowSeconds += state.sampleSeconds;
        state.fastSeconds = 0;
        if (state.slowSeconds >= FALLBACK_AFTER_S - 1e-9) state.due = true;
    } else {
        state.slowSeconds = 0;
        state.fastSeconds += state.sampleSeconds;
        if (state.fastSeconds >= CAUGHT_UP_AFTER_S - 1e-9) state.due = false;
    }
    state.sampleSeconds = 0;
    state.sampleFrames = 0;

    if (moving || !state.due) return false;
    state.fired = true;
    return true;
}

/**
 * What the fallback does when it fires (#1091): first, when the view draws heavy imported models
 * (a level above Light, which keep a Light copy), draw those copies and measure again; only then
 * lower the whole scene's quality.
 */
export function fallbackStep(state: {
    hasHeavyModels: boolean;
    heavyModelsLightened: boolean;
}): "lightenHeavyModels" | "lowerQuality" {
    return state.hasHeavyModels && !state.heavyModelsLightened
        ? "lightenHeavyModels"
        : "lowerQuality";
}

/** Logged when the fallback's first step draws heavy imported models' Light copies (#1091) */
export const LIGHTEN_LOG_MESSAGE = `3D View: below ${FALLBACK_MIN_FPS} fps for ${FALLBACK_AFTER_S} s; drawing heavy imported models' Light copies.`;

/** The message logged (once) when the window switches to `low`. */
export const FALLBACK_LOG_MESSAGE = `3D View: below ${FALLBACK_MIN_FPS} fps for ${FALLBACK_AFTER_S} s; switched to low quality (no shadows, half crowd).`;
