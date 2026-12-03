/**
 * The 3D View scene (P3.1, design.md sections 4 to 6 and 9).
 *
 * Reads the show's venue settings, field properties and field image through
 * the window's query client, and assembles the field surface, the venue kit
 * (from the registry in `view3d/core/kits`), the shared environment and one
 * crowd. Each piece is built in its own effect, keyed only on the inputs it
 * uses, and is removed and disposed when those inputs change:
 *
 * - environment: quality;
 * - kit: kit id, field footprint, venue params, quality, and whether the
 *   show has its own podium item in front of the field (which hides the
 *   venue's);
 * - field surface: field properties, the kit's surface style, venue params,
 *   field image, renderer limits;
 * - crowd: kit, crowd toggle, team colors, quality;
 * - lighting: applied to the environment and the kit, never rebuilds.
 *
 * Quality follows the viewer's choice (`qualityPreference.ts`). In `auto`
 * it starts `high`, and after 3 seconds below 30 fps the scene switches to
 * `low` once and logs it (`qualityFallback.ts`, P5.1).
 *
 * What it built is published in `useView3dSceneStore` (`sceneStore.ts`) for
 * the camera rig and the overlay. The camera rig (`camera/CameraRig.tsx`,
 * P3.2) places and moves the camera. At a seat or floor camera with the
 * Human eye lens, `SeatView.tsx` draws what a person there sees instead of
 * the photo-matched camera, through the same post pipeline as bloom
 * (`PostFx.tsx`). Performers
 * (`performers/`), props (`props/PropBlocks.tsx`) and items with a built-in
 * model (`props/PitModels.tsx`) follow the editor's playback.
 */
// cspell:ignore frameloop
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import DrawWhenNeeded from "./DrawWhenNeeded";
import { requestDraw } from "./drawWake";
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
    NeutralToneMapping,
    PCFShadowMap,
    PerspectiveCamera,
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
    lightingValues,
    includePoints,
    shadowRegionForField,
    type Environment,
    type LightingValues,
} from "@/view3d/core/environment";
import { supportsPostPipeline } from "@/view3d/core/post";
import { useCameraStore } from "./camera/cameraStore";
import { useDirectorStore } from "./cinema/directorStore";
import { buildFieldSurface, venueFootprint } from "@/view3d/core/field";
import { syncLightPools } from "./fieldLightPools";
import {
    DEFAULT_CROWD_DENSITY,
    KIT_BUILDERS,
    KIT_FIELD_ART,
    KIT_FIELD_TURF,
    kitFieldProperties,
    placeKitField,
    kitFieldStyle,
} from "@/view3d/core/kits";
import type {
    CameraSeat,
    FieldFootprint,
    KitResult,
    VenueParams,
} from "@/view3d/core/types";
import { shownKit, type VenueSettings } from "@/view3d/core/venueSettings";
import CameraRig from "./camera/CameraRig";
import CameraPosePublisher from "./camera/CameraPosePublisher";
import { DEFAULT_NEAR } from "./camera/rigMath";
import { CROWD_CLEAR_RADIUS, useView3dSceneStore } from "./sceneStore";
import { useFieldImage } from "./useFieldImage";
import {
    FALLBACK_LOG_MESSAGE,
    createQualityFallbackState,
    fallbackStep,
    LIGHTEN_LOG_MESSAGE,
    stepQualityFallback,
} from "./qualityFallback";
import Performers from "./performers/Performers";
import PropBlocks from "./props/PropBlocks";
import PitModels from "./props/PitModels";
import { warmLightingPresets } from "./warmLighting";
import PostFx, { postSceneTarget } from "./PostFx";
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

