/**
 * Fits the sun's shadow camera to the part of the venue that receives sun
 * shadows: the field plus a margin for the sidelines and the pit, grown over
 * the venue's stands (fidelity.md §6, item 3). Pure math, no three.js objects.
 *
 * One directional light, one shadow map, no cascades. The fit:
 *
 * - Turns the shadow camera about the sun's direction (its `up`) to whatever
 *   angle gives the region the shortest long side in the map.
 * - Sizes the map to the rectangle with square texels of about 6 cm: the
 *   long side gets 2048 to 4096 texels, the short side only as many as it
 *   needs.
 * - Snaps the rectangle's edges to whole texels, so it is a whole number of
 *   texels wide and tall. The frustum depends only on the field and the
 *   sun, never on the viewer's camera, so shadow edges can't swim as the
 *   camera moves, and a camera move never needs the map redrawn.
 *
 * What it covers is where shadows land, not where casters stand: a caster
 * anywhere between the sun and the region shades it, because the depth
 * range runs from the shadow camera itself (placed `eyeDistance` out along
 * the sun's direction) to past the region's far corner.
 */
import type { Vector3Tuple } from "three";

/** A world-space box, meters. */
export interface ShadowRegion {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
}

export interface SunShadowFit {
    /** Where the shadow camera sits: the region's center, back along the sun. */
    position: Vector3Tuple;
    /** Where it looks: the region's center. */
    target: Vector3Tuple;
    /** The shadow camera's `up`, which turns the map about the sun's direction. */
    up: Vector3Tuple;
    left: number;
    right: number;
    top: number;
    bottom: number;
    near: number;
    far: number;
    /** Shadow map size in texels. */
    mapWidth: number;
    mapHeight: number;
    /** One texel's width on a surface facing the sun, meters. */
    texel: number;
}

export interface SunShadowOptions {
    /**
     * Texels a map texel should span, meters. The long side gets as many
     * texels as that takes, from `minMapSize` to `maxMapSize`. Default 6 cm.
     */
    targetTexel?: number;
    /** Default 2048. */
    minMapSize?: number;
    /** Default 4096. */
    maxMapSize?: number;
    /** How far back along the sun the camera sits from the region's center. Default 500 m. */
    eyeDistance?: number;
}

/** Sidelines, team areas, the pit and the front of the stands, meters. */
export const SHADOW_MARGIN = 14;
/** Receivers rise to here: performers, flags, props and the near rows. */
export const SHADOW_RECEIVER_TOP = 8;

/** What a fit aims for: a marcher about 7 texels across. */
export const SHADOW_TARGET_TEXEL = 0.06;

/**
 * The region a field's footprint (world meters) receives sun shadows in.
 * Grow it over the venue's stands with `includePoints`.
 */
export function shadowRegionForField(
    footprint: { minX: number; maxX: number; minZ: number; maxZ: number },
    margin = SHADOW_MARGIN,
): ShadowRegion {
    return {
        minX: footprint.minX - margin,
        maxX: footprint.maxX + margin,
        minY: -0.5,
        maxY: SHADOW_RECEIVER_TOP,
        minZ: footprint.minZ - margin,
        maxZ: footprint.maxZ + margin,
    };
}

/**
 * Grows `region` to hold `points` (world meters), such as every seat row's
 * ends, so the stands keep their own shadows: seat backs on treads, the
 * upper deck on the lower. Returns a new region.
 */
export function includePoints(
    region: ShadowRegion,
    points: Iterable<Vector3Tuple>,
): ShadowRegion {
    const r = { ...region };
    for (const [x, y, z] of points) {
        r.minX = Math.min(r.minX, x);
        r.maxX = Math.max(r.maxX, x);
        r.maxY = Math.max(r.maxY, y);
        r.minZ = Math.min(r.minZ, z);
        r.maxZ = Math.max(r.maxZ, z);
    }
    return r;
}

type V = Vector3Tuple;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V): V => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return [a[0] / l, a[1] / l, a[2] / l];
};

/**
 * The camera basis three's `lookAt` builds for a camera at `eye` looking at
 * `target` with `up`: x right, y up, z back toward the eye. Null when `up`
 * is parallel to the view direction.
 */
