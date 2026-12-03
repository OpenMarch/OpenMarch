// cspell:ignore Sobel
import type { CanvasTexture, MeshStandardMaterial, Texture } from "three";
import { createRng } from "./random";
import { paintCanvasTexture, texturePaintingEnabled } from "./textures";

/**
 * Procedural detail maps (fork #1267 item 4, docs/3d/fidelity.md section 6
 * "Materials"): tiling normal and roughness maps for the venue surfaces, with
 * no bitmap assets. Each starts as a height field painted here (on a canvas,
 * or for the turf's many fibers straight into an array), turned into a
 * normal map with a Sobel filter, and is built once per app session: every
 * kit build after the first reuses the same textures (and, through three's
 * shared texture `Source`, the same GPU texture).
 *
 * The maps are data, not color (`encoding: "data"`), mipmapped, repeating,
 * with anisotropic filtering, so they fade into the mips with distance
 * instead of shimmering.
 */

export type DetailKind = "turf" | "aluminum" | "concrete" | "rubber";

export interface DetailSet {
    /**
     * Tangent-space normal map (RGB). For `turf` it is packed for the field's
     * own shader: RG the normal's tilt, B a roughness factor (0.5 is 1x).
     */
    normal: CanvasTexture;
    /** Roughness factor in G (three's `roughnessMap` channel); none for turf. */
    roughness: CanvasTexture | null;
}

type G = CanvasRenderingContext2D;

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
 * stands. Rows run down the canvas while texture v runs up (`flipY`), so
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
            // Down the canvas.
            const gy =
                dl +
                2 * (height[dn + x] as number) +
                dr -
                ul -
                2 * (height[up + x] as number) -
                ur;
            // Slopes per texel (the kernel sums 8 texel steps); up the
            // texture is down the canvas reversed.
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

/**
 * Calls `draw(x, y)` at `(x, y)` and at each copy shifted by the tile's size
 * that still reaches the tile, for a shape of radius `r`: the canvas tiles.
 */
function wrapped(
    w: number,
    h: number,
    x: number,
    y: number,
    r: number,
    draw: (x: number, y: number) => void,
): void {
    for (const dx of [-w, 0, w])
        for (const dy of [-h, 0, h]) {
            const cx = x + dx;
            const cy = y + dy;
            if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
            draw(cx, cy);
        }
}

/** Soft round blobs of gray `l` (0 to 255), a few at a time. */
function blobs(
    g: G,
    w: number,
    h: number,
    n: number,
    rMin: number,
    rMax: number,
    alpha: number,
    rnd: () => number,
    light: (rnd: () => number) => number,
): void {
    for (let i = 0; i < n; i++) {
        const r = rMin + rnd() * (rMax - rMin);
        const l = Math.round(light(rnd));
        const a = alpha * (0.4 + rnd() * 0.6);
        wrapped(w, h, rnd() * w, rnd() * h, r, (x, y) => {
            const grad = g.createRadialGradient(x, y, 0, x, y, r);
            grad.addColorStop(0, `rgba(${l},${l},${l},${a})`);
            grad.addColorStop(1, `rgba(${l},${l},${l},0)`);
            g.fillStyle = grad;
            g.fillRect(x - r, y - r, 2 * r, 2 * r);
        });
    }
}

/** Small square specks of random gray. */
function specks(
    g: G,
    w: number,
    h: number,
    n: number,
    sMin: number,
    sMax: number,
    alpha: number,
    rnd: () => number,
): void {
    // Eight grays, one path each: far fewer canvas calls than a fill per
    // speck.
    const grays = 8;
    for (let b = 0; b < grays; b++) {
        const l = Math.round(((b + 0.5) / grays) * 255);
        g.fillStyle = `rgba(${l},${l},${l},${alpha})`;
        g.beginPath();
        for (let i = 0; i < n / grays; i++) {
            const s = sMin + rnd() * (sMax - sMin);
            wrapped(w, h, rnd() * w, rnd() * h, s, (x, y) =>
                g.rect(x, y, s, s),
            );
        }
        g.fill();
    }
}