/** The 3D View canvas, filling its parent. */
export default function Scene() {
    const venue = useVenueSettings();
    const showCameras = useShowCameras();
    const field = useQuery(fieldPropertiesQueryOptions());
    const fieldImage = useFieldImage();
    const kitId = useView3dSceneStore((s) => s.kitId);
    const lighting = useView3dSceneStore((s) => s.lighting);
    const quality = useView3dSceneStore((s) => s.quality);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const resolution = useView3dSceneStore((s) => s.resolution);

    // Cameras load first too, so a venue opens on the show's first camera.
    const ready =
        venue.data && showCameras.data && field.data && fieldImage.loaded;
    return (
        <div
            className="absolute inset-0"
            data-testid="view3d-scene"
            data-kit={kitId ?? ""}
            data-lighting={lighting ?? ""}
            data-quality={quality}
        >
            <Canvas
                shadows
                // Draw only when something changes (`DrawWhenNeeded`).
                frameloop="demand"
                // `low` renders at 1x so HiDPI screens on integrated GPUs keep
                // up; so does battery power. Otherwise
                // the Resolution setting caps it (`renderPrefs.ts`).
                dpr={
                    quality === "low" || onBattery
                        ? 1
                        : [1, maxPixelRatio(resolution)]
                }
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
                        savedCameras={showCameras.data!.venues}
                        fieldProperties={field.data!}
                        image={fieldImage.image}
                    />
                )}
                {ready && <CameraRig />}
                {ready && <CameraPosePublisher />}
                <DrawWhenNeeded />
            </Canvas>
        </div>
    );
}

interface SceneContentsProps {
    settings: VenueSettings;
    savedCameras: ShowVenueCameras;
    fieldProperties: FieldProperties;
    image: ImageBitmap | null;
}

/** How long the scene must add no shaders before the warm-up runs (ms). */
const WARM_AFTER_MS = 1000;

