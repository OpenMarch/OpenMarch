/**
 * Blob shadows under the performers (fork #1267 item 1, fidelity.md §6): a
 * soft dark patch on the ground under each one, on every quality tier, in
 * place of real shadows where the marchers cast none (low quality, no sun,
 * the lamps at night). One instanced quad mesh, one draw call:
 *
 * - a round contact blob at every performer's feet;
 * - by day, one streak the way the sun's shadow falls, unless the marchers
 *   cast real sun shadows (high quality: `contact`, the round blob only);
 * - at night, a faint streak away from each of the venue's lamps (up to
 *   four), the stadium look.
 *
 * Every instance darkens at most {@link BLOB_MAX_OPACITY}, so yard lines and
 * the field's paint stay readable under a block (drill beats realism,
 * fidelity.md §3). The quads follow the performers in the same frame that
 * places their bodies (`MarcherBodies.writeFrame`), stand on the platform
 * under them (`lift`), and collapse for a performer who isn't drawn.
 *
 * The texture is a two-tile atlas: the round blob and a streak that is
 * darkest at the feet. Each instance's color carries its opacity (red) and
 * its tile (green); the material's shader reads them.
 */
import {
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedMesh,
    MeshBasicMaterial,
    PlaneGeometry,
    type CanvasTexture,
} from "three";
import {
    AMBIENT_BLOB_LIGHT,
    GROUND_LAYER,
    MAX_BLOB_LAMPS,
    paintCanvasTexture,
    setGroundLayer,
    type BlobLamp,
    type BlobLight,
} from "@/view3d/core/environment";
import { FIELD_SURFACE_Y } from "@/view3d/core/field";

/**
 * The most any point under a performer darkens, all blobs together. Higher
 * under the lamps, whose crossing streaks are all that grounds the feet.
 */
export const BLOB_MAX_OPACITY = {
    ambient: 0.45,
    contact: 0.45,
    sun: 0.45,
    lamps: 0.6,
} as const;
/** The round contact blob's radius, meters at height class 1. */
export const CORE_RADIUS = 0.42;
/**
 * The round blob's opacity: darkest with no direct light, lighter by day,
 * and faint at night, where the lamps' streaks crossing at the feet do the
 * grounding.
 */
export const CORE_OPACITY = {
    ambient: 0.4,
    // under the real sun shadow, which adds its own darkening at the feet
    contact: 0.36,
    sun: 0.36,
    lamps: 0.32,
} as const;
/** A streak's width across its direction, meters. */
export const STREAK_WIDTH = 0.6;
/** How far a streak starts behind the feet, meters, so it tucks under them. */
export const STREAK_BACK = 0.1;
/** Streak lengths are clamped to this, meters, so blocks stay legible. */
export const STREAK_MIN = 0.5;
export const STREAK_MAX_SUN = 2.4;
export const STREAK_MAX_LAMP = 2.0;
/** The sun's streak opacity. */
export const SUN_STREAK_OPACITY = 0.42;
/** The lamps' streaks share this much opacity, each at most `LAMP_STREAK_MAX`. */
export const LAMP_STREAK_TOTAL = 1.6;
export const LAMP_STREAK_MAX = 0.5;
/** The height whose shadow a streak draws, meters (a performer, class 1). */
export const SHADOW_HEIGHT = 1.75;
/** Just above the field surface, under the selection rings. */
export const BLOB_Y = FIELD_SURFACE_Y + 0.005;
/**
 * Draw order among the scene's see-through objects: after the venues'
 * ground layers around the field (-1), before everything else, so glass or
 * a silk in front of a performer is never darkened by the blob behind it;
 * and below the selection rings (1).
 */
export const BLOB_RENDER_ORDER = -0.5;

/** How many streaks each performer gets under `light`. */
export function streaksOf(light: BlobLight): number {
    if (light.kind === "sun") return 1;
    if (light.kind === "lamps")
        return Math.min(light.lamps.length, MAX_BLOB_LAMPS);
    return 0;
}

