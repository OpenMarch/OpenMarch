/**
 * The 3D View sync contract (ADR 0010 D-4, docs/3d/design.md §7).
 *
 * The editor is the only writer. It publishes the clock, the selection and
 * query invalidations; main relays them to the 3D View window without
 * reading them. The window asks for venue changes, which the editor validates
 * and writes.
 *
 * Plain TypeScript only: the preloads import these types, and the window and
 * the editor share the pure helpers.
 */
import { isPropHidden } from "../../items/propViewSettings";

/** Editor → window. Hard-coded channel names; main relays only these. */
export const VIEW3D_CLOCK_CHANNEL = "view3d:clock";
export const VIEW3D_SELECTION_CHANNEL = "view3d:selection";
export const VIEW3D_INVALIDATE_CHANNEL = "view3d:invalidate";
/**
 * The props hidden on the field (the Props panel's "Hide on the field", a
 * local UI setting, not show data), which the window doesn't draw either.
 */
export const VIEW3D_HIDDEN_PROPS_CHANNEL = "view3d:hidden-props";
/** Main → editor: whether a 3D View window is open (a boolean push). */
export const VIEW3D_WINDOW_STATE_CHANNEL = "view3d:window-state";
/**
 * Editor → main, `invoke`: whether a 3D View window is open now. A reloaded
 * editor asks, since main pushes the window state only when it changes.
 */
export const VIEW3D_IS_OPEN_CHANNEL = "view3d:is-open";
/** Window → main → editor: the window is ready for a fresh clock and selection. */
export const VIEW3D_HELLO_CHANNEL = "view3d:hello";
/** Window → main → editor: `{ settings }` or `{ cameras }` for the editor to validate and write. */
export const VIEW3D_VENUE_CHANGE_REQUEST_CHANNEL =
    "view3d:venue-change-request";
/**
 * Window → main → editor: `{ action }`, a playback action for the editor to
 * run as if its own button or shortcut were used. The editor stays the only
 * owner of the clock; the window sees the result in the next `clock`.
 */
export const VIEW3D_PLAYBACK_REQUEST_CHANNEL = "view3d:playback-request";
/**
 * Window → main → editor: where the 3D View's camera is and what it sees
 * (`View3dCameraPose`), so the 2D field can show it. Sent when the camera
 * moves (at most 10 times a second) and once a second while it stands still.
 * Display only: the editor writes nothing from it.
 */
export const VIEW3D_CAMERA_CHANNEL = "view3d:camera";

/**
 * Editor → window: whether the 2D field shows the 3D View's camera
 * (`View3dCameraWanted`). The window sends `view3d:camera` only while it does.
 * Sent when the View setting changes and after every hello.
 */
export const VIEW3D_CAMERA_WANTED_CHANNEL = "view3d:camera-wanted";

/**
 * Editor → window: put the camera here (`View3dCameraMove`), as the viewer
 * drags it on the 2D field. A free view, like an orbit: it ends following a
 * performer and the Director. Camera only: nothing is written to the show.
 */
export const VIEW3D_CAMERA_MOVE_CHANNEL = "view3d:camera-move";

/**
 * Editor → window: Preview's Director Mode (`View3dDirector`, fork #1519). While it is on, the
 * window's view follows the Cameras lane, or looks through the camera Preview picked while paused.
 * Sent when it changes and after every hello.
 */
export const VIEW3D_DIRECTOR_CHANNEL = "view3d:director";

/**
 * The app setting (`settings:get` and `settings:set`) that opens the 3D View
 * whenever the editor opens a show. A boolean; missing means off.
 */
export const VIEW3D_AUTO_OPEN_SETTING = "view3dAutoOpen";

/**
 * The window's resolver query (`view3dResolverQueryOptions`). Timeline edits
 * don't invalidate queries in the editor (its resolver follows the change
 * log), so the editor sends an invalidation of this key after every committed
 * timeline change.
 */
export const VIEW3D_TIMELINE_QUERY_KEY = ["view3d_timeline"] as const;