// eslint-disable-next-line max-lines-per-function
function SceneContents({
    settings,
    savedCameras,
    fieldProperties: fieldPropertiesIn,
    image,
}: SceneContentsProps) {
    const gl = useThree((s) => s.gl);
    const scene = useThree((s) => s.scene);
    const camera = useThree((s) => s.camera);
    // Effects below rebuild parts of the scene outside React's props: draw
    // the result after any render.
    useEffect(() => requestDraw(1000));
    const quality = useView3dSceneStore((s) => s.quality);
    const kit = useView3dSceneStore((s) => s.kit);
    const [env, setEnv] = useState<Environment | null>(null);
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

    // Renderer settings that follow quality. Kits and the crowd rebuild on a
    // quality change, so their materials pick the new shadow setting up.
    useEffect(() => {
        gl.shadowMap.enabled = quality === "high";
        gl.shadowMap.type = PCFShadowMap;
        gl.shadowMap.needsUpdate = true;
    }, [gl, quality]);

    // Environment: sky, hemisphere light, sun and fog.
    useEffect(() => {
        const environment = createEnvironment({ quality });
        scene.add(environment.root);
        scene.fog = environment.fog;
        setEnv(environment);
        return () => {
            scene.remove(environment.root);
            if (scene.fog === environment.fog) scene.fog = null;
            environment.dispose();
            setEnv(null);
        };
    }, [scene, quality]);

    // The sun's shadow map covers the field and the stands, about 6 cm a
    // texel where the old map was 12 (fidelity.md §6).
    useEffect(() => {
        if (!env || !kit) return;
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
        env.setShadowRegion(
            includePoints(
                shadowRegionForField(
                    JSON.parse(footprintKey) as FieldFootprint,
                ),
                seats,
            ),
        );
    }, [env, kit, footprintKey]);

    // The show's camera lists. Set before the kit, so a new kit opens on
    // the show's first camera.
    useEffect(() => {
        useView3dSceneStore.getState()._setSavedCameras(savedCameras);
    }, [savedCameras]);

    // The venue's own podium, which stands in front of the field, hides when
    // the show has a podium item there (instruments.md §6). Equipment is
    // locked, so its home is where it stands.
    const { data: items } = useQuery(allItemsQueryOptions());
    const { data: rows } = useQuery(allMarcherRowsQueryOptions());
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

    // Kit: rebuilt only for a new kit id, footprint, params, quality or podium.
    useEffect(() => {
        const footprint = JSON.parse(footprintKey) as FieldFootprint;
        const built = KIT_BUILDERS[kitId]({
            footprint,
            params,
            quality,
            venuePodium,
            fieldStyle,
        });
        scene.add(built.root);
        useView3dSceneStore.getState()._setKit(kitId, built);
        return () => {
            scene.remove(built.root);
            const store = useView3dSceneStore.getState();
            if (store.kit === built) store._setKit(null, null);
            built.dispose();
        };
    }, [scene, kitId, footprintKey, params, quality, venuePodium, fieldStyle]);

    // Field surface.
    useEffect(() => {
        const surface = buildFieldSurface({
            fieldProperties: surfaceField,
            theme: fieldProperties.theme,
            style: fieldStyle,
            centerArt: KIT_FIELD_ART[kitId],
            turf: KIT_FIELD_TURF[kitId],
            params,
            image,
            maxTextureSize: gl.capabilities.maxTextureSize,
            anisotropy: gl.capabilities.getMaxAnisotropy(),
        });
        placeKitField(
            surface.mesh,
            surfaceField,
            fieldProperties,
            JSON.parse(footprintKey) as FieldFootprint,
        );
        scene.add(surface.mesh);
        // The kit's lamps paint their pools of light on the field at night.
        const stopPools = syncLightPools(surface);
        return () => {
            stopPools();
            scene.remove(surface.mesh);
            surface.dispose();
        };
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
    ]);

    // Crowd: one instanced mesh from the kit's seat rows.
    useEffect(() => {
        if (!kit || !settings.crowd || kit.seatRows.length === 0) return;
        const crowd = buildCrowd(kit.seatRows, {
            density: kit.crowdDensity ?? DEFAULT_CROWD_DENSITY,
            palette: defaultCrowdPalette({ homeColor, awayColor }),
            quality,
            ...kit.crowd,
        });
        // Seat rows are in kit-root space, so the crowd lives under the root.
        kit.root.add(crowd.object);
        clearAroundCamera(crowd, kit, camera);
        useView3dSceneStore.getState()._setCrowd(crowd);
        return () => {
            kit.root.remove(crowd.object);
            const store = useView3dSceneStore.getState();
            if (store.crowd === crowd) store._setCrowd(null);
            crowd.dispose();
        };
    }, [camera, kit, settings.crowd, homeColor, awayColor, quality]);

    // Lighting: drives the environment and the kit's own lights.
    useEffect(() => {
        if (!env || !kit) return;
        const preset = kit.lightingPresets.includes(settings.lighting)
            ? settings.lighting
            : kit.defaultLighting;
        env.setSurroundings(kit.surroundings !== false);
        env.setLandRoads(kit.landRoads ?? []);
        const values = env.setLighting(preset, kit.focus, kit.lightingVenue);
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
    }, [gl, env, kit, settings.lighting]);

    // Shaders for the kit's other lighting presets, compiled in the
    // background once the scene stops adding shaders (`warmLighting.ts`).
    // New materials, such as rebuilt marchers, start the wait again. Only
    // where the GPU compiles in parallel: elsewhere the compile would block
    // the window, so it waits for the switch the viewer asked for.
    const envRef = useRef(env);
    envRef.current = env;
    const warmRef = useRef({ programs: -1, timer: 0 });
    useFrame(() => {
        if (!gl.extensions.has("KHR_parallel_shader_compile")) return;
        const warm = warmRef.current;
        const programs = gl.info.programs?.length ?? 0;
        if (programs === warm.programs) return;
        warm.programs = programs;
        window.clearTimeout(warm.timer);
        warm.timer = window.setTimeout(() => {
            const { kit, lighting } = useView3dSceneStore.getState();
            const environment = envRef.current;
            if (!kit || !environment || !lighting) return;
            // With the post pass on (bloom, focus or the Human eye lens), the
            // scene draws into its target, and a material compiles
            // differently for a target than for the canvas: each preset
            // compiles bound as it will draw (night has bloom).
            const drawingTo = gl.getRenderTarget();
            const stand = { target: null as WebGLRenderTarget | null };
            const post = supportsPostPipeline(gl);
            const cameras = useCameraStore.getState();
            const focusing = cameras.focus !== null;
            // As `useSeatView` decides it: the Director draws without it.
            const eyeLens =
                cameras.eyeLens &&
                cameras.eyeLensDrawable &&
                !useDirectorStore.getState().directing;
            const quality = useView3dSceneStore.getState().quality;
            void warmLightingPresets(gl, scene, camera, {
                env: environment,
                kit,
                current: lighting,
                bindTargetFor(preset) {
                    const drawsToTarget =
                        post &&
                        (focusing ||
                            eyeLens ||
                            (quality === "high" &&
                                !!lightingValues(preset, kit.lightingVenue)
                                    .bloom));
                    if (!drawsToTarget) return gl.setRenderTarget(null);
                    // Any target compiles the same; a 1 px one stands in
                    // while the post pass isn't mounted.
                    stand.target ??=
                        postSceneTarget() ?? new WebGLRenderTarget(1, 1);
                    gl.setRenderTarget(stand.target);
                },
            });
            gl.setRenderTarget(drawingTo);
            if (stand.target && stand.target !== postSceneTarget())
                stand.target.dispose();
            // What it just compiled doesn't start another wait.
            warm.programs = gl.info.programs?.length ?? 0;
        }, WARM_AFTER_MS);
    });
    useEffect(() => () => window.clearTimeout(warmRef.current.timer), []);

    // Environment map: what brass and glossy surfaces reflect, in the
    // preset's sky (instruments.md §4). Rebuilt for a new preset.
    const appliedLighting = useView3dSceneStore((s) => s.lighting);
    const lightingVenue = kit?.lightingVenue;
    useEffect(() => {
        if (!appliedLighting || !gl.capabilities.isWebGL2) return;
        const map = createEnvironmentMap(gl, appliedLighting, lightingVenue);
        scene.environment = map.texture;
        scene.environmentIntensity = 0.6;
        return () => {
            if (scene.environment === map.texture) scene.environment = null;
            map.dispose();
        };
    }, [gl, scene, appliedLighting, lightingVenue]);

    // Bloom and lens ghosts, for a venue whose lighting asks for them and
    // only at high quality (`PostFx.tsx`), and depth of field while the view
    // focuses, at any quality: the viewer asked for it. The same pipeline
    // draws the Human eye lens (`SeatView.tsx`) at any venue. Everything else
    // draws straight to the canvas as before.
    const bloom = useMemo(
        () =>
            quality === "high" && appliedLighting && supportsPostPipeline(gl)
                ? lightingValues(appliedLighting, lightingVenue).bloom
                : undefined,
        [gl, quality, appliedLighting, lightingVenue],
    );
    const focusing =
        useCameraStore((s) => s.focus !== null) && supportsPostPipeline(gl);

    // Clear the store when the scene goes away.
    useEffect(
        () => () => useView3dSceneStore.getState()._setLighting(null),
        [],
    );

    // Automatic fallback (design.md §9): 3 s below 30 fps switches to low
    // quality once. It never switches back on its own.
    // Only in `auto`. Choosing a mode in the settings panel, which also
    // clears `autoLowered`, measures afresh. Not while the battery frame cap
    // holds the rate down on purpose; it measures afresh when the cap lifts.
    const fallbackRef = useRef(createQualityFallbackState());
    const qualityMode = useView3dSceneStore((s) => s.qualityMode);
    const autoLowered = useView3dSceneStore((s) => s.autoLowered);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const playing = useView3dSyncStore((s) => !!s.clock?.playing);
    const capped = frameCapped(onBattery, playing);
    useEffect(() => {
        fallbackRef.current = createQualityFallbackState();
    }, [qualityMode, autoLowered, capped]);
    useFrame((_, dt) => {
        const store = useView3dSceneStore.getState();
        if (store.qualityMode !== "auto" || store.quality !== "high") return;
        const clock = useView3dSyncStore.getState().clock;
        if (frameCapped(store.onBattery, !!clock?.playing)) return;
        if (stepQualityFallback(fallbackRef.current, dt)) {
            // Heavy imported models first (#1091): their Light copies, then measure again
            if (fallbackStep(store) === "lightenHeavyModels") {
                // eslint-disable-next-line no-console -- like the fallback's own line
                console.info(LIGHTEN_LOG_MESSAGE);
                store._lightenHeavyModels();
                fallbackRef.current = createQualityFallbackState();
                return;
            }
            // eslint-disable-next-line no-console -- design.md §9 asks for a log line
            console.info(FALLBACK_LOG_MESSAGE);
            store._autoLower();
        }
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
            <Performers fieldProperties={fieldProperties} />
            <PropBlocks fieldProperties={fieldProperties} />
            <PitModels fieldProperties={fieldProperties} />
        </>
    );
}

const scratch = new Vector3();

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
