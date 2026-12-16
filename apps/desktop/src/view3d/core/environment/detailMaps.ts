// cspell:ignore Sobel
import {
    DataTexture,
    LinearFilter,
    LinearMipmapLinearFilter,
    NoColorSpace,
    RepeatWrapping,
    RGBAFormat,
    UnsignedByteType,
    type MeshStandardMaterial,
    type Texture,
} from "three";
import { createRng } from "./random";
import { texturePaintingEnabled } from "./textures";

/**
 * Procedural detail maps (fork #1267 item 4, docs/3d/fidelity.md section 6
 * "Materials"): tiling normal and roughness maps for the venue surfaces, with
 * no bitmap assets. Each height field and roughness map is generated straight
 * into typed arrays and uploaded as a `DataTexture` (avoiding 2D canvas
 * `getImageData` GPU `ReadPixels` stalls during launch), turned into a normal
 * map with a Sobel filter, and built once per app session: every kit build
 * after the first reuses the same textures (and, through three's shared
 * texture `Source`, the same GPU texture).
 *
 * The maps are data, not color (`NoColorSpace`), mipmapped, repeating, with
 * anisotropic filtering, so they fade into the mips with distance instead of
 * shimmering.
 */

export type DetailKind = "turf" | "aluminum" | "concrete" | "rubber";

export interface DetailSet {
    /**
     * Tangent-space normal map (RGB). For `turf` it is packed for the field's
     * own shader: RG the normal's tilt, B a roughness factor (0.5 is 1x).
     */
    normal: Texture;
    /** Roughness factor in G (three's `roughnessMap` channel); none for turf. */
    roughness: Texture | null;
}

/** Texels per side of each set's maps. */
export const DETAIL_SIZE: Record<
    DetailKind,
    { normal: number; roughness: number }
> = {
    turf: { normal: 512, roughness: 0 },
    aluminum: { normal: 256, roughness: 256 },
    concrete: { normal: 512, roughness: 256 },
    rubber: { normal: 256, roughness: 256 },
};

/**
 * Turns a tiling height field (row 0 at the top, as a canvas holds it) into
 * an RGBA tangent-space normal map: the 3 x 3 Sobel gradient, wrapping at the
 * edges so the map tiles. `strength` is how many texels tall a height of 1
 * stands. Rows run down the array while texture v runs up (`flipY`), so
 * green is flipped to point up the texture, as three's normal maps expect.
 *
 * If `roughness` is given (one value per texel, 0 to 1), it goes in blue and
 * the normal's z is left for the shader to rebuild (the turf's packing).
 */
export function heightToNormal(
    height: ArrayLike<number>,
    width: number,
    rows: number,
    strength: number,
    roughness?: ArrayLike<number>,
): Uint8ClampedArray {
    const out = new Uint8ClampedArray(width * rows * 4);
    const k = strength / 8;
    for (let y = 0; y < rows; y++) {
        // Row starts above, here and below, wrapping.
        const up = ((y + rows - 1) % rows) * width;
        const mid = y * width;
        const dn = ((y + 1) % rows) * width;
        for (let x = 0; x < width; x++) {
            const l = (x + width - 1) % width;
            const r = (x + 1) % width;
            const ul = height[up + l] as number;
            const ur = height[up + r] as number;
            const dl = height[dn + l] as number;
            const dr = height[dn + r] as number;
            const gx =
                ur +
                2 * (height[mid + r] as number) +
                dr -
                ul -
                2 * (height[mid + l] as number) -
                dl;
            // Down the image.
            const gy =
                dl +
                2 * (height[dn + x] as number) +
                dr -
                ul -
                2 * (height[up + x] as number) -
                ur;
            // Slopes per texel (the kernel sums 8 texel steps); up the
            // texture is down the image reversed.
            const nx = -gx * k;
            const ny = gy * k;
            const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
            const i = (mid + x) * 4;
            out[i] = nx * inv * 127.5 + 127.5;
            out[i + 1] = ny * inv * 127.5 + 127.5;
            out[i + 2] = roughness
                ? (roughness[mid + x] as number) * 255
                : inv * 127.5 + 127.5;
            out[i + 3] = 255;
        }
    }
    return out;
}

/** Wraps an integer coordinate into `[0, size)`. */
const wrapIdx = (v: number, size: number) => ((v % size) + size) % size;