/**
 * The window's query of the Held holds that carry a style (ADR 0015 D-5,
 * `useHoldStyles`). Held marks aren't in the change log and no editor query
 * reads them, so the editor sends an invalidation of this key whenever the
 * timeline's display version changes: after every edit, undo or redo that
 * touched them.
 */
export const VIEW3D_HOLD_STYLES_QUERY_KEY = ["view3d_hold_styles"] as const;

/**
 * Editor → window: how storing a uniform pack the window sent went (fork #1257), so the window
 * says the band wears it only once it's stored, and says so when it couldn't be.
 */
export const VIEW3D_UNIFORM_PACK_RESULT_CHANNEL = "view3d:uniform-pack-result";

export interface View3dUniformPackResult {
    /** The `id` the window's request carried */
    id: string;
    ok: boolean;
    /** When stored: the value now in `uniformArtwork` */
    value?: string;
    /**
     * An item edit (fork #1258): the undo entry its burst extends (getLatestUndoEntryToken), for
     * the next save of the same burst to send back as `amend`
     */
    token?: string | null;
    /**
     * Not stored, on purpose: the venue no longer names the pack the edit started from (Undo, or
     * another uniform picked while it saved), so the edit was dropped
     */
    superseded?: boolean;
}

/** The channels the editor publishes and the window may listen to. */
export const VIEW3D_PUBLISH_CHANNELS = [
    VIEW3D_CLOCK_CHANNEL,
    VIEW3D_SELECTION_CHANNEL,
    VIEW3D_INVALIDATE_CHANNEL,
    VIEW3D_HIDDEN_PROPS_CHANNEL,
    VIEW3D_CAMERA_WANTED_CHANNEL,
    VIEW3D_CAMERA_MOVE_CHANNEL,
    VIEW3D_DIRECTOR_CHANNEL,
    VIEW3D_UNIFORM_PACK_RESULT_CHANNEL,
] as const;
export type View3dPublishChannel = (typeof VIEW3D_PUBLISH_CHANNELS)[number];

export interface View3dClock {
    /** Increases with every clock the editor sends. Older ones are ignored. */
    seq: number;
    playing: boolean;
    /** Show time at `anchorWallMs`, in milliseconds. */
    anchorShowMs: number;
    /** The system clock (`wallNowMs`) in the editor when sent. */
    anchorWallMs: number;
    /** Show milliseconds per wall millisecond while playing. */
    rate: number;
    /**
     * The playback speed playing in the editor, a held speed key included,
     * paused too. `rate` follows it once the audio does.
     */
    speed: number;
    /** The playback speed chosen in the editor, without a held key */
    chosenSpeed: number;
    /** Play loops (looping is on, or a move is isolated), for Play's tooltip */
    playLoops: boolean;
    /** The playhead or the start flag is being dragged. Missing from an older editor tab. */
    scrubbing?: boolean;
}

export interface View3dSelection {
    selectedPageId: number | null;
    selectedMarcherIds: number[];
}

export interface View3dHiddenProps {
    /** `items.id` of each prop hidden on the field, ascending */
    hiddenItemIds: number[];
}

/** The hidden props payload: the open show's hidden `items.id`. */
export function hiddenPropsOf(
    hiddenPropIds: Readonly<Record<string, boolean>>,
    items: readonly { id: number; created_at: string }[],
): View3dHiddenProps {
    return {
        hiddenItemIds: items
            .filter((item) => isPropHidden(hiddenPropIds, item))
            .map((item) => item.id)
            .sort((a, b) => a - b),
    };
}

export interface View3dInvalidate {
    /** Query keys to invalidate. `[[]]` means everything. */
    queryKeys: unknown[][];
}

/**
 * The window asks the editor to store venue settings (with undo), or the
 * show's camera lists (without undo). One of the two is set.
 */
