/**
 * What the 3D View scene has built, for the camera rig (P3.2) and the overlay
 * (P3.3). `Scene.tsx` (P3.1) is the only writer.
 *
 * - `kit`: the current `KitResult`, or null while nothing is built. Use its
 *   `cameras` for the camera bar, `pickTargets` and `seatRows` for
 *   pick-a-seat, and `lightingPresets` for the lighting control. `kitId` is
 *   the registry id it was built from. Don't dispose it: the scene does.
 * - `crowd`: the crowd handle, or null when the crowd is off or the kit has
 *   no seat rows. The camera rig calls `crowd.clearAround(position,
 *   CROWD_CLEAR_RADIUS)` when the camera lands. The scene clears around the
 *   camera once whenever it builds a crowd.
 * - `cameras`: the cameras the menu lists and keys 1–9 pick, in order: the
 *   kit's defaults, or the show's own list for this kit (`cameraList.ts`).
 *   `camerasCustomized` says which. The scene keeps the show's lists
 *   (`view3d_cameras`) in `savedCameras` with `_setSavedCameras`.
 * - `focus`: the kit's default look-at point (normally the field center).
 * - `lighting`: the preset actually applied (the stored one, or the kit's
 *   default when the stored one doesn't fit the kit).
 * - `blobLight`: where the light that the performers' blob shadows fall
 *   from comes from under that preset: the sun, the kit's lit lamps, or
 *   neither (`core/environment/blobLight.ts`).
 * - `quality`: the render quality the scene builds for. `low` drops
 *   shadows and halves the crowd.
 * - `onBattery`: the window's own reading of the battery; on battery the
 *   frame rate is capped (`drawPolicy.ts`).
 * - `qualityMode`: the viewer's choice in the settings panel (`auto`, `low`
 *   or `high`), saved per computer. Set it with `setQualityMode`. In `auto`
 *   the scene lowers `quality` once with `_autoLower()` when frames are slow
 *   (P5.1), never while the show plays, and `autoLowered` says so.
 * - `resolution`: the most device pixels drawn per screen pixel
 *   (`renderPrefs.ts`), saved per computer. Set it with `setResolution`.
 * - `softwareGl`: WebGL draws in software here (SwiftShader, llvmpipe,
 *   Microsoft Basic Render), which `View3dRoot` probes before the scene
 *   mounts. Then `quality` stays `low` whatever the mode, like the 2D field's
 *   low-quality mode (`fieldQuality.ts`); `low` also draws at 1x.
 *
 * - `controlScheme`: what dragging and scrolling do (`controlScheme.ts`),
 *   saved per computer. Set it with `setControlScheme`.
 * - `pausedPose`: how marchers stand while the show is paused, the closed
 *   position or the actual step (`pausedPose.ts`), saved per computer. The
 *   transport bar toggles it with `setPausedPose`.
 * - `highlightSelected`: whether selected marchers get a diamond and an
 *   outline while the show is paused (`selectionHighlight.ts`), saved per
 *   computer. Set it with `setHighlightSelected`.
 *
 * The quality, resolution and controls choices are saved in local storage;
 * `startPrefsSync()` picks up a change saved elsewhere while the window is open.
 *
 * Read it in React with `useView3dSceneStore(selector)`, and in `useFrame` or
 * event handlers with `useView3dSceneStore.getState()`.
 *
 * The camera rig (`camera/CameraRig.tsx`, P3.2) places the camera: it
 * watches `kit` and opens each new venue on its default camera.
 */
import type { Vector3Tuple } from "three";
import { create } from "zustand";
import {
    AMBIENT_BLOB_LIGHT,
    type BlobLight,
    type Crowd,
} from "@/view3d/core/environment";
import {
    resolveCameras,
    type ShowVenueCameras,
    type ViewCamera,
} from "@/view3d/core/cameraList";
import type {
    KitResult,
    LightingPreset,
    VenueKitId,
} from "@/view3d/core/types";
import {
    QUALITY_STORAGE_KEY,
    initialQuality,
    loadQualityMode,
    saveQualityMode,
    type QualityMode,
} from "./qualityPreference";
import {
    RESOLUTION_STORAGE_KEY,
    loadResolution,
    saveResolution,
    type Resolution,
} from "./renderPrefs";
import {
    CONTROL_SCHEME_STORAGE_KEY,
    loadControlScheme,
    saveControlScheme,
    type ControlScheme,
} from "./camera/controlScheme";
import {
    PAUSED_POSE_STORAGE_KEY,
    loadPausedPose,
    savePausedPose,
    type PausedPose,
} from "./pausedPose";
import {
    HIGHLIGHT_SELECTED_STORAGE_KEY,
    loadHighlightSelected,
    saveHighlightSelected,
} from "./selectionHighlight";

