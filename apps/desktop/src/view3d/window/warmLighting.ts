/**
 * Compiles the shaders for the venue's other lighting presets in the
 * background. A light that is off is hidden (`setLightIntensity`), so each
 * preset lights the scene with its own set of lights and needs its own
 * shaders. Compiled on the switch, they froze the window for over a second
 * the first time the viewer chose night.
 */
import type { Camera, Object3D } from "three";
import type { Environment } from "@/view3d/core/environment";
import type { KitResult, LightingPreset } from "@/view3d/core/types";

/** The part of `WebGLRenderer` this needs. */
export interface ShaderCompiler {
    compileAsync(
        scene: Object3D,
        camera: Camera,
        targetScene?: Object3D | null,
    ): Promise<Object3D>;
}

export interface LitScene {
    env: Environment;
    kit: KitResult;
    /** The preset the scene shows now; it is put back before this returns. */
    current: LightingPreset;
    /**
     * Binds what a preset draws into before its compile: a material compiles
     * differently for a target (the post pass's) than for the canvas, so a
     * preset with bloom compiles with a target bound and one without with
     * none. Absent: whatever is bound stays.
     */
    bindTargetFor?(preset: LightingPreset): void;
}

/**
 * Lights the scene with each other preset just long enough to start its
 * shaders compiling, then puts `current` back. It all runs in one task, so
 * no frame draws the borrowed lighting; the compiling finishes off the main
 * thread where the browser supports it.
 */
export function warmLightingPresets(
    gl: ShaderCompiler,
    scene: Object3D,
    camera: Camera,
    { env, kit, current, bindTargetFor }: LitScene,
): Promise<void> {
    // Each preset fits the sun's shadow to its own map size, and a new
    // size throws the map away (`placeSunShadow`). Only a shadow render
    // makes a new one, and a paused view doesn't redraw shadows, so the
    // drawn map is set aside here and put back with `current`.
    const shadow = env.sun.shadow;
    const takeMap = (): typeof shadow.map => {
        const map = shadow.map;
        shadow.map = null;
        return map;
    };
    const drawnSize = shadow.mapSize.clone();
    const drawn = takeMap();
    const pending: Promise<Object3D>[] = [];
    for (const preset of kit.lightingPresets) {
        if (preset === current) continue;
        env.setLighting(preset, kit.focus, kit.lightingVenue);
        kit.setLighting(preset);
        bindTargetFor?.(preset);
        pending.push(gl.compileAsync(scene, camera));
    }
    env.setLighting(current, kit.focus, kit.lightingVenue);
    kit.setLighting(current);
    bindTargetFor?.(current);
    if (drawn && shadow.mapSize.equals(drawnSize)) {
        takeMap()?.dispose();
        shadow.map = drawn;
    } else drawn?.dispose();
    return Promise.all(pending).then(() => undefined);
}

/**
 * Starts compiling the shaders for other states of the same scene: each of
 * `variants` sets one up (a quality tier's shadows, the target it draws
 * into), and `restore` puts the current one back. Like
 * {@link warmLightingPresets}, it all runs in one task, so no frame draws a
 * borrowed state. A material keeps every program it compiled, so switching
 * to a warmed state later compiles nothing.
 */
export function warmVariants(
    gl: ShaderCompiler,
    scene: Object3D,
    camera: Camera,
    variants: readonly (() => void)[],
    restore: () => void,
): Promise<void> {
    const pending: Promise<Object3D>[] = [];
    for (const apply of variants) {
        apply();
        pending.push(gl.compileAsync(scene, camera));
    }
    restore();
    return Promise.all(pending).then(() => undefined);
}