export interface View3dVenueChangeRequest {
    /** Unchecked: the editor validates it against the venue schema. */
    settings?: unknown;
    /**
     * With `settings`: the band's uniform fields the window's venue had when the pick was made
     * (`VenuePickBase`, unchecked). The editor rebases the pick on the venue it holds
     * (`pickOnStoredUniform`), so a window behind an item edit's save can't write back a
     * version of the uniform the save replaced.
     */
    base?: unknown;
    /** Unchecked: the editor validates it against `showCamerasSchema`. */
    cameras?: unknown;
    /**
     * Director Mode on or off, from the 3D View's camera menu (fork #1519; a boolean,
     * unchecked). On also switches the editor to Preview, where Director Mode lives.
     */
    director?: unknown;
    /**
     * A cut to this camera at the playhead, from the 3D View's Director Mode banner (a camera
     * id, unchecked). The editor adds it as Preview's Cut here does.
     */
    cut?: unknown;
    /**
     * A silk Artwork import (unchecked: the editor validates it against
     * `silkArtworkImportSchema`), or null to remove the show's Artwork
     * (fork #973). The editor stores it with history.
     */
    silkArtwork?: unknown;
    /**
     * A uniform pack file to store and dress the band in (fork #1257), as
     * `{ id: string, bytes: Uint8Array }`, plus for an item edit (fork #1258) `versionOf` (the
     * uniform asset it is a version of), `expect` (the value the venue must still name, or
     * nothing is stored) and `amend` (the token of the undo entry its editing burst extends). Unchecked: the editor reads the bytes in the uniform
     * pack worker. Stored as a show asset; pointing the band at it is undoable. The editor answers
     * on `VIEW3D_UNIFORM_PACK_RESULT_CHANNEL` with the same `id`.
     */
    uniformPack?: unknown;
}

/**
 * Window → main, `invoke`: the window's only settings calls, to read and answer the "open on
 * launch" question (`VIEW3D_AUTO_OPEN_SETTING`, ADR 0010 amendment 2026-11-01). Main checks the
 * sender and the value.
 */
export const VIEW3D_AUTO_OPEN_CHANNELS = {
    get: "view3d:auto-open-get",
    set: "view3d:auto-open-set",
} as const;

/**
 * Window → main, `invoke`: the refresh rate (Hz) of the display the window is on, or null when
 * the system doesn't say, for Automatic quality (ADR 0010 amendment 2026-12-28). Main checks the
 * sender.
 */
export const VIEW3D_REFRESH_RATE_CHANNEL = "view3d:refresh-rate";

/**
 * The playback actions the window may ask for. Each is the name of the
 * editor's registered action (`RegisteredActionsEnum`) with the same effect.
 */
export const VIEW3D_PLAYBACK_ACTIONS = [
    "playPause",
    "playPage",
    "previousPage",
    "nextPage",
    "firstPage",
    "lastPage",
    "previousBeat",
    "nextBeat",
    "holdFasterPlayback",
    "holdSlowerPlayback",
    "nextPlaybackSpeed",
    "previousPlaybackSpeed",
    "resetPlaybackSpeed",
] as const;
export type View3dPlaybackAction = (typeof VIEW3D_PLAYBACK_ACTIONS)[number];

export interface View3dPlaybackRequest {
    /** Unchecked: the editor runs it only if it's a `View3dPlaybackAction`. */
    action: unknown;
    /**
     * True when the key that ran a held action (a playback speed key) is let
     * go. The editor ends the hold.
     */
    release?: unknown;
    /** With `VIEW3D_SET_SPEED` as the action: the speed to choose */
    speed?: unknown;
}

/**
 * The playback request that chooses a speed (the speed button's slider and
 * chips), which no editor action does.
 */
export const VIEW3D_SET_SPEED = "setPlaybackSpeed";

/**
 * The playback request that pauses a show that plays, where it is, and never
 * starts one. `playPage` would, if the show had just stopped by itself.
 */
export const VIEW3D_PAUSE = "pausePlayback";

export function isView3dPlaybackAction(
    value: unknown,
): value is View3dPlaybackAction {
    return (VIEW3D_PLAYBACK_ACTIONS as readonly unknown[]).includes(value);
}

