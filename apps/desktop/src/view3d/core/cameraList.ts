// cspell:ignore Panini
/**
 * The show's own camera lists (ADR 0010 D-5).
 *
 * Each kit ships default cameras (`KitResult.cameras`). A show can replace a
 * kit's list with its own: keep, rename, reorder or remove the defaults, and
 * add saved views. Lists are stored per kit in the show's `view3d_cameras`
 * row, so switching venues and back keeps each venue's list, and a kit with
 * no list uses its defaults ("Reset to defaults" removes the list). That row
 * is not in the undo history.
 *
 * - A `kit` entry points at one of the kit's defaults by id, with an optional
 *   name. Its position comes from the kit, so it still fits when the field's
 *   size changes. Entries the kit no longer has are skipped.
 * - A `view` entry is a snapshot of the view: the eye, the point it looks
 *   at and the field of view, in world meters and degrees, with an optional
 *   roll (the picture tilted about the line of sight). A view can instead
 *   follow a performer (`follow`): from behind them, or out of their eyes.
 *   Then the camera goes to them and keeps up as they move, and its
 *   position and look-at point are only where it was saved. A view can
 *   also focus (`focus`): what is sharp, and the lens's f-number, which
 *   sets how soft everything nearer and farther gets.
 * - Either kind may carry a lens type, `lens`: "eye" (Human eye: wide, like
 *   a person's own eyes, through a Panini lens) or "camera" (the
 *   photo-matched framing). It is stored only when the user picks one;
 *   without it the type is automatic (`cameraLens`): Camera, for every
 *   kind of camera. Any camera may use either. With Human eye, `eyeWidthDeg` is how wide the eye sees, side
 *   to side; stored only when the user changes it, else the venue's own
 *   (`KitResult.seatView`). A seat or floor camera that becomes a view
 *   (moved or edited) keeps the type it showed.
 *
 * Plain TypeScript and zod only, like the rest of `view3d/core/`.
 */
import * as z from "zod";
import type { Vector3Tuple } from "three";
import type { CameraSeat, CameraSeatKind, VenueKitId } from "./types";

/** More than enough for a show; keeps the menu usable. */
export const MAX_CAMERAS = 30;
/** Longest camera name. */
export const CAMERA_NAME_MAX = 40;
/** Field of view limits for a saved view, in degrees. */
export const MIN_FOV_DEG = 5;
export const MAX_FOV_DEG = 120;
/** Roll limit for a saved view, in degrees either way. */
export const MAX_ROLL_DEG = 180;

const pointSchema = z.tuple([z.number(), z.number(), z.number()]);

/** Follow-camera aim limits: tilt either way and distance from the performer (m). */
export const MAX_FOLLOW_TILT_DEG = 85;
export const MIN_FOLLOW_DISTANCE_M = 1;
export const MAX_FOLLOW_DISTANCE_M = 100;

/**
 * A camera that follows a performer: from outside them (`third`) or out of
 * their eyes (`pov`). Its aim, each the mode's own default when omitted:
 *
 * - `third`: `angleDeg` round them from behind (0), toward their right
 *   (90) to in front (180); `tiltDeg` how high the camera looks down from;
 *   `distanceM` from their chest.
 * - `pov`: `angleDeg` turns the look to their right (negative: left) from
 *   where their head faces (a bass drum's head turns to the front), and
 *   `tiltDeg` up (negative: down, at an instrument).
 */
export const cameraFollowSchema = z.object({
    marcherId: z.number().int(),
    mode: z.enum(["third", "pov"]),
    angleDeg: z.number().min(-180).max(180).optional(),
    tiltDeg: z
        .number()
        .min(-MAX_FOLLOW_TILT_DEG)
        .max(MAX_FOLLOW_TILT_DEG)
        .optional(),
    distanceM: z
        .number()
        .min(MIN_FOLLOW_DISTANCE_M)
        .max(MAX_FOLLOW_DISTANCE_M)
        .optional(),
});
export type CameraFollow = z.infer<typeof cameraFollowSchema>;

