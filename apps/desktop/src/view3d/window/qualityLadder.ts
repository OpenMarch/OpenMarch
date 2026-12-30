/**
 * Automatic quality (docs/3d/fidelity.md §4 "Automatic mode", fork #1267
 * item 7): a ladder of quality tiers and render scales the window steps
 * along while it draws. It replaces the one-shot fallback to Low (P5.1,
 * design.md §9), whose sampler, thresholds and log line it keeps.
 *
 * - **Rungs:** `[High@1.0, High@0.75, Medium@1.0, Medium@0.75, Low@1.0,
 *   Low@0.75, Low@0.5]`, where `@x` scales the tier's pixel ratio. Every
 *   rung applies live (`qualityTiers.ts`): a step never rebuilds the scene.
 * - **Sampling:** frame rate averaged over 0.5 s windows; a frame longer
 *   than 1 s is a pause or a one-off stall (a hidden window, a shader
 *   compile), not slowness, and restarts the measurement. The caller feeds
 *   only frames that follow straight on from the last one: a paused show
 *   with a still camera draws nothing and samples nothing.
 * - **Step down** one rung after 3 s below 30 fps, or 1.5 s below 15 fps.
 * - **The target** is 60 fps, or the refresh rate of a slower display
 *   (`targetFpsFor`): a 50 Hz display never draws more than 50. Where the
 *   target minus 5 is under 30 fps (a 30 Hz display), that is what counts as
 *   slow too, or full speed there would be slow.
 * - **Step up** one rung after 20 s above the target minus 5 fps, unless the
 *   rung above is under a ceiling: stepping down from a rung blocks it for
 *   120 s, and a second step down from it blocks it for the session.
 * - **At most one change per 10 s**, except a step down right after a step
 *   down: a machine that is far too slow keeps going down on the step-down
 *   timers alone.
 * - **Never past the build** (`topRung`): a scene built for Low has a light
 *   crowd and casts no shadows, so a tier above it would only look like Low
 *   under another name. Frames fast enough to climb out save the rung above
 *   instead, and the next window is built for that one.
 * - **Held:** no step is made while the show plays (`held`), only noted
 *   (`due`, `dueUp`); the caller makes it once the show stands still
 *   (`useQualityLadder.ts`, {@link stepDownNow}, {@link stepUpNow}). Playback
 *   that has caught up for 1.5 s takes a held step down back, and one window
 *   that isn't fast a held step up; a pause doesn't.
 * - **Learned:** after 60 s on a rung without a change, the rung is saved
 *   for this computer (`qualityPreference.ts`) and the next window starts there.
 *
 * Times are seconds of counted frames, so a ceiling or the 10 s gap doesn't
 * run out while the window draws nothing. {@link stepLadder} mutates the
 * state it is given, so calling it every frame allocates nothing until it
 * returns a change.
 */
import { TIER_SETTINGS, type View3dTier } from "./qualityTiers";

export interface Rung {
    tier: View3dTier;
    /** Render scale: 0..1 of the tier's pixel ratio. */
    scale: number;
}

export const LADDER: readonly Rung[] = [
    { tier: "high", scale: 1 },
    { tier: "high", scale: 0.75 },
    { tier: "medium", scale: 1 },
    { tier: "medium", scale: 0.75 },
    { tier: "low", scale: 1 },
    { tier: "low", scale: 0.75 },
    { tier: "low", scale: 0.5 },
];

/** The rung a tier starts on: its full render scale. */
export function rungOfTier(tier: View3dTier): number {
    return LADDER.findIndex((r) => r.tier === tier && r.scale === 1);
}

export function clampRung(rung: number): number {
    return Math.max(0, Math.min(LADDER.length - 1, Math.round(rung)));
}

/** Below this average frame rate, a sample window counts as slow. */
export const FALLBACK_MIN_FPS = 30;
/** Seconds of consecutive slow windows before stepping down. */
export const FALLBACK_AFTER_S = 3;
/** Below this, a window counts as very slow. */
export const PANIC_MIN_FPS = 15;
/** Seconds of consecutive very slow windows before stepping down. */
export const PANIC_AFTER_S = 1.5;
/** Seconds of consecutive windows that aren't slow which take back a held step down. */
export const CAUGHT_UP_AFTER_S = 1.5;
/** Frame rate the window aims for: the display's, at most 60. */
export const TARGET_FPS = 60;
/** A window counts as fast above the target minus this. */
export const STEP_UP_MARGIN_FPS = 5;

/**
 * The frame rate to aim for on a display of `refreshHz`.
 *
 * @param refreshHz - as the system reports it: null when it doesn't. 59 is how
 * a 59.94 Hz display can be reported, and Windows gives 0 or 1 for "the
 * hardware's default"; both aim for {@link TARGET_FPS}.
 */
export function targetFpsFor(refreshHz: number | null): number {
    return refreshHz !== null && refreshHz >= 20 && refreshHz < 59
        ? refreshHz
        : TARGET_FPS;
}

/** Below this average frame rate, a window counts as slow at `targetFps`. */
const slowBelow = (targetFps: number) =>
    Math.min(FALLBACK_MIN_FPS, targetFps - STEP_UP_MARGIN_FPS);