export interface View3dPayloads {
    [VIEW3D_CLOCK_CHANNEL]: View3dClock;
    [VIEW3D_SELECTION_CHANNEL]: View3dSelection;
    [VIEW3D_INVALIDATE_CHANNEL]: View3dInvalidate;
    [VIEW3D_HIDDEN_PROPS_CHANNEL]: View3dHiddenProps;
    [VIEW3D_CAMERA_WANTED_CHANNEL]: View3dCameraWanted;
    [VIEW3D_CAMERA_MOVE_CHANNEL]: View3dCameraMove;
    [VIEW3D_DIRECTOR_CHANNEL]: View3dDirector;
    [VIEW3D_UNIFORM_PACK_RESULT_CHANNEL]: View3dUniformPackResult;
}

/**
 * The system clock, the only one two windows share. `performance.timeOrigin +
 * performance.now()` isn't: each page reads the system clock once, as it loads,
 * then counts on a timer that stops while a Mac or Linux computer sleeps, so
 * pages loaded before and after a sleep disagree by its length (#1338).
 *
 * It jumps when it is corrected, so compare it across windows and time what
 * happens within one with `performance.now()`.
 */
export function wallNowMs(): number {
    return Date.now();
}

/**
 * The oldest a clock can be when the window reads it: the editor sends one
 * every second while playing, so after a stall the newest is about that old.
 */
const MAX_CLOCK_AGE_MS = 1500;
/** The furthest ahead a clock can start: the web preview schedules its music a moment ahead. */
const MAX_CLOCK_LEAD_MS = 250;

/**
 * How long ago `clock` was sent, when it is read at `nowWallMs`: negative if it
 * starts later. An age that can't be right means the windows' system times
 * differ (one was corrected in between), so the clock counts as just sent.
 */
export function clockAgeMs(clock: View3dClock, nowWallMs: number): number {
    const age = nowWallMs - clock.anchorWallMs;
    return age >= -MAX_CLOCK_LEAD_MS && age <= MAX_CLOCK_AGE_MS ? age : 0;
}

/**
 * The show time, in milliseconds, `elapsedMs` after the clock was sent.
 *
 * Paused, it's the anchor. Playing, it advances from the anchor at `rate`.
 * Before the anchor it holds there rather than running backwards.
 */
export function showTimeAt(clock: View3dClock, elapsedMs: number): number {
    if (!clock.playing) return clock.anchorShowMs;
    return clock.anchorShowMs + Math.max(0, elapsedMs) * clock.rate;
}

/**
 * The clock to keep when `incoming` arrives: it replaces `current` only if
 * its `seq` is newer, so a late message can't rewind the window.
 */
export function newerClock(
    current: View3dClock | null,
    incoming: View3dClock,
): View3dClock {
    if (current && incoming.seq <= current.seq) return current;
    return incoming;
}

const isFiniteNumber = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

/** Main doesn't check payloads, so the window does. */
export function isView3dClock(value: unknown): value is View3dClock {
    return (
        isRecord(value) &&
        isFiniteNumber(value.seq) &&
        typeof value.playing === "boolean" &&
        isFiniteNumber(value.anchorShowMs) &&
        isFiniteNumber(value.anchorWallMs) &&
        isFiniteNumber(value.rate) &&
        isFiniteNumber(value.speed) &&
        isFiniteNumber(value.chosenSpeed) &&
        typeof value.playLoops === "boolean" &&
        (value.scrubbing === undefined || typeof value.scrubbing === "boolean")
    );
}

export function isView3dSelection(value: unknown): value is View3dSelection {
    return (
        isRecord(value) &&
        (value.selectedPageId === null ||
            isFiniteNumber(value.selectedPageId)) &&
        Array.isArray(value.selectedMarcherIds) &&
        value.selectedMarcherIds.every(isFiniteNumber)
    );
}

export function isView3dInvalidate(value: unknown): value is View3dInvalidate {
    return (
        isRecord(value) &&
        Array.isArray(value.queryKeys) &&
        value.queryKeys.every((key) => Array.isArray(key))
    );
}