/** People within this many meters of a seat camera are hidden (ui.md UI-3). */
export const CROWD_CLEAR_RADIUS = 4.9;

export type View3dQuality = "low" | "high";

/**
 * Progressive launch readiness of the 3D View: the field and stylized
 * stand-in performers render first so playback starts immediately, while the
 * venue kit, crowd, high-res field detail and animated performer models stream
 * in behind them.
 */
export interface View3dLoadingState {
    /** At least the fast preview field is mounted. */
    fieldReady: boolean;
    /** The venue kit (stands/arena/gym) is built and mounted. */
    venueReady: boolean;
    /** Crowd is built (or disabled / venue has no stands). */
    crowdReady: boolean;
    /** Full-resolution field texture and detail maps have finished. */
    fieldDetailReady: boolean;
    /** Real 3D performer bodies (or 0-marcher show) are mounted. */
    performersReady: boolean;
    /** Full performer clip sets (all height classes + crab) are baked. */
    performersFullReady: boolean;
    /**
     * The performers drawn play the show as it is now. False while the motion worker makes the
     * bake an edit asks for: they go on as they were then, and nothing loads again for it.
     */
    performersCurrent: boolean;
    /**
     * Every direction change the current plans ask for is settled: built and baked, or
     * swapping on the count for good (no room, or it can't be built). The live view
     * doesn't wait for it; a video export does, so its frames don't change partway
     * through (fork #1666).
     */
    directionChangesReady: boolean;
}

/** True once every progressive stage has finished (the loading notice is gone). */
export function isSceneLoaded(loading: View3dLoadingState): boolean {
    return (
        loading.fieldReady &&
        loading.venueReady &&
        loading.crowdReady &&
        loading.fieldDetailReady &&
        loading.performersReady &&
        loading.performersFullReady
    );
}

/** True once the scene has loaded and draws the show as it is now. */
export function isSceneSettled(loading: View3dLoadingState): boolean {
    return isSceneLoaded(loading) && loading.performersCurrent;
}

/**
 * Whether a bake the motion worker is sampling (`waiting`) keeps the scene
 * loading: while it opens, since what's drawn then may not have the show's
 * motion yet. Later ones, for an edit, don't bring the loading notice back,
 * as the performers stand as they were.
 */
export function bakeHoldsLoading(
    waiting: boolean,
    loading: View3dLoadingState,
): boolean {
    return waiting && !isSceneLoaded(loading);
}

export const INITIAL_LOADING_STATE: Readonly<View3dLoadingState> =
    Object.freeze({
        fieldReady: false,
        venueReady: false,
        crowdReady: false,
        fieldDetailReady: false,
        performersReady: false,
        performersFullReady: false,
        performersCurrent: false,
        directionChangesReady: false,
    });

