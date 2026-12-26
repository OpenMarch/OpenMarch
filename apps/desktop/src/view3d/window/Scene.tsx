/**
 * The 3D View scene (P3.1, design.md sections 4 to 6 and 9).
 *
 * Progressive launch staging (instant field & playback first):
 *
 * 1. **Frame 0 (immediate)**: mounts the sky/lighting environment (with the
 *    venue's lighting preset applied right away), a clean temporary ground
 *    apron, a fast 2048 px preview field surface, and the stylized stand-in
 *    performers + props. The camera frames the field immediately and playback
 *    starts with zero waiting.
 * 2. **After first paint**: dynamically imports ONLY the selected venue kit
 *    (`loadKitBuilder`), builds it, removes the temporary ground apron, and
 *    attaches the stadium/arena/gym.
 * 3. **Next frame yield**: builds the crowd (when enabled) so the main thread
 *    stays responsive.
 * 4. **Background detail pass**: waits for DM Sans once, upgrades the field
 *    surface to full resolution (up to 8192 px + turf normal/sheen + grain) in
 *    a single paint, and builds the PMREM environment map for glossy metals.
 *
 * Quality follows the viewer's choice (`qualityPreference.ts`). The tier's
 * shadows, bloom, glare and pixel ratio apply live (`qualityTiers.ts`);
 * only the build quality, which Medium and High share, rebuilds. In `auto`
 * the scene steps along the ladder while it draws and logs each step
 * (`qualityLadder.ts`); a step never rebuilds.
 */
// cspell:ignore frameloop
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import DrawWhenNeeded from "./DrawWhenNeeded";
import { followsChained, requestDraw, requestLitDraw } from "./drawWake";
import { frameCapped } from "./drawPolicy";
import { useQuery } from "@tanstack/react-query";
import {
    fieldFootprint,
    pixelsToWorld,
    type FieldProperties,
} from "@openmarch/core";
import {
    ACESFilmicToneMapping,
    AgXToneMapping,
    Color,
    Mesh,
    MeshStandardMaterial,
    NeutralToneMapping,
    PCFShadowMap,
    PerspectiveCamera,
    PlaneGeometry,
    SRGBColorSpace,
    Vector3,
    WebGLRenderTarget,
    type Camera,
    type ToneMapping,
    type Vector3Tuple,
} from "three";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { useShowCameras } from "@/hooks/queries/useShowCameras";
import type { ShowVenueCameras } from "@/view3d/core/cameraList";
import {
    blobLightOf,
    buildCrowd,
    collectBlobLamps,
    createEnvironment,
    createEnvironmentMap,
    defaultCrowdPalette,
    GROUND_LAYER,
    lightingValues,
    includePoints,
    setGlareBloom,
    setGroundLayer,
    setKitShadows,
    shadowRegionForField,
    type Environment,
    type LightingValues,
} from "@/view3d/core/environment";
import { supportsPostPipeline } from "@/view3d/core/post";
import { useCameraStore } from "./camera/cameraStore";
import {
    buildFieldSurface,
    venueFootprint,
    waitForFieldFonts,
    type FieldSurface,
} from "@/view3d/core/field";
import { syncCrowdLevel } from "./crowdLevel";
import { syncLightPools } from "./fieldLightPools";
import { KIT_FIELD_ART, KIT_FIELD_TURF } from "@/view3d/core/kits/fieldLook";
import { kitFieldStyle } from "@/view3d/core/kits/fieldStyle";
import {
    DEFAULT_CROWD_DENSITY,
    kitFieldProperties,
    placeKitField,
} from "@/view3d/core/kits/kitField";
import { buildKitAsync } from "@/view3d/core/kits/loadKit";
import { lightingVenueForKit } from "@/view3d/core/kits/previewCamera";
import {
    precompileKitAsync,
    precompileObjectAsync,
    withStandInTarget,
} from "./precompile";
import {
    canParallelCompile,
    recordStageMark,
    shouldDeferStageWhilePlaying,
} from "./stagePolicy";
import type {
    CameraSeat,
    FieldFootprint,
    KitResult,
    VenueKitId,
    VenueParams,
} from "@/view3d/core/types";
import {
    lightingForKit,
    shownKit,
    type VenueSettings,
} from "@/view3d/core/venueSettings";
import CameraRig from "./camera/CameraRig";
import CameraPosePublisher from "./camera/CameraPosePublisher";
import TransitionDraw from "./TransitionDraw";
import { DEFAULT_NEAR } from "./camera/rigMath";
import {
    CROWD_CLEAR_RADIUS,
    isSceneSettled,
    useView3dSceneStore,
} from "./sceneStore";
import { useFieldImage } from "./useFieldImage";
import {
    LIGHTEN_LOG_MESSAGE,
    createLadderState,
    fallbackStep,
    ladderLogMessage,
    resetLadderSampling,
    stepLadder,
    type LadderState,
} from "./qualityLadder";
import { saveLearnedRung } from "./qualityPreference";
import { TIER_SETTINGS, drawsShadows, pixelRatioFor } from "./qualityTiers";
import Performers from "./performers/Performers";
import PropBlocks from "./props/PropBlocks";
import PitModels from "./props/PitModels";
import { warmLightingPresets, warmVariants } from "./warmLighting";
import PostFx, { postSceneTarget } from "./PostFx";
import DebugGpuLoad, { gpuLoadFromUrl } from "./DebugGpuLoad";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { allMarcherRowsQueryOptions } from "@/hooks/queries/useMarchers";
import { hidesVenuePodium } from "@/view3d/core/pit/pitModels";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { maxPixelRatio } from "./renderPrefs";

/** Default vertical field of view, as in the reference demo. */
export const DEFAULT_FOV_DEG = 45;
/** Must exceed the sky dome's radius (`SKY_RADIUS`, 1524 m). */
export const CAMERA_FAR = 3000;
/** The near plane at a normal distance; the rig pulls it in for close-ups. */
export const CAMERA_NEAR = DEFAULT_NEAR;
/**
 * Passed to `kit.onFrame` as `dt` once after a kit or lighting change when
 * the viewer prefers reduced motion, so animated parts (the pro roof) snap.
 */
export const SNAP_DT = 1e4;

/** Preview field texture long side (px) for instant Frame 0 paint. */
const PREVIEW_FIELD_LONG_SIDE = 2048;

/** The tone curve a venue's lighting asks for; ACES unless it says otherwise. */
const TONE_MAPPING: Record<
    NonNullable<LightingValues["toneMapping"]>,
    ToneMapping
> = {
    aces: ACESFilmicToneMapping,
    agx: AgXToneMapping,
    neutral: NeutralToneMapping,
};

