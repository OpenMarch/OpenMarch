/**
 * The 3D View's scene drawn off screen, one frame at a time, for a video export (fork #1522).
 * It mounts the window's scene (`SceneContents`) in its own React Three Fiber root, on a canvas
 * that's never in the page, inside the editor window: it reads the editor's own query cache, as
 * the spike for camera work found it can (#1532), copied as the scene opens (`copyOfShow`). Show
 * time comes from the export, not a clock: `draw(ms)` sets it, runs every frame hook with a delta
 * from the last frame, and renders, so the canvas holds that moment's frame when it returns
 * (`preserveDrawingBuffer`).
 *
 * - **Draft**: the scene draws as the live 3D View does, at the viewer's quality setting, without
 *   the automatic fallback.
 * - **Full**: everything at full detail (`exportDetail.ts`): high quality whatever the setting,
 *   heavy props' own models, no distance tiers, more of the crowd as people, smooth edges at
 *   every size, both pictures of a crossfade in full.
 */
import { Component, type ReactNode } from "react";
import {
    advance,
    createRoot,
    type ReconcilerRoot,
    type RootState,
    unmountComponentAtNode,
} from "@react-three/fiber";
import {
    QueryClientProvider,
    useQuery,
    QueryClient,
} from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { ACESFilmicToneMapping, SRGBColorSpace } from "three";
import tolgee from "@/global/singletons/Tolgee";
import { waitForGpu } from "@/utilities/waitForGpu";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import { useShowCameras } from "@/hooks/queries/useShowCameras";
import { probeWebGL } from "@/field/fieldQuality";
import type { ShowVenueCameras } from "@/view3d/core/cameraList";
import {
    VIEW3D_HOLD_STYLES_QUERY_KEY,
    VIEW3D_TIMELINE_QUERY_KEY,
} from "@/view3d/sync/protocol";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import {
    CAMERA_FAR,
    CAMERA_NEAR,
    DEFAULT_FOV_DEG,
    SceneContents,
} from "../window/Scene";
import TransitionDraw from "../window/TransitionDraw";
import { useFieldImage } from "../window/useFieldImage";
import {
    INITIAL_LOADING_STATE,
    useView3dSceneStore,
} from "../window/sceneStore";
import {
    NO_LIVE_PROGRESS,
    prepareLiveChanges,
    publishLiveProgress,
    useLiveProgressStore,
    type LiveFrame,
} from "../window/performers/liveProgressStore";
import { setPictureTransition } from "../window/cinema/pictureTransition";
import ExportCamera, { type ExportShot } from "./ExportCamera";
import { pitModelLoadsPending } from "../window/props/PitModels";
import { setFullDetail } from "../core/exportDetail";

/** At the latest, how long after an export the viewer's quality comes back (ms). */
const RESTORE_FALLBACK_MS = 2000;

/**
 * How long loading may go without getting anywhere before the export gives up (ms). Building
 * direction changes on a big show takes a minute or more; while it keeps building, it waits.
 */
const READY_TIMEOUT_MS = 180_000;

export class SceneNotReadyError extends Error {
    constructor() {
        super("The 3D View's scene didn't finish loading in time");
        this.name = "SceneNotReadyError";
    }
}

/** The GPU dropped the scene's context, most often out of memory: the export can't go on. */
const contextLostError = () =>
    new Error("The 3D View's graphics context was lost");

export interface OffscreenScene {
    /** The drawn frame, `width` × `height` pixels. */
    readonly canvas: HTMLCanvasElement;
    /**
     * Resolves once the venue, crowd, field and performers have all loaded and the performers'
     * plans name every direction change they play; each frame builds its own (`prepare`).
     */
    readonly ready: Promise<void>;
    /**
     * Builds the direction changes the frame at `showMs` and the next few counts play
     * (`prepareLiveChanges`): call before `draw`, so every machine draws the same frame.
     */
    prepare(showMs: number): Promise<LiveFrame>;
    /** Draws the show at `showMs`. */
    draw(showMs: number): void;
    dispose(): void;
}

/** Catches a render error in the off-screen root, for `ready` to reject with. */
class CatchRenderError extends Component<
    { onError: (error: Error) => void; children: ReactNode },
    { failed: boolean }
> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: Error) {
        this.props.onError(error);
    }
    render() {
        return this.state.failed ? null : this.props.children;
    }
}

export interface OffscreenSceneArgs {
    width: number;
    height: number;
    /** The editor's query client: the scene reads the show from a copy of its cache */
    queryClient: QueryClient;
    shot: ExportShot;
    quality: ExportQuality;
    /** Props hidden on the field in the editor, `items.id` */
    hiddenItemIds: ReadonlySet<number>;
    /** Cancel was pressed: loading stops and `ready` rejects with `ExportCancelledError` */
    isCancelled?: () => boolean;
}