export interface View3dSceneState {
    kitId: VenueKitId | null;
    kit: KitResult | null;
    crowd: Crowd | null;
    cameras: ViewCamera[];
    camerasCustomized: boolean;
    savedCameras: ShowVenueCameras | undefined;
    focus: Vector3Tuple;
    lighting: LightingPreset | null;
    blobLight: BlobLight;
    quality: View3dQuality;
    setQuality: (quality: View3dQuality) => void;
    onBattery: boolean;
    /** Scene only: the battery reading changed. */
    _setOnBattery: (onBattery: boolean) => void;
    qualityMode: QualityMode;
    /** Saves the choice and applies it. Choosing `auto` starts on `high` again. */
    setQualityMode: (mode: QualityMode) => void;
    /** True after `auto` dropped to `low` because frames were slow. */
    autoLowered: boolean;
    /**
     * Slow playback has asked for the fallback's next step, which waits for the show to stand
     * still. Kept here so it outlives the scene, which another show builds again.
     */
    fallbackDue: boolean;
    /** Scene only. */
    _setFallbackDue: (due: boolean) => void;
    /** Scene only: the automatic fallback fired. */
    _autoLower: () => void;
    /**
     * Heavy imported models (a level above Light, #1091) draw their Light copy near the camera:
     * the automatic fallback's first step, before the whole scene drops to `low`.
     */
    heavyModelsLightened: boolean;
    /** Scene only: the fallback's first step fired. */
    _lightenHeavyModels: () => void;
    /**
     * A video export draws this scene off screen, frame by frame (fork #1522): the automatic
     * fallback stays off, since its frame times say nothing about how fast the scene draws.
     */
    exporting: boolean;
    _setExporting: (exporting: boolean) => void;
    /** Whether the view draws any heavy imported model, so lightening them could help */
    hasHeavyModels: boolean;
    /** Props only: whether any drawn imported model has a Light copy */
    _setHasHeavyModels: (has: boolean) => void;
    resolution: Resolution;
    /** Saves the choice and applies it. */
    setResolution: (resolution: Resolution) => void;
    controlScheme: ControlScheme;
    /** Saves the choice and applies it. */
    setControlScheme: (scheme: ControlScheme) => void;
    pausedPose: PausedPose;
    /** Saves the choice and applies it. */
    setPausedPose: (pose: PausedPose) => void;
    highlightSelected: boolean;
    /** Saves the choice and applies it. */
    setHighlightSelected: (on: boolean) => void;
    /** True when WebGL draws in software: the scene stays on `low`. */
    softwareGl: boolean;
    /** Window only, before the scene mounts: what the WebGL probe found. */
    _setSoftwareGl: (softwareGl: boolean) => void;
    /** Rereads a choice saved elsewhere: a storage key, or null for all. */
    _loadPref: (key: string | null) => void;
    /** Scene only. */
    _setKit: (kitId: VenueKitId | null, kit: KitResult | null) => void;
    /** Scene only: the show's camera lists changed. */
    _setSavedCameras: (saved: ShowVenueCameras | undefined) => void;
    /** Scene only. */
    _setCrowd: (crowd: Crowd | null) => void;
    /** Scene only. */
    _setLighting: (lighting: LightingPreset | null) => void;
    /** Scene only: after the lighting is applied. */
    _setBlobLight: (blobLight: BlobLight) => void;
    /** Progressive launch stages for the overlay's loading indicator. */
    loading: View3dLoadingState;
    /** Scene / Performers only: updates one or more loading flags. */
    _setLoading: (patch: Partial<View3dLoadingState>) => void;
}

const ORIGIN: Vector3Tuple = [0, 0, 0];

const startMode = loadQualityMode();

/** The quality a mode starts at here: always `low` on software WebGL. */
function startQuality(mode: QualityMode, softwareGl: boolean): View3dQuality {
    return softwareGl ? "low" : initialQuality(mode);
}

/** The cameras for `kit` with the show's list for `kitId`, if it has one. */
function camerasFor(
    kitId: VenueKitId | null,
    kit: KitResult | null,
    saved: ShowVenueCameras | undefined,
): Pick<View3dSceneState, "cameras" | "camerasCustomized"> {
    const list = kitId ? saved?.[kitId]?.list : undefined;
    return {
        cameras: kit ? resolveCameras(kit.cameras, list) : [],
        camerasCustomized: list !== undefined,
    };
}

