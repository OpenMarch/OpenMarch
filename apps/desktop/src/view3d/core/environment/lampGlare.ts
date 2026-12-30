// cspell:ignore tonemapping
import {
    AdditiveBlending,
    Color,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    PlaneGeometry,
    ShaderMaterial,
    Vector2,
    type Vector3Tuple,
} from "three";
import { markGlareHalo } from "./liveQuality";

/**
 * The glare of a stadium's lamps at night (fork #1267, item 5): one additive,
 * camera-facing quad per lamp head, all of a venue's in one instanced mesh
 * (one draw call). None of it is a light; it is what the eye sees of a lamp.
 *
 * A head aims its beam at the field, so how hard it glares depends on the
 * angle between its aim and the line to the camera: from behind or side on
 * there is nothing, from in front a little spill, and with the beam on the
 * camera a burnt-out core far over white. The brightness is real (over 1),
 * so where the post pass blooms (`core/post`, high quality) it draws the wide
 * soft halo; without it (low quality) the quad carries a halo of its own.
 *
 * The same falloff is in `glareGain` for tests.
 */

/** One glare: a lamp head, or one stretch of a long bank of lamps. */
export interface GlareSprite {
    /** The middle of the lamps' faces, kit-root space. */
    position: Vector3Tuple;
    /** Unit vector the beam points along. */
    aim: Vector3Tuple;
    /** The core's radius in meters: about a third of the head's width. */
    size: number;
    /** Output against a nominal head, about 1. */
    power: number;
}

/**
 * How the glare falls off and how bright it gets. `beam` is the half-width
 * of the beam lobe in radians (a pole head is a cluster of fixtures aimed
 * all over the field, so its lobe is wide); `peak` is the core's brightness
 * with the beam on the camera and `spill` what any view from in front sees
 * (white is 1); `minPixels` is the least radius a core draws at.
 */
export const GLARE = {
    beam: 0.55,
    peak: 14,
    spill: 1.4,
    minPixels: 1.4,
    /** Without bloom: how far the quad's own halo reaches, in core radii. */
    haloReach: 9,
};

/** The glare's color: a warm white, as metal halide and LED floods photograph. */
const GLARE_COLOR = new Color(1, 0.91, 0.76);

const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/**
 * How much of a head's glare a camera sees, 0 to 1: nothing from behind or
 * edge-on, then the beam lobe around the aim. `toCamera` need not be unit.
 */
export function glareFacing(
    aim: Vector3Tuple,
    toCamera: Vector3Tuple,
    beam = GLARE.beam,
): { seen: number; beam: number } {
    const la = Math.hypot(...aim) || 1;
    const lc = Math.hypot(...toCamera) || 1;
    const facing =
        (aim[0] * toCamera[0] + aim[1] * toCamera[1] + aim[2] * toCamera[2]) /
        (la * lc);
    const angle = Math.acos(Math.min(1, Math.max(-1, facing)));
    return {
        seen: smoothstep(0.0, 0.3, facing),
        beam: Math.exp(-(angle * angle) / (beam * beam)),
    };
}

/**
 * A glare core's brightness (white is 1) for a camera at `camera`, before
 * the shader dims a core drawn smaller than `GLARE.minPixels`. `level` is
 * the lamps' level: 1 at night, 0 off.
 */
export function glareGain(
    sprite: Pick<GlareSprite, "position" | "aim" | "power">,
    camera: Vector3Tuple,
    level: number,
): number {
    const { seen, beam } = glareFacing(sprite.aim, [
        camera[0] - sprite.position[0],
        camera[1] - sprite.position[1],
        camera[2] - sprite.position[2],
    ]);
    return level * sprite.power * seen * (GLARE.spill + GLARE.peak * beam);
}

const VERTEX = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aAim;
attribute float aPower;
attribute float aSize;
uniform float uLevel;
uniform float uPull;
uniform float uViewportHeight;
uniform float uSpill;
uniform float uPeak;
uniform float uBeam;
uniform float uMinPixels;
uniform float uHalo;
uniform float uHaloReach;
varying vec2 vUv;
varying float vCore;
varying float vHalo;
varying float vRadius;

