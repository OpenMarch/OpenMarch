// cspell:ignore fract roughnessmap
import type {
    MeshStandardMaterial,
    Texture,
    WebGLProgramParametersWithUniforms,
} from "three";
import { FIVE_YARDS } from "./turfPlan";

/**
 * Synthetic turf's lay (docs/3d/fidelity.md section 5, item 2). The turf
 * goes down in rolls 5 yards wide, and the fibers of neighboring rolls lean
 * opposite ways, toward one sideline or the other. Fibers leaning away from
 * the eye catch the light and look lighter; leaning toward it, darker. So
 * the 5-yard bands show most from the sidelines at a low angle, fade from
 * overhead and from the end zones, and swap light for dark from the other
 * sideline.
 *
 * Patches the field's `MeshStandardMaterial`: a world-position varying, and
 * after `map_fragment` the albedo scaled by `1 + LAY * s * along * graze`,
 * where `s` is +1 on even bands (the ones the canvas paints light, so the
 * front sideline sees them light) and -1 on odd ones, `along` is the view
 * direction's share along z, and `graze` how low the view is. A few ALU ops,
 * no texture taps, every quality.
 *
 * The same patch also carries the blade detail of every turf field, grass
 * or synthetic (fork #1267 item 4): the packed turf detail map
 * (`detailMaps("turf")`) sampled in world space at two scales, its tilt added
 * to the normal and its roughness to the fibers'. Both scales fade out as a
 * tile's texels get smaller than a pixel, and a meters-wide noise varies
 * their strength so the repeats don't line up. Paint (anything not
 * green-dominant in the canvas) keeps a third of the tilt and is a touch
 * rougher: flatter and chalkier than the grass.
 */

/** How much the lay brightens or darkens a band at a grazing view. */
export const TURF_LAY = 0.05;

/** The shader chunks the patch hooks; a test pins them to three's. */
export const TURF_SHEEN_CHUNKS = {
    vertex: ["#include <common>", "#include <project_vertex>"],
    fragment: [
        "#include <common>",
        "#include <map_fragment>",
        "#include <roughnessmap_fragment>",
        "#include <normal_fragment_maps>",
        "#include <lights_physical_fragment>",
    ],
} as const;

const KEY = "turfSheen4";

/** Meters one tile of the fine turf detail covers. */
export const TURF_DETAIL_TILE = 0.5;
/** Meters one tile of the coarse, rotated second sample covers. */
export const TURF_DETAIL_TILE_COARSE = 1.3;
/** Strength of the detail tilt on the grass. */
export const TURF_DETAIL_NORMAL = 0.5;
/** Share of the tilt that paint keeps. */
export const TURF_PAINT_RELIEF = 0.35;

/** Contrast of the blade-scale grain at full strength (near the camera). */
export const TURF_GRAIN = 0.24;
/** How much a grazing view lifts the fibers toward a pale sheen. */
export const TURF_SHEEN = 0.12;
/**
 * The fibers' specular, as a share of a plain dielectric's. A field of thin
 * blades scatters the lamps instead of mirroring them: at full strength the
 * surface's grazing Fresnel laid a white veil over the whole far field, which
 * read pale and yellow beside the photos' saturated green.
 */
export const TURF_SPECULAR = 0.2;
/** Share of the surface that is rubber crumb showing between fibers. */
export const TURF_CRUMB = 0.12;