export const useView3dSceneStore = create<View3dSceneState>()((set, get) => ({
    kitId: null,
    kit: null,
    crowd: null,
    cameras: [],
    camerasCustomized: false,
    savedCameras: undefined,
    focus: ORIGIN,
    lighting: null,
    blobLight: AMBIENT_BLOB_LIGHT,
    quality: initialQuality(startMode),
    setQuality: (quality) => set({ quality }),
    onBattery: false,
    _setOnBattery: (onBattery) => set({ onBattery }),
    qualityMode: startMode,
    setQualityMode: (mode) => {
        saveQualityMode(mode);
        set({
            qualityMode: mode,
            quality: startQuality(mode, get().softwareGl),
            autoLowered: false,
            fallbackDue: false,
            heavyModelsLightened: false,
        });
    },
    autoLowered: false,
    fallbackDue: false,
    _setFallbackDue: (fallbackDue) => set({ fallbackDue }),
    _autoLower: () =>
        set({ quality: "low", autoLowered: true, fallbackDue: false }),
    heavyModelsLightened: false,
    _lightenHeavyModels: () =>
        set({ heavyModelsLightened: true, fallbackDue: false }),
    exporting: false,
    _setExporting: (exporting) => set({ exporting }),
    hasHeavyModels: false,
    _setHasHeavyModels: (hasHeavyModels) => {
        if (get().hasHeavyModels !== hasHeavyModels) set({ hasHeavyModels });
    },
    resolution: loadResolution(),
    setResolution: (resolution) => {
        saveResolution(resolution);
        set({ resolution });
    },
    controlScheme: loadControlScheme(),
    setControlScheme: (controlScheme) => {
        saveControlScheme(controlScheme);
        set({ controlScheme });
    },
    pausedPose: loadPausedPose(),
    setPausedPose: (pausedPose) => {
        savePausedPose(pausedPose);
        set({ pausedPose });
    },
    highlightSelected: loadHighlightSelected(),
    setHighlightSelected: (highlightSelected) => {
        saveHighlightSelected(highlightSelected);
        set({ highlightSelected });
    },
    softwareGl: false,
    _setSoftwareGl: (softwareGl) =>
        set({
            softwareGl,
            quality: startQuality(get().qualityMode, softwareGl),
            autoLowered: false,
            fallbackDue: false,
        }),
    _loadPref: (key) => {
        if (key === null || key === QUALITY_STORAGE_KEY) {
            const mode = loadQualityMode();
            if (mode !== get().qualityMode)
                set({
                    qualityMode: mode,
                    quality: startQuality(mode, get().softwareGl),
                    autoLowered: false,
                    fallbackDue: false,
                    heavyModelsLightened: false,
                });
        }
        if (key === null || key === RESOLUTION_STORAGE_KEY)
            set({ resolution: loadResolution() });
        if (key === null || key === CONTROL_SCHEME_STORAGE_KEY)
            set({ controlScheme: loadControlScheme() });
        if (key === null || key === PAUSED_POSE_STORAGE_KEY)
            set({ pausedPose: loadPausedPose() });
        if (key === null || key === HIGHLIGHT_SELECTED_STORAGE_KEY)
            set({ highlightSelected: loadHighlightSelected() });
    },
    _setKit: (kitId, kit) =>
        set({
            kitId,
            kit,
            focus: kit ? kit.focus : ORIGIN,
            ...camerasFor(kitId, kit, get().savedCameras),
        }),
    _setSavedCameras: (savedCameras) => {
        const { kitId, kit, savedCameras: current } = get();
        if (JSON.stringify(savedCameras) === JSON.stringify(current)) return;
        set({ savedCameras, ...camerasFor(kitId, kit, savedCameras) });
    },
    _setCrowd: (crowd) => set({ crowd }),
    _setLighting: (lighting) => set({ lighting }),
    _setBlobLight: (blobLight) => set({ blobLight }),
    loading: { ...INITIAL_LOADING_STATE },
    _setLoading: (patch) =>
        set((state) => {
            const current = state.loading;
            let changed = false;
            for (const key of Object.keys(
                patch,
            ) as (keyof View3dLoadingState)[]) {
                if (patch[key] !== undefined && current[key] !== patch[key]) {
                    changed = true;
                    break;
                }
            }
            return changed ? { loading: { ...current, ...patch } } : state;
        }),
}));

/**
 * Applies the quality, resolution and controls choices when another page on
 * this computer saves them. Returns the function that stops listening.
 */
export function startPrefsSync(): () => void {
    const onStorage = (event: StorageEvent) =>
        useView3dSceneStore.getState()._loadPref(event.key);
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
}