function prefersReducedMotion(): boolean {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

/**
 * Runs `fn` after the browser paints the current frame plus an optional
 * breather (`delayMs`), optionally waiting until playback pauses first so
 * heavy main-thread stages (4K/8K field upgrades, or synchronous CPU shader
 * compilation on software WebGL) never stall active playback.
 */
function afterNextPaint(
    fn: () => void,
    delayMs = 0,
    options?: { waitForPause?: boolean },
): () => void {
    let raf = 0;
    let timer = 0;
    let stopPauseWatch: (() => void) | null = null;
    let cancelled = false;

    const run = () => {
        if (cancelled) return;
        if (
            options?.waitForPause &&
            useView3dSyncStore.getState().clock?.playing
        ) {
            stopPauseWatch = useView3dSyncStore.subscribe((state) => {
                if (cancelled || state.clock?.playing) return;
                stopPauseWatch?.();
                stopPauseWatch = null;
                run();
            });
            return;
        }
        raf = window.requestAnimationFrame(() => {
            if (cancelled) return;
            timer = window.setTimeout(() => {
                if (cancelled) return;
                if (
                    options?.waitForPause &&
                    useView3dSyncStore.getState().clock?.playing
                ) {
                    run();
                    return;
                }
                fn();
            }, delayMs);
        });
    };

    run();
    return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(timer);
        stopPauseWatch?.();
        stopPauseWatch = null;
    };
}

/**
 * Resolves immediately when playback is paused; otherwise waits until playback
 * pauses (or `registerCancel`'s callback is invoked on effect cleanup).
 */
function waitUntilPaused(
    registerCancel: (cancel: () => void) => void,
): Promise<void> {
    if (!useView3dSyncStore.getState().clock?.playing) {
        return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            unsubscribe();
            resolve();
        };
        const unsubscribe = useView3dSyncStore.subscribe((state) => {
            if (!state.clock?.playing) finish();
        });
        registerCancel(finish);
        if (!useView3dSyncStore.getState().clock?.playing) finish();
    });
}