void main() {
    vec4 world = modelMatrix * vec4(aCenter, 1.0);
    vec3 toCamera = normalize(cameraPosition - world.xyz);
    float facing = dot(normalize(mat3(modelMatrix) * aAim), toCamera);
    float seen = smoothstep(0.0, 0.3, facing);
    float angle = acos(clamp(facing, -1.0, 1.0));
    float beam = exp(-angle * angle / (uBeam * uBeam));
    float gain = uLevel * aPower * seen;

    vec4 mv = viewMatrix * world;
    // Toward the camera, in front of the head's own housing.
    mv.xyz += normalize(-mv.xyz) * min(uPull, length(mv.xyz) * 0.5);
    // Never smaller than a pixel or so: past that it dims instead, so a far
    // pole doesn't flicker or burn as bright as a near one.
    float pixel = -mv.z * 2.0 / (projectionMatrix[1][1] * uViewportHeight);
    float sigma = max(aSize, uMinPixels * pixel);
    float squeeze = min(1.0, aSize / sigma);
    vCore = gain * (uSpill + uPeak * beam) * squeeze;
    // The halo (strongest without bloom) widens as the beam turns to the camera.
    vHalo = gain * uHalo * (0.3 + 1.7 * beam);
    float radius = sigma * max(3.2, uHalo * uHaloReach * (0.35 + 0.65 * beam));
    vRadius = radius / sigma;
    mv.xy += position.xy * radius;
    vUv = position.xy;
    gl_Position = projectionMatrix * mv;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vCore;
varying float vHalo;
varying float vRadius;

void main() {
    float r = length(vUv);
    if (r >= 1.0 || vCore <= 0.0) discard;
    float s = r * vRadius;
    float core = vCore * exp(-1.2 * s * s);
    float tail = 1.0 / (1.0 + 14.0 * r * r);
    float halo = vHalo * tail * tail * smoothstep(1.0, 0.5, r);
    gl_FragColor = vec4(uColor * (core + halo), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

export interface LampGlare {
    mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
    /** 1 with the lamps on, 0 off (hides the mesh); dusk is in between. */
    setLevel(level: number): void;
    dispose(): void;
}

/** One instanced quad per sprite, its center, aim, power and size as attributes. */
function glareGeometry(
    quad: PlaneGeometry,
    sprites: readonly GlareSprite[],
): InstancedBufferGeometry {
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute("position", quad.getAttribute("position"));
    geometry.instanceCount = sprites.length;
    const attribute = (values: number[], size: number) =>
        new InstancedBufferAttribute(new Float32Array(values), size);
    geometry.setAttribute(
        "aCenter",
        attribute(
            sprites.flatMap((s) => s.position),
            3,
        ),
    );
    geometry.setAttribute(
        "aAim",
        attribute(
            sprites.flatMap((s) => s.aim),
            3,
        ),
    );
    geometry.setAttribute(
        "aPower",
        attribute(
            sprites.map((s) => s.power),
            1,
        ),
    );
    geometry.setAttribute(
        "aSize",
        attribute(
            sprites.map((s) => s.size),
            1,
        ),
    );
    return geometry;
}

/**
 * The glare of `sprites`, one draw call. `halo`: the quads draw a wide halo
 * of their own, for where there is no bloom pass (low quality).
 */
export function buildLampGlare(
    sprites: readonly GlareSprite[],
    { halo }: { halo: boolean },
): LampGlare {
    const quad = new PlaneGeometry(2, 2);
    const geometry = glareGeometry(quad, sprites);
    const material = new ShaderMaterial({
        uniforms: {
            uColor: { value: GLARE_COLOR.clone() },
            uLevel: { value: 0 },
            uPull: { value: 2 },
            uViewportHeight: { value: 1080 },
            uSpill: { value: GLARE.spill },
            uPeak: { value: GLARE.peak },
            uBeam: { value: GLARE.beam },
            uMinPixels: { value: GLARE.minPixels },
            // With bloom the post pass makes the halo; a trace keeps the core soft.
            uHalo: { value: halo ? 1 : 0.15 },
            uHaloReach: { value: GLARE.haloReach },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        fog: false,
    });
    // The tier's bloom switches the halo live (`liveQuality.ts`).
    markGlareHalo(material, {
        bloom: { uHalo: 0.15 },
        noBloom: { uHalo: 1 },
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = "lampGlare";
    // The quads are placed in the shader, so the geometry has no bounds.
    mesh.frustumCulled = false;
    // After the crowd's and the field's transparent bits (rings are 1).
    mesh.renderOrder = 3;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.visible = false;
    const size = new Vector2();
    mesh.onBeforeRender = (renderer) => {
        const target = renderer.getRenderTarget();
        material.uniforms.uViewportHeight.value = target
            ? target.height
            : renderer.getDrawingBufferSize(size).y;
    };
    return {
        mesh,
        setLevel(level) {
            material.uniforms.uLevel.value = level;
            mesh.visible = level > 0 && sprites.length > 0;
        },
        dispose() {
            quad.dispose();
            geometry.dispose();
            material.dispose();
        },
    };
}