/** The f-numbers a camera can focus at, widest first. */
export const MIN_F_STOP = 0.95;
export const MAX_F_STOP = 32;
/** The farthest a camera can focus at a set distance (m). */
export const MAX_FOCUS_M = 10000;

/**
 * What a camera keeps sharp: the point it looks at, a distance from it
 * (meters), or a performer as they move. `fStop` sets how quickly things
 * nearer or farther go soft: lower is softer, as on a real lens.
 */
export const cameraFocusSchema = z.object({
    fStop: z.number().min(MIN_F_STOP).max(MAX_F_STOP),
    on: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("lookAt") }),
        z.object({
            kind: z.literal("distance"),
            meters: z.number().positive().max(MAX_FOCUS_M),
        }),
        z.object({ kind: z.literal("performer"), marcherId: z.number().int() }),
    ]),
});
export type CameraFocus = z.infer<typeof cameraFocusSchema>;

/** A camera's lens type: Human eye (wide, like a person's eyes) or Camera (photo-matched). */
export const cameraLensSchema = z.enum(["eye", "camera"]);
export type CameraLens = z.infer<typeof cameraLensSchema>;

/**
 * How wide the Human eye lens may see, side to side, in degrees. Below 45°
 * the Panini lens is all but a plain camera and the picture is magnified
 * past what an eye does (the Camera type's focal length is for that). Past
 * 140° the flat source the lens remaps needs about twice the pixels it does
 * at 105° and grows without bound toward 180°, so the sides go soft; 140°
 * already takes in more than both eyes share (about 120°).
 */
export const EYE_WIDTH_MIN_DEG = 45;
export const EYE_WIDTH_MAX_DEG = 140;

/** An eye width as stored: clamped to the limits, to a tenth of a degree. */
export function clampEyeWidth(widthDeg: number): number {
    return clampRound(widthDeg, EYE_WIDTH_MIN_DEG, EYE_WIDTH_MAX_DEG, 10);
}

/** True where a person sits or stands (a seat or floor camera, the press box included). */
export function isAtPersonEye(seat: { kind: CameraSeatKind }): boolean {
    return seat.kind === "seat" || seat.kind === "floor";
}

/**
 * The lens type a camera of `kind` has until the show picks one: Camera
 * for every kind. Human eye is opt-in, per camera in Camera settings or for
 * the view at hand with the eye button.
 */
export function automaticLens(_kind: CameraSeatKind): CameraLens {
    return "camera";
}

/**
 * True when camera `after` isn't the same as `before`: new to the list
 * (`before` missing), or any of its fields changed. An edit to another
 * camera leaves the one in view the same, so the view keeps what the user
 * did there (the Human eye button, a head turn).
 */
export function cameraChanged(
    before: CameraSeat | undefined,
    after: CameraSeat,
): boolean {
    return !before || JSON.stringify(before) !== JSON.stringify(after);
}

/** The lens type a camera shows through: the one the show picked, or automatic. */
export function cameraLens(seat: {
    kind: CameraSeatKind;
    lens?: CameraLens;
}): CameraLens {
    return seat.lens ?? automaticLens(seat.kind);
}

const eyeWidthSchema = z.number().min(EYE_WIDTH_MIN_DEG).max(EYE_WIDTH_MAX_DEG);

export const savedCameraSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("kit"),
        /** The kit camera's id, such as "pressBox". */
        id: z.string().min(1),
        /** Replaces the kit's label when set. */
        name: z.string().min(1).max(CAMERA_NAME_MAX).optional(),
        /** The lens type the user picked; automatic when omitted. */
        lens: cameraLensSchema.optional(),
        /** Human eye's width the user set (degrees, side to side); the venue's when omitted. */
        eyeWidthDeg: eyeWidthSchema.optional(),
    }),
    z.object({
        kind: z.literal("view"),
        id: z.string().min(1),
        name: z.string().min(1).max(CAMERA_NAME_MAX),
        position: pointSchema,
        target: pointSchema,
        fovDeg: z.number().min(MIN_FOV_DEG).max(MAX_FOV_DEG),
        /** The camera turned about its line of sight, degrees; positive rolls it clockwise as seen from behind. Level when omitted. */
        rollDeg: z.number().min(-MAX_ROLL_DEG).max(MAX_ROLL_DEG).optional(),
        /** Follows this performer instead of staying put. */
        follow: cameraFollowSchema.optional(),
        /** Focuses, softening what is nearer and farther. Everything sharp when omitted. */
        focus: cameraFocusSchema.optional(),
        /** The lens type the user picked; automatic when omitted. */
        lens: cameraLensSchema.optional(),
        /** Human eye's width the user set (degrees, side to side); the venue's when omitted. */
        eyeWidthDeg: eyeWidthSchema.optional(),
    }),
]);