/** Soft radial blobs blended into a tiling `[0, 1]` scalar buffer. */
function splatBlobs(
    buf: Float32Array,
    w: number,
    h: number,
    n: number,
    rMin: number,
    rMax: number,
    alpha: number,
    rnd: () => number,
    target: (rnd: () => number) => number,
): void {
    for (let i = 0; i < n; i++) {
        const r = rMin + rnd() * (rMax - rMin);
        const l = target(rnd);
        const a = alpha * (0.4 + rnd() * 0.6);
        const cx = rnd() * w;
        const cy = rnd() * h;
        const ri = Math.ceil(r);
        const r2 = r * r;
        const y0 = Math.floor(cy - ri);
        const y1 = Math.ceil(cy + ri);
        const x0 = Math.floor(cx - ri);
        const x1 = Math.ceil(cx + ri);
        for (let py = y0; py <= y1; py++) {
            const dy = py - cy;
            const dy2 = dy * dy;
            if (dy2 >= r2) continue;
            const wy = wrapIdx(py, h) * w;
            for (let px = x0; px <= x1; px++) {
                const dx = px - cx;
                const d2 = dx * dx + dy2;
                if (d2 >= r2) continue;
                const weight = a * (1 - Math.sqrt(d2) / r);
                const idx = wy + wrapIdx(px, w);
                buf[idx] += (l - buf[idx]) * weight;
            }
        }
    }
}

/** Small square specks blended into a tiling `[0, 1]` scalar buffer. */
function splatSpecks(
    buf: Float32Array,
    w: number,
    h: number,
    n: number,
    sMin: number,
    sMax: number,
    alpha: number,
    rnd: () => number,
    value: (rnd: () => number) => number,
): void {
    for (let i = 0; i < n; i++) {
        const l = value(rnd);
        const s = Math.max(1, Math.round(sMin + rnd() * (sMax - sMin)));
        const x0 = Math.floor(rnd() * w);
        const y0 = Math.floor(rnd() * h);
        for (let dy = 0; dy < s; dy++) {
            const wy = wrapIdx(y0 + dy, h) * w;
            for (let dx = 0; dx < s; dx++) {
                const idx = wy + wrapIdx(x0 + dx, w);
                buf[idx] += (l - buf[idx]) * alpha;
            }
        }
    }
}

/**
 * The turf's heights, 0 to 1, tiling: fiber tips seen from above, dense
 * short strokes about 1.5 mm wide on a 0.5 m tile, leaning every way, and
 * nothing larger than a few millimeters, so the field never reads as a
 * wrinkled sheet.
 */
export function turfHeight(size: number): Float32Array {
    const out = new Float32Array(size * size).fill(0.5);
    const rnd = createRng(41);
    const wrap = (v: number) => ((Math.round(v) % size) + size) % size;
    for (let i = 0; i < 16000; i++) {
        const len = 1.5 + rnd() * 5;
        const a = rnd() * Math.PI * 2;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const wide = rnd() < 0.5;
        const target = 0.1 + rnd() * 0.85;
        const x0 = rnd() * size;
        const y0 = rnd() * size;
        for (let t = 0; t <= len; t += 0.7) {
            const x = x0 + dx * t;
            const y = y0 + dy * t;
            const at = wrap(y) * size + wrap(x);
            out[at] += (target - out[at]) * 0.6;
            if (wide) {
                const side = wrap(y + dx) * size + wrap(x - dy);
                out[side] += (target - out[side]) * 0.4;
            }
        }
    }
    return out;
}