/** Distances from the feet (m) where `capStreaks` checks the overlap. */
const CAP_AT = [0, 0.06, 0.15] as const;
/** The streaks' texture at each `CAP_AT` distance: scratch, allocated once. */
const capTexture = new Float32Array(CAP_AT.length * MAX_BLOB_LAMPS);

/**
 * Scales a performer's streak opacities (`alphas`, the first `n`; streaks
 * `lengths` m long) by one shared factor, so the round blob (`core`) and
 * every streak together darken at most `max` near the feet,
 * where they overlap. It checks a few points out from the feet as if every
 * streak ran through them, which holds near the feet; further out the
 * streaks part and the round blob has faded. Writes in place.
 */
export function capStreaks(
    core: number,
    alphas: Float32Array,
    lengths: Float32Array,
    n: number,
    max: number,
): void {
    let scale = 1;
    for (let p = 0; p < CAP_AT.length; p++) {
        const d = CAP_AT[p];
        const keep = (1 - max) / (1 - core * roundAlpha(d / CORE_RADIUS));
        const tex = p * MAX_BLOB_LAMPS;
        let through = 1;
        for (let k = 0; k < n; k++) {
            capTexture[tex + k] = streakAlpha(
                0,
                (d + STREAK_BACK) / lengths[k],
            );
            through *= 1 - alphas[k] * capTexture[tex + k];
        }
        if (through >= keep) continue;
        // the largest factor that lets `keep` through here: a bisection,
        // no allocation
        let lo = 0;
        let hi = scale;
        for (let step = 0; step < 16; step++) {
            const f = (lo + hi) / 2;
            let t = 1;
            for (let k = 0; k < n; k++)
                t *= 1 - alphas[k] * capTexture[tex + k] * f;
            if (t >= keep) lo = f;
            else hi = f;
        }
        scale = Math.min(scale, lo);
    }
    if (scale < 1) for (let k = 0; k < n; k++) alphas[k] *= scale;
}

/** Zeroes instance `i`'s matrix: nothing drawn. */
function collapse(out: Float32Array, i: number): void {
    out.fill(0, i * 16, i * 16 + 16);
}

/**
 * Writes instance `i`: the unit quad (flat, facing up) `width` across and
 * `length` along the ground direction (ax, az) (unit), centered at
 * (x, y, z) moved `along` meters that way.
 */
export function writeBlobQuad(
    out: Float32Array,
    i: number,
    x: number,
    y: number,
    z: number,
    ax: number,
    az: number,
    width: number,
    length: number,
    along: number,
): void {
    const o = i * 16;
    // columns: across (az, 0, -ax), up, along (ax, 0, az); a rotation, so
    // the quad keeps facing up
    out[o] = az * width;
    out[o + 1] = 0;
    out[o + 2] = -ax * width;
    out[o + 3] = 0;
    out[o + 4] = 0;
    out[o + 5] = 1;
    out[o + 6] = 0;
    out[o + 7] = 0;
    out[o + 8] = ax * length;
    out[o + 9] = 0;
    out[o + 10] = az * length;
    out[o + 11] = 0;
    out[o + 12] = x + ax * along;
    out[o + 13] = y;
    out[o + 14] = z + az * along;
    out[o + 15] = 1;
}

/** Writes instance `i`'s opacity (red) and atlas tile (green: 0 round, 1 streak). */
function writeLook(
    colors: Float32Array,
    i: number,
    alpha: number,
    tile: 0 | 1,
): void {
    colors[i * 3] = alpha;
    colors[i * 3 + 1] = tile;
    colors[i * 3 + 2] = 0;
}

/** A streak's length for a light `rise` m up and `run` m away on the ground. */
export function streakLength(
    rise: number,
    run: number,
    scale: number,
    max: number,
): number {
    const raw = rise > 1e-3 ? (SHADOW_HEIGHT * scale * run) / rise : max;
    return Math.min(max, Math.max(STREAK_MIN, raw));
}

/** Per-performer scratch for the streaks: allocated once. */
const streakAlphas = new Float32Array(MAX_BLOB_LAMPS);
const streakDirs = new Float32Array(MAX_BLOB_LAMPS * 2);
const streakLengths = new Float32Array(MAX_BLOB_LAMPS);

