import {
    Mesh,
    Texture,
    WebGLRenderTarget,
    type Camera,
    type Material,
    type Object3D,
    type Scene,
    type Vector3Tuple,
    type WebGLRenderer,
} from "three";
import type { Environment } from "@/view3d/core/environment";
import type { KitResult, LightingPreset } from "@/view3d/core/types";
import { canParallelCompile } from "./stagePolicy";

/** Renderer surface needed for parallel shader precompilation (mockable in tests). */
export interface AsyncCompilerRenderer {
    extensions: { has(name: string): boolean };
    compileAsync(
        scene: Object3D,
        camera: Camera,
        targetScene?: Object3D | null,
    ): Promise<Object3D>;
    getRenderTarget(): WebGLRenderTarget | null;
    setRenderTarget(target: WebGLRenderTarget | null): void;
    initTexture?(texture: Texture): void;
}

export interface PrecompileKitOptions {
    kit: KitResult;
    env: Environment;
    targetPreset: LightingPreset;
    /** Currently active environment state, restored immediately after kicking off compiles. */
    currentPreset: LightingPreset;
    currentFocus: Vector3Tuple;
    currentVenue: string | undefined;
    /** Binds a render target when the target preset will draw through PostFx. */
    bindTargetFor?(preset: LightingPreset, lightingVenue?: string): void;
    /** Currently mounted previous kit root to hide during the 1-tick compile. */
    hideObject?: Object3D | null;
    /** Checked between texture upload slices to abort early on venue change/unmount. */
    isCancelled?(): boolean;
    /** Software WebGL renders on the CPU even if ANGLE advertises parallel compile. */
    softwareGl?: boolean;
}

const TEXTURE_SLOTS = [
    "map",
    "emissiveMap",
    "normalMap",
    "roughnessMap",
    "metalnessMap",
    "alphaMap",
    "aoMap",
    "bumpMap",
] as const;

/** Collects every unique Texture referenced by materials inside `root`. */
function collectTextures(root: Object3D): Texture[] {
    const seen = new Set<Texture>();
    const addMat = (mat: Material | null | undefined) => {
        if (!mat) return;
        const rec = mat as unknown as Record<string, unknown>;
        for (const slot of TEXTURE_SLOTS) {
            const val = rec[slot];
            if (val instanceof Texture) seen.add(val);
        }
    };
    root.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        if (Array.isArray(obj.material)) obj.material.forEach(addMat);
        else addMat(obj.material);
    });
    return [...seen];
}

function nextFrame(): Promise<void> {
    return new Promise((resolve) => {
        if (
            typeof window !== "undefined" &&
            typeof window.requestAnimationFrame === "function"
        ) {
            window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
        } else {
            setTimeout(resolve, 0);
        }
    });
}

/**
 * Uploads `root`'s textures to the GPU a couple per animation frame so the
 * first render after `scene.add(root)` doesn't stall on a burst of
 * `texImage2D` + mipmap generation calls.
 */
async function uploadTexturesGradually(
    gl: AsyncCompilerRenderer,
    root: Object3D,
    isCancelled?: () => boolean,
    perFrame = 2,
): Promise<void> {
    if (typeof gl.initTexture !== "function") return;
    const textures = collectTextures(root);
    for (let i = 0; i < textures.length; i += perFrame) {
        if (isCancelled?.()) return;
        const end = Math.min(i + perFrame, textures.length);
        for (let j = i; j < end; j++) {
            gl.initTexture(textures[j]);
        }
        if (end < textures.length) await nextFrame();
    }
}

/**
 * Compiles all GPU shaders for `kit` (and existing scene meshes under `kit`'s
 * lights) off the main thread using `KHR_parallel_shader_compile` BEFORE `kit`
 * is mounted into the live scene.
 *
 * Temporarily attaches `kit.root` and switches `env` for a single synchronous
 * tick to call `gl.compileAsync`, then immediately detaches and restores the
 * live lighting and shadow map before returning the awaited promise. Because no
 * frame renders during that tick, the viewer stays interactive at full frame
 * rate while shaders compile on background GPU driver threads.
 */
export async function precompileKitAsync(
    gl: AsyncCompilerRenderer,
    scene: Scene,
    camera: Camera,
    {
        kit,
        env,
        targetPreset,
        currentPreset,
        currentFocus,
        currentVenue,
        bindTargetFor,
        hideObject,
        isCancelled,
        softwareGl = false,
    }: PrecompileKitOptions,
): Promise<void> {
    kit.setLighting(targetPreset);
    if (
        !canParallelCompile(
            gl.extensions.has("KHR_parallel_shader_compile"),
            softwareGl,
        )
    )
        return;

    const shadow = env.sun.shadow;
    const takeMap = (): typeof shadow.map => {
        const map = shadow.map;
        shadow.map = null;
        return map;
    };
    const drawnSize = shadow.mapSize.clone();
    const drawn = takeMap();
    const prevTarget = gl.getRenderTarget();
    const hiddenParent = hideObject?.parent ?? null;

    let pending: Promise<Object3D>;
    try {
        if (hideObject && hiddenParent) hiddenParent.remove(hideObject);
        env.setLighting(targetPreset, kit.focus, kit.lightingVenue);
        bindTargetFor?.(targetPreset, kit.lightingVenue);
        scene.add(kit.root);
        pending = gl.compileAsync(scene, camera);
    } finally {
        scene.remove(kit.root);
        if (hideObject && hiddenParent) hiddenParent.add(hideObject);
        env.setLighting(currentPreset, currentFocus, currentVenue);
        gl.setRenderTarget(prevTarget);
        if (drawn && shadow.mapSize.equals(drawnSize)) {
            takeMap()?.dispose();
            shadow.map = drawn;
        } else {
            drawn?.dispose();
        }
    }

    await pending;
    await uploadTexturesGradually(gl, kit.root, isCancelled);
}

/**
 * Compiles GPU shaders for a detached object (e.g. crowd meshes) off the main
 * thread against `scene`'s current lighting before adding it to `scene`.
 */
export async function precompileObjectAsync(
    gl: AsyncCompilerRenderer,
    object: Object3D,
    camera: Camera,
    scene: Scene,
    bindTarget?: () => void,
    softwareGl = false,
): Promise<void> {
    if (
        !canParallelCompile(
            gl.extensions.has("KHR_parallel_shader_compile"),
            softwareGl,
        )
    )
        return;
    const prevTarget = gl.getRenderTarget();
    let pending: Promise<Object3D>;
    try {
        bindTarget?.();
        pending = gl.compileAsync(object, camera, scene);
    } finally {
        gl.setRenderTarget(prevTarget);
    }
    await pending;
}

/**
 * Helper to create and dispose a temporary 1 px render target when PostFx will
 * draw to an offscreen target that isn't mounted yet.
 */
export function withStandInTarget(
    gl: Pick<WebGLRenderer, "setRenderTarget">,
    activeTarget: () => WebGLRenderTarget | null,
    drawsToTarget: () => boolean,
): { bind: () => void; dispose: () => void } {
    let standIn: WebGLRenderTarget | null = null;
    return {
        bind() {
            if (!drawsToTarget()) {
                gl.setRenderTarget(null);
                return;
            }
            const existing = activeTarget();
            if (existing) {
                gl.setRenderTarget(existing);
                return;
            }
            standIn ??= new WebGLRenderTarget(1, 1);
            gl.setRenderTarget(standIn);
        },
        dispose() {
            standIn?.dispose();
            standIn = null;
        },
    };
}
