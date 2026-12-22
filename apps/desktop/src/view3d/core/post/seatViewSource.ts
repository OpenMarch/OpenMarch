// cspell:ignore Panini hfov vfov multisampling
/**
 * Seat view's part of the post pipeline (docs/3d/ui.md UI-3): what a person
 * in the seat sees, not a phone photo from it. Framework-free three.js
 * (ADR 0010 D-1); the window drives it (`window/SeatView.tsx`) and the
 * pipeline (`pipeline.ts`) draws with it.
 *
 * It holds two things the pipeline can't work out alone:
 *
 * - the source camera: a rectilinear camera at the view's eye and turned as
 *   it is, but wide enough to cover the whole picture (`paniniFrame`). The
 *   pipeline draws the scene with it, at the size `paniniSourceSize` asks;
 * - the lens per picture column (`paniniColumnTable`), a `width` by 1 float
 *   texture, so the pipeline's composite samples the source through the
 *   Panini lens with a table fetch and a few multiplies a pixel.
 *
 * With `d`, `s` and `lift` at 0 and the camera's own field of view, the
 * pipeline draws exactly what the camera would, so the window blends into
 * and out of seat view by moving the settings.
 */
import {
    DataTexture,
    FloatType,
    NearestFilter,
    PerspectiveCamera,
    RGBAFormat,
    type WebGLRenderer,
} from "three";
import {
    paniniColumnTable,
    paniniFrame,
    paniniSourceSize,
    type PaniniFrame,
    type PaniniLens,
} from "./panini";
import type { PostLens } from "./pipeline";
import { SENSOR_HEIGHT_MM } from "../cameraSettings";

const SENSOR_HALF_HEIGHT_MM = SENSOR_HEIGHT_MM / 2;

export interface SeatViewSettings extends PaniniLens {
    /** Horizontal field of view across the picture, in degrees. */
    hfovDeg: number;
    /** The most the middle of the picture sees top to bottom, in degrees. */
    maxVfovDeg: number;
    /** Shadow lift: deep shadows are brightened by 1 + lift. 0 is none. */
    lift: number;
    /** Exposed luminance where the lift has halved. */
    liftKnee: number;
    /**
     * Source pixels per picture pixel at the middle: 1 is as sharp as a
     * plain camera. Below 1 draws fewer pixels.
     */
    sharpness: number;
}

/**
 * Seat view's look. 105° is about what both eyes take in with attention,
 * against a phone's 60-70°. `d` 1 is the classic Panini; `s` 0.25 keeps
 * people at the sides near their true shape while bending the sidelines
 * only a little. The lift brightens the darkest parts by 45% and the field
 * by under 5%.
 */
export const SEAT_VIEW_DEFAULTS: Readonly<SeatViewSettings> = {
    hfovDeg: 105,
    maxVfovDeg: 85,
    d: 1,
    s: 0.25,
    lift: 0.45,
    liftKnee: 0.04,
    sharpness: 1,
};

/** Seat view's lens in one venue: its widest field of view and its Panini `d` and `s`. */
export interface SeatViewLook extends PaniniLens {
    hfovDeg: number;
}

/**
 * The lens for a venue: the kit's own (`KitResult.seatView`) over the
 * defaults. A much bigger room than the usual stadium, where the field is a
 * smaller part of the view and sits well below the eye, reads better a
 * little narrower and with straighter horizontals (`markDiesel.ts`).
 */
export function seatViewLook(
    kit?: Partial<SeatViewLook> | null,
    out: SeatViewLook = { hfovDeg: 0, d: 0, s: 0 },
): SeatViewLook {
    out.hfovDeg = kit?.hfovDeg ?? SEAT_VIEW_DEFAULTS.hfovDeg;
    out.d = kit?.d ?? SEAT_VIEW_DEFAULTS.d;
    out.s = kit?.s ?? SEAT_VIEW_DEFAULTS.s;
    return out;
}