/**
 * The turf's heights, 0 to 1, tiling: fiber tips seen from above, dense
 * short strokes about 1.5 mm wide on a 0.5 m tile, leaning every way, and
 * nothing larger than a few millimeters, so the field never reads as a
 * wrinkled sheet. Splatted straight into an array: 16,000 strokes on a
 * canvas took 22 ms, this a couple.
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

/** Heights, 0 to 255 gray, on a tiling canvas. */
const HEIGHT: Record<
    Exclude<DetailKind, "turf">,
    (g: G, w: number, h: number) => void
> = {
    // Aluminum planks: extruded ribs along the length (u), with long faint
    // scratches, also along the length.
    aluminum(g, w, h) {
        const rnd = createRng(43);
        g.fillStyle = "rgb(128,128,128)";
        g.fillRect(0, 0, w, h);
        const period = h / 16;
        for (let y = 0; y < h; y++) {
            const s = Math.sin((y / period) * Math.PI * 2);
            const l = Math.round(
                128 + 40 * Math.sign(s) * Math.sqrt(Math.abs(s)),
            );
            g.fillStyle = `rgb(${l},${l},${l})`;
            g.fillRect(0, y, w, 1);
        }
        for (let i = 0; i < 160; i++) {
            const len = w * (0.2 + rnd() * 0.8);
            const l = rnd() < 0.5 ? 60 : 200;
            g.fillStyle = `rgba(${l},${l},${l},${0.15 + rnd() * 0.2})`;
            wrapped(w, h, rnd() * w, rnd() * h, len, (x, y) =>
                g.fillRect(x, y, len, 1),
            );
        }
    },
    // Cast concrete: form joints every quarter tile along u (where the
    // college and pro albedos draw them), a trowel undulation and pitting.
    concrete(g, w, h) {
        const rnd = createRng(47);
        g.fillStyle = "rgb(128,128,128)";
        g.fillRect(0, 0, w, h);
        blobs(g, w, h, 80, 16, 60, 0.3, rnd, (r) => (r() < 0.5 ? 80 : 180));
        specks(g, w, h, 5000, 1, 2.2, 0.35, rnd);
        // Pits: small dark holes.
        g.fillStyle = "rgba(30,30,30,0.7)";
        g.beginPath();
        for (let i = 0; i < 700; i++) {
            const s = 1 + rnd() * 1.5;
            wrapped(w, h, rnd() * w, rnd() * h, s, (x, y) =>
                g.rect(x, y, s, s),
            );
        }
        g.fill();
        g.fillStyle = "rgb(40,40,40)";
        for (let k = 0; k < 4; k++) g.fillRect((k * w) / 4, 0, 2, h);
        g.fillStyle = "rgba(40,40,40,0.5)";
        for (let k = 0; k < 4; k++) {
            g.fillRect((k * w) / 4 - 1, 0, 1, h);
            g.fillRect((k * w) / 4 + 2, 0, 1, h);
        }
    },
    // Poured track: rubber granules a few millimeters across.
    rubber(g, w, h) {
        const rnd = createRng(53);
        g.fillStyle = "rgb(110,110,110)";
        g.fillRect(0, 0, w, h);
        specks(g, w, h, 9000, 1, 2.5, 0.7, rnd);
    },
};

/** Normal strength per set: texels per unit of height. */
const STRENGTH: Record<DetailKind, number> = {
    turf: 6,
    aluminum: 6,
    concrete: 5,
    rubber: 6,
};

