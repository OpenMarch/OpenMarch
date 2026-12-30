/**
 * When the 3D View draws (docs/3d/fidelity.md, P7.2): only while something
 * moves, and at a capped frame rate on battery, except while the show plays.
 * A paused show with a still camera draws nothing, which is most of the
 * battery the window can save. Playback isn't capped: beside the 2D field,
 * which draws at the display's rate, a capped 3D View looks out of step
 * (fork #1377).
 *
 * Pure: the scene's `DrawWhenNeeded` feeds it the time and what is moving,
 * and turns its answer into `invalidate()` calls.
 */

/** Frame cap on battery power. */
export const BATTERY_FPS = 30;

/**
 * Wake this much before the cap's next frame is due (ms). `invalidate()` draws
 * on the next display frame, so a timer that fires right on time misses that
 * frame and lands one later (50 ms apart at 60 Hz, 20 fps). Waking early lets
 * the display frame line it up.
 */
export const FRAME_SLACK_MS = 6;

export interface DrawState {
    /** Keep drawing until this time (ms), whatever moves. */
    awakeUntil: number;
    /** When the last frame was drawn (ms), or null before the first. */
    lastFrameMs: number | null;
}

export function createDrawState(): DrawState {
    return { awakeUntil: 0, lastFrameMs: null };
}

/** Keeps drawing for `ms` from `now`, for a change whose effect plays out over time. */
export function wake(state: DrawState, now: number, ms: number): void {
    state.awakeUntil = Math.max(state.awakeUntil, now + ms);
}

export function noteFrame(state: DrawState, now: number): void {
    state.lastFrameMs = now;
}

/**
 * True while the battery frame cap holds the frame rate down: on battery,
 * unless the show is playing.
 */
export function frameCapped(onBattery: boolean, playing: boolean): boolean {
    return onBattery && !playing;
}

export interface DrawInputs {
    /** Something animates continuously: playback, a camera move. */
    moving: boolean;
    onBattery: boolean;
    /** The show is playing: draws at the display's rate even on battery. */
    playing: boolean;
}

/**
 * How long to wait before the next frame: 0 for the next display frame, a
 * delay in ms to hold a frame cap, or null to stop drawing until woken.
 */
export function nextFrameDelay(
    state: DrawState,
    now: number,
    inputs: DrawInputs,
): number | null {
    const active = inputs.moving || now < state.awakeUntil;
    if (!active) return null;
    if (
        !frameCapped(inputs.onBattery, inputs.playing) ||
        state.lastFrameMs === null
    )
        return 0;
    const wait =
        1000 / BATTERY_FPS - (now - state.lastFrameMs) - FRAME_SLACK_MS;
    return wait > 0 ? wait : 0;
}

/**
 * Shadows: the sun's shadow camera is fixed on the field, so a camera move
 * never changes the shadow map. It is redrawn only for a while after a
 * change to what casts or lights (kit, lighting, quality, a show edit or a
 * clock change) and while the show plays, instead of every frame.
 */
export const SHADOW_REFRESH_MS = 4000;

export interface ShadowState {
    /** Redraw the shadow map on frames before this time (ms). */
    refreshUntil: number;
}

export function createShadowState(): ShadowState {
    return { refreshUntil: 0 };
}

export function refreshShadows(
    state: ShadowState,
    now: number,
    ms: number,
): void {
    state.refreshUntil = Math.max(state.refreshUntil, now + ms);
}

export function shadowsNeedUpdate(state: ShadowState, now: number): boolean {
    return now < state.refreshUntil;
}

/** The editor sync fields that matter for shadows (`view3dSyncStore`). */
export interface SyncCasterFields {
    clock: unknown;
    hiddenItemIds: unknown;
    selection: { selectedPageId: number | null };
}

/**
 * True when an editor sync change can move or change what casts: the clock
 * (performers move), hidden props, or the selected page (its appearances).
 * Selecting marchers only redraws their rings, and the 2D field's camera
 * fields only move the view, so neither redraws the shadow map.
 */
export function syncMovesCasters(
    next: SyncCasterFields,
    prev: SyncCasterFields,
): boolean {
    return (
        next.clock !== prev.clock ||
        next.hiddenItemIds !== prev.hiddenItemIds ||
        next.selection.selectedPageId !== prev.selection.selectedPageId
    );
}

/**
 * Scene store fields that only move or list cameras: a change to them draws,
 * but nothing that casts or lights changed, so the shadow map stays. Editing
 * a camera's settings changes them on every save, and redrawing the shadows
 * every frame after each one dropped slower machines to low quality.
 */
const UNLIT_SCENE_FIELDS: ReadonlySet<string> = new Set([
    "cameras",
    "camerasCustomized",
    "savedCameras",
    "focus",
    "onBattery",
    "controlScheme",
    "qualityMode",
    "autoLowered",
    // Automatic's rung and render scale: the tier, which changes shadows,
    // changes with them when it changes.
    "rung",
    "renderScale",
    "fallbackDue",
    "loading",
]);

/**
 * Scene store fields that only affect DOM overlays (e.g. loading pill, input
 * scheme): changing them alters nothing on the WebGL canvas, so the renderer
 * doesn't need to wake up at all.
 */
const OVERLAY_ONLY_FIELDS: ReadonlySet<string> = new Set([
    "loading",
    "fallbackDue",
    "controlScheme",
]);

/** True when only DOM-overlay fields changed and no WebGL redraw is needed. */
export function onlyOverlayChanged(next: object, prev: object): boolean {
    const a = next as Record<string, unknown>;
    const b = prev as Record<string, unknown>;
    return Object.keys(a).every(
        (key) => a[key] === b[key] || OVERLAY_ONLY_FIELDS.has(key),
    );
}

/** True when only fields that don't touch shadows changed. */
export function onlyUnlitChanged(next: object, prev: object): boolean {
    const a = next as Record<string, unknown>;
    const b = prev as Record<string, unknown>;
    return Object.keys(a).every(
        (key) => a[key] === b[key] || UNLIT_SCENE_FIELDS.has(key),
    );
}