export function isView3dHiddenProps(
    value: unknown,
): value is View3dHiddenProps {
    return (
        isRecord(value) &&
        Array.isArray(value.hiddenItemIds) &&
        value.hiddenItemIds.every(isFiniteNumber)
    );
}

/** The 3D View's camera, in world meters (`packages/core` `world.ts`). */
export interface View3dCameraPose {
    /** Camera position: x across the field, y up, z toward the audience. */
    position: [number, number, number];
    /** Unit view direction, in the same axes. */
    direction: [number, number, number];
    /**
     * Vertical field of view, in degrees. With the Human eye lens, that of a
     * plain camera as wide, side to side, as the picture.
     */
    fov: number;
    /** Width over height of the view. */
    aspect: number;
}

const finiteTriple = (value: unknown): value is [number, number, number] =>
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n));

/** The pose in an unchecked payload, or null when it isn't one. */
export function parseCameraPose(value: unknown): View3dCameraPose | null {
    if (typeof value !== "object" || value === null) return null;
    const { position, direction, fov, aspect } = value as Record<
        string,
        unknown
    >;
    if (!finiteTriple(position) || !finiteTriple(direction)) return null;
    if (typeof fov !== "number" || !(fov > 0 && fov < 180)) return null;
    if (typeof aspect !== "number" || !(aspect > 0 && Number.isFinite(aspect)))
        return null;
    return {
        position: [...position],
        direction: [...direction],
        fov,
        aspect,
    };
}

export interface View3dCameraWanted {
    wanted: boolean;
}

export function isView3dCameraWanted(
    value: unknown,
): value is View3dCameraWanted {
    return (
        typeof value === "object" &&
        value !== null &&
        typeof (value as { wanted?: unknown }).wanted === "boolean"
    );
}

/** Preview's Director Mode, and the camera it looks through while paused (or null). */
export interface View3dDirector {
    on: boolean;
    look: string | null;
    /** The transition pointed at in a cut's menu, played on a loop (`previewLoop.ts`) */
    preview?: {
        cutId: number;
        transition: string;
        durationMs: number;
    } | null;
    /**
     * Why a cut can't go in at the playhead now (null when it can): `playhead` for any camera,
     * `look` for the camera looked through (it may already be on air there). The 3D View's
     * banner greys its Cut here with it.
     */
    cutBlocked: { playhead: string | null; look: string | null };
}

const isReason = (value: unknown) =>
    value === null || typeof value === "string";

export function isView3dDirector(value: unknown): value is View3dDirector {
    if (typeof value !== "object" || value === null) return false;
    const { on, look, preview, cutBlocked } = value as {
        on?: unknown;
        look?: unknown;
        preview?: unknown;
        cutBlocked?: { playhead?: unknown; look?: unknown } | null;
    };
    const p = preview as
        | { cutId?: unknown; transition?: unknown; durationMs?: unknown }
        | null
        | undefined;
    return (
        typeof on === "boolean" &&
        isReason(look) &&
        typeof cutBlocked === "object" &&
        cutBlocked !== null &&
        isReason(cutBlocked.playhead) &&
        isReason(cutBlocked.look) &&
        (p === undefined ||
            p === null ||
            (typeof p.cutId === "number" &&
                typeof p.transition === "string" &&
                typeof p.durationMs === "number"))
    );
}

/** Where the 2D field puts the 3D View's camera, in world meters. */
export interface View3dCameraMove {
    position: [number, number, number];
    /** The point it looks at. */
    target: [number, number, number];
}

/** The move in an unchecked payload, or null when it isn't one. */
export function parseCameraMove(value: unknown): View3dCameraMove | null {
    if (typeof value !== "object" || value === null) return null;
    const { position, target } = value as Record<string, unknown>;
    if (!finiteTriple(position) || !finiteTriple(target)) return null;
    // Looking from a point at itself has no direction
    if (position.every((n, i) => Math.abs(n - target[i]) < 1e-6)) return null;
    return { position: [...position], target: [...target] };
}