/** Roughness factors (G, 128 = 0.5 of full scale) on a tiling canvas. */
const ROUGHNESS: Record<DetailKind, (g: G, w: number, h: number) => void> = {
    turf() {},
    // Streaks along the length, 0.55 to 1.0 of the material's roughness:
    // polished where feet and seats rub, duller in the grooves and grime.
    aluminum(g, w, h) {
        const rnd = createRng(59);
        g.fillStyle = "rgb(225,225,225)";
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 220; i++) {
            const len = w * (0.15 + rnd() * 0.85);
            const t = 1 + rnd() * 4;
            const l = Math.round(140 + rnd() * 115);
            g.fillStyle = `rgba(${l},${l},${l},${0.25 + rnd() * 0.35})`;
            wrapped(w, h, rnd() * w, rnd() * h, len, (x, y) =>
                g.fillRect(x, y, len, t),
            );
        }
        blobs(g, w, h, 18, 14, 40, 0.35, rnd, () => 150);
    },
    // Stains: smoother where water and feet have polished or sealed it.
    concrete(g, w, h) {
        const rnd = createRng(61);
        g.fillStyle = "rgb(245,245,245)";
        g.fillRect(0, 0, w, h);
        blobs(g, w, h, 40, 10, 50, 0.5, rnd, (r) => 170 + r() * 50);
        for (let i = 0; i < 18; i++) {
            const x = rnd() * w;
            const len = h * (0.2 + rnd() * 0.5);
            const t = 2 + rnd() * 6;
            const grad = g.createLinearGradient(0, 0, 0, len);
            grad.addColorStop(0, "rgba(175,175,175,0.6)");
            grad.addColorStop(1, "rgba(175,175,175,0)");
            g.fillStyle = grad;
            g.fillRect(x, 0, t, len);
        }
    },
    // Speckle: each granule a little shinier or duller.
    rubber(g, w, h) {
        const rnd = createRng(67);
        g.fillStyle = "rgb(240,240,240)";
        g.fillRect(0, 0, w, h);
        for (let b = 0; b < 6; b++) {
            const l = Math.round(205 + ((b + 0.5) / 6) * 50);
            g.fillStyle = `rgb(${l},${l},${l})`;
            g.beginPath();
            for (let i = 0; i < 1000; i++) {
                const s = 1 + rnd() * 1.5;
                wrapped(w, h, rnd() * w, rnd() * h, s, (x, y) =>
                    g.rect(x, y, s, s),
                );
            }
            g.fill();
        }
    },
};

/** Paints the heights and fills `g` with their normal map. */
function paintNormal(kind: DetailKind, g: G, w: number, h: number): void {
    let height: Float32Array;
    if (kind === "turf") height = turfHeight(w);
    else {
        const src = document.createElement("canvas");
        src.width = w;
        src.height = h;
        const sg = src.getContext("2d", { willReadFrequently: true });
        if (!sg) return;
        HEIGHT[kind](sg, w, h);
        const rgba = sg.getImageData(0, 0, w, h).data;
        height = new Float32Array(w * h);
        for (let i = 0; i < height.length; i++) height[i] = rgba[i * 4] / 255;
    }
    // The turf's roughness rides in blue: higher fibers a touch duller.
    const rough =
        kind === "turf" ? height.map((v) => 0.35 + 0.3 * v) : undefined;
    const img = g.createImageData(w, h);
    img.data.set(heightToNormal(height, w, h, STRENGTH[kind], rough));
    g.putImageData(img, 0, 0);
}

function buildSet(kind: DetailKind): DetailSet | null {
    if (!texturePaintingEnabled()) return null;
    const size = DETAIL_SIZE[kind];
    let painted = false;
    const normal = paintCanvasTexture(
        size.normal,
        size.normal,
        (g, w, h) => {
            painted = true;
            paintNormal(kind, g, w, h);
        },
        { repeat: true, encoding: "data" },
    );
    // No 2D context: no map, rather than a black one.
    if (!painted) {
        normal.dispose();
        return null;
    }
    normal.name = `detail:${kind}:normal`;
    let roughness: CanvasTexture | null = null;
    if (size.roughness > 0) {
        roughness = paintCanvasTexture(
            size.roughness,
            size.roughness,
            ROUGHNESS[kind],
            { repeat: true, encoding: "data" },
        );
        roughness.name = `detail:${kind}:roughness`;
    }
    return { normal, roughness };
}

const sets = new Map<DetailKind, DetailSet | null>();
const views = new Map<string, Texture>();

/**
 * The detail set for a surface, built on first use and then shared for the
 * rest of the session. Null where nothing can be painted (tests, no 2D
 * context): callers then leave their materials flat.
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