export const cameraListSchema = z
    .array(savedCameraSchema)
    .max(MAX_CAMERAS)
    .refine(
        (list) => new Set(list.map((camera) => camera.id)).size === list.length,
        "Camera ids must be unique",
    );

export type SavedCamera = z.infer<typeof savedCameraSchema>;
export type SavedView = Extract<SavedCamera, { kind: "view" }>;

/**
 * A camera in the menu: the kit's seat, or a saved view as a seat of kind
 * `saved`. `name` is the show's name for it; without one, show `labelKey`.
 */
export type ViewCamera = CameraSeat & { name?: string };

/** A snapshot of the current view, for adding or updating a saved view. */
export interface ViewPose {
    position: Vector3Tuple;
    target: Vector3Tuple;
    fovDeg: number;
    /** Degrees; positive rolls the camera clockwise as seen from behind. Level when omitted. */
    rollDeg?: number;
}

/** The kit's defaults as an editable list. */
export function defaultCameraList(
    kitCameras: readonly CameraSeat[],
): SavedCamera[] {
    return kitCameras.map((camera) => ({ kind: "kit", id: camera.id }));
}

/**
 * The cameras to show, in menu order: the kit's defaults when `saved` is
 * undefined, otherwise the saved list with kit entries resolved and missing
 * ones skipped.
 */
export function resolveCameras(
    kitCameras: readonly CameraSeat[],
    saved: readonly SavedCamera[] | undefined,
): ViewCamera[] {
    if (!saved) return [...kitCameras];
    const cameras: ViewCamera[] = [];
    for (const entry of saved) {
        if (entry.kind === "kit") {
            const seat = kitCameras.find((camera) => camera.id === entry.id);
            if (seat)
                cameras.push(
                    entry.name || entry.lens || entry.eyeWidthDeg
                        ? {
                              ...seat,
                              ...(entry.name ? { name: entry.name } : {}),
                              ...lensFields(entry),
                          }
                        : seat,
                );
        } else {
            cameras.push({
                id: entry.id,
                labelKey: "",
                name: entry.name,
                kind: "saved",
                position: [...entry.position],
                target: [...entry.target],
                fovDeg: entry.fovDeg,
                ...(entry.rollDeg ? { rollDeg: entry.rollDeg } : {}),
                ...(entry.follow ? { follow: { ...entry.follow } } : {}),
                ...(entry.focus ? { focus: structuredClone(entry.focus) } : {}),
                ...lensFields(entry),
            });
        }
    }
    return cameras;
}

/** A camera's stored lens type and eye width, as fields to spread. */
export function lensFields(camera: {
    lens?: CameraLens;
    eyeWidthDeg?: number;
}): { lens?: CameraLens; eyeWidthDeg?: number } {
    return {
        ...(camera.lens ? { lens: camera.lens } : {}),
        ...(camera.eyeWidthDeg ? { eyeWidthDeg: camera.eyeWidthDeg } : {}),
    };
}

/**
 * An id no camera in `list` uses, and none of `reserved`: the ids the camera lane's cuts name, so
 * a cut whose camera was removed reads "Missing camera" instead of quietly playing a new one.
 */
