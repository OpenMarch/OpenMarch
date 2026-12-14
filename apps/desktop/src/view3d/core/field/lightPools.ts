// cspell:ignore roughnessmap
import type {
    Material,
    Vector3Tuple,
    WebGLProgramParametersWithUniforms,
} from "three";
import type { FieldLamp } from "../types";

/**
 * The floodlights' pools of light on the field at night (fork #1267, item 5),
 * painted into the field's shader instead of a real light per lamp: every
 * real light costs per pixel on every lit material, and a stadium has dozens
 * of heads.
 *
 * Each lamp lays an elliptical pool around where its beam lands, longer
 * along the throw than across it, and wider the farther it throws. The pools
 * add up and saturate, then scale the field's albedo between `POOL_FLOOR`
 * (where no beam reaches) and `POOL_FLOOR + POOL_LIFT`: the middle of the
 * field, where every pole overlaps, is brightest, and the light falls off
 * toward the corners and the stands, as real pole lighting does (a high
 * school field's max to min is 2:1 to 3:1). By day the level is 0 and the
 * field is untouched.
 *
 * A few ALU ops and `MAX_LIGHT_POOLS` exps per field pixel, no texture taps,
 * every quality. `poolLight` is the same sum for tests.
 */

/** The most lamps a field paints pools for; heads past this are dropped. */
export const MAX_LIGHT_POOLS = 8;
/** The field's brightness where no beam reaches, against its daytime albedo. */
export const POOL_FLOOR = 0.4;
/** How much fully overlapping beams add on top of the floor. */
export const POOL_LIFT = 0.8;
/** A pool's half-length along the throw and half-width across, per meter of throw. */
export const POOL_ALONG = 0.48;
export const POOL_ACROSS = 0.36;
/** One nominal lamp's share of a saturated pool. */
export const POOL_GAIN = 0.7;

/** A pool on the ground, world x/z. */
export interface LightPool {
    /** Where the beam lands. */
    center: [number, number];
    /** Unit horizontal direction of the throw (from the lamp to the center). */
    dir: [number, number];
    /** Half-length along the throw and half-width across, meters. */
    along: number;
    across: number;
    gain: number;
}

/**
 * The pools of `lamps` (world space): each centered where its beam lands,
 * sized by how far it throws. At most `MAX_LIGHT_POOLS`.
 */
export function lightPoolsOf(lamps: readonly FieldLamp[]): LightPool[] {
    return lamps.slice(0, MAX_LIGHT_POOLS).map((lamp) => {
        const [px, py, pz] = lamp.position;
        const [tx, ty, tz] = lamp.target;
        const dx = tx - px;
        const dz = tz - pz;
        const flat = Math.hypot(dx, dz) || 1;
        const throwM = Math.hypot(dx, ty - py, dz);
        return {
            center: [tx, tz],
            dir: [dx / flat, dz / flat],
            along: POOL_ALONG * throwM,
            across: POOL_ACROSS * throwM,
            gain: POOL_GAIN * lamp.power,
        };
    });
}

/** The pools' summed light at world (x, z), before the floor and lift. */
export function poolSum(
    pools: readonly LightPool[],
    x: number,
    z: number,
): number {
    let sum = 0;
    for (const p of pools) {
        const ox = x - p.center[0];
        const oz = z - p.center[1];
        const along = ox * p.dir[0] + oz * p.dir[1];
        const across = ox * p.dir[1] - oz * p.dir[0];
        sum +=
            p.gain *
            Math.exp(
                -(
                    (along * along) / (p.along * p.along) +
                    (across * across) / (p.across * p.across)
                ),
            );
    }
    return sum;
}

/**
 * What the field's albedo is scaled by at world (x, z): 1 by day (`level`
 * 0), the pools' light at night (`level` 1, the lamps' level).
 */
export function poolLight(
    pools: readonly LightPool[],
    x: number,
    z: number,
    level: number,
): number {
    const lit = POOL_FLOOR + POOL_LIFT * (1 - Math.exp(-poolSum(pools, x, z)));
    return 1 + (lit - 1) * level;
}

/**
 * The chunks the patch hooks; a test pins them to three's. The pools scale
 * the albedo just before `roughnessmap_fragment`, after `map_fragment` and
 * whatever a turf patch adds after it (`turfSheen.ts`), so the turf's paint
 * test reads the canvas's daytime color, not the pooled one.
 */