/**
 * The focal length (mm, full frame) of the source camera the Human eye lens
 * is drawn from, for an eye `widthDeg` wide on a picture `aspect` wide, with
 * the venue's `look`. Depth of field blurs as a lens this long does: the
 * source is what the scene is drawn with, so its pixels are this lens's.
 */
export function eyeSourceFocalMm(
    widthDeg: number,
    aspect: number,
    look: PaniniLens,
    maxVfovDeg = SEAT_VIEW_DEFAULTS.maxVfovDeg,
): number {
    const frame = paniniFrame({
        hfovDeg: widthDeg,
        aspect,
        d: look.d,
        s: look.s,
        maxVfovDeg,
    });
    return SENSOR_HALF_HEIGHT_MM / frame.sourceTanY;
}

/** The source's size grows and shrinks in steps of this many pixels a side. */
export const SOURCE_STEP_PX = 64;
/**
 * Frames in a row the source must need a smaller size before it shrinks:
 * a blend or a zoom that narrows doesn't reallocate every few frames.
 */
export const SOURCE_SHRINK_FRAMES = 30;

/** The size the source is allocated at, and how long it has been bigger than needed. */
export interface SourceAllocation {
    width: number;
    height: number;
    /** Frames in a row the needed size was a step or more smaller. */
    oversized: number;
}

/**
 * The source's allocation for a frame that needs `need` pixels: the need
 * rounded up to whole `SOURCE_STEP_PX` steps (at most `maxSize`), grown at
 * once when the need outgrows it, and shrunk only once the need has been a
 * step smaller for `SOURCE_SHRINK_FRAMES` frames. Every new size rebuilds
 * the pipeline's scene target, its depth and the bloom chain, so a blend or
 * a seat zoom, which change the need every frame, must not change it every
 * frame.
 */
export function allocateSource(
    current: SourceAllocation | null,
    need: readonly [number, number],
    maxSize: number,
): SourceAllocation {
    const step = (n: number) =>
        Math.max(
            Math.ceil(n),
            Math.min(maxSize, Math.ceil(n / SOURCE_STEP_PX) * SOURCE_STEP_PX),
        );
    const width = step(need[0]);
    const height = step(need[1]);
    if (!current) return { width, height, oversized: 0 };
    if (width > current.width || height > current.height)
        return {
            width: Math.max(width, current.width),
            height: Math.max(height, current.height),
            oversized: 0,
        };
    if (width === current.width && height === current.height)
        return current.oversized === 0 ? current : { ...current, oversized: 0 };
    const oversized = current.oversized + 1;
    return oversized >= SOURCE_SHRINK_FRAMES
        ? { width, height, oversized: 0 }
        : { ...current, oversized };
}

export interface SeatViewSource {
    /** Live: change a field and the next frame uses it. */
    settings: SeatViewSettings;
    /** The wide camera the scene is drawn with, following the view's camera. */
    readonly camera: PerspectiveCamera;
    /** The lens and extents of the last frame fitted, for picking. */
    readonly frame: PaniniFrame | null;
    /**
     * Fits the source to `camera` and a picture `width` by `height` pixels,
     * and returns what the pipeline draws the frame with. The source is
     * allocated in steps (`allocateSource`), so its size changes rarely.
     */
    update(camera: PerspectiveCamera, width: number, height: number): PostLens;
    dispose(): void;
}

const DEG = 180 / Math.PI;