export function newCameraId(
    list: readonly SavedCamera[],
    reserved: Iterable<string | null> = [],
): string {
    const ids = new Set<string | null>([
        ...list.map((camera) => camera.id),
        ...reserved,
    ]);
    for (let n = 1; ; n++) if (!ids.has(`view${n}`)) return `view${n}`;
}

/**
 * `nameFor(n)` with the smallest n from 1 up that no shown name uses, so a
 * new view reads "Camera 1", "Camera 2" and so on.
 */
export function newCameraName(
    shownNames: readonly string[],
    nameFor: (n: number) => string,
): string {
    const names = new Set(shownNames);
    for (let n = 1; ; n++) if (!names.has(nameFor(n))) return nameFor(n);
}

function roundPoint(point: Vector3Tuple): Vector3Tuple {
    // Millimeters are plenty and keep the stored JSON short.
    return point.map((v) => Math.round(v * 1000) / 1000) as Vector3Tuple;
}

function clampFov(fovDeg: number): number {
    // Hundredths of a degree are plenty and keep the stored JSON short.
    const fov = Math.round(fovDeg * 100) / 100;
    return Math.min(MAX_FOV_DEG, Math.max(MIN_FOV_DEG, fov));
}

/** Wraps a roll into -180..180 degrees, to a hundredth of a degree. */
export function normalizeRoll(rollDeg: number): number {
    if (!Number.isFinite(rollDeg)) return 0;
    const r = rollDeg - 360 * Math.round(rollDeg / 360);
    return Math.round(r * 100) / 100 || 0;
}

/** An angle in degrees as -180 (exclusive) to 180, so straight round is 180. */
export function wrapAngle(deg: number): number {
    return deg - 360 * Math.ceil((deg - 180) / 360);
}

/** How a view camera behaves besides its pose: following and focus. None when omitted. */
export interface ViewExtras {
    follow?: CameraFollow | null;
    focus?: CameraFocus | null;
}

/** A follow setting as stored: aim wrapped, clamped and rounded, defaults left out. */
export function followFields(follow: CameraFollow): CameraFollow {
    const out: CameraFollow = {
        marcherId: follow.marcherId,
        mode: follow.mode,
    };
    if (follow.angleDeg !== undefined) {
        const angle = Math.round(wrapAngle(follow.angleDeg) * 100) / 100 || 0;
        if (angle !== 0) out.angleDeg = angle;
    }
    if (follow.tiltDeg !== undefined && Number.isFinite(follow.tiltDeg))
        out.tiltDeg = clampRound(
            follow.tiltDeg,
            -MAX_FOLLOW_TILT_DEG,
            MAX_FOLLOW_TILT_DEG,
            100,
        );
    if (follow.mode === "third" && follow.distanceM !== undefined)
        out.distanceM = clampRound(
            follow.distanceM,
            MIN_FOLLOW_DISTANCE_M,
            MAX_FOLLOW_DISTANCE_M,
            1000,
        );
    return out;
}

function clampRound(v: number, min: number, max: number, per: number) {
    return Math.min(max, Math.max(min, Math.round(v * per) / per));
}

/** The stored fields of a pose, following and focus for a view entry. */
function viewFields(
    pose: ViewPose,
    { follow, focus }: ViewExtras,
): Pick<
    SavedView,
    "position" | "target" | "fovDeg" | "rollDeg" | "follow" | "focus"
> {
    const roll = normalizeRoll(pose.rollDeg ?? 0);
    return {
        position: roundPoint(pose.position),
        target: roundPoint(pose.target),
        fovDeg: clampFov(pose.fovDeg),
        ...(roll !== 0 ? { rollDeg: roll } : {}),
        ...(follow ? { follow: followFields(follow) } : {}),
        ...(focus
            ? {
                  focus: {
                      fStop: Math.min(
                          MAX_F_STOP,
                          Math.max(
                              MIN_F_STOP,
                              Math.round(focus.fStop * 100) / 100,
                          ),
                      ),
                      on:
                          focus.on.kind === "distance"
                              ? {
                                    kind: "distance",
                                    meters: Math.min(
                                        MAX_FOCUS_M,
                                        Math.max(0.1, focus.on.meters),
                                    ),
                                }
                              : { ...focus.on },
                  },
              }
            : {}),
    };
}