export const LIGHT_POOL_CHUNKS = {
    vertex: ["#include <common>", "#include <project_vertex>"],
    fragment: ["#include <common>", "#include <roughnessmap_fragment>"],
} as const;

const KEY = "lightPools2";

/** The uniforms one field material's pools live in. */
export interface LightPoolUniforms {
    uPoolA: { value: number[] };
    uPoolB: { value: number[] };
    uPoolLevel: { value: number };
}

function createUniforms(): LightPoolUniforms {
    return {
        // Per pool: center x, z, throw direction x, z.
        uPoolA: { value: new Array<number>(MAX_LIGHT_POOLS * 4).fill(0) },
        // Per pool: 1 / along², 1 / across², gain, unused.
        uPoolB: { value: new Array<number>(MAX_LIGHT_POOLS * 4).fill(0) },
        uPoolLevel: { value: 0 },
    };
}

/** Writes `pools` and `level` into the uniforms. */
export function setPoolUniforms(
    u: LightPoolUniforms,
    pools: readonly LightPool[],
    level: number,
): void {
    u.uPoolA.value.fill(0);
    u.uPoolB.value.fill(0);
    pools.slice(0, MAX_LIGHT_POOLS).forEach((p, i) => {
        u.uPoolA.value.splice(
            i * 4,
            4,
            p.center[0],
            p.center[1],
            p.dir[0],
            p.dir[1],
        );
        u.uPoolB.value.splice(
            i * 4,
            4,
            1 / (p.along * p.along),
            1 / (p.across * p.across),
            p.gain,
            0,
        );
    });
    u.uPoolLevel.value = pools.length > 0 ? level : 0;
}

const GLSL = /* glsl */ `
#define POOL_COUNT ${MAX_LIGHT_POOLS}
uniform vec4 uPoolA[POOL_COUNT];
uniform vec4 uPoolB[POOL_COUNT];
uniform float uPoolLevel;
varying vec3 vPoolWorld;
`;

const APPLY = /* glsl */ `
if (uPoolLevel > 0.0) {
    float poolSum = 0.0;
    for (int i = 0; i < POOL_COUNT; i++) {
        vec2 o = vPoolWorld.xz - uPoolA[i].xy;
        float along = dot(o, uPoolA[i].zw);
        float across = o.x * uPoolA[i].w - o.y * uPoolA[i].z;
        poolSum += uPoolB[i].z * exp(-(along * along * uPoolB[i].x + across * across * uPoolB[i].y));
    }
    float poolLit = ${POOL_FLOOR.toFixed(3)} + ${POOL_LIFT.toFixed(3)} * (1.0 - exp(-poolSum));
    diffuseColor.rgb *= mix(1.0, poolLit, uPoolLevel);
}
`;

/** Adds the pools to a standard material's shader source. */
export function patchLightPools(
    shader: Pick<
        WebGLProgramParametersWithUniforms,
        "vertexShader" | "fragmentShader" | "uniforms"
    >,
    uniforms: LightPoolUniforms,
): void {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
        .replace(
            "#include <common>",
            "#include <common>\nvarying vec3 vPoolWorld;",
        )
        .replace(
            "#include <project_vertex>",
            "#include <project_vertex>\nvPoolWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        );
    shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${GLSL}`)
        .replace(
            "#include <roughnessmap_fragment>",
            `${APPLY}\n#include <roughnessmap_fragment>`,
        );
}

/**
 * Gives a field material painted pools of light, on top of whatever shader
 * patch it already has (`turfSheen.ts`). Returns a setter for the pools (world
 * space) and the lamps' level; it only writes uniforms, so it costs nothing
 * to call again.
 */
export function applyLightPools(
    material: Material,
): (pools: readonly LightPool[], level: number) => void {
    const uniforms = createUniforms();
    const before = material.onBeforeCompile.bind(material);
    const beforeKey = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        patchLightPools(shader, uniforms);
    };
    material.customProgramCacheKey = () => `${beforeKey()}:${KEY}`;
    return (pools, level) => setPoolUniforms(uniforms, pools, level);
}

/** The lamps moved from kit-root space to world space by `toWorld`. */
export function lampsToWorld(
    lamps: readonly FieldLamp[],
    toWorld: (p: Vector3Tuple) => Vector3Tuple,
): FieldLamp[] {
    return lamps.map((l) => ({
        ...l,
        position: toWorld(l.position),
        target: toWorld(l.target),
    }));
}