/** Procedural tiling height fields (0..1) computed directly in typed arrays. */
function buildHeightField(
    kind: DetailKind,
    w: number,
    h: number,
): Float32Array {
    if (kind === "turf") return turfHeight(w);
    const out = new Float32Array(w * h);
    if (kind === "aluminum") {
        // Extruded ribs along u, with faint horizontal scratches.
        const rnd = createRng(43);
        const period = h / 16;
        for (let y = 0; y < h; y++) {
            const s = Math.sin((y / period) * Math.PI * 2);
            const v = (128 + 40 * Math.sign(s) * Math.sqrt(Math.abs(s))) / 255;
            out.fill(v, y * w, (y + 1) * w);
        }
        for (let i = 0; i < 160; i++) {
            const len = Math.max(1, Math.round(w * (0.2 + rnd() * 0.8)));
            const l = rnd() < 0.5 ? 60 / 255 : 200 / 255;
            const a = 0.15 + rnd() * 0.2;
            const x0 = Math.floor(rnd() * w);
            const wy = Math.floor(rnd() * h) * w;
            for (let dx = 0; dx < len; dx++) {
                const idx = wy + ((x0 + dx) % w);
                out[idx] += (l - out[idx]) * a;
            }
        }
        return out;
    }
    if (kind === "concrete") {
        // Cast concrete: form joints every quarter tile, trowel undulation, pitting.
        const rnd = createRng(47);
        out.fill(128 / 255);
        splatBlobs(out, w, h, 80, 16, 60, 0.3, rnd, (r) =>
            r() < 0.5 ? 80 / 255 : 180 / 255,
        );
        splatSpecks(out, w, h, 5000, 1, 2.2, 0.35, rnd, (r) => r());
        splatSpecks(out, w, h, 700, 1, 2.5, 0.7, rnd, () => 30 / 255);
        const joint = 40 / 255;
        for (let k = 0; k < 4; k++) {
            const jx = Math.floor((k * w) / 4);
            for (let y = 0; y < h; y++) {
                const row = y * w;
                const l1 = row + wrapIdx(jx - 1, w);
                const r1 = row + wrapIdx(jx + 2, w);
                out[l1] += (joint - out[l1]) * 0.5;
                out[row + jx] = joint;
                out[row + ((jx + 1) % w)] = joint;
                out[r1] += (joint - out[r1]) * 0.5;
            }
        }
        return out;
    }
    // Poured track rubber: fine granules a few millimeters across.
    const rnd = createRng(53);
    out.fill(110 / 255);
    splatSpecks(out, w, h, 9000, 1, 2.5, 0.7, rnd, (r) => r());
    return out;
}

/** Procedural tiling roughness maps (0..1) computed directly in typed arrays. */
function buildRoughnessField(
    kind: Exclude<DetailKind, "turf">,
    w: number,
    h: number,
): Float32Array {
    const out = new Float32Array(w * h);
    if (kind === "aluminum") {
        const rnd = createRng(59);
        out.fill(225 / 255);
        for (let i = 0; i < 220; i++) {
            const len = Math.max(1, Math.round(w * (0.15 + rnd() * 0.85)));
            const thick = Math.max(1, Math.round(1 + rnd() * 4));
            const l = (140 + rnd() * 115) / 255;
            const a = 0.25 + rnd() * 0.35;
            const x0 = Math.floor(rnd() * w);
            const y0 = Math.floor(rnd() * h);
            for (let dy = 0; dy < thick; dy++) {
                const wy = ((y0 + dy) % h) * w;
                for (let dx = 0; dx < len; dx++) {
                    const idx = wy + ((x0 + dx) % w);
                    out[idx] += (l - out[idx]) * a;
                }
            }
        }
        splatBlobs(out, w, h, 18, 14, 40, 0.35, rnd, () => 150 / 255);
        return out;
    }
    if (kind === "concrete") {
        const rnd = createRng(61);
        out.fill(245 / 255);
        splatBlobs(
            out,
            w,
            h,
            40,
            10,
            50,
            0.5,
            rnd,
            (r) => (170 + r() * 50) / 255,
        );
        const stain = 175 / 255;
        for (let i = 0; i < 18; i++) {
            const x0 = Math.floor(rnd() * w);
            const len = Math.max(1, Math.round(h * (0.2 + rnd() * 0.5)));
            const thick = Math.max(1, Math.round(2 + rnd() * 6));
            for (let y = 0; y < len; y++) {
                const a = 0.6 * (1 - y / len);
                const wy = y * w;
                for (let dx = 0; dx < thick; dx++) {
                    const idx = wy + ((x0 + dx) % w);
                    out[idx] += (stain - out[idx]) * a;
                }
            }
        }
        return out;
    }
    // Rubber: speckle.
    const rnd = createRng(67);
    out.fill(240 / 255);
    splatSpecks(out, w, h, 6000, 1, 2.5, 1, rnd, (r) => (205 + r() * 50) / 255);
    return out;
}

/** Normal strength per set: texels per unit of height. */
const STRENGTH: Record<DetailKind, number> = {
    turf: 6,
    aluminum: 6,
    concrete: 5,
    rubber: 6,
};

