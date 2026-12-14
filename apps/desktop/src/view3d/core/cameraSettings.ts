// cspell:ignore hyperfocal
/**
 * The numbers behind a camera's advanced settings, and the cameras file.
 *
 * - Lens: the stored field of view (vertical, degrees) shown as a focal
 *   length on a full-frame (36 × 24 mm) sensor, the "35 mm equivalent" that
 *   camera people quote. One setting, two ways to read it.
 * - Aim: the look-at point shown as pan and tilt from the camera. Pan 0
 *   looks from the audience toward the back of the field (−Z), positive
 *   turns toward side 2 (+X); tilt is up positive. Changing pan or tilt keeps
 *   the camera where it is and its distance to the look-at point.
 * - The cameras file: a venue's cameras as JSON, for keeping, sharing and
 *   editing outside the app. Every camera is written as a full view, the
 *   venue's own defaults included, so the file says exactly where each one
 *   is and what it shows through: its lens type (`lens`) and, for Human
 *   eye, how wide it sees (`eyeWidthDeg`). On import, a view that is still
 *   exactly one of the venue's own cameras (same id, same spot) comes back
 *   as that camera, so a seat stays a seat (`restoreVenueCameras`), and a
 *   type or width that is only the automatic one isn't stored. Files
 *   written before lens types have neither field and import as before.
 *
 * World units are meters: +X toward side 2, +Y up, +Z toward the audience,
 * origin at the center of the front sideline. Plain TypeScript and zod only.
 */
import * as z from "zod";
import type { Vector3Tuple } from "three";
import type { CameraSeat } from "./types";
import {
    automaticLens,
    cameraLens,
    cameraListSchema,
    MAX_FOV_DEG,
    MIN_FOV_DEG,
    type SavedCamera,
    type SavedView,
    type ViewCamera,
} from "./cameraList";

/** Height of a full-frame sensor, mm. */
export const SENSOR_HEIGHT_MM = 24;

const DEG = Math.PI / 180;

/** The focal length (mm, full frame) that gives a vertical field of view. */
export function focalLengthFromFov(fovDeg: number): number {
    return SENSOR_HEIGHT_MM / 2 / Math.tan((fovDeg * DEG) / 2);
}

/** The vertical field of view (degrees) of a focal length (mm, full frame). */
export function fovFromFocalLength(mm: number): number {
    return (2 * Math.atan(SENSOR_HEIGHT_MM / 2 / mm)) / DEG;
}

/** Focal lengths the field of view limits allow, mm. */
export const MIN_FOCAL_MM = focalLengthFromFov(MAX_FOV_DEG);
export const MAX_FOCAL_MM = focalLengthFromFov(MIN_FOV_DEG);

export interface Aim {
    /** Degrees; 0 looks toward the back of the field, positive toward side 2. */
    panDeg: number;
    /** Degrees; positive looks up. */
    tiltDeg: number;
    /** Meters from the camera to the look-at point. */
    distance: number;
}

/** Pan, tilt and distance from the camera to its look-at point. */
export function aimOf(position: Vector3Tuple, target: Vector3Tuple): Aim {
    const dx = target[0] - position[0];
    const dy = target[1] - position[1];
    const dz = target[2] - position[2];
    const flat = Math.hypot(dx, dz);
    return {
        panDeg: flat < 1e-9 ? 0 : Math.atan2(dx, -dz) / DEG,
        tiltDeg: Math.atan2(dy, flat) / DEG,
        distance: Math.hypot(dx, dy, dz),
    };
}

/** Tilt stops this short of straight up or down, so pan still means something. */
export const MAX_TILT_DEG = 89;

/** The look-at point for an aim from `position`. */
export function targetFromAim(position: Vector3Tuple, aim: Aim): Vector3Tuple {
    const tilt =
        Math.max(-MAX_TILT_DEG, Math.min(MAX_TILT_DEG, aim.tiltDeg)) * DEG;
    const pan = aim.panDeg * DEG;
    const d = Math.max(0.01, aim.distance);
    const flat = Math.cos(tilt) * d;
    return [
        position[0] + Math.sin(pan) * flat,
        position[1] + Math.sin(tilt) * d,
        position[2] - Math.cos(pan) * flat,
    ];
}

