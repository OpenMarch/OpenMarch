import {
    DirectionalLight,
    FogExp2,
    Group,
    HemisphereLight,
    type Vector3Tuple,
} from "three";
import type { LandRoad, LightingPreset } from "../types";
import {
    lightingValues,
    setLightIntensity,
    type LightingValues,
} from "./lighting";
import { installHaze } from "./fog";
import { createHorizon, type Horizon } from "./horizon";
import { createLand, type Land } from "./land";
import { createSkyDome, type SkyDome } from "./sky";
import {
    SHADOW_TARGET_TEXEL,
    fitSunShadow,
    shadowDepthBias,
    type ShadowRegion,
    type SunShadowFit,
} from "./sunShadow";
import { ft } from "./units";

/**
 * Sun shadow bias in meters along the sun, and along each surface's normal.
 * About one texel of the fitted map (6 cm): enough to keep the turf and
 * flat roofs free of acne without lifting a marcher's shadow off their feet.
 */
const SUN_BIAS_M = 0.04;
const SUN_NORMAL_BIAS_M = 0.03;
/** The fitted map's long side at most, texels, unless `setShadows` says. */
const DEFAULT_MAX_MAP_SIZE = 4096;

export interface EnvironmentOptions {
    /**
     * "low" builds no horizon or land, lighter clouds, and starts with sun
     * shadows off. Default "high". Shadows then follow `setShadows`.
     */
    quality?: "low" | "high";
    /** Default look-at point (the sun's target). Default the origin. */
    focus?: Vector3Tuple;
}

export interface Environment {
    /**
     * Sky dome, horizon, land, hemisphere light, sun and the sun's target.
     * Add to the scene.
     */
    root: Group;
    sky: SkyDome;
    /** Treeline, town and hills past the stands. Null at low quality. */
    horizon: Horizon | null;
    /** Fields, woods, roads and town past the stands. Null at low quality. */
    land: Land | null;
    hemisphere: HemisphereLight;
    sun: DirectionalLight;
    /** Assign to `scene.fog`. Its color and density follow the preset. */
    fog: FogExp2;
    /** Apply to `renderer.toneMappingExposure`; updated by `setLighting`. */
    readonly exposure: number;
    /**
     * Applies a preset to the sky, fog, hemisphere light, sun and exposure and
     * returns the preset's values. Kits drive their own lights from
     * `values.kit`. `venue` is the kit's `KitResult.lightingVenue`: a kit
     * with lighting values of its own gets those instead of the shared ones.
     */
    setLighting(
        preset: LightingPreset,
        focus?: Vector3Tuple,
        venue?: string,
    ): LightingValues;
    setFocus(focus: Vector3Tuple): void;
    /**
     * Fits the sun's shadow map to where sun shadows land (world meters),
     * normally `shadowRegionForField(footprint)`. Null goes back to one wide
     * map around the focus.
     */
    setShadowRegion(region: ShadowRegion | null): void;
    /** The current fit, or null without a region. */
    readonly shadowFit: SunShadowFit | null;
    /**
     * Turns the sun's shadow map on or off and caps its long side (texels),
     * live: the quality tier's shadows (`window/qualityTiers.ts`). A preset
     * whose sun is off or too faint still casts none.
     */
    setShadows(shadows: { on: boolean; maxMapSize: number }): void;
    /**
     * Shows or hides the land and horizon around the venue (they also hide
     * with the sky). Set it from `KitResult.surroundings` when the kit changes.
     */
    setSurroundings(on: boolean): void;
    /**
     * Carries the venue's own roads on across the land. Set it from
     * `KitResult.landRoads` when the kit changes.
     */
    setLandRoads(roads: readonly LandRoad[]): void;
    dispose(): void;
}

/**
 * The shared lighting rig: one hemisphere light and one shadow-casting sun,
 * plus the sky dome and fog (design.md section 5). The scene owns it; kits add
 * their own lights and switch them in `KitResult.setLighting`.
 */