/**
 * Fills the scratch with the streaks of a performer at (x, y, z), `s`
 * tall, away from each of the first `n` lamps: the nearer and brighter a
 * lamp, the darker its streak, the lamps together `LAMP_STREAK_TOTAL`.
 */
function lampStreaks(
    lamps: readonly BlobLamp[],
    n: number,
    x: number,
    y: number,
    z: number,
    s: number,
): void {
    let total = 0;
    for (let k = 0; k < n; k++) {
        const lamp = lamps[k];
        const dx = x - lamp.x;
        const dz = z - lamp.z;
        const run = Math.hypot(dx, dz);
        const rise = lamp.y - y;
        // right under a lamp: no direction, no streak
        const under = run < 0.3;
        const w = under ? 0 : lamp.weight / (run * run + rise * rise);
        streakAlphas[k] = w;
        total += w;
        streakDirs[k * 2] = under ? 0 : dx / run;
        streakDirs[k * 2 + 1] = under ? 1 : dz / run;
        streakLengths[k] = streakLength(rise, run, s, STREAK_MAX_LAMP);
    }
    for (let k = 0; k < n; k++)
        streakAlphas[k] =
            total > 0
                ? Math.min(
                      LAMP_STREAK_MAX,
                      (LAMP_STREAK_TOTAL * streakAlphas[k]) / total,
                  )
                : 0;
}

/**
 * Writes every blob for this frame: slot `i`'s core at instance `i`, its
 * streaks at `n + i * streaks + k`. Unplaced slots collapse. `scale` is each
 * slot's height scale (null: 1), `lift` raises a slot onto its platform
 * (null: on the ground).
 *
 * @returns the instance count to draw
 */
export function writeBlobFrame(
    light: BlobLight,
    n: number,
    xz: Float32Array,
    placed: Uint8Array,
    scale: Float32Array | null,
    lift: Float32Array | null,
    matrices: Float32Array,
    colors: Float32Array,
): number {
    const streaks = streaksOf(light);
    const core = CORE_OPACITY[light.kind];
    const sunRise = light.kind === "sun" ? Math.sin(light.elevation) : 0;
    const sunRun = light.kind === "sun" ? Math.cos(light.elevation) : 0;
    for (let i = 0; i < n; i++) {
        const first = n + i * streaks;
        if (!placed[i]) {
            collapse(matrices, i);
            for (let k = 0; k < streaks; k++) collapse(matrices, first + k);
            continue;
        }
        const s = scale ? scale[i] : 1;
        const x = xz[i * 2];
        const z = xz[i * 2 + 1];
        const y = BLOB_Y + (lift?.[i] ?? 0);
        const size = 2 * CORE_RADIUS * s;
        writeBlobQuad(matrices, i, x, y, z, 0, 1, size, size, 0);
        writeLook(colors, i, core, 0);
        if (light.kind === "sun") {
            streakAlphas[0] = SUN_STREAK_OPACITY;
            streakDirs[0] = light.dx;
            streakDirs[1] = light.dz;
            streakLengths[0] = streakLength(sunRise, sunRun, s, STREAK_MAX_SUN);
        } else if (light.kind === "lamps")
            lampStreaks(light.lamps, streaks, x, y, z, s);
        capStreaks(
            core,
            streakAlphas,
            streakLengths,
            streaks,
            BLOB_MAX_OPACITY[light.kind],
        );
        for (let k = 0; k < streaks; k++) {
            if (streakAlphas[k] <= 0) {
                collapse(matrices, first + k);
                continue;
            }
            const length = streakLengths[k];
            writeBlobQuad(
                matrices,
                first + k,
                x,
                y,
                z,
                streakDirs[k * 2],
                streakDirs[k * 2 + 1],
                STREAK_WIDTH * s,
                length,
                length / 2 - STREAK_BACK,
            );
            writeLook(colors, first + k, streakAlphas[k], 1);
        }
    }
    return n * (1 + streaks);
}

