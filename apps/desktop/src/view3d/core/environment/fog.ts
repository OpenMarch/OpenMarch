/**
 * The 3D View's haze: aerial perspective that leaves the field alone.
 *
 * three's `FogExp2` (1 - e^-(kd)²) can't do what the brief asks
 * (fidelity.md §6): under 3% on the field at 120 m forces it so steep that
 * it washes out the land and the horizon past 700 m, and `Fog` is a
 * smoothstep that barely touches the far stands. So the scene keeps a
 * `FogExp2` for its color and density uniforms, and `installHaze` swaps its
 * curve for one that suits a stadium:
 *
 * - Nothing within `FOG_CLEAR` of the camera: the field from the press box.
 * - Past it, haze grows with distance like real air, 1 - e^-k(d - clear),
 *   so the far stands lift a little and the horizon a little more.
 * - By the sky dome's edge everything is the fog color, the sky's bottom,
 *   so the ground meets the sky without a seam.
 *
 * `d` is the view depth, as three's fog uses. The land's own shader uses
 * the same curve (`HAZE_GLSL`), so the kits' ground and the land agree.
 */
import { ShaderChunk } from "three";
import { SKY_RADIUS } from "./sky";

/** No haze this close to the camera, meters. */
export const FOG_CLEAR = 80;
/** Ground is fully fog-colored from here to the sky dome's edge, meters. */
export const FOG_EDGE_START = SKY_RADIUS * 0.8;
export const FOG_EDGE_END = SKY_RADIUS * 0.98;

/** Drill must stay sharp: at most this much haze on the field at 120 m. */
export const FOG_FIELD_MAX = 0.03;
/** The press box's farthest field corner, about. */
export const FOG_FIELD_DISTANCE = 120;

const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/**
 * How far toward the fog color the haze takes a surface `distance` meters
 * away, 0..1, at `density` (the preset's `fogDensity`, per meter).
 */
export function fogAmount(distance: number, density: number): number {
    const air = 1 - Math.exp(-density * Math.max(distance - FOG_CLEAR, 0));
    return Math.max(air, smoothstep(FOG_EDGE_START, FOG_EDGE_END, distance));
}

/** `fogAmount` in GLSL: `float omHaze(float d, float k)`. */
export const HAZE_GLSL = /* glsl */ `
float omHaze(float d, float k) {
    float air = 1.0 - exp(-k * max(d - ${FOG_CLEAR.toFixed(1)}, 0.0));
    return max(air, smoothstep(${FOG_EDGE_START.toFixed(1)}, ${FOG_EDGE_END.toFixed(1)}, d));
}
`;

const STOCK_EXP2 =
    "float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );";
const HAZE_EXP2 = `float fogFactor = max( 1.0 - exp( - fogDensity * max( vFogDepth - ${FOG_CLEAR.toFixed(1)}, 0.0 ) ), smoothstep( ${FOG_EDGE_START.toFixed(1)}, ${FOG_EDGE_END.toFixed(1)}, vFogDepth ) );`;

/**
 * Gives every `FogExp2` in this window the haze curve above. Idempotent;
 * call it before the first frame with fog (`createEnvironment` does). Only
 * the 3D View uses `FogExp2`, so nothing else changes. Returns false if
 * three's fog chunk no longer has the line it replaces (a three upgrade):
 * fog then falls back to plain `FogExp2`, which is denser at range.
 */
export function installHaze(): boolean {
    const chunk = ShaderChunk.fog_fragment;
    if (chunk.includes(HAZE_EXP2)) return true;
    if (!chunk.includes(STOCK_EXP2)) {
        // eslint-disable-next-line no-console -- a silent miss changes the look
        console.warn(
            "3D View: three's fog chunk changed; the haze falls back to FogExp2",
        );
        return false;
    }
    (ShaderChunk as Record<string, string>).fog_fragment = chunk.replace(
        STOCK_EXP2,
        HAZE_EXP2,
    );
    return true;
}