/** Edits to a camera list. Each returns a new list. */
export type CameraListEdit =
    | ({
          kind: "add";
          id: string;
          name: string;
          pose: ViewPose;
          /** Puts the new camera right after this one (a duplicate); last when omitted. */
          after?: string;
          /** The lens type it shows through, as the view or the camera copied does. Camera when omitted. */
          lens?: CameraLens;
          /** Human eye's width, when not the venue's. */
          eyeWidthDeg?: number;
      } & ViewExtras)
    | { kind: "rename"; id: string; name: string }
    /** Picks the camera's lens type, or `null` for automatic again. */
    | { kind: "setLens"; id: string; lens: CameraLens | null }
    /** Sets how wide Human eye sees (degrees), or `null` for the venue's again. */
    | { kind: "setEyeWidth"; id: string; widthDeg: number | null }
    /**
     * Sets the camera's pose, following and focus (none when omitted): "Set
     * to current view" and the exact settings both use it.
     */
    | ({ kind: "setView"; id: string; pose: ViewPose } & ViewExtras)
    | { kind: "move"; id: string; by: -1 | 1 }
    /** Moves a camera to a place in the list (a drag), clamped to the list. */
    | { kind: "moveTo"; id: string; index: number }
    | { kind: "remove"; id: string };

/**
 * The lens type and eye width a camera keeps as a view: the type it shows
 * now (picked, else automatic for its kind), stored only where a view
 * wouldn't have it anyway.
 */
function lensAsView(
    camera: SavedCamera,
    kindOf: (camera: SavedCamera) => CameraSeatKind | undefined,
): { lens?: CameraLens; eyeWidthDeg?: number } {
    const kind = camera.kind === "view" ? "saved" : kindOf(camera);
    const lens = camera.lens ?? (kind ? automaticLens(kind) : undefined);
    return {
        lens: lens === automaticLens("saved") ? undefined : lens,
        eyeWidthDeg: camera.eyeWidthDeg,
    };
}

/** A camera renamed; an empty name puts a kit camera's own label back. */
function renamed(camera: SavedCamera, newName: string): SavedCamera {
    const name = newName.trim().slice(0, CAMERA_NAME_MAX);
    if (camera.kind === "view") return { ...camera, name: name || camera.name };
    if (name) return { ...camera, name };
    return { kind: "kit", id: camera.id, ...lensFields(camera) };
}

/** A camera with its lens type or eye width set, or removed for `null`; its kind stays. */
function withLensEdit(
    camera: SavedCamera,
    edit: Extract<CameraListEdit, { kind: "setLens" | "setEyeWidth" }>,
): SavedCamera {
    if (edit.kind === "setLens") {
        const { lens: _old, ...rest } = camera;
        return edit.lens ? { ...rest, lens: edit.lens } : rest;
    }
    const { eyeWidthDeg: _old, ...rest } = camera;
    return edit.widthDeg !== null && Number.isFinite(edit.widthDeg)
        ? { ...rest, eyeWidthDeg: clampEyeWidth(edit.widthDeg) }
        : rest;
}

/**
 * Applies one edit. `rename` to an empty name puts a kit camera's own label
 * back and leaves a saved view's name alone. `setView` on a kit camera turns
 * it into a saved view with its current label as the name (`label`), and
 * keeps the lens type it showed: one the user picked, else the automatic
 * one for its kind (`kindOf`).
 */