export function createEnvironment(
    options: EnvironmentOptions = {},
): Environment {
    const quality = options.quality ?? "high";
    let focus: Vector3Tuple = options.focus ?? [0, 0, 0];

    const root = new Group();
    root.name = "environment";
    const sky = createSkyDome({ quality });
    // Low quality paints a silhouette into the sky instead: no extra draw calls.
    const horizon = quality === "high" ? createHorizon() : null;
    const land = quality === "high" ? createLand() : null;
    const hemisphere = new HemisphereLight(0xcfe3ff, 0x4a5d33, 1);
    const sun = new DirectionalLight(0xffffff, 2);
    root.add(sky.mesh, hemisphere, sun, sun.target);
    if (horizon) root.add(horizon.mesh);
    if (land) root.add(land.mesh);
    // A FogExp2 for its uniforms, drawn with the haze curve (fog.ts).
    installHaze();
    const fog = new FogExp2(0xcfe2f5, 0);

    let region: ShadowRegion | null = null;
    let fit: SunShadowFit | null = null;
    let sunOffset: Vector3Tuple = [0, 1, 0];
    let shadowsOn = quality === "high";
    let maxMapSize = DEFAULT_MAX_MAP_SIZE;
    let sunCasts = false;
    const placeSun = () => {
        fit = placeSunShadow(sun, region, focus, sunOffset, maxMapSize);
    };
    const applySunShadow = () => {
        sun.castShadow = shadowsOn && sunCasts;
    };

    let exposure = 1;
    let surroundings = true;
    let skyVisible = true;
    const showSurroundings = () => {
        if (horizon) horizon.mesh.visible = surroundings && skyVisible;
        if (land) land.mesh.visible = surroundings && skyVisible;
    };
    const env: Environment = {
        root,
        sky,
        horizon,
        land,
        hemisphere,
        sun,
        fog,
        get exposure() {
            return exposure;
        },
        get shadowFit() {
            return fit;
        },
        setLighting(preset, f, venue) {
            if (f) focus = f;
            const v = lightingValues(preset, venue);
            sky.setPreset(preset, venue);
            horizon?.setPreset(preset, venue);
            horizon?.setCenter(focus);
            land?.setPreset(preset, venue);
            land?.setCenter(focus);
            skyVisible = v.skyVisible;
            showSurroundings();
            fog.color.setHex(v.fog);
            fog.density = v.fogDensity;
            hemisphere.color.setHex(v.hemisphere.sky);
            hemisphere.groundColor.setHex(v.hemisphere.ground);
            hemisphere.intensity = v.hemisphere.intensity;
            sun.color.setHex(v.sun.color);
            setLightIntensity(sun, v.sun.intensity);
            sunOffset = v.sun.offset;
            placeSun();
            sunCasts = v.sun.intensity > 0 && v.sun.castShadow !== false;
            applySunShadow();
            exposure = v.exposure;
            return v;
        },
        setSurroundings(on) {
            surroundings = on;
            showSurroundings();
        },
        setLandRoads(roads) {
            land?.setRoads(roads);
        },
        setFocus(f) {
            focus = f;
            if (!region) sun.target.position.set(...f);
            horizon?.setCenter(f);
            land?.setCenter(f);
        },
        setShadowRegion(r) {
            region = r;
            placeSun();
        },
        setShadows({ on, maxMapSize: max }) {
            shadowsOn = on;
            if (max > 0 && max !== maxMapSize) {
                maxMapSize = max;
                placeSun();
            }
            applySunShadow();
        },
        dispose() {
            sky.dispose();
            horizon?.dispose();
            land?.dispose();
            sun.shadow.dispose();
        },
    };
    env.setLighting("day");
    return env;
}

/**
 * Places the sun and its shadow camera. With a region, the map is fitted to
 * it; without one, a 2048² map covers ±420 ft around the focus. Returns the
 * fit, or null.
 */
function placeSunShadow(
    sun: DirectionalLight,
    region: ShadowRegion | null,
    focus: Vector3Tuple,
    sunOffset: Vector3Tuple,
    maxMapSize: number,
): SunShadowFit | null {
    const shadow = sun.shadow;
    const camera = shadow.camera;
    const before = `${shadow.mapSize.x}x${shadow.mapSize.y}`;
    const fit = region
        ? fitSunShadow(region, sunOffset, {
              maxMapSize,
              minMapSize: Math.min(2048, maxMapSize),
          })
        : null;
    if (fit) {
        sun.position.set(...fit.position);
        sun.target.position.set(...fit.target);
        camera.up.set(...fit.up);
        Object.assign(camera, {
            left: fit.left,
            right: fit.right,
            top: fit.top,
            bottom: fit.bottom,
            near: fit.near,
            far: fit.far,
        });
        shadow.mapSize.set(fit.mapWidth, fit.mapHeight);
        // A coarser map (a smaller cap) needs the bias of its own texel.
        const texels = Math.max(1, fit.texel / SHADOW_TARGET_TEXEL);
        shadow.bias = shadowDepthBias(fit, SUN_BIAS_M * texels);
        shadow.normalBias = SUN_NORMAL_BIAS_M * texels;
    } else {
        sun.position.set(
            focus[0] + sunOffset[0],
            focus[1] + sunOffset[1],
            focus[2] + sunOffset[2],
        );
        sun.target.position.set(...focus);
        camera.up.set(0, 1, 0);
        Object.assign(camera, {
            left: -ft(420),
            right: ft(420),
            top: ft(420),
            bottom: -ft(420),
            near: ft(10),
            far: ft(2200),
        });
        shadow.mapSize.set(2048, 2048);
        shadow.bias = -0.0004;
        shadow.normalBias = 0;
    }
    camera.updateProjectionMatrix();
    // three sizes the map once; a new size needs a new map.
    if (before !== `${shadow.mapSize.x}x${shadow.mapSize.y}` && shadow.map) {
        shadow.map.dispose();
        shadow.map = null;
    }
    return fit;
}
