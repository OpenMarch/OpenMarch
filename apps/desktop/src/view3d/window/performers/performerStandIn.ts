// cspell:ignore beginnormal emissivemap
/**
 * Tasteful stylized stand-in figures drawn for performers while the full
 * animated om-pose models stream in and bake.
 *
 * Replaces plain unturned cylinders with a sculpted, directional human
 * silhouette (tapered trousers base, sloped-shoulder torso, rounded head and
 * forward visor/shako crest pointing +Z) plus a subtle satin architectural
 * rim sheen so it is immediately clear both where every performer stands and
 * faces, and that richer animated models are still loading in.
 *
 * Single instanced draw call, zero external assets, built in < 1 ms.
 */
import {
    BufferGeometry,
    Float32BufferAttribute,
    MeshStandardMaterial,
    Vector3,
    type WebGLProgramParametersWithUniforms,
} from "three";
import { STAND_Y } from "./performerData";

const PART_LEGS = 0;
const PART_TORSO = 1;
const PART_HEAD = 2;
const PART_CREST = 3;

interface RingSpec {
    y: number;
    rx: number;
    rz: number;
    zOffset: number;
    shade: number;
}

/**
 * Builds the stylized marcher stand-in geometry (base at y = 0, top ~1.76 m,
 * facing +Z). About 120 triangles total.
 */