/** How the scene draws: as the live 3D View (Draft) or at full detail (Full). */
export type ExportQuality = "draft" | "full";

export class ExportCancelledError extends Error {
    constructor() {
        super("The export was cancelled");
        this.name = "ExportCancelledError";
    }
}

const EMPTY_SAVED_CAMERAS: ShowVenueCameras = {};

function ExportScene({ shot }: { shot: ExportShot }) {
    const venue = useVenueSettings();
    const showCameras = useShowCameras();
    const field = useQuery(fieldPropertiesQueryOptions());
    const fieldImage = useFieldImage();
    if (!venue.data || !field.data) return null;
    return (
        <>
            <SceneContents
                settings={venue.data}
                savedCameras={showCameras.data?.venues ?? EMPTY_SAVED_CAMERAS}
                fieldProperties={field.data}
                image={fieldImage.image}
            />
            <ExportCamera shot={shot} />
            <TransitionDraw always />
        </>
    );
}

/**
 * A copy of what the editor has loaded of the show, for one scene: an edit made while it's
 * filmed, e.g. to its camera in the 3D View window, isn't in the video. What the editor hasn't
 * loaded, or has to load again, the scene loads itself.
 */
export function copyOfShow(editor: QueryClient): QueryClient {
    const defaults = editor.getDefaultOptions();
    const copy = new QueryClient({
        defaultOptions: {
            ...defaults,
            queries: {
                ...defaults.queries,
                staleTime: Infinity,
                refetchOnWindowFocus: false,
                refetchOnReconnect: false,
            },
        },
    });
    for (const { queryKey, state } of editor.getQueryCache().getAll())
        if (state.status === "success" && !state.isInvalidated)
            copy.setQueryData(queryKey, state.data);
    return copy;
}

/** What has loaded and been built so far: loading that still changes this isn't stuck. */
function loadingProgress(): string {
    const { loading } = useView3dSceneStore.getState();
    const live = useLiveProgressStore.getState();
    return JSON.stringify([loading, live, pitModelLoadsPending()]);
}

/** Whether everything the scene loads in stages has landed. */
function sceneLoaded(): boolean {
    const { loading, cameras } = useView3dSceneStore.getState();
    return (
        loading.fieldReady &&
        loading.fieldDetailReady &&
        loading.venueReady &&
        loading.crowdReady &&
        loading.performersReady &&
        loading.performersFullReady &&
        loading.performersCurrent &&
        loading.directionChangesReady &&
        cameras.length > 0 &&
        // Props shown as models have them, not the stand-in they draw until then
        pitModelLoadsPending() === 0
    );
}

/**
 * Drives the scene with the export's show time: paused while it loads (heavy stages wait for a
 * pause), playing once frames are drawn, so performers take their playing pose.
 */
function setExportClock(showMs: number, playing: boolean) {
    useView3dSyncStore.setState({
        clock: {
            seq: Number.MAX_SAFE_INTEGER,
            playing,
            anchorShowMs: showMs,
            anchorWallMs: 0,
            rate: 0,
            speed: 1,
            chosenSpeed: 1,
            playLoops: false,
        },
        showMs: () => showMs,
    });
}

/** Settles once the last scene asked for is gone and has put back what it changed. */
let lastSceneGone: Promise<void> = Promise.resolve();

/**
 * Opens the scene once any earlier one is gone: they share the 3D View's stores, so a video's
 * scene waits for the dialog's preview to go (a cancelled one goes at its next loading step).
 */
export async function createOffscreenScene(
    args: OffscreenSceneArgs,
): Promise<OffscreenScene> {
    const earlierGone = lastSceneGone;
    let gone = () => {};
    lastSceneGone = new Promise((resolve) => (gone = resolve));
    try {
        await earlierGone;
        if (args.isCancelled?.()) throw new ExportCancelledError();
        return await openScene(args, gone);
    } catch (error) {
        gone();
        throw error;
    }
}