// ------------------------------------------------------------------ focus

/**
 * The blur circle a full-frame camera accepts as sharp, mm: the usual
 * 0.03 mm (about 1/1440 of the frame's diagonal).
 */
export const SHARP_CIRCLE_MM = 0.03;

/**
 * Blur at depth: a point at distance z (m) from a lens of focal length
 * `focalMm` at f-number `fStop`, focused at `focusM`, blurs into a circle
 * `scale * |z − focus| / z` pixels across, on a picture `heightPx` tall
 * (the thin-lens circle of confusion, scaled from a 24 mm sensor).
 */
export function blurScalePx(
    focalMm: number,
    fStop: number,
    focusM: number,
    heightPx: number,
): number {
    const focusMm = Math.max(focusM * 1000, focalMm * 1.001);
    const cocMm = (focalMm * focalMm) / (fStop * (focusMm - focalMm));
    return (cocMm / SENSOR_HEIGHT_MM) * heightPx;
}

/**
 * The nearest and farthest distances (m) that look sharp around a focus
 * distance; `far` is Infinity past the hyperfocal distance.
 */
export function depthOfField(
    focalMm: number,
    fStop: number,
    focusM: number,
): { near: number; far: number } {
    const f = focalMm / 1000;
    const hyperfocal = (f * f) / (fStop * (SHARP_CIRCLE_MM / 1000)) + f;
    const s = Math.max(focusM, f * 1.001);
    const near = (s * (hyperfocal - f)) / (hyperfocal + s - 2 * f);
    const far =
        s >= hyperfocal ? Infinity : (s * (hyperfocal - f)) / (hyperfocal - s);
    return { near, far };
}

// ------------------------------------------------------------------ file

export const CAMERAS_FILE_FORMAT = "openmarch.cameras";
export const CAMERAS_FILE_VERSION = 1;
/** Written into the file so a person reading it knows what the numbers mean. */
export const CAMERAS_FILE_AXES =
    "Meters. x: toward side 2, y: up, z: toward the audience. 0,0,0 is the center of the front sideline. fovDeg is the vertical field of view. lens is eye (Human eye) or camera; eyeWidthDeg is how wide Human eye sees, side to side.";

export const camerasFileSchema = z.object({
    format: z.literal(CAMERAS_FILE_FORMAT),
    version: z.literal(CAMERAS_FILE_VERSION),
    /** The venue the cameras were made for. Other venues can use them too. */
    venue: z.string().optional(),
    axes: z.string().optional(),
    cameras: cameraListSchema,
});
export type CamerasFile = z.infer<typeof camerasFileSchema>;

/** What a camera without its own field of view or eye width uses (the window's and the venue's). */
export interface CameraDefaults {
    /** Vertical field of view, degrees. */
    fovDeg: number;
    /** Human eye's width, side to side, degrees. */
    eyeWidthDeg: number;
}

/**
 * A shown camera as the file writes it: a full view with its shown name,
 * its lens type, and its eye width where it has one or shows Human eye.
 */
function fileView(
    camera: CameraSeat,
    name: string,
    defaults: CameraDefaults,
): SavedView {
    const view: SavedView = {
        kind: "view",
        id: camera.id,
        name,
        position: [...camera.position],
        target: [...camera.target],
        fovDeg: camera.fovDeg ?? defaults.fovDeg,
    };
    if (camera.rollDeg) view.rollDeg = camera.rollDeg;
    if (camera.follow) view.follow = { ...camera.follow };
    if (camera.focus) view.focus = structuredClone(camera.focus);
    view.lens = cameraLens(camera);
    const width =
        camera.eyeWidthDeg ??
        (view.lens === "eye" ? defaults.eyeWidthDeg : undefined);
    if (width !== undefined) view.eyeWidthDeg = width;
    return view;
}

/**
 * The shown cameras as a file. A venue default becomes a full view with its
 * shown name; `defaults` stand in for what a camera doesn't set itself.
 * Every camera says its lens type.
 */