/** Smooth value noise over a unit grid, 0 to 1. */
const NOISE_GLSL = `
#define TURF_GRAIN ${TURF_GRAIN.toFixed(3)}
#define TURF_SHEEN ${TURF_SHEEN.toFixed(3)}
#define TURF_CRUMB ${TURF_CRUMB.toFixed(3)}
float turfHash(vec2 p) {
    // Tiles every 1024 cells, which keeps the products small enough for
    // float precision far from the origin.
    p = fract(mod(p, 1024.0) * vec2(0.1031, 0.1030) + 0.37);
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float turfNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = turfHash(i);
    float b = turfHash(i + vec2(1.0, 0.0));
    float c = turfHash(i + vec2(0.0, 1.0));
    float d = turfHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

export interface TurfShaderOptions {
    /** Synthetic turf's lay, grain, crumb and dull specular. */
    synthetic: boolean;
    /** Lay strength (synthetic only). */
    lay?: number;
    /** The packed turf detail map (`detailMaps("turf")`), or none. */
    detail?: Texture | null;
    /** The detail map's texels per side. */
    detailSize?: number;
}

/** Synthetic turf's albedo terms, after `map_fragment`. */
const SYNTHETIC_GLSL = [
    `float turfBand = floor(vTurfWorld.x / ${FIVE_YARDS.toFixed(4)});`,
    "float turfSide = mod(turfBand, 2.0) < 0.5 ? 1.0 : -1.0;",
    "vec3 turfView = cameraPosition - vTurfWorld;",
    "float turfFlat = max(length(turfView.xz), 1e-3);",
    "float turfAlong = turfView.z / turfFlat;",
    "float turfGraze = turfFlat / max(length(turfView), 1e-3);",
    "diffuseColor.rgb *= 1.0 + uTurfLay * turfSide * turfAlong * turfGraze;",
    // The fibers' sheen: seen low across the field their sides
    // catch the lamps, a lift with no change of hue. It stays
    // mostly the fibers' own green: lit polyethylene keeps its
    // color, and a lift toward gray (with the surface's grazing
    // Fresnel on top) washed the far field out pale.
    "float turfGray = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));",
    "diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.1 + vec3(turfGray) * 0.25, TURF_SHEEN * pow(turfGraze, 8.0));",
    // A soft unevenness meters across, so a wide view of the field
    // is never one flat green (procedural: nothing tiles).
    "diffuseColor.rgb *= 0.97 + 0.06 * turfNoise(vTurfWorld.xz * 0.14 + 3.0);",
    // Blade-scale grain the texture is too coarse for up close:
    // fiber tufts about a centimeter across and a few long, faded
    // out where a tuft gets smaller than a pixel.
    "vec2 turfTuft = vTurfWorld.xz * vec2(110.0, 38.0);",
    "float turfFade = clamp(1.5 - 1.2 * length(fwidth(turfTuft)), 0.0, 1.0);",
    "float turfGrain = turfNoise(turfTuft) * 0.6 + turfNoise(turfTuft * 2.7 + 17.0) * 0.4;",
    "diffuseColor.rgb *= 1.0 + (turfGrain - 0.5) * TURF_GRAIN * turfFade;",
    // The rubber crumb between the fibers: dark specks a few
    // millimeters across, only where they are bigger than a pixel.
    "vec2 turfCrumbP = vTurfWorld.xz * 180.0;",
    "float turfCrumbFade = clamp(1.6 - 1.4 * length(fwidth(turfCrumbP)), 0.0, 1.0);",
    "float turfCrumbAt = step(1.0 - TURF_CRUMB, turfHash(floor(turfCrumbP)));",
    "diffuseColor.rgb *= 1.0 - 0.45 * turfCrumbAt * turfCrumbFade;",
];

/**
 * The blade detail, after `map_fragment` (before the synthetic terms, so the
 * paint test reads the canvas's own color): leaves `turfTilt` (world xz) and
 * `turfRough` for the roughness and normal hooks.
 */
function detailGlsl(size: number): string[] {
    const fine = (1 / TURF_DETAIL_TILE).toFixed(4);
    const coarse = (1 / TURF_DETAIL_TILE_COARSE).toFixed(4);
    const ratio = (TURF_DETAIL_TILE / TURF_DETAIL_TILE_COARSE).toFixed(4);
    return [
        // Paint is whatever isn't green-dominant: lines, numbers, end zones.
        "float turfPaint = 1.0 - smoothstep(0.01, 0.04, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));",
        `vec2 turfUvA = vTurfWorld.xz * ${fine};`,
        `vec2 turfUvB = mat2(0.8, -0.6, 0.6, 0.8) * vTurfWorld.xz * ${coarse} + 0.31;`,
        // Texels per pixel of the fine tile; each scale fades as its texels
        // shrink below a pixel, well before the mips go to mush.
        `float turfTexels = length(fwidth(turfUvA)) * ${size.toFixed(1)};`,
        "float turfFadeA = 1.0 - smoothstep(1.0, 4.0, turfTexels);",
        `float turfFadeB = 1.0 - smoothstep(1.0, 4.0, turfTexels * ${ratio});`,
        "vec3 turfA = texture2D(uTurfDetail, turfUvA).rgb;",
        "vec3 turfB = texture2D(uTurfDetail, turfUvB).rgb;",
        // A meters-wide variation of strength, so neither tile repeats
        // evenly.
        "float turfMacro = 0.6 + 0.8 * turfNoise(vTurfWorld.xz * 0.23 + 11.0);",
        "vec2 turfTilt = (turfA.xy * 2.0 - 1.0) * turfFadeA",
        "    + mat2(0.8, 0.6, -0.6, 0.8) * (turfB.xy * 2.0 - 1.0) * (0.45 * turfFadeB);",
        "turfTilt *= TURF_DETAIL_NORMAL * turfMacro * mix(1.0, TURF_PAINT_RELIEF, turfPaint);",
        "float turfRough = 1.0 + (turfA.z - 0.5) * 0.3 * turfFadeA + 0.06 * turfPaint;",
    ];
}

export function patchTurfShader(
    shader: Pick<
        WebGLProgramParametersWithUniforms,
        "vertexShader" | "fragmentShader" | "uniforms"
    >,
    options: TurfShaderOptions,
): void {
    const { synthetic, detail } = options;
    shader.uniforms.uTurfLay = { value: options.lay ?? TURF_LAY };
    if (detail) shader.uniforms.uTurfDetail = { value: detail };
    shader.vertexShader = shader.vertexShader
        .replace(
            "#include <common>",
            "#include <common>\nvarying vec3 vTurfWorld;",
        )
        .replace(
            "#include <project_vertex>",
            "#include <project_vertex>\nvTurfWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        );
    const head = [
        "#include <common>",
        "varying vec3 vTurfWorld;",
        "uniform float uTurfLay;",
        detail ? "uniform sampler2D uTurfDetail;" : "",
        `#define TURF_DETAIL_NORMAL ${TURF_DETAIL_NORMAL.toFixed(3)}`,
        `#define TURF_PAINT_RELIEF ${TURF_PAINT_RELIEF.toFixed(3)}`,
        NOISE_GLSL,
    ];
    const albedo = [
        "#include <map_fragment>",
        ...(detail ? detailGlsl(options.detailSize ?? 512) : []),
        ...(synthetic ? SYNTHETIC_GLSL : []),
    ];
    let frag = shader.fragmentShader
        .replace("#include <common>", head.join("\n"))
        .replace("#include <map_fragment>", albedo.join("\n"));
    if (detail)
        frag = frag
            .replace(
                "#include <roughnessmap_fragment>",
                "#include <roughnessmap_fragment>\nroughnessFactor = min(1.0, roughnessFactor * turfRough);",
            )
            .replace(
                "#include <normal_fragment_maps>",
                // The field is flat and level: tilt its normal by the world
                // xz slope, taken into view space.
                "#include <normal_fragment_maps>\nnormal = normalize(normal + mat3(viewMatrix) * vec3(turfTilt.x, 0.0, turfTilt.y));",
            );
    shader.fragmentShader = frag;
    if (synthetic) patchTurfSpecular(shader);
}