export function lookBasis(
    eye: V,
    target: V,
    up: V,
): { x: V; y: V; z: V } | null {
    const z = norm(sub(eye, target));
    const xr = cross(up, z);
    if (Math.hypot(xr[0], xr[1], xr[2]) < 1e-6) return null;
    const x = norm(xr);
    return { x, y: cross(z, x), z };
}

function corners(r: ShadowRegion): V[] {
    const out: V[] = [];
    for (const x of [r.minX, r.maxX])
        for (const y of [r.minY, r.maxY])
            for (const z of [r.minZ, r.maxZ]) out.push([x, y, z]);
    return out;
}

interface Orientation {
    up: V;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    far: number;
    long: number;
    area: number;
}

/**
 * Turns the map about the sun's direction, a degree at a time, for the
 * shortest long side, which sets the texel size; then the smallest area.
 */
function bestOrientation(eye: V, target: V, toSun: V, pts: V[]): Orientation {
    // Any up that isn't along the sun works as a start.
    const start = lookBasis(
        eye,
        target,
        Math.abs(toSun[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0],
    );
    if (!start) throw new Error("fitSunShadow: no usable up vector");
    const rel = pts.map((p) => sub(p, eye));
    let best: Orientation | null = null;
    for (let deg = 0; deg < 180; deg++) {
        const a = (deg * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const x: V = [
            start.x[0] * c + start.y[0] * s,
            start.x[1] * c + start.y[1] * s,
            start.x[2] * c + start.y[2] * s,
        ];
        const y: V = cross(start.z, x);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let far = 0;
        for (const d of rel) {
            const px = dot(d, x);
            const py = dot(d, y);
            minX = Math.min(minX, px);
            maxX = Math.max(maxX, px);
            minY = Math.min(minY, py);
            maxY = Math.max(maxY, py);
            far = Math.max(far, -dot(d, start.z));
        }
        const long = Math.max(maxX - minX, maxY - minY);
        const area = (maxX - minX) * (maxY - minY);
        if (
            !best ||
            long < best.long - 1e-6 ||
            (long < best.long + 1e-6 && area < best.area)
        )
            best = { up: y, minX, maxX, minY, maxY, far, long, area };
    }
    return best!;
}

/**
 * Fits the shadow camera to `region` for a sun shining from `sunDirection`
 * (toward the sun, any length; the light's position minus its target).
 */
export function fitSunShadow(
    region: ShadowRegion,
    sunDirection: V,
    options: SunShadowOptions = {},
): SunShadowFit {
    const targetTexel = options.targetTexel ?? SHADOW_TARGET_TEXEL;
    const minMapSize = options.minMapSize ?? 2048;
    const maxMapSize = options.maxMapSize ?? 4096;
    const eyeDistance = options.eyeDistance ?? 500;
    const toSun = norm(sunDirection);
    const target: V = [
        (region.minX + region.maxX) / 2,
        (region.minY + region.maxY) / 2,
        (region.minZ + region.maxZ) / 2,
    ];
    const eye: V = [
        target[0] + toSun[0] * eyeDistance,
        target[1] + toSun[1] * eyeDistance,
        target[2] + toSun[2] * eyeDistance,
    ];
    const pts = corners(region);

    const best = bestOrientation(eye, target, toSun, pts);

    // Square texels; the long side gets the whole map. One texel of slack
    // keeps the snapped rectangle within the map.
    const size = Math.min(
        maxMapSize,
        Math.max(minMapSize, Math.ceil(best.long / targetTexel) + 1),
    );
    const texel = best.long / (size - 1);
    const left = Math.floor(best.minX / texel) * texel;
    const bottom = Math.floor(best.minY / texel) * texel;
    const mapWidth = Math.min(
        size,
        Math.ceil((best.maxX - left) / texel - 1e-9),
    );
    const mapHeight = Math.min(
        size,
        Math.ceil((best.maxY - bottom) / texel - 1e-9),
    );
    return {
        position: eye,
        target,
        up: best.up,
        left,
        right: left + mapWidth * texel,
        bottom,
        top: bottom + mapHeight * texel,
        near: 1,
        far: best.far + 2,
        mapWidth,
        mapHeight,
        texel,
    };
}

/**
 * Depth bias for a fit, in the shadow map's 0..1 depth units, from a bias in
 * meters along the sun's direction.
 */
export function shadowDepthBias(fit: SunShadowFit, meters: number): number {
    return -meters / (fit.far - fit.near);
}