export function camerasFile(
    cameras: readonly ViewCamera[],
    venue: string,
    label: (camera: ViewCamera) => string,
    defaults: CameraDefaults,
): CamerasFile {
    return {
        format: CAMERAS_FILE_FORMAT,
        version: CAMERAS_FILE_VERSION,
        venue,
        axes: CAMERAS_FILE_AXES,
        cameras: cameras.map((camera) =>
            fileView(camera, label(camera), defaults),
        ),
    };
}

/** Within a millimeter and a hundredth of a degree, as the file may round them. */
const SAME_M = 0.001;
const SAME_DEG = 0.01;

function closePoints(a: readonly number[], b: readonly number[]): boolean {
    return a.every((v, i) => Math.abs(v - b[i]) <= SAME_M);
}

/** True when two views show the same shot: spot, aim, lens width, roll, following and focus. */
function sameShot(a: SavedView, b: SavedView): boolean {
    return (
        closePoints(a.position, b.position) &&
        closePoints(a.target, b.target) &&
        Math.abs(a.fovDeg - b.fovDeg) <= SAME_DEG &&
        Math.abs((a.rollDeg ?? 0) - (b.rollDeg ?? 0)) <= SAME_DEG &&
        JSON.stringify(a.follow ?? null) === JSON.stringify(b.follow ?? null) &&
        JSON.stringify(a.focus ?? null) === JSON.stringify(b.focus ?? null)
    );
}

/**
 * An imported list with the venue's own cameras put back: a view with the id
 * of one of `venueCameras` (as the view shows them, the way the file writes
 * them) and exactly its shot becomes that camera again, keeping its name
 * unless that is the camera's own label. So a seat or floor camera stays
 * one, and keeps following the venue when the field's size changes.
 * Anything else, including a venue camera moved in the file, stays a view.
 *
 * Each camera keeps its lens type and eye width, except where they are what
 * it would have anyway (its kind's automatic type, the venue's width), so
 * only what the user chose is stored.
 */
export function restoreVenueCameras(
    cameras: readonly SavedCamera[],
    venueCameras: readonly CameraSeat[],
    label: (camera: CameraSeat) => string,
    defaults: CameraDefaults,
): SavedCamera[] {
    return cameras.map((camera) => {
        if (camera.kind !== "view") return camera;
        const seat = venueCameras.find((c) => c.id === camera.id);
        const own = seat ? label(seat) : "";
        const restored: SavedCamera =
            seat && sameShot(camera, fileView(seat, own, defaults))
                ? {
                      kind: "kit",
                      id: seat.id,
                      ...(camera.name !== own ? { name: camera.name } : {}),
                  }
                : { ...camera };
        delete restored.lens;
        delete restored.eyeWidthDeg;
        const kind = restored.kind === "kit" ? seat!.kind : "saved";
        if (camera.lens && camera.lens !== automaticLens(kind))
            restored.lens = camera.lens;
        if (
            camera.eyeWidthDeg !== undefined &&
            Math.abs(camera.eyeWidthDeg - defaults.eyeWidthDeg) > SAME_DEG
        )
            restored.eyeWidthDeg = camera.eyeWidthDeg;
        return restored;
    });
}

export type CamerasFileResult =
    | { ok: true; cameras: SavedCamera[]; venue?: string }
    | { ok: false; reason: "notJson" | "notCameras" | "invalid" };

/** Reads a cameras file's text. */
export function parseCamerasFile(text: string): CamerasFileResult {
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch {
        return { ok: false, reason: "notJson" };
    }
    if (
        typeof json !== "object" ||
        json === null ||
        (json as { format?: unknown }).format !== CAMERAS_FILE_FORMAT
    )
        return { ok: false, reason: "notCameras" };
    const result = camerasFileSchema.safeParse(json);
    if (!result.success) return { ok: false, reason: "invalid" };
    return {
        ok: true,
        cameras: result.data.cameras,
        venue: result.data.venue,
    };
}

/** A file name for a venue's cameras, from the show's name. */
export function camerasFileName(showName: string | undefined): string {
    const base = (showName ?? "")
        .replace(/\.dots$/i, "")
        .replace(/[\\/:*?"<>|]+/g, " ")
        .trim();
    return `${base || "OpenMarch"} cameras.json`;
}