/** The round blob's alpha at `r` (0 center, 1 edge). */
export function roundAlpha(r: number): number {
    if (r >= 1) return 0;
    const a = 1 - r * r;
    return a * a;
}

/**
 * The streak's alpha at `u` across (-1..1) and `t` along (0 at the feet end,
 * 1 at the far end): it rises fast at the feet and fades out by the far end.
 */
export function streakAlpha(u: number, t: number): number {
    if (t <= 0 || t >= 1 || Math.abs(u) >= 1) return 0;
    const across = (1 - u * u) ** 1.5;
    const rise = Math.min(1, t / 0.25);
    const fade = (1 - t) ** 1.3;
    return across * rise * rise * (3 - 2 * rise) * fade;
}

const TILE = 64;

/** The two-tile atlas: the round blob left, the streak right (feet end at the top). */
function blobAtlas(): CanvasTexture {
    const texture = paintCanvasTexture(TILE * 2, TILE, (g) => {
        const image = g.createImageData(TILE * 2, TILE);
        const d = image.data;
        for (let py = 0; py < TILE; py++)
            for (let px = 0; px < TILE * 2; px++) {
                const tx = px % TILE;
                const u = ((tx + 0.5) / TILE) * 2 - 1;
                const v = ((py + 0.5) / TILE) * 2 - 1;
                const a =
                    px < TILE
                        ? roundAlpha(Math.hypot(u, v))
                        : streakAlpha(u, (py + 0.5) / TILE);
                // black, the darkness in alpha (never sRGB-decoded)
                d[(py * TILE * 2 + px) * 4 + 3] = Math.round(255 * a);
            }
        g.putImageData(image, 0, 0);
    });
    texture.anisotropy = 4;
    return texture;
}

/** Each instance's opacity from its color's red; its tile from green picks the atlas half. */
function patchBlobShader(material: MeshBasicMaterial): void {
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
            "#include <color_vertex>",
            "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n\tvMapUv.x = vMapUv.x * 0.5 + 0.5 * instanceColor.g;\n#endif",
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            "#ifdef USE_COLOR\n\tdiffuseColor.a *= vColor.r;\n#endif",
        );
    };
    material.customProgramCacheKey = () => "view3d-blob-shadow";
}

/** The blob shadows for `slots` performers: one mesh, one draw call. */
export class BlobShadows {
    readonly mesh: InstancedMesh;
    private light: BlobLight = AMBIENT_BLOB_LIGHT;
    private readonly slots: number;

    constructor(slots: number) {
        this.slots = slots;
        const quad = new PlaneGeometry(1, 1);
        quad.rotateX(-Math.PI / 2);
        const material = setGroundLayer(
            new MeshBasicMaterial({
                color: 0x000000,
                map: blobAtlas(),
                transparent: true,
                depthWrite: false,
            }),
            GROUND_LAYER.contact,
        );
        patchBlobShader(material);
        const capacity = slots * (1 + MAX_BLOB_LAMPS);
        const mesh = new InstancedMesh(quad, material, capacity);
        mesh.name = "view3d-marcher-contact";
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.instanceColor = new InstancedBufferAttribute(
            new Float32Array(capacity * 3),
            3,
        );
        mesh.instanceColor.setUsage(DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = BLOB_RENDER_ORDER;
        mesh.count = slots;
        this.mesh = mesh;
    }

    /** Where the light comes from; applies from the next `writeFrame`. */
    setLight(light: BlobLight): void {
        this.light = light;
    }

    writeFrame(
        xz: Float32Array,
        placed: Uint8Array,
        scale: Float32Array | null,
        lift: Float32Array | null,
    ): void {
        this.mesh.count = writeBlobFrame(
            this.light,
            this.slots,
            xz,
            placed,
            scale,
            lift,
            this.mesh.instanceMatrix.array as Float32Array,
            this.mesh.instanceColor!.array as Float32Array,
        );
        this.mesh.instanceMatrix.needsUpdate = true;
        this.mesh.instanceColor!.needsUpdate = true;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        const material = this.mesh.material as MeshBasicMaterial;
        material.map?.dispose();
        material.dispose();
        this.mesh.dispose();
    }
}