/** Seconds of consecutive fast windows before stepping up. */
export const STEP_UP_AFTER_S = 20;
/** How long a rung stepped down from stays blocked, s. */
export const CEILING_S = 120;
/** The least time between two changes, s (but see the module comment). */
export const MIN_CHANGE_GAP_S = 10;
/** Seconds on one rung before it is saved as this computer's. */
export const LEARN_AFTER_S = 60;
/** The frame rate is averaged over windows this long, in seconds. */
export const FALLBACK_SAMPLE_S = 0.5;
/**
 * A frame longer than this, in seconds, is a pause or a one-off stall, not a
 * sign of a slow GPU. It restarts the measurement.
 */
export const MAX_COUNTED_FRAME_S = 1;

export interface LadderState {
    rung: number;
    /** The highest rung the scene is built for. */
    topRung: number;
    /** False on software WebGL: it only ever steps down. */
    canStepUp: boolean;
    /** Seconds of counted frames since the ladder started. */
    clock: number;
    sampleSeconds: number;
    sampleFrames: number;
    slowSeconds: number;
    verySlowSeconds: number;
    fastSeconds: number;
    /** Seconds of consecutive windows that aren't slow. */
    okSeconds: number;
    /** A step down is held (`LadderOptions.held`): it stands through a reset of the sampling. */
    due: boolean;
    /** The same for a step up. */
    dueUp: boolean;
    /** The frame rate that asked for the held step. */
    heldFps: number;
    /** `clock` at the last change, or -Infinity before one. */
    changedAt: number;
    lastChange: "down" | "up" | null;
    /** Rung -> `clock` until which it is blocked (Infinity: the session). */
    blockedUntil: Map<number, number>;
    /** Rung -> how many times the ladder stepped down from it. */
    downsFrom: Map<number, number>;
    /** Seconds on this rung since it was reached or last learned. */
    stableSeconds: number;
    /** The rung was saved since the last change. */
    learned: boolean;
    /** The rung above `topRung` was saved since the last change. */
    outgrown: boolean;
}

export function createLadderState(
    rung: number,
    {
        canStepUp = true,
        due = false,
        topRung = 0,
    }: { canStepUp?: boolean; due?: boolean; topRung?: number } = {},
): LadderState {
    return {
        rung: clampRung(rung),
        topRung,
        canStepUp,
        clock: 0,
        sampleSeconds: 0,
        sampleFrames: 0,
        slowSeconds: 0,
        verySlowSeconds: 0,
        fastSeconds: 0,
        okSeconds: 0,
        due,
        dueUp: false,
        heldFps: 0,
        changedAt: -Infinity,
        lastChange: null,
        blockedUntil: new Map(),
        downsFrom: new Map(),
        stableSeconds: 0,
        learned: false,
        outgrown: false,
    };
}

/** Starts measuring again, for example after the scene was rebuilt. A held step stays due. */
export function resetLadderSampling(state: LadderState): void {
    state.sampleSeconds = 0;
    state.sampleFrames = 0;
    state.slowSeconds = 0;
    state.verySlowSeconds = 0;
    state.fastSeconds = 0;
    state.okSeconds = 0;
}

export type LadderEvent =
    | {
          kind: "down" | "up";
          from: number;
          to: number;
          /** What triggered it. */
          reason: "slow" | "verySlow" | "fast";
          fps: number;
      }
    | { kind: "learn"; rung: number };

export interface LadderOptions {
    /** From {@link targetFpsFor}; default 60. */
    targetFps?: number;
    /**
     * Called before a step down. Returns true when it did something else
     * that may help (heavy imported models drew their Light copies, #1091):
     * the ladder then measures again instead of stepping.
     */
    beforeStepDown?: () => boolean;
    /** Steps have to wait, as the show plays: they are then `due` or `dueUp`. */
    held?: boolean;
}

/** Whether `rung` is blocked by a ceiling at `clock`. */
export function isBlocked(state: LadderState, rung: number): boolean {
    return (state.blockedUntil.get(rung) ?? -Infinity) > state.clock;
}

function change(
    state: LadderState,
    to: number,
    reason: "slow" | "verySlow" | "fast",
    fps: number,
): Extract<LadderEvent, { kind: "down" | "up" }> {
    const from = state.rung;
    const kind = to > from ? "down" : "up";
    if (kind === "down") {
        const downs = (state.downsFrom.get(from) ?? 0) + 1;
        state.downsFrom.set(from, downs);
        state.blockedUntil.set(
            from,
            downs >= 2 ? Infinity : state.clock + CEILING_S,
        );
    }
    state.rung = to;
    state.changedAt = state.clock;
    state.lastChange = kind;
    state.stableSeconds = 0;
    state.learned = false;
    state.outgrown = false;
    state.due = false;
    state.dueUp = false;
    resetLadderSampling(state);
    return { kind, from, to, reason, fps };
}