export function editCameraList(
    list: readonly SavedCamera[],
    edit: CameraListEdit,
    label: (camera: SavedCamera) => string = (camera) =>
        camera.kind === "view" ? camera.name : (camera.name ?? camera.id),
    kindOf: (camera: SavedCamera) => CameraSeatKind | undefined = () =>
        undefined,
): SavedCamera[] {
    const index = list.findIndex((camera) => camera.id === edit.id);
    switch (edit.kind) {
        case "add": {
            if (index >= 0 || list.length >= MAX_CAMERAS) return [...list];
            const added: SavedCamera = {
                kind: "view",
                id: edit.id,
                name: edit.name.trim().slice(0, CAMERA_NAME_MAX),
                ...viewFields(edit.pose, edit),
                ...lensFields({
                    lens: edit.lens === "eye" ? "eye" : undefined,
                    eyeWidthDeg:
                        edit.eyeWidthDeg === undefined
                            ? undefined
                            : clampEyeWidth(edit.eyeWidthDeg),
                }),
            };
            const after = list.findIndex((camera) => camera.id === edit.after);
            if (after < 0) return [...list, added];
            return [
                ...list.slice(0, after + 1),
                added,
                ...list.slice(after + 1),
            ];
        }
        case "rename":
        case "setLens":
        case "setEyeWidth": {
            if (index < 0) return [...list];
            const next =
                edit.kind === "rename"
                    ? renamed(list[index], edit.name)
                    : withLensEdit(list[index], edit);
            return list.map((c, i) => (i === index ? next : c));
        }
        case "setView": {
            if (index < 0) return [...list];
            const camera = list[index];
            const next: SavedCamera = {
                kind: "view",
                id: camera.id,
                name: camera.kind === "view" ? camera.name : label(camera),
                ...viewFields(edit.pose, edit),
                ...lensFields(lensAsView(camera, kindOf)),
            };
            return list.map((c, i) => (i === index ? next : c));
        }
        case "move": {
            const to = index + edit.by;
            if (index < 0 || to < 0 || to >= list.length) return [...list];
            const next = [...list];
            [next[index], next[to]] = [next[to], next[index]];
            return next;
        }
        case "moveTo": {
            if (index < 0) return [...list];
            const next = list.filter((_, i) => i !== index);
            const to = Math.max(
                0,
                Math.min(next.length, Math.round(edit.index)),
            );
            next.splice(to, 0, list[index]);
            return next;
        }
        case "remove":
            return list.filter((camera) => camera.id !== edit.id);
    }
}

// ------------------------------------------------------------------ show

/**
 * One venue's cameras in a show: its own list. Files from a fork build may also hold the camera
 * profile the list came from (`profile`, since parked); parsing drops it.
 */
export const venueCamerasSchema = z.object({
    list: cameraListSchema,
});
export type VenueCameras = z.infer<typeof venueCamerasSchema>;

export const SHOW_CAMERAS_VERSION = 1;

/**
 * Version 1 of the JSON in `view3d_cameras.json_data`. Venues are keyed by
 * any string, not only this build's kits: a show saved by a newer build may
 * hold a venue this one doesn't know, and that venue's cameras must survive
 * (`withVenueCameras` keeps them) rather than fail the whole parse and be
 * dropped on the next save.
 */
export const showCamerasSchema = z.object({
    version: z.literal(SHOW_CAMERAS_VERSION),
    venues: z.record(z.string(), venueCamerasSchema),
});
export type ShowCameras = z.infer<typeof showCamerasSchema>;
export type ShowVenueCameras = Partial<Record<VenueKitId, VenueCameras>>;

export const EMPTY_SHOW_CAMERAS: ShowCameras = Object.freeze({
    version: SHOW_CAMERAS_VERSION,
    venues: Object.freeze({}),
}) as ShowCameras;

/** The show's cameras with one venue's set, or with `undefined` back to its defaults. */
export function withVenueCameras(
    show: ShowCameras,
    kit: VenueKitId,
    cameras: VenueCameras | undefined,
): ShowCameras {
    const venues = { ...show.venues };
    if (cameras) venues[kit] = cameras;
    else delete venues[kit];
    return { version: SHOW_CAMERAS_VERSION, venues };
}

/** Parses stored JSON text, or returns `undefined` when it's malformed or invalid. */
export function parseShowCamerasJson(json: string): ShowCameras | undefined {
    try {
        const result = showCamerasSchema.safeParse(JSON.parse(json));
        return result.success ? result.data : undefined;
    } catch {
        return undefined;
    }
}