/** Creates a mipmapped, repeating linear-data texture from RGBA bytes. */
function makeDataTexture(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    name: string,
): DataTexture {
    const tex = new DataTexture(
        rgba instanceof Uint8Array
            ? rgba
            : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
        width,
        height,
        RGBAFormat,
        UnsignedByteType,
    );
    tex.name = name;
    tex.colorSpace = NoColorSpace;
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    // Match CanvasTexture orientation so heightToNormal's green channel points up.
    tex.flipY = true;
    tex.needsUpdate = true;
    return tex;
}

function buildSet(kind: DetailKind): DetailSet | null {
    if (!texturePaintingEnabled()) return null;
    const size = DETAIL_SIZE[kind];
    const w = size.normal;
    const height = buildHeightField(kind, w, w);
    const turfRough =
        kind === "turf" ? height.map((v) => 0.35 + 0.3 * v) : undefined;
    const normalBytes = heightToNormal(height, w, w, STRENGTH[kind], turfRough);
    const normal = makeDataTexture(normalBytes, w, w, `detail:${kind}:normal`);

    let roughness: Texture | null = null;
    if (size.roughness > 0 && kind !== "turf") {
        const rw = size.roughness;
        const field = buildRoughnessField(kind, rw, rw);
        const rgba = new Uint8Array(rw * rw * 4);
        for (let i = 0; i < field.length; i++) {
            const v = Math.max(0, Math.min(255, Math.round(field[i] * 255)));
            const o = i * 4;
            rgba[o] = v;
            rgba[o + 1] = v;
            rgba[o + 2] = v;
            rgba[o + 3] = 255;
        }
        roughness = makeDataTexture(rgba, rw, rw, `detail:${kind}:roughness`);
    }
    return { normal, roughness };
}

const sets = new Map<DetailKind, DetailSet | null>();
const views = new Map<string, Texture>();

/**
 * The detail set for a surface, built on first use and then shared for the
 * rest of the session. Null where nothing can be painted (tests with texture
 * painting disabled): callers then leave their materials flat.
 */
export function detailMaps(kind: DetailKind): DetailSet | null {
    if (!sets.has(kind)) sets.set(kind, buildSet(kind));
    return sets.get(kind) ?? null;
}

/** Drops the cached sets (tests, or after `setTexturePainting` changes). */
export function resetDetailMaps(): void {
    sets.forEach((s) => {
        s?.normal.dispose();
        s?.roughness?.dispose();
    });
    sets.clear();
    views.forEach((t) => t.dispose());
    views.clear();
}

/**
 * A copy of `texture` with its own repeat and rotation, cached by them. It
 * shares the image (three's `Source`), so the GPU holds one texture for all
 * copies with the same sampler settings.
 */
function view(
    texture: Texture,
    repeat: readonly [number, number],
    rotation: number,
): Texture {
    const key = `${texture.uuid}:${repeat[0]}:${repeat[1]}:${rotation}`;
    let v = views.get(key);
    if (!v) {
        v = texture.clone();
        v.repeat.set(repeat[0], repeat[1]);
        v.rotation = rotation;
        views.set(key, v);
    }
    return v;
}

export interface DetailOptions {
    /** Normal map tiles per UV unit. */
    repeat: readonly [number, number];
    /**
     * Roughness map tiles per UV unit. Defaults to a different, non-integer
     * scale and a rotation, so the two maps don't repeat together.
     */
    roughnessRepeat?: readonly [number, number];
    /** `normalScale`; defaults to 1. */
    normalScale?: number;
}

/**
 * Gives a standard material a detail set's normal and roughness maps.
 * Roughness becomes `material.roughness` times the map, so set the
 * material's roughness to the surface's roughest value. Not for `turf`
 * (packed for the field shader). Returns the material.
 */
export function applyDetailMaps<M extends MeshStandardMaterial>(
    material: M,
    kind: Exclude<DetailKind, "turf">,
    options: DetailOptions,
): M {
    const set = detailMaps(kind);
    if (!set) return material;
    material.normalMap = view(set.normal, options.repeat, 0);
    const s = options.normalScale ?? 1;
    material.normalScale.set(s, s);
    if (set.roughness) {
        const r = options.roughnessRepeat ?? [
            options.repeat[0] * 0.37,
            options.repeat[1] * 0.43,
        ];
        material.roughnessMap = view(set.roughness, r, 0.6);
    }
    material.needsUpdate = true;
    return material;
}