/** Puts the camera at a seat, looking at its target. No animation. */
export function placeCamera(camera: Camera, seat: CameraSeat): void {
    camera.position.set(...seat.position);
    camera.lookAt(...seat.target);
    if (camera instanceof PerspectiveCamera) {
        camera.fov = seat.fovDeg ?? DEFAULT_FOV_DEG;
        camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
}

/**
 * Keeps one object identity for values whose `key` is unchanged, so effects
 * keyed on it don't rerun when a refetch returns an equal value.
 */
function useStable<T>(value: T, key: string): T {
    const ref = useRef<{ key: string; value: T } | null>(null);
    if (!ref.current || ref.current.key !== key) ref.current = { key, value };
    return ref.current.value;
}

const EMPTY_SAVED_CAMERAS: ShowVenueCameras = {};

/** The 3D View canvas, filling its parent. */
export default function Scene() {
    const venue = useVenueSettings();
    const showCameras = useShowCameras();
    const field = useQuery(fieldPropertiesQueryOptions());
    const fieldImage = useFieldImage();
    const kitId = useView3dSceneStore((s) => s.kitId);
    const lighting = useView3dSceneStore((s) => s.lighting);
    const tier = useView3dSceneStore((s) => s.tier);
    const buildQuality = useView3dSceneStore((s) => s.buildQuality);
    const renderScale = useView3dSceneStore((s) => s.renderScale);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const resolution = useView3dSceneStore((s) => s.resolution);
    // Live: a new ratio resizes the canvas and rebuilds nothing.
    const dpr = pixelRatioFor({
        devicePixelRatio:
            typeof window === "undefined" ? 1 : window.devicePixelRatio,
        tier,
        renderScale,
        resolutionCap: maxPixelRatio(resolution),
        onBattery,
    });
    const loading = useView3dSceneStore((s) => s.loading);
    const sceneSettled = isSceneSettled(loading);

    // Mount as soon as venue & field properties are available: don't block on
    // decoding large field images or loading saved camera lists.
    const ready = !!(venue.data && field.data);
    const previewFootprint = useMemo(() => {
        if (!venue.data || !field.data) return undefined;
        const resolvedKit = shownKit(venue.data.kit, field.data);
        const style = kitFieldStyle(resolvedKit, field.data);
        return venueFootprint(field.data, style);
    }, [venue.data, field.data]);
    const previewKitId = useMemo(
        () =>
            venue.data && field.data
                ? shownKit(venue.data.kit, field.data)
                : null,
        [venue.data, field.data],
    );

    return (
        <div
            className="absolute inset-0"
            data-testid="view3d-scene"
            data-kit={kitId ?? ""}
            data-lighting={lighting ?? ""}
            data-quality={tier}
            data-tier={tier}
            data-build={buildQuality}
            data-render-scale={renderScale}
            data-field-ready={loading.fieldReady ? "true" : "false"}
            data-venue-ready={loading.venueReady ? "true" : "false"}
            data-crowd-ready={loading.crowdReady ? "true" : "false"}
            data-field-detail-ready={
                loading.fieldDetailReady ? "true" : "false"
            }
            data-scene-settled={sceneSettled ? "true" : "false"}
        >
            <Canvas
                shadows
                // Draw only when something changes (`DrawWhenNeeded`).
                frameloop="demand"
                // The tier caps the pixel ratio (Low 1x, Medium 1.5x, High
                // 2x), as do battery power and the Resolution setting
                // (`renderPrefs.ts`); Automatic scales it (`qualityTiers.ts`).
                dpr={dpr}
                camera={{
                    fov: DEFAULT_FOV_DEG,
                    near: CAMERA_NEAR,
                    far: CAMERA_FAR,
                    position: [0, 60, 90],
                }}
                onCreated={({ gl }) => {
                    gl.toneMapping = ACESFilmicToneMapping;
                    gl.outputColorSpace = SRGBColorSpace;
                }}
            >
                {ready && (
                    <SceneContents
                        settings={venue.data!}
                        savedCameras={
                            showCameras.data?.venues ?? EMPTY_SAVED_CAMERAS
                        }
                        fieldProperties={field.data!}
                        image={fieldImage.image}
                    />
                )}
                {ready && (
                    <CameraRig
                        previewFootprint={previewFootprint}
                        previewKitId={previewKitId}
                    />
                )}
                {ready && <CameraPosePublisher />}
                {ready && <TransitionDraw />}
                <DrawWhenNeeded />
            </Canvas>
        </div>
    );
}

export interface SceneContentsProps {
    settings: VenueSettings;
    savedCameras: ShowVenueCameras;
    fieldProperties: FieldProperties;
    image: ImageBitmap | null;
}

/** How long the scene must add no shaders before the warm-up runs (ms). */
const WARM_AFTER_MS = 2500;
/** Full-resolution field cap at low quality (4x fewer pixels than 8192). */
const LOW_QUALITY_FIELD_LONG_SIDE = 4096;

// eslint-disable-next-line max-lines-per-function
export function SceneContents({
    settings,
    savedCameras,
    fieldProperties: fieldPropertiesIn,
    image,
}: SceneContentsProps) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const camera = useThree((s) => s.camera);
    const advance = useThree((s) => s.advance);
    // Effects below rebuild parts of the scene outside React's props: draw
    // the result after any render (one frame window, not a 1 s spin).
    useEffect(() => requestDraw(60));
    const buildQuality = useView3dSceneStore((s) => s.buildQuality);
    const tier = useView3dSceneStore((s) => s.tier);
    const kit = useView3dSceneStore((s) => s.kit);
    const [env, setEnv] = useState<Environment | null>(null);
    const envRef = useRef(env);
    envRef.current = env;
    const lightingSettingRef = useRef(settings.lighting);
    lightingSettingRef.current = settings.lighting;
    const snapRef = useRef(false);
    const litKitRef = useRef<KitResult | null>(null);

    const fieldProperties = useStable(
        fieldPropertiesIn,
        JSON.stringify(fieldPropertiesIn),
    );
    const paramsKey = JSON.stringify(settings.params);
    const params = useStable<VenueParams>(settings.params, paramsKey);
    // A fixed-floor venue the field has outgrown shows the indoor arena.
    const kitId = useMemo(
        () => shownKit(settings.kit, fieldProperties),
        [settings.kit, fieldProperties],
    );
    const fieldStyle = useMemo(
        () => kitFieldStyle(kitId, fieldProperties),
        [kitId, fieldProperties],
    );
    // The show's field, or the stadium's own lines when the show asks.
    const fieldLines = settings.fieldLines;
    const surfaceField = useMemo(
        () => kitFieldProperties(kitId, fieldProperties, fieldLines),
        [kitId, fieldProperties, fieldLines],
    );
    const footprintKey = useMemo(
        () => JSON.stringify(venueFootprint(fieldProperties, fieldStyle)),
        [fieldProperties, fieldStyle],
    );
    const { homeColor, awayColor } = params;

    // The shadow map is available wherever the build casts; whether any
    // light uses it follows the tier, live (below). A low build casts
    // nothing.
    useEffect(() => {
        gl.shadowMap.enabled = buildQuality === "high";
        gl.shadowMap.type = PCFShadowMap;
        gl.shadowMap.needsUpdate = true;
    }, [gl, buildQuality]);

    // Environment: sky, hemisphere light, sun and fog. Built immediately so
    // the preview field has proper sky and light on Frame 0.
    useEffect(() => {
        const environment = createEnvironment({ quality: buildQuality });
        scene.add(environment.root);
        scene.fog = environment.fog;
        setEnv(environment);
        return () => {
            scene.remove(environment.root);
            if (scene.fog === environment.fog) scene.fog = null;
            environment.dispose();
            setEnv(null);
        };
    }, [scene, buildQuality]);

    // Tasteful temporary ground apron while the venue kit is loading/building,
    // so the field sits grounded in a serene world instead of floating over a
    // void. Disposed the instant the real venue kit mounts.
    useEffect(() => {
        if (kit) return;
        const preset = lightingForKit(kitId, settings.lighting);
        const v = lightingValues(preset, lightingVenueForKit(kitId));
        const fp = JSON.parse(footprintKey) as FieldFootprint;
        const cx = (fp.minX + fp.maxX) / 2;
        const cz = (fp.minZ + fp.maxZ) / 2;
        const geo = new PlaneGeometry(1600, 1600);
        const mat = new MeshStandardMaterial({
            color: new Color(v.envGround),
            roughness: 0.96,
            metalness: 0,
        });
        setGroundLayer(mat, GROUND_LAYER.ground);
        const mesh = new Mesh(geo, mat);
        mesh.name = "view3d-loading-ground";
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(cx, -0.04, cz);
        mesh.receiveShadow = true;
        scene.add(mesh);
        return () => {
            scene.remove(mesh);
            geo.dispose();
            mat.dispose();
        };
    }, [scene, kit, kitId, settings.lighting, footprintKey]);

    // The sun's shadow map covers the field and the stands, about 6 cm a
    // texel where the old map was 12 (fidelity.md §6). Before the kit mounts,
    // fit to the field alone so preview performers cast crisp sun shadows.
    useEffect(() => {
        if (!env) return;
        const fp = JSON.parse(footprintKey) as FieldFootprint;
        if (!kit) {
            env.setShadowRegion(shadowRegionForField(fp));
            return;
        }
        kit.root.updateMatrixWorld(true);
        const p = new Vector3();
        const seats = kit.seatRows.flatMap((row) =>
            row.points.map(
                (pt) =>
                    kit.root
                        .localToWorld(p.set(...pt))
                        .toArray() as Vector3Tuple,
            ),
        );
        env.setShadowRegion(includePoints(shadowRegionForField(fp), seats));
    }, [env, kit, footprintKey]);

    // The show's camera lists. Set before the kit, so a new kit opens on
    // the show's first camera.
    useEffect(() => {
        useView3dSceneStore.getState()._setSavedCameras(savedCameras);
    }, [savedCameras]);

    // The venue's own podium, which stands in front of the field, hides when
    // the show has a podium item there (instruments.md §6). Equipment is
    // locked, so its home is where it stands.
    const itemsQuery = useQuery(allItemsQueryOptions());
    const rowsQuery = useQuery(allMarcherRowsQueryOptions());
    const items = itemsQuery.data;
    const rows = rowsQuery.data;
    // Wait until both queries have settled (loaded OR errored) so a query
    // failure never permanently blocks venue loading.
    const itemsSettled =
        (items !== undefined || itemsQuery.isError) &&
        (rows !== undefined || rowsQuery.isError);
    const hiddenItemIds = useView3dSyncStore((s) => s.hiddenItemIds);
    const venuePodium = useMemo(() => {
        const homes = new Map((rows ?? []).map((m) => [m.id, m]));
        const footprint = fieldFootprint(fieldProperties);
        return !hidesVenuePodium(
            (items ?? []).map((item) => {
                const home = homes.get(item.marcher_id);
                return {
                    id: item.id,
                    model: item.model,
                    z: home
                        ? pixelsToWorld(fieldProperties, {
                              x: home.home_x,
                              y: home.home_y,
                          }).z
                        : null,
                };
            }),
            hiddenItemIds,
            (footprint.minZ + footprint.maxZ) / 2,
        );
    }, [items, rows, hiddenItemIds, fieldProperties]);

    // Stage 2 — Venue Kit: dynamically imported, built cooperatively (time-
    // sliced for heavy venues like Mark Diesel), and shader-precompiled off
    // the main thread via `KHR_parallel_shader_compile` BEFORE mounting into
    // the live scene so playback and camera input stay responsive throughout.
    // Keeps the previous kit mounted until the replacement is ready so quality
    // changes, color edits, podium toggles, and venue switches never vanish the
    // stadium to empty ground mid-load.
    const liveKitRef = useRef<{ kitId: VenueKitId; kit: KitResult } | null>(
        null,
    );
    useEffect(
        () => () => {
            const live = liveKitRef.current;
            if (live) {
                scene.remove(live.kit.root);
                const store = useView3dSceneStore.getState();
                if (store.kit === live.kit) store._setKit(null, null);
                live.kit.dispose();
                liveKitRef.current = null;
            }
        },
        [scene],
    );
    useEffect(() => {
        if (!itemsSettled) return;
        let cancelled = false;
        let cancelPauseWait = () => {};
        const prevLive = liveKitRef.current;
        const isFirstOrSwitch = !prevLive || prevLive.kitId !== kitId;
        const isExplicitChange = prevLive !== null;
        const softwareGl = useView3dSceneStore.getState().softwareGl;
        const hasParallelExtension = gl.extensions.has(
            "KHR_parallel_shader_compile",
        );
        // On software WebGL (even when ANGLE advertises parallel compile) or
        // drivers without parallel compile, attaching and first-drawing the
        // initial venue stalls the main thread for 400-3800 ms. Defer the
        // initial background load while playback is running and force the
        // first draw synchronously while paused; viewer edits and venue
        // switches on an already-live kit stay immediate.
        const deferWhilePlaying = shouldDeferStageWhilePlaying("kit", {
            softwareGl,
            hasParallelExtension,
            isExplicitChange,
        });
        if (isFirstOrSwitch) {
            useView3dSceneStore
                .getState()
                ._setLoading({ venueReady: false, crowdReady: false });
        }

        const cancelPaint = afterNextPaint(
            () => {
                const footprint = JSON.parse(footprintKey) as FieldFootprint;
                void buildKitAsync(
                    kitId,
                    {
                        footprint,
                        params,
                        quality: buildQuality,
                        venuePodium,
                        fieldStyle,
                    },
                    () => cancelled,
                )
                    .then(async (result) => {
                        if (!result) return;
                        if (cancelled) {
                            result.dispose();
                            return;
                        }
                        const targetPreset = result.lightingPresets.includes(
                            lightingSettingRef.current,
                        )
                            ? lightingSettingRef.current
                            : result.defaultLighting;
                        const environment = envRef.current;
                        if (environment) {
                            const live = liveKitRef.current;
                            const currentPreset = live
                                ? (useView3dSceneStore.getState().lighting ??
                                  live.kit.defaultLighting)
                                : lightingForKit(
                                      kitId,
                                      lightingSettingRef.current,
                                  );
                            const currentFocus: Vector3Tuple = live
                                ? live.kit.focus
                                : [
                                      (footprint.minX + footprint.maxX) / 2,
                                      0,
                                      (footprint.minZ + footprint.maxZ) / 2,
                                  ];
                            const currentVenue = live
                                ? live.kit.lightingVenue
                                : lightingVenueForKit(kitId);
                            const post = supportsPostPipeline(gl);
                            const cameras = useCameraStore.getState();
                            const focusingNow = cameras.focus !== null;
                            const eyeLensNow =
                                cameras.eyeLens && cameras.eyeLensDrawable;
                            const target = withStandInTarget(
                                gl,
                                postSceneTarget,
                                () =>
                                    post &&
                                    (focusingNow ||
                                        eyeLensNow ||
                                        (TIER_SETTINGS[
                                            useView3dSceneStore.getState().tier
                                        ].bloom &&
                                            !!lightingValues(
                                                targetPreset,
                                                result.lightingVenue,
                                            ).bloom)),
                            );
                            try {
                                await precompileKitAsync(gl, scene, camera, {
                                    kit: result,
                                    env: environment,
                                    targetPreset,
                                    currentPreset,
                                    currentFocus,
                                    currentVenue,
                                    hideObject: live?.kit.root ?? null,
                                    bindTargetFor: () => target.bind(),
                                    isCancelled: () => cancelled,
                                    // A deferred mount compiles on its paused
                                    // first draw; an explicit change mounts
                                    // now, so it keeps the async compile and
                                    // gradual texture upload.
                                    softwareGl: softwareGl && deferWhilePlaying,
                                });
                            } finally {
                                target.dispose();
                            }
                        } else {
                            result.setLighting(targetPreset);
                        }
                        if (deferWhilePlaying) {
                            await waitUntilPaused((cancel) => {
                                cancelPauseWait = cancel;
                            });
                        }
                        if (cancelled) {
                            result.dispose();
                            return;
                        }
                        // Swap out the previous kit atomically once the new one is
                        // built, shader-compiled, and texture-uploaded.
                        const old = liveKitRef.current;
                        if (old) {
                            scene.remove(old.kit.root);
                            old.kit.dispose();
                        }
                        liveKitRef.current = { kitId, kit: result };
                        // Apply lighting atomically with `scene.add` so the very
                        // first rendered frame matches the precompiled shaders.
                        if (environment) {
                            environment.setSurroundings(
                                result.surroundings !== false,
                            );
                            environment.setLandRoads(result.landRoads ?? []);
                            const values = environment.setLighting(
                                targetPreset,
                                result.focus,
                                result.lightingVenue,
                            );
                            gl.toneMappingExposure = environment.exposure;
                            gl.toneMapping =
                                TONE_MAPPING[values.toneMapping ?? "aces"];
                            result.setLighting(targetPreset);
                            snapRef.current = true;
                            litKitRef.current = result;
                        }
                        scene.add(result.root);
                        recordStageMark(`kit-mount:${kitId}`);
                        const store = useView3dSceneStore.getState();
                        store._setKit(kitId, result);
                        store._setLighting(targetPreset);
                        store._setLoading({ venueReady: true });
                        requestLitDraw(250);
                        // Compile every material, including ones outside the
                        // view that a later camera move would otherwise
                        // compile mid-playback, then force the first draw in
                        // the same paused turn as `scene.add` so geometry
                        // uploads, textures and shadow passes finish before
                        // playback can start.
                        if (deferWhilePlaying) {
                            gl.compile(scene, camera);
                            advance(performance.now());
                        }
                    })
                    .catch((error: unknown) => {
                        console.error(
                            `3D View: failed to load venue kit "${kitId}"`,
                            error,
                        );
                        if (!cancelled) {
                            // On a failed venue switch, remove the previous venue
                            // so the new field style doesn't render inside the old
                            // stadium; fall back cleanly to the ground apron.
                            if (isFirstOrSwitch && liveKitRef.current) {
                                const stale = liveKitRef.current;
                                scene.remove(stale.kit.root);
                                stale.kit.dispose();
                                liveKitRef.current = null;
                                const store = useView3dSceneStore.getState();
                                if (store.kit === stale.kit)
                                    store._setKit(null, null);
                            }
                            useView3dSceneStore.getState()._setLoading({
                                venueReady: true,
                                crowdReady: true,
                            });
                        }
                    });
            },
            80,
            { waitForPause: deferWhilePlaying },
        );

        return () => {
            cancelled = true;
            cancelPauseWait();
            cancelPaint();
        };
    }, [
        gl,
        scene,
        camera,
        advance,
        kitId,
        footprintKey,
        params,
        buildQuality,
        venuePodium,
        fieldStyle,
        itemsSettled,
    ]);

    // Stage 1 & Stage 4 — Field surface:
    // Paints a crisp 2048 px preview immediately on Frame 0 (~15 ms), then
    // once the venue & crowd settle and fonts load, upgrades in a single pass
    // to full resolution (4096 px at low quality, 8192 px at high). Subsequent
    // field edits repaint directly at full resolution without flashing back to
    // 2048 px, and unrelated kit/crowd toggles skip repainting altogether.
    const fieldRef = useRef<{
        surface: FieldSurface;
        stopPools: () => void;
        key: string;
        image: ImageBitmap | null;
        isFull: boolean;
    } | null>(null);
    const venueReady = useView3dSceneStore((s) => s.loading.venueReady);
    const crowdReady = useView3dSceneStore((s) => s.loading.crowdReady);
    const fullFieldLongSide =
        buildQuality === "low" ? LOW_QUALITY_FIELD_LONG_SIDE : undefined;
    const fieldRenderKey = useMemo(
        () =>
            JSON.stringify({
                surfaceField,
                fieldProperties,
                footprintKey,
                fieldStyle,
                kitId,
                params,
                fullFieldLongSide,
            }),
        [
            surfaceField,
            fieldProperties,
            footprintKey,
            fieldStyle,
            kitId,
            params,
            fullFieldLongSide,
        ],
    );
    // Unmount cleanup for whichever field surface is currently mounted.
    useEffect(
        () => () => {
            const current = fieldRef.current;
            if (current) {
                current.stopPools();
                scene.remove(current.surface.mesh);
                current.surface.dispose();
                fieldRef.current = null;
            }
        },
        [scene],
    );
    // Stage 1 — Initial Frame 0 fast 2048 px preview (only before the first
    // full-resolution field is built). `fieldReady` flips after the first real
    // R3F frame finishes rendering with the venue lighting and opening camera
    // in place (never via a premature forced draw inside this effect).
    const fieldPaintedRef = useRef(false);
    const fieldPaintTimerRef = useRef(0);
    useEffect(
        () => () => {
            window.clearTimeout(fieldPaintTimerRef.current);
            fieldPaintedRef.current = false;
        },
        [],
    );
    useFrame(() => {
        if (fieldPaintedRef.current || !fieldRef.current || !envRef.current)
            return;
        fieldPaintedRef.current = true;
        fieldPaintTimerRef.current = window.setTimeout(() => {
            recordStageMark("field-painted");
            useView3dSceneStore
                .getState()
                ._setLoading({ fieldReady: true, fieldDetailReady: false });
        }, 0);
    });
    useEffect(() => {
        if (fieldRef.current) return;
        const footprint = JSON.parse(footprintKey) as FieldFootprint;
        const maxTex = gl.capabilities.maxTextureSize;
        const anisotropy = gl.capabilities.getMaxAnisotropy();

        const preview: FieldSurface = buildFieldSurface({
            fieldProperties: surfaceField,
            theme: fieldProperties.theme,
            style: fieldStyle,
            centerArt: KIT_FIELD_ART[kitId],
            turf: KIT_FIELD_TURF[kitId],
            params,
            image,
            maxTextureSize: maxTex,
            anisotropy,
            longSide: PREVIEW_FIELD_LONG_SIDE,
            skipDetail: true,
            skipGrain: true,
            waitForFonts: false,
        });
        placeKitField(preview.mesh, surfaceField, fieldProperties, footprint);
        scene.add(preview.mesh);
        const stopPools = syncLightPools(preview);
        fieldRef.current = {
            surface: preview,
            stopPools,
            key: fieldRenderKey,
            image,
            isFull: false,
        };
        recordStageMark("field-preview");
        requestDraw(60);
    }, [
        scene,
        gl,
        fieldProperties,
        surfaceField,
        footprintKey,
        fieldStyle,
        kitId,
        params,
        image,
        fieldRenderKey,
    ]);

    // Stage 4 — Deferred full-resolution field upgrade once venue & crowd have
    // settled, and sharp direct repaints for any later field/image/quality edit.
    useEffect(() => {
        const current = fieldRef.current;
        if (!current) return;
        // On initial launch, wait for venue & crowd so the large texture paint
        // never blocks the stadium mount. Once a full field already exists,
        // repaint immediately on genuine field changes.
        if (!current.isFull && (!venueReady || !crowdReady)) return;
        // Skip repaint when nothing about the field actually changed (e.g.
        // crowd toggle, podium toggle, or unrelated kit rebuild).
        if (
            current.isFull &&
            current.key === fieldRenderKey &&
            current.image === image
        ) {
            return;
        }
        let cancelled = false;
        let cancelUpgrade = () => {};
        const footprint = JSON.parse(footprintKey) as FieldFootprint;
        const maxTex = gl.capabilities.maxTextureSize;
        const anisotropy = gl.capabilities.getMaxAnisotropy();
        const delayMs = current.isFull ? 0 : 150;
        const softwareGl = useView3dSceneStore.getState().softwareGl;
        const hasParallelExtension = gl.extensions.has(
            "KHR_parallel_shader_compile",
        );
        const waitForPause = shouldDeferStageWhilePlaying("fieldDetail", {
            softwareGl,
            hasParallelExtension,
            isExplicitChange: current.isFull,
        });

        void waitForFieldFonts().then(() => {
            if (cancelled) return;
            cancelUpgrade = afterNextPaint(
                () => {
                    if (cancelled || !fieldRef.current) return;
                    const full = buildFieldSurface({
                        fieldProperties: surfaceField,
                        theme: fieldProperties.theme,
                        style: fieldStyle,
                        centerArt: KIT_FIELD_ART[kitId],
                        turf: KIT_FIELD_TURF[kitId],
                        params,
                        image,
                        maxTextureSize: maxTex,
                        anisotropy,
                        longSide: fullFieldLongSide,
                        // Fonts are already loaded above: no second repaint.
                        waitForFonts: false,
                    });
                    placeKitField(
                        full.mesh,
                        surfaceField,
                        fieldProperties,
                        footprint,
                    );
                    const prev = fieldRef.current;
                    prev.stopPools();
                    scene.remove(prev.surface.mesh);
                    prev.surface.dispose();
                    scene.add(full.mesh);
                    // Upload the full-resolution field textures right now
                    // while paused so the next playback frame has no upload
                    // hitch.
                    const mat = full.mesh.material;
                    if (mat instanceof MeshStandardMaterial) {
                        if (mat.map) gl.initTexture(mat.map);
                        if (mat.normalMap) gl.initTexture(mat.normalMap);
                        if (mat.roughnessMap) gl.initTexture(mat.roughnessMap);
                    }
                    fieldRef.current = {
                        surface: full,
                        stopPools: syncLightPools(full),
                        key: fieldRenderKey,
                        image,
                        isFull: true,
                    };
                    recordStageMark("field-full");
                    useView3dSceneStore
                        .getState()
                        ._setLoading({ fieldDetailReady: true });
                    requestDraw(100);
                    if (
                        waitForPause &&
                        !canParallelCompile(hasParallelExtension, softwareGl)
                    ) {
                        advance(performance.now());
                    }
                },
                delayMs,
                { waitForPause },
            );
        });

        return () => {
            cancelled = true;
            cancelUpgrade();
        };
    }, [
        scene,
        gl,
        advance,
        venueReady,
        crowdReady,
        fieldRenderKey,
        fullFieldLongSide,
        fieldProperties,
        surfaceField,
        footprintKey,
        fieldStyle,
        kitId,
        params,
        image,
    ]);

    const crowdLoadedOnceRef = useRef(false);
    // Stage 3 — Crowd: built on the frame AFTER the venue kit mounts and
    // shader-precompiled off the main thread before attaching so crowd shaders
    // never stall playback or camera interaction.
    useEffect(() => {
        if (!kit) return;
        if (!settings.crowd || kit.seatRows.length === 0) {
            crowdLoadedOnceRef.current = true;
            useView3dSceneStore.getState()._setLoading({ crowdReady: true });
            return;
        }
        let cancelled = false;
        let cancelPauseWait = () => {};
        let crowd: ReturnType<typeof buildCrowd> | null = null;
        let stopLevel = () => {};
        const softwareGl = useView3dSceneStore.getState().softwareGl;
        const hasParallelExtension = gl.extensions.has(
            "KHR_parallel_shader_compile",
        );
        // After the first load, a crowd rebuild comes from the viewer (crowd
        // turned on, team colors, venue edits): it replaces the crowd now
        // instead of leaving the stands empty until pause.
        const deferWhilePlaying = shouldDeferStageWhilePlaying("crowd", {
            softwareGl,
            hasParallelExtension,
            isExplicitChange: crowdLoadedOnceRef.current,
        });
        useView3dSceneStore.getState()._setLoading({ crowdReady: false });
        const cancelPaint = afterNextPaint(
            () => {
                if (cancelled) return;
                let builtCrowd: ReturnType<typeof buildCrowd>;
                try {
                    builtCrowd = buildCrowd(kit.seatRows, {
                        density: kit.crowdDensity ?? DEFAULT_CROWD_DENSITY,
                        palette: defaultCrowdPalette({ homeColor, awayColor }),
                        quality: buildQuality,
                        ...kit.crowd,
                    });
                } catch (error: unknown) {
                    console.error("3D View: failed to build crowd", error);
                    if (!cancelled) {
                        useView3dSceneStore
                            .getState()
                            ._setLoading({ crowdReady: true });
                    }
                    return;
                }
                const post = supportsPostPipeline(gl);
                const cameras = useCameraStore.getState();
                const focusingNow = cameras.focus !== null;
                const eyeLensNow = cameras.eyeLens && cameras.eyeLensDrawable;
                const currentLighting = useView3dSceneStore.getState().lighting;
                const target = withStandInTarget(
                    gl,
                    postSceneTarget,
                    () =>
                        post &&
                        (focusingNow ||
                            eyeLensNow ||
                            (TIER_SETTINGS[useView3dSceneStore.getState().tier]
                                .bloom &&
                                !!currentLighting &&
                                !!lightingValues(
                                    currentLighting,
                                    kit.lightingVenue,
                                ).bloom)),
                );
                void precompileObjectAsync(
                    gl,
                    builtCrowd.object,
                    camera,
                    scene,
                    () => target.bind(),
                    softwareGl && deferWhilePlaying,
                )
                    .finally(() => target.dispose())
                    .then(async () => {
                        if (deferWhilePlaying) {
                            await waitUntilPaused((cancel) => {
                                cancelPauseWait = cancel;
                            });
                        }
                        if (cancelled) {
                            builtCrowd.dispose();
                            return;
                        }
                        crowd = builtCrowd;
                        // Seat rows are in kit-root space, so the crowd lives under the root.
                        kit.root.add(crowd.object);
                        stopLevel = syncCrowdLevel(crowd);
                        clearAroundCamera(crowd, kit, camera);
                        crowdLoadedOnceRef.current = true;
                        recordStageMark("crowd-mount");
                        const store = useView3dSceneStore.getState();
                        store._setCrowd(crowd);
                        store._setLoading({ crowdReady: true });
                        requestLitDraw(200);
                        if (deferWhilePlaying) {
                            gl.compile(builtCrowd.object, camera, scene);
                            advance(performance.now());
                        }
                    })
                    .catch((error: unknown) => {
                        console.error(
                            "3D View: failed to precompile crowd",
                            error,
                        );
                        builtCrowd.dispose();
                        if (!cancelled) {
                            useView3dSceneStore
                                .getState()
                                ._setLoading({ crowdReady: true });
                        }
                    });
            },
            80,
            { waitForPause: deferWhilePlaying },
        );
        return () => {
            cancelled = true;
            cancelPauseWait();
            cancelPaint();
            stopLevel();
            if (crowd) {
                kit.root.remove(crowd.object);
                const store = useView3dSceneStore.getState();
                if (store.crowd === crowd) store._setCrowd(null);
                crowd.dispose();
                crowd = null;
            }
        };
    }, [
        gl,
        scene,
        camera,
        advance,
        kit,
        settings.crowd,
        homeColor,
        awayColor,
        buildQuality,
    ]);

    // Shadows, live: the sun and the kit's own shadowed lights cast while
    // the tier has shadows, the sun's map capped at the tier's size
    // (`qualityTiers.ts`). The blobs under the performers keep their sun
    // streak wherever the sun doesn't cast. Before the lighting below, so a
    // new environment or kit is lit with the tier's shadows.
    const shadows = drawsShadows(tier, buildQuality);
    const shadowMapMax = TIER_SETTINGS[tier].shadowMapMax;
    const litValuesRef = useRef<LightingValues | null>(null);
    useEffect(() => {
        if (!env || !kit) return;
        env.setShadows({ on: shadows, maxMapSize: shadowMapMax });
        setKitShadows(kit.root, shadows);
        gl.shadowMap.needsUpdate = true;
        if (litValuesRef.current)
            useView3dSceneStore
                .getState()
                ._setBlobLight(
                    blobLightOf(
                        litValuesRef.current,
                        collectBlobLamps(kit.root),
                        env.sun.castShadow,
                    ),
                );
        requestDraw(1000);
    }, [gl, env, kit, shadows, shadowMapMax]);

    // Lighting: drives the environment immediately (even before the kit
    // arrives so Frame 0 already matches day/dusk/night/show), and drives the
    // kit's own lights once the kit mounts.
    useEffect(() => {
        if (!env) return;
        if (!kit) {
            const preset = lightingForKit(kitId, settings.lighting);
            const fp = JSON.parse(footprintKey) as FieldFootprint;
            const focus: Vector3Tuple = [
                (fp.minX + fp.maxX) / 2,
                0,
                (fp.minZ + fp.maxZ) / 2,
            ];
            env.setSurroundings(kitId !== "blank");
            env.setLandRoads([]);
            const values = env.setLighting(
                preset,
                focus,
                lightingVenueForKit(kitId),
            );
            gl.toneMappingExposure = env.exposure;
            gl.toneMapping = TONE_MAPPING[values.toneMapping ?? "aces"];
            const store = useView3dSceneStore.getState();
            store._setBlobLight(blobLightOf(values, [], env.sun.castShadow));
            return;
        }
        const preset = kit.lightingPresets.includes(settings.lighting)
            ? settings.lighting
            : kit.defaultLighting;
        env.setSurroundings(kit.surroundings !== false);
        env.setLandRoads(kit.landRoads ?? []);
        const values = env.setLighting(preset, kit.focus, kit.lightingVenue);
        litValuesRef.current = values;
        gl.toneMappingExposure = env.exposure;
        gl.toneMapping = TONE_MAPPING[values.toneMapping ?? "aces"];
        kit.setLighting(preset);
        // A new kit shows its lighting state at once (the pro roof doesn't
        // slide on load). Later changes animate unless the viewer prefers
        // reduced motion.
        if (kit !== litKitRef.current || prefersReducedMotion())
            snapRef.current = true;
        litKitRef.current = kit;
        const store = useView3dSceneStore.getState();
        store._setLighting(preset);
        // the performers' blob shadows fall from the sun or the lit lamps;
        // where the sun's shadow map is on, the marchers cast real sun
        // shadows and the blobs keep only their round contact patch
        store._setBlobLight(
            blobLightOf(values, collectBlobLamps(kit.root), env.sun.castShadow),
        );
    }, [gl, env, kit, kitId, footprintKey, settings.lighting]);

    // Shaders for the kit's other lighting presets, compiled in the
    // background once the scene stops adding shaders (`warmLighting.ts`).
    // New materials, such as rebuilt marchers, start the wait again. Only
    // where the GPU compiles in parallel: elsewhere the compile would block
    // the window, so it waits for the switch the viewer asked for.
    const warmRef = useRef({ programs: -1, timer: 0 });
    useFrame(() => {
        if (
            !canParallelCompile(
                gl.extensions.has("KHR_parallel_shader_compile"),
                useView3dSceneStore.getState().softwareGl,
            )
        )
            return;
        const warm = warmRef.current;
        const programs = gl.info.programs?.length ?? 0;
        if (programs === warm.programs) return;
        warm.programs = programs;
        window.clearTimeout(warm.timer);
        warm.timer = window.setTimeout(() => {
            if (useView3dSyncStore.getState().clock?.playing) {
                warm.programs = -1;
                return;
            }
            const { kit, lighting, loading } = useView3dSceneStore.getState();
            const environment = envRef.current;
            if (
                !kit ||
                !environment ||
                !lighting ||
                !loading.venueReady ||
                !loading.crowdReady ||
                !loading.performersReady ||
                !loading.fieldDetailReady
            )
                return;
            // With the post pass on (bloom, focus or the Human eye lens), the
            // scene draws into its target, and a material compiles
            // differently for a target than for the canvas: each preset
            // compiles bound as it will draw (night has bloom).
            const drawingTo = gl.getRenderTarget();
            const stand = { target: null as WebGLRenderTarget | null };
            const post = supportsPostPipeline(gl);
            const cameras = useCameraStore.getState();
            const focusing = cameras.focus !== null;
            // As `useSeatView` decides it; a lane cut to a Human eye camera draws it too.
            const eyeLens = cameras.eyeLens && cameras.eyeLensDrawable;
            const { tier, buildQuality } = useView3dSceneStore.getState();
            const bindTarget = (toTarget: boolean) => {
                if (!toTarget) return gl.setRenderTarget(null);
                // Any target compiles the same; a 1 px one stands in
                // while the post pass isn't mounted.
                stand.target ??=
                    postSceneTarget() ?? new WebGLRenderTarget(1, 1);
                gl.setRenderTarget(stand.target);
            };
            const presetBlooms = (preset: typeof lighting, t: typeof tier) =>
                TIER_SETTINGS[t].bloom &&
                !!lightingValues(preset, kit.lightingVenue).bloom;
            void warmLightingPresets(gl, scene, camera, {
                env: environment,
                kit,
                current: lighting,
                bindTargetFor(preset) {
                    bindTarget(
                        post &&
                            (focusing || eyeLens || presetBlooms(preset, tier)),
                    );
                },
            });
            // The other tiers' shaders for this preset (shadows on or off,
            // drawn to the canvas or the post pass), so a tier change, by
            // hand or by Automatic, compiles nothing (`qualityTiers.ts`).
            const setShadows = (on: boolean) => {
                environment.setShadows({
                    on,
                    maxMapSize: TIER_SETTINGS[tier].shadowMapMax,
                });
                setKitShadows(kit.root, on);
            };
            void warmVariants(
                gl,
                scene,
                camera,
                TIERS_TO_WARM.filter((t) => t !== tier).map((t) => () => {
                    setShadows(drawsShadows(t, buildQuality));
                    bindTarget(
                        post &&
                            (focusing || eyeLens || presetBlooms(lighting, t)),
                    );
                }),
                () => setShadows(drawsShadows(tier, buildQuality)),
            );
            gl.setRenderTarget(drawingTo);
            if (stand.target && stand.target !== postSceneTarget())
                stand.target.dispose();
            // What it just compiled doesn't start another wait.
            warm.programs = gl.info.programs?.length ?? 0;
        }, WARM_AFTER_MS);
    });
    useEffect(() => () => window.clearTimeout(warmRef.current.timer), []);

    // Environment map: what brass and glossy surfaces reflect, in the
    // preset's sky (instruments.md §4). Built synchronously for the initial
    // lighting mood so `scene.environment` is already present before marchers,
    // venue, and crowd compile their shaders — avoiding a costly full-scene
    // shader recompile when `scene.environment` flips from null to a texture.
    const appliedLighting = useView3dSceneStore((s) => s.lighting);
    const effectiveLighting = kit
        ? (appliedLighting ?? kit.defaultLighting)
        : lightingForKit(kitId, settings.lighting);
    const lightingVenue = kit ? kit.lightingVenue : lightingVenueForKit(kitId);
    useEffect(() => {
        if (!gl.capabilities.isWebGL2) return;
        const map = createEnvironmentMap(gl, effectiveLighting, lightingVenue);
        scene.environment = map.texture;
        scene.environmentIntensity = 0.6;
        return () => {
            if (scene.environment === map.texture) scene.environment = null;
            map.dispose();
        };
    }, [gl, scene, effectiveLighting, lightingVenue]);

    // Bloom and lens ghosts, for a venue whose lighting asks for them and
    // only on a tier with bloom (High, `PostFx.tsx`), and depth of field
    // while the view focuses, at any quality: the viewer asked for it. The
    // same pipeline draws the Human eye lens (`SeatView.tsx`) at any venue.
    // Everything else draws straight to the canvas as before.
    const tierBlooms = TIER_SETTINGS[tier].bloom;
    const bloom = useMemo(
        () =>
            tierBlooms && appliedLighting && supportsPostPipeline(gl)
                ? lightingValues(appliedLighting, lightingVenue).bloom
                : undefined,
        [gl, tierBlooms, appliedLighting, lightingVenue],
    );
    // Without bloom the lamps' glare draws its own halo, live.
    const blooming = !!bloom;
    useEffect(() => {
        if (!kit) return;
        setGlareBloom(kit.root, blooming);
        requestDraw(300);
    }, [kit, blooming]);
    const focusing =
        useCameraStore((s) => s.focus !== null) && supportsPostPipeline(gl);

    // Clear the store when the scene goes away.
    useEffect(
        () => () => useView3dSceneStore.getState()._setLighting(null),
        [],
    );

    // Automatic quality (fidelity.md §4): steps along the ladder of tiers and
    // render scales while frames are slow or fast, and saves the rung it
    // settles on. Only in `auto`, never while the battery frame cap holds the
    // rate down on purpose, never while exporting or loading, and only for
    // frames that follow straight on from the last (`followsChained`): a
    // paused, still view samples nothing. Choosing a mode, a new rung or the
    // cap lifting measures afresh. A step is live: it never rebuilds the
    // scene.
    const ladderRef = useRef<LadderState | null>(null);
    const qualityMode = useView3dSceneStore((s) => s.qualityMode);
    const softwareGl = useView3dSceneStore((s) => s.softwareGl);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const playing = useView3dSyncStore((s) => !!s.clock?.playing);
    const capped = frameCapped(onBattery, playing);
    useEffect(() => {
        const { rung } = useView3dSceneStore.getState();
        // Not when WebGL draws in software: a step only resizes the canvas,
        // and there a resize stalls playback for about half a second, so
        // Automatic stays on the rung it starts on (Low).
        ladderRef.current =
            qualityMode === "auto" && rung !== null && !softwareGl
                ? createLadderState(rung)
                : null;
    }, [qualityMode, softwareGl, capped]);
    useFrame(({ clock }, dt) => {
        const ladder = ladderRef.current;
        if (!ladder) return;
        const store = useView3dSceneStore.getState();
        if (store.exporting) return;
        if (store.qualityMode !== "auto" || store.rung === null) return;
        const { loading } = store;
        if (
            !loading.venueReady ||
            !loading.crowdReady ||
            !loading.performersReady ||
            !loading.fieldDetailReady
        ) {
            resetLadderSampling(ladder);
            return;
        }
        const syncClock = useView3dSyncStore.getState().clock;
        if (frameCapped(store.onBattery, !!syncClock?.playing)) return;
        if (!followsChained(clock.elapsedTime)) return;
        const event = stepLadder(ladder, dt, {
            // Heavy imported models first (#1091): their Light copies, then
            // measure again.
            beforeStepDown: () => {
                if (fallbackStep(store) !== "lightenHeavyModels") return false;
                // eslint-disable-next-line no-console -- like the ladder's own line
                console.info(LIGHTEN_LOG_MESSAGE);
                store._lightenHeavyModels();
                return true;
            },
        });
        if (!event) return;
        if (event.kind === "learn") {
            saveLearnedRung(event.rung);
            return;
        }
        // eslint-disable-next-line no-console -- design.md §9 asks for a log line
        console.info(ladderLogMessage(event));
        store._setRung(event.to);
    });

    // `?view3dGpuLoad=<n>`: an artificial GPU cost, to watch the ladder.
    const [debugGpuLoad] = useState(() => {
        const n = gpuLoadFromUrl(window.location.search);
        if (n > 0) window.__view3dGpuLoad ??= n;
        return n > 0;
    });

    const cameraTuple = useRef<Vector3Tuple>([0, 0, 0]);
    useFrame((state, dt) => {
        const { kit: current, crowd } = useView3dSceneStore.getState();
        // The crowd's full figures follow the camera (kit-root frame).
        if (current && crowd) {
            current.root.worldToLocal(scratch.copy(state.camera.position));
            crowd.follow([scratch.x, scratch.y, scratch.z]);
        }
        if (!current?.onFrame) return;
        const p = state.camera.position;
        const tuple = cameraTuple.current;
        tuple[0] = p.x;
        tuple[1] = p.y;
        tuple[2] = p.z;
        current.onFrame({
            cameraPosition: tuple,
            dt: snapRef.current ? SNAP_DT : dt,
        });
        snapRef.current = false;
    });

    return (
        <>
            <PostFx bloom={bloom} focusing={focusing} />
            {debugGpuLoad && <DebugGpuLoad />}
            <Performers fieldProperties={fieldProperties} />
            <PropBlocks fieldProperties={fieldProperties} />
            <PitModels fieldProperties={fieldProperties} />
        </>
    );
}

const scratch = new Vector3();

/** Every tier, for the background compile of the others' shaders. */
const TIERS_TO_WARM = ["low", "medium", "high"] as const;

/** Hides the people nearest the camera, in the crowd's (kit-root) frame. */
function clearAroundCamera(
    crowd: { clearAround(point: Vector3Tuple, radius: number): number },
    kit: KitResult,
    camera: Camera,
): void {
    kit.root.updateMatrixWorld();
    kit.root.worldToLocal(scratch.copy(camera.position));
    crowd.clearAround([scratch.x, scratch.y, scratch.z], CROWD_CLEAR_RADIUS);
}