// eslint-disable-next-line max-lines-per-function
export function createSeatViewSource(
    gl: WebGLRenderer,
    settings: SeatViewSettings,
): SeatViewSource {
    const camera = new PerspectiveCamera();
    const context = gl.getContext();
    // The source is a target with multisampling: both limits apply.
    const maxSize = Math.min(
        gl.capabilities.maxTextureSize,
        context.getParameter(context.MAX_RENDERBUFFER_SIZE) as number,
    );

    // Rebuilt when the picture's width or the frame changes.
    let columns = new DataTexture(
        new Float32Array(4),
        1,
        1,
        RGBAFormat,
        FloatType,
    );
    // What the table was last filled for: width, halfX, halfY, sourceTanX, sourceTanY, d, s.
    const filledFor = new Float64Array(7).fill(NaN);
    const columnTable = (width: number, f: PaniniFrame) => {
        const k = filledFor;
        if (
            k[0] === width &&
            k[1] === f.halfX &&
            k[2] === f.halfY &&
            k[3] === f.sourceTanX &&
            k[4] === f.sourceTanY &&
            k[5] === f.d &&
            k[6] === f.s
        )
            return;
        k[0] = width;
        k[1] = f.halfX;
        k[2] = f.halfY;
        k[3] = f.sourceTanX;
        k[4] = f.sourceTanY;
        k[5] = f.d;
        k[6] = f.s;
        if (columns.image.width !== width) {
            columns.dispose();
            columns = new DataTexture(
                new Float32Array(width * 4),
                width,
                1,
                RGBAFormat,
                FloatType,
            );
            columns.minFilter = NearestFilter;
            columns.magFilter = NearestFilter;
            columns.generateMipmaps = false;
        }
        paniniColumnTable(width, f, columns.image.data as Float32Array);
        columns.needsUpdate = true;
    };

    // The frame the picture shows (for picking), and the one the source is
    // drawn with: the same lens, its source widened to fill the allocation.
    const shown: PaniniFrame = {
        d: 0,
        s: 0,
        halfX: 1,
        halfY: 1,
        sourceTanX: 1,
        sourceTanY: 1,
    };
    const drawn: PaniniFrame = { ...shown };
    let frame: PaniniFrame | null = null;
    let allocation: SourceAllocation | null = null;
    const need: [number, number] = [1, 1];
    const lens: PostLens = {
        camera,
        width: 1,
        height: 1,
        columns,
        lift: 0,
        liftKnee: settings.liftKnee,
        focalMm: 50,
        frameHeight: 1,
    };

    const source: SeatViewSource = {
        settings,
        camera,
        get frame() {
            return frame;
        },
        update(view, width, height) {
            const s = source.settings;
            frame = paniniFrame(
                {
                    hfovDeg: s.hfovDeg,
                    aspect: width / height,
                    d: s.d,
                    s: s.s,
                    maxVfovDeg: s.maxVfovDeg,
                },
                shown,
            );
            const [sw, sh] = paniniSourceSize(
                width,
                height,
                frame,
                s.sharpness,
                maxSize,
            );
            need[0] = sw;
            need[1] = sh;
            allocation = allocateSource(allocation, need, maxSize);
            // The source fills its allocation at the pixels per degree asked
            // for, seeing a little more round the edges: the picture is the
            // same whatever size the source was allocated at.
            Object.assign(drawn, frame);
            drawn.sourceTanX = (frame.sourceTanX * allocation.width) / sw;
            drawn.sourceTanY = (frame.sourceTanY * allocation.height) / sh;

            // From the view's eye, turned as it is, wide enough for the lens.
            view.updateMatrixWorld();
            view.matrixWorld.decompose(
                camera.position,
                camera.quaternion,
                camera.scale,
            );
            camera.updateMatrixWorld();
            camera.layers.mask = view.layers.mask;
            const fov = 2 * Math.atan(drawn.sourceTanY) * DEG;
            const aspect = drawn.sourceTanX / drawn.sourceTanY;
            if (
                camera.fov !== fov ||
                camera.aspect !== aspect ||
                camera.near !== view.near ||
                camera.far !== view.far
            ) {
                camera.fov = fov;
                camera.aspect = aspect;
                camera.near = view.near;
                camera.far = view.far;
                camera.updateProjectionMatrix();
            }

            columnTable(width, drawn);
            lens.width = allocation.width;
            lens.height = allocation.height;
            lens.columns = columns;
            lens.lift = s.lift;
            lens.liftKnee = s.liftKnee;
            // Depth of field blurs as the source's own lens would, over the
            // pixels that lens spans, not the widened allocation.
            lens.focalMm = SENSOR_HALF_HEIGHT_MM / frame.sourceTanY;
            lens.frameHeight = sh;
            return lens;
        },
        dispose() {
            columns.dispose();
        },
    };
    return source;
}