/** Scales a standard material's specular to the fibers' (`TURF_SPECULAR`). */
function patchTurfSpecular(
    shader: Pick<WebGLProgramParametersWithUniforms, "fragmentShader">,
): void {
    shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_physical_fragment>",
        [
            "#include <lights_physical_fragment>",
            `material.specularColor *= ${TURF_SPECULAR.toFixed(3)};`,
            `material.specularColorBlended *= ${TURF_SPECULAR.toFixed(3)};`,
            `material.specularF90 *= ${TURF_SPECULAR.toFixed(3)};`,
        ].join("\n"),
    );
}

/**
 * Gives a turf material its shader: blade detail when `detail` is given, and
 * synthetic turf's lay, grain and crumb when `synthetic`. Does nothing for
 * plain grass without detail.
 */
export function applyTurfShader(
    material: MeshStandardMaterial,
    options: TurfShaderOptions,
): void {
    if (!options.synthetic && !options.detail) return;
    const lay = options.lay ?? TURF_LAY;
    material.onBeforeCompile = (shader) =>
        patchTurfShader(shader, { ...options, lay });
    const parts = [
        KEY,
        options.synthetic ? `lay${lay}` : "grass",
        options.detail ? `detail${options.detailSize ?? 512}` : "flat",
    ];
    material.customProgramCacheKey = () => parts.join(":");
}

/** Gives a material synthetic turf's lay (and blade detail, if given). */
export function applyTurfSheen(
    material: MeshStandardMaterial,
    lay = TURF_LAY,
    detail: Texture | null = null,
): void {
    applyTurfShader(material, { synthetic: true, lay, detail });
}