export function buildStandInGeometry(): BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const parts: number[] = [];
    const shades: number[] = [];

    type V = { p: Vector3; n: Vector3; shade: number };

    const pushTri = (a: V, b: V, c: V, part: number, center: Vector3) => {
        const ab = new Vector3().subVectors(b.p, a.p);
        const ac = new Vector3().subVectors(c.p, a.p);
        const face = ab.cross(ac);
        if (face.lengthSq() < 1e-12) return;
        const mid = new Vector3()
            .add(a.p)
            .add(b.p)
            .add(c.p)
            .divideScalar(3)
            .sub(center);
        const order = face.dot(mid) < 0 ? [a, c, b] : [a, b, c];
        for (const v of order) {
            positions.push(v.p.x, v.p.y, v.p.z);
            normals.push(v.n.x, v.n.y, v.n.z);
            parts.push(part);
            shades.push(v.shade);
        }
    };

    const ring = (spec: RingSpec, segs: number, liftY = 0): V[] =>
        Array.from({ length: segs }, (_, k) => {
            const a = ((k + 0.5) / segs) * Math.PI * 2;
            const ca = Math.cos(a);
            const sa = Math.sin(a);
            const x = ca * spec.rx;
            const z = sa * spec.rz;
            return {
                p: new Vector3(x, spec.y, spec.zOffset + z),
                n: new Vector3(ca / spec.rx, liftY, sa / spec.rz).normalize(),
                shade: spec.shade,
            };
        });

    const loft = (
        loops: V[][],
        part: number,
        center: Vector3,
        capTop?: V,
        capBottom?: V,
    ) => {
        for (let i = 0; i + 1 < loops.length; i++) {
            const a = loops[i];
            const b = loops[i + 1];
            for (let k = 0; k < a.length; k++) {
                const j = (k + 1) % a.length;
                pushTri(a[k], a[j], b[j], part, center);
                pushTri(a[k], b[j], b[k], part, center);
            }
        }
        if (capTop) {
            const top = loops[loops.length - 1];
            for (let k = 0; k < top.length; k++) {
                const j = (k + 1) % top.length;
                pushTri(top[k], top[j], capTop, part, center);
            }
        }
        if (capBottom) {
            const bot = loops[0];
            for (let k = 0; k < bot.length; k++) {
                const j = (k + 1) % bot.length;
                pushTri(bot[k], bot[j], capBottom, part, center);
            }
        }
    };

    const segs = 10;

    // 1. Tapered lower body / trousers column (feet to waist).
    const legRings: RingSpec[] = [
        { y: 0.0, rx: 0.135, rz: 0.115, zOffset: 0.01, shade: 0.66 },
        { y: 0.14, rx: 0.125, rz: 0.1, zOffset: 0.0, shade: 0.78 },
        { y: 0.86, rx: 0.155, rz: 0.115, zOffset: 0.0, shade: 0.94 },
    ];
    loft(
        legRings.map((r) => ring(r, segs, 0.05)),
        PART_LEGS,
        new Vector3(0, 0.43, 0),
    );

    // 2. Athletic torso with sloped shoulders and subtle forward chest (+Z).
    const torsoRings: RingSpec[] = [
        { y: 0.86, rx: 0.155, rz: 0.115, zOffset: 0.0, shade: 0.82 },
        { y: 1.06, rx: 0.165, rz: 0.115, zOffset: 0.01, shade: 0.92 },
        { y: 1.32, rx: 0.235, rz: 0.125, zOffset: 0.015, shade: 1.02 },
        { y: 1.42, rx: 0.205, rz: 0.105, zOffset: 0.005, shade: 1.06 },
        { y: 1.48, rx: 0.07, rz: 0.068, zOffset: 0.0, shade: 0.9 },
    ];
    loft(
        torsoRings.map((r, idx) =>
            ring(r, segs, idx >= 3 ? 0.55 : idx === 2 ? 0.15 : 0.0),
        ),
        PART_TORSO,
        new Vector3(0, 1.18, 0.01),
    );

    // 3. Sculpted head + clean shako crown silhouette.
    const headSegs = 10;
    const headRings: RingSpec[] = [
        { y: 1.48, rx: 0.068, rz: 0.07, zOffset: 0.005, shade: 0.78 },
        { y: 1.56, rx: 0.095, rz: 0.108, zOffset: 0.012, shade: 0.95 },
        { y: 1.66, rx: 0.1, rz: 0.112, zOffset: 0.01, shade: 1.0 },
        { y: 1.74, rx: 0.092, rz: 0.1, zOffset: 0.005, shade: 1.04 },
    ];
    loft(
        headRings.map((r, idx) => ring(r, headSegs, idx === 3 ? 0.6 : 0.0)),
        PART_HEAD,
        new Vector3(0, 1.61, 0.01),
        {
            p: new Vector3(0, 1.76, 0.005),
            n: new Vector3(0, 1, 0),
            shade: 1.08,
        },
    );

    // 4. Subtle forward visor / directional crest on +Z so facing reads cleanly.
    const visorCenter = new Vector3(0, 1.65, 0.04);
    const v = (
        x: number,
        y: number,
        z: number,
        n: Vector3,
        shade: number,
    ): V => ({
        p: new Vector3(x, y, z),
        n: n.clone().normalize(),
        shade,
    });
    const up = new Vector3(0, 0.8, 0.6);
    const dn = new Vector3(0, -0.8, 0.6);
    const vl = v(-0.085, 1.655, 0.1, up, 1.05);
    const vr = v(0.085, 1.655, 0.1, up, 1.05);
    const vf = v(0, 1.635, 0.175, up, 1.12);
    const vlb = v(-0.085, 1.64, 0.1, dn, 0.85);
    const vrb = v(0.085, 1.64, 0.1, dn, 0.85);
    const vfb = v(0, 1.625, 0.175, dn, 0.9);
    pushTri(vl, vr, vf, PART_CREST, visorCenter);
    pushTri(vlb, vfb, vrb, PART_CREST, visorCenter);
    pushTri(vl, vf, vfb, PART_CREST, visorCenter);
    pushTri(vl, vfb, vlb, PART_CREST, visorCenter);
    pushTri(vr, vrb, vfb, PART_CREST, visorCenter);
    pushTri(vr, vfb, vf, PART_CREST, visorCenter);

    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(positions, 3));
    g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
    g.setAttribute("aPart", new Float32BufferAttribute(parts, 1));
    g.setAttribute("aShade", new Float32BufferAttribute(shades, 1));
    return g;
}

const STAND_IN_VERT_HEAD = /* glsl */ `
attribute float aPart;
attribute float aShade;
varying float vStandInPart;
varying float vStandInShade;
`;

const STAND_IN_VERT_BODY = /* glsl */ `
vStandInPart = aPart;
vStandInShade = aShade;
`;