/**
 * Feeds one frame's duration into the ladder.
 *
 * @param state - from {@link createLadderState}; updated in place
 * @param dtSeconds - the time since the previous frame, which must have
 * asked for this one straight away (not a frame after a pause)
 * @returns a step to apply (`down`/`up`, with the new rung), a rung to save
 * (`learn`), or null
 */
export function stepLadder(
    state: LadderState,
    dtSeconds: number,
    options: LadderOptions = {},
): LadderEvent | null {
    if (!(dtSeconds > 0)) return null;
    if (dtSeconds > MAX_COUNTED_FRAME_S) {
        resetLadderSampling(state);
        return null;
    }
    state.clock += dtSeconds;
    state.stableSeconds += dtSeconds;
    state.sampleSeconds += dtSeconds;
    state.sampleFrames += 1;
    if (state.sampleSeconds < FALLBACK_SAMPLE_S) return null;

    const window = state.sampleSeconds;
    const fps = state.sampleFrames / window;
    state.sampleSeconds = 0;
    state.sampleFrames = 0;
    const target = options.targetFps ?? TARGET_FPS;
    const slow = fps < slowBelow(target);
    state.slowSeconds = slow ? state.slowSeconds + window : 0;
    state.verySlowSeconds =
        fps < PANIC_MIN_FPS ? state.verySlowSeconds + window : 0;
    state.fastSeconds =
        fps > target - STEP_UP_MARGIN_FPS ? state.fastSeconds + window : 0;

    if (state.fastSeconds === 0) state.dueUp = false;
    state.okSeconds = slow ? 0 : state.okSeconds + window;

    // The epsilon absorbs rounding in the sum of sample windows.
    const eps = 1e-9;
    if (state.okSeconds >= CAUGHT_UP_AFTER_S - eps) state.due = false;
    const sinceChange = state.clock - state.changedAt;
    const reason =
        state.verySlowSeconds >= PANIC_AFTER_S - eps
            ? "verySlow"
            : state.slowSeconds >= FALLBACK_AFTER_S - eps
              ? "slow"
              : null;
    if (reason && state.rung < LADDER.length - 1) {
        const mayStep =
            state.lastChange === "down" ||
            sinceChange >= MIN_CHANGE_GAP_S - eps;
        if (mayStep) {
            if (options.held) {
                state.due = true;
                state.heldFps = fps;
                return null;
            }
            if (options.beforeStepDown?.()) {
                resetLadderSampling(state);
                return null;
            }
            return change(state, state.rung + 1, reason, fps);
        }
    }
    const fastEnough =
        state.canStepUp &&
        state.rung > 0 &&
        state.fastSeconds >= STEP_UP_AFTER_S - eps &&
        sinceChange >= MIN_CHANGE_GAP_S - eps &&
        !isBlocked(state, state.rung - 1);
    if (fastEnough && state.rung <= state.topRung) {
        if (state.outgrown) return null;
        state.outgrown = true;
        return { kind: "learn", rung: state.rung - 1 };
    }
    if (fastEnough && !options.held)
        return change(state, state.rung - 1, "fast", fps);
    if (fastEnough) {
        state.dueUp = true;
        state.heldFps = fps;
    }

    if (
        !state.learned &&
        !state.outgrown &&
        state.stableSeconds >= LEARN_AFTER_S - eps
    ) {
        state.learned = true;
        return { kind: "learn", rung: state.rung };
    }
    return null;
}

/** Makes the step down that was held (`due`): null on the lowest rung. */
export function stepDownNow(
    state: LadderState,
): Extract<LadderEvent, { kind: "down" | "up" }> | null {
    if (state.rung >= LADDER.length - 1) {
        state.due = false;
        return null;
    }
    return change(state, state.rung + 1, "slow", state.heldFps);
}

/** Makes the step up that was held (`dueUp`): null when none is. */
export function stepUpNow(
    state: LadderState,
): Extract<LadderEvent, { kind: "down" | "up" }> | null {
    if (!state.dueUp) return null;
    return change(state, state.rung - 1, "fast", state.heldFps);
}

/** "High, 75%" style label for logs. */
export function rungLabel(rung: number): string {
    const r = LADDER[clampRung(rung)];
    const name = r.tier[0].toUpperCase() + r.tier.slice(1);
    return `${name} ${Math.round(r.scale * 100)}%`;
}

/** The line logged for each step (design.md §9 asks for a log line). */
export function ladderLogMessage(
    event: Extract<LadderEvent, { kind: "down" | "up" }>,
    targetFps = TARGET_FPS,
): string {
    const why =
        event.reason === "fast"
            ? `above ${targetFps - STEP_UP_MARGIN_FPS} fps for ${STEP_UP_AFTER_S} s`
            : event.reason === "verySlow"
              ? `below ${PANIC_MIN_FPS} fps for ${PANIC_AFTER_S} s`
              : `below ${slowBelow(targetFps)} fps for ${FALLBACK_AFTER_S} s`;
    const shadows = (r: number) =>
        TIER_SETTINGS[LADDER[r].tier].shadows ? "" : " (no sun shadows)";
    return `3D View: ${why}; ${rungLabel(event.from)} -> ${rungLabel(event.to)}${shadows(event.to)}.`;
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