/** `onGone` is called once the scene is disposed of and the stores are as they were. */
// eslint-disable-next-line max-lines-per-function
async function openScene(
    args: OffscreenSceneArgs,
    onGone: () => void,
): Promise<OffscreenScene> {
    const { width, height, queryClient } = args;
    const scene = useView3dSceneStore.getState();
    scene._setSoftwareGl(probeWebGL().kind === "software");
    scene._setExporting(true);
    // An earlier export's scene left these set: this one loads afresh
    scene._setLoading({ ...INITIAL_LOADING_STATE });
    publishLiveProgress(NO_LIVE_PROGRESS);
    const qualityBefore = {
        tier: scene.tier,
        buildQuality: scene.buildQuality,
        renderScale: scene.renderScale,
        heavyModelsLightened: scene.heavyModelsLightened,
    };
    if (args.quality === "full") {
        setFullDetail(true);
        useView3dSceneStore.setState({
            tier: "high",
            buildQuality: "high",
            renderScale: 1,
            heavyModelsLightened: false,
        });
    }
    const syncBefore = useView3dSyncStore.getState();
    useView3dSyncStore.setState({
        selection: { selectedPageId: null, selectedMarcherIds: [] },
        hiddenItemIds: args.hiddenItemIds,
    });
    setExportClock(0, false);
    // The scene's own timeline keys aren't kept fresh in the editor's cache: read them anew
    await Promise.all([
        queryClient.invalidateQueries({ queryKey: VIEW3D_TIMELINE_QUERY_KEY }),
        queryClient.invalidateQueries({
            queryKey: VIEW3D_HOLD_STYLES_QUERY_KEY,
        }),
    ]);

    const show = copyOfShow(queryClient);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    let root: ReconcilerRoot<HTMLCanvasElement> | null = createRoot(canvas);
    let state: RootState | null = null;
    let renderError: Error | null = null;
    const restore = () => {
        useView3dSyncStore.setState({
            clock: syncBefore.clock,
            showMs: syncBefore.showMs,
            selection: syncBefore.selection,
            hiddenItemIds: syncBefore.hiddenItemIds,
        });
        useView3dSceneStore.getState()._setExporting(false);
        if (args.quality === "full") {
            setFullDetail(false);
            useView3dSceneStore.setState(qualityBefore);
        }
        setPictureTransition(null);
        show.clear();
    };
    try {
        await root.configure({
            frameloop: "never",
            shadows: true,
            size: { width, height, top: 0, left: 0 },
            dpr: 1,
            camera: {
                fov: DEFAULT_FOV_DEG,
                near: CAMERA_NEAR,
                far: CAMERA_FAR,
                position: [0, 60, 90],
            },
            gl: {
                preserveDrawingBuffer: true,
                powerPreference: "high-performance",
            },
            onCreated: (created) => {
                state = created;
                created.gl.toneMapping = ACESFilmicToneMapping;
                created.gl.outputColorSpace = SRGBColorSpace;
            },
        });
        root.render(
            <QueryClientProvider client={show}>
                <TolgeeProvider tolgee={tolgee} fallback={null}>
                    <CatchRenderError
                        onError={(error) => (renderError = error)}
                    >
                        <ExportScene shot={args.shot} />
                    </CatchRenderError>
                </TolgeeProvider>
            </QueryClientProvider>,
        );
    } catch (error) {
        root.unmount();
        restore();
        throw error;
    }

    // The frame clock (seconds) the root's frame hooks see: wall time while the scene loads,
    // then show time from just past it, so each frame's delta is the time between frames
    let clockSeconds = 0;
    const step = (seconds: number) => {
        if (!state) return;
        clockSeconds = seconds;
        advance(seconds, false, state);
    };
    // Loading runs on the scene's own timers and promises; a frame now and then lets the stages
    // that wait for one go on
    const ready = new Promise<void>((resolve, reject) => {
        const started = performance.now();
        let lastProgress = "";
        let progressedAt = started;
        const tick = () => {
            if (!root) return reject(new SceneNotReadyError());
            if (renderError) return reject(renderError);
            if (args.isCancelled?.()) return reject(new ExportCancelledError());
            const now = performance.now();
            step((now - started) / 1000);
            // the biggest bake lands while loading (all direction changes built): out of GPU
            // memory, say so now instead of waiting out the timeout
            if (state?.gl.getContext().isContextLost())
                return reject(contextLostError());
            if (sceneLoaded()) return resolve();
            const progress = loadingProgress();
            if (progress !== lastProgress) {
                lastProgress = progress;
                progressedAt = now;
            }
            if (now - progressedAt > READY_TIMEOUT_MS)
                return reject(new SceneNotReadyError());
            window.setTimeout(tick, 100);
        };
        tick();
    });

    let showStart: number | null = null;
    return {
        canvas,
        ready,
        prepare: (showMs) => prepareLiveChanges(showMs),
        draw(showMs) {
            if (!state) return;
            setExportClock(showMs, true);
            showStart ??= clockSeconds + 1 - showMs / 1000;
            step(showStart + showMs / 1000);
            waitForGpu(state.gl);
            if (state.gl.getContext().isContextLost()) throw contextLostError();
        },
        dispose() {
            if (!root) return;
            root = null;
            state = null;
            // The scene goes away first: put the viewer's quality back once it has, or a scene
            // being torn down would rebuild itself at that quality for nothing
            let restored = false;
            const restoreOnce = () => {
                if (restored) return;
                restored = true;
                restore();
                onGone();
            };
            unmountComponentAtNode(canvas, restoreOnce);
            window.setTimeout(restoreOnce, RESTORE_FALLBACK_MS);
        },
    };
}