const STAND_IN_FRAG_HEAD = /* glsl */ `
varying float vStandInPart;
varying float vStandInShade;
`;

const STAND_IN_FRAG_COLOR = /* glsl */ `
{
    vec3 baseCol = diffuseColor.rgb;
    if (vStandInPart < 0.5) {
        // Trousers / base: grounded darker charcoal-tinted version of the uniform
        diffuseColor.rgb = mix(vec3(0.08, 0.09, 0.11), baseCol * 0.42, 0.45) * vStandInShade;
    } else if (vStandInPart < 1.5) {
        // Torso / jacket: clean satin uniform color with gentle vertical shading
        diffuseColor.rgb = baseCol * vStandInShade;
    } else if (vStandInPart < 2.5) {
        // Head / shako: crisp architectural neutral-light cap
        diffuseColor.rgb = mix(vec3(0.76, 0.78, 0.82), baseCol, 0.25) * vStandInShade;
    } else {
        // Forward visor / crest: subtle bright directional cue
        diffuseColor.rgb = mix(vec3(0.92, 0.93, 0.96), baseCol, 0.18) * vStandInShade;
    }
}
`;

const STAND_IN_FRAG_RIM = /* glsl */ `
{
    // Subtle satin Fresnel rim so stand-in figures read as a clean preview state
    float ndv = clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
    float rim = pow(1.0 - ndv, 2.6);
    totalEmissiveRadiance += mix(diffuseColor.rgb, vec3(0.88, 0.92, 1.0), 0.35) * rim * 0.24;
}
`;

/**
 * Satin architectural-preview material for stand-in figures: per-instance
 * uniform tint on the torso, grounded dark trousers, clean neutral head, and
 * a soft Fresnel rim that reads clearly as a temporary preview while full
 * animated models load in.
 */
export function createStandInMaterial(): MeshStandardMaterial {
    const material = new MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.48,
        metalness: 0.05,
    });
    material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
        shader.vertexShader =
            STAND_IN_VERT_HEAD +
            shader.vertexShader.replace(
                "#include <begin_vertex>",
                `#include <begin_vertex>\n${STAND_IN_VERT_BODY}`,
            );
        shader.fragmentShader =
            STAND_IN_FRAG_HEAD +
            shader.fragmentShader
                .replace(
                    "#include <color_fragment>",
                    `#include <color_fragment>\n${STAND_IN_FRAG_COLOR}`,
                )
                .replace(
                    "#include <emissivemap_fragment>",
                    `#include <emissivemap_fragment>\n${STAND_IN_FRAG_RIM}`,
                );
    };
    material.customProgramCacheKey = () => "performer-stand-in";
    return material;
}

/**
 * Writes rotated translation matrices for every placed stand-in figure,
 * facing `headings[i]` (radians, 0 = +Z) with height scale `scales[i]`.
 * Unplaced instances get zero matrices so they aren't drawn.
 */
export function writeStandInMatrices(
    count: number,
    xz: Float32Array,
    headings: Float32Array,
    placed: Uint8Array,
    matrices: Float32Array,
    lift: Float32Array | null = null,
    scales: Float32Array | null = null,
): void {
    for (let i = 0; i < count; i++) {
        const o = i * 16;
        if (!placed[i]) {
            matrices.fill(0, o, o + 16);
            continue;
        }
        const h = scales ? scales[i] : 1;
        const heading = headings[i];
        const c = Math.cos(heading) * h;
        const s = Math.sin(heading) * h;
        matrices[o] = c;
        matrices[o + 1] = 0;
        matrices[o + 2] = -s;
        matrices[o + 3] = 0;
        matrices[o + 4] = 0;
        matrices[o + 5] = h;
        matrices[o + 6] = 0;
        matrices[o + 7] = 0;
        matrices[o + 8] = s;
        matrices[o + 9] = 0;
        matrices[o + 10] = c;
        matrices[o + 11] = 0;
        matrices[o + 12] = xz[i * 2];
        matrices[o + 13] = STAND_Y + (lift?.[i] ?? 0);
        matrices[o + 14] = xz[i * 2 + 1];
        matrices[o + 15] = 1;
    }
}
