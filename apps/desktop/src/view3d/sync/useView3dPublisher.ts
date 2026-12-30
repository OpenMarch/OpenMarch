/**
 * Editor side of the 3D View sync (ADR 0010 D-4, docs/3d/design.md §7).
 *
 * Mounted once in the editor. While a 3D View window is open it publishes:
 * - `clock` on play, pause, seek and page change, and every second while
 *   playing;
 * - `selection` on change;
 * - `hidden-props` (the props hidden on the field, a local UI setting) on
 *   change;
 * - `invalidate` for every query the editor invalidates (writes, undo, redo
 *   and rolled-back transactions all end in `invalidateQueries`), of
 *   `VIEW3D_TIMELINE_QUERY_KEY` after every committed timeline change, and of
 *   `VIEW3D_HOLD_STYLES_QUERY_KEY` whenever the timeline's display version
 *   changes (Held marks, which carry the hold styles, aren't in the change
 *   log).
 *
 * A reloaded editor asks main whether a window is already open, since main
 * pushes the window state only when the window opens or closes. If one is,
 * the window reads everything again, as anything may have changed meanwhile.
 *
 * It answers the window's `hello` and handles its venue-change (venue
 * settings with history, camera lists without) and playback
 * requests (playback runs the editor's own actions). With no window open it does nothing, except that it opens the
 * window when the show opens if the app setting
 * `VIEW3D_AUTO_OPEN_SETTING` is on, or was never answered (the window then
 * asks, `view3dAutoOpenOnShow`). It keeps `useView3dWindowStore` up to date, so
 * the 3D View button shows only while the window is closed.
 */
import { useCallback, useEffect, useRef } from "react";
import {
    useMutation,
    useQuery,
    useQueryClient,
    type QueryClient,
} from "@tanstack/react-query";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    getLivePlaybackPosition,
    getLivePlaybackRate,
    playbackStartInfoRef,
} from "@/components/timeline/audio/AudioPlayer";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import type { CountClock } from "@/timeline/countGrid";
import { loopBounds } from "@/timeline/timelineTransport";
import {
    effectivePlaybackSpeed,
    usePlaybackSpeedStore,
} from "@/stores/PlaybackSpeedStore";
import { venuePickMutationOptions } from "@/hooks/queries/useVenueSettings";
import { parseVenuePickBase } from "./venuePick";
import { venueSettingsSchema } from "@/view3d/core/venueSettings";
import { updateShowCamerasMutationOptions } from "@/hooks/queries/useShowCameras";
import { showCamerasSchema } from "@/view3d/core/cameraList";
import { setSilkArtworkMutationOptions } from "@/hooks/queries/useSilkArtwork";
import { silkArtworkImportSchema } from "@/view3d/core/silkArtwork";
import { updateGroupLooksMutationOptions } from "@/hooks/queries/useGroupLooks";
import { groupLooksChangeSchema } from "@/view3d/core/marchers/groupLooks";
import { updatePeopleMutationOptions } from "@/hooks/queries/usePeople";
import { peopleChangeSchema } from "@/view3d/core/marchers/person";
import { setUniformPackMutationOptions } from "@/hooks/queries/useUniformPack";
import { storeUniformPackRequest } from "./uniformPackRequest";
import { pressAction, type ReleaseReason } from "@/shortcuts/registry";
import { subscribeTimelineChanges } from "@/db-functions/timelineChanges";
import { useTimelineDisplayStore } from "@/db-functions/timelineDisplay";
import { useView3dWindowStore } from "@/stores/View3dWindowStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { isWebBuild } from "@/utilities/webBuild";
import {
    directorModeActive,
    setDirectorModeFrom3d,
    useDirectorMode,
    useDirectorModeStore,
} from "@/cameraLane/directorModeStore";
import { view3dAutoOpenOnShow } from "./view3dAutoOpen";
import { installEditorPlaybackProbe } from "./editorPlaybackProbe";
import {
    VIEW3D_AUTO_OPEN_SETTING,
    VIEW3D_CLOCK_CHANNEL,
    VIEW3D_HIDDEN_PROPS_CHANNEL,
    VIEW3D_CAMERA_WANTED_CHANNEL,
    VIEW3D_DIRECTOR_CHANNEL,
    VIEW3D_HOLD_STYLES_QUERY_KEY,
    VIEW3D_INVALIDATE_CHANNEL,
    VIEW3D_SELECTION_CHANNEL,
    VIEW3D_TIMELINE_QUERY_KEY,
    hiddenPropsOf,
    isView3dPlaybackAction,
    VIEW3D_SET_SPEED,
    wallNowMs,
    type View3dClock,
    type View3dPlaybackAction,
    type View3dSelection,
    type View3dVenueChangeRequest,
} from "./protocol";

/** How often the clock is re-sent while playing, to correct drift. */
export const CLOCK_HEARTBEAT_MS = 1000;
/**
 * Playback starts a moment after `isPlaying` turns on (the audio player
 * schedules it), so the clock is sent again shortly after play.
 */
const PLAY_SETTLE_MS = 150;

/**
 * The show time to anchor the clock at, in milliseconds: the live audio
 * position while playing, otherwise the time at the timeline's displayed
 * beat (the playhead, or the cursor while a scrub suspends playback), where
 * the editor's clock and the 2D canvas hold when paused.
 */
export function currentAnchorShowMs(
    isPlaying: boolean,
    clock: CountClock,
    pausedBeat: number,
): number {
    if (isPlaying && playbackStartInfoRef.current) {
        return getLivePlaybackPosition() * 1000;
    }
    return clock.timeAtBeat(pausedBeat) * 1000;
}

/**
 * Forwards every `invalidateQueries` call on `queryClient` to `send`, batched
 * per microtask and de-duplicated. A call without a query key (a predicate or
 * no filter) forwards `[]`, which means "everything".
 *
 * @returns a function that restores the client's own `invalidateQueries`.
 */
export function relayInvalidations(
    queryClient: QueryClient,
    send: (queryKeys: unknown[][]) => void,
): () => void {
    const original = queryClient.invalidateQueries;
    let pending: Map<string, unknown[]> | null = null;

    const flush = () => {
        if (!pending) return;
        const keys = [...pending.values()];
        pending = null;
        send(keys.some((key) => key.length === 0) ? [[]] : keys);
    };

    const relayed = function (
        this: QueryClient,
        ...args: Parameters<QueryClient["invalidateQueries"]>
    ) {
        const queryKey = args[0]?.queryKey;
        const key = Array.isArray(queryKey) ? [...queryKey] : [];
        if (!pending) {
            pending = new Map();
            queueMicrotask(flush);
        }
        pending.set(JSON.stringify(key), key);
        return original.apply(this, args);
    } as QueryClient["invalidateQueries"];

    queryClient.invalidateQueries = relayed;
    return () => {
        if (queryClient.invalidateQueries === relayed) {
            queryClient.invalidateQueries = original;
        }
        pending = null;
    };
}

/**
 * Director Mode from the 3D View: turned on or off from its camera bar (on also opens Preview), or
 * a cut asked for from its banner, which the camera list adds at the playhead.
 */
function applyDirectorRequest({ director, cut }: View3dVenueChangeRequest) {
    if (cut !== undefined) {
        if (typeof cut === "string" && directorModeActive())
            useDirectorModeStore.getState().requestCut(cut);
        return;
    }
    if (typeof director !== "boolean") return;
    setDirectorModeFrom3d(director);
}

// eslint-disable-next-line max-lines-per-function
export function useView3dPublisher() {
    const queryClient = useQueryClient();
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const selectedPage = useSelectedPage()?.selectedPage ?? null;
    const selectedMarchers = useSelectedMarchers()?.selectedMarchers;
    // Past the stored counts too: the counts go on (endless counts)
    const { countGrid } = useTimingObjects();
    const pausedBeat = useTimelineSelectionStore(displayedBeat);
    // The playhead also moves while playing; only a paused one re-anchors the clock
    const heldBeat = isPlaying ? null : pausedBeat;
    const playbackSpeed = usePlaybackSpeedStore(effectivePlaybackSpeed);
    const chosenSpeed = usePlaybackSpeedStore((s) => s.speed);
    // What Play does, for the window's Play tooltip, as the editor's transport reads it
    const playLoops = useTimelineSelectionStore((s) => loopBounds(s) !== null);
    // A drag suspends playback: the window keeps its look until it's over, as while playing
    const scrubbing = useTimelineSelectionStore(
        (s) => s.scrubbing || s.playbackHeld || s.lineDrag !== null,
    );
    const { mutate: updateVenue } = useMutation(
        venuePickMutationOptions(queryClient),
    );
    // Without history: camera lists aren't undoable.
    const { mutate: updateCameras } = useMutation(
        updateShowCamerasMutationOptions(queryClient),
    );
    // With history: an Artwork import or removal is one undo step.
    const { mutate: setSilkArtwork } = useMutation(
        setSilkArtworkMutationOptions(queryClient),
    );
    // With history: how the show's groups wear their hair.
    const { mutate: updateGroupLooks } = useMutation(
        updateGroupLooksMutationOptions(queryClient),
    );
    // With history: a pick for any number of performers is one undo step.
    const { mutate: updatePeople } = useMutation(
        updatePeopleMutationOptions(queryClient),
    );
    // With history: dressing the band in an imported uniform is one undo step.
    const { mutateAsync: setUniformPack } = useMutation(
        setUniformPackMutationOptions(queryClient),
    );
    const windowOpen = useView3dWindowStore((s) => s.open);
    const setWindowOpen = useView3dWindowStore((s) => s.setOpen);
    // The window goes with the show
    useEffect(() => () => setWindowOpen(false), [setWindowOpen]);
    useEffect(() => installEditorPlaybackProbe(), []);

    // Starts above any earlier editor session's numbers, so a reloaded
    // editor's clocks aren't ignored by a window that stayed open.
    const seqRef = useRef(Date.now());

    const selectedPageId = selectedPage?.id ?? null;
    const selectedMarcherIdsKey = (selectedMarchers ?? [])
        .map((marcher) => marcher.id)
        .join(",");

    // The latest state, for callbacks that outlive a render.
    const latest = useRef({
        isPlaying,
        selectedPage,
        selectedMarcherIdsKey,
        countGrid,
        pausedBeat,
        playLoops,
        scrubbing,
    });
    latest.current = {
        isPlaying,
        selectedPage,
        selectedMarcherIdsKey,
        countGrid,
        pausedBeat,
        playLoops,
        scrubbing,
    };

    const sendClock = useCallback(() => {
        const {
            isPlaying: playing,
            countGrid: grid,
            pausedBeat: beat,
            playLoops: loops,
            scrubbing: dragging,
        } = latest.current;
        const clock: View3dClock = {
            seq: ++seqRef.current,
            playing,
            anchorShowMs: currentAnchorShowMs(playing, grid, beat),
            anchorWallMs: wallNowMs(),
            // The window's clock runs at the speed the audio plays at, which takes a speed
            // change when the audio does (1 until playback has started)
            rate: playing ? getLivePlaybackRate() : 1,
            speed: effectivePlaybackSpeed(usePlaybackSpeedStore.getState()),
            chosenSpeed: usePlaybackSpeedStore.getState().speed,
            playLoops: loops,
            scrubbing: dragging,
        };
        window.electron.publishToView3d(VIEW3D_CLOCK_CHANNEL, clock);
    }, []);

    const sendSelection = useCallback(() => {
        const { selectedPage: page, selectedMarcherIdsKey: ids } =
            latest.current;
        const selection: View3dSelection = {
            selectedPageId: page?.id ?? null,
            selectedMarcherIds: ids ? ids.split(",").map(Number) : [],
        };
        window.electron.publishToView3d(VIEW3D_SELECTION_CHANNEL, selection);
    }, []);

    const sendHiddenProps = useCallback(() => {
        const items = queryClient.getQueryData(allItemsQueryOptions().queryKey);
        // Not read yet: sent once they are
        if (!items) return;
        window.electron.publishToView3d(
            VIEW3D_HIDDEN_PROPS_CHANNEL,
            hiddenPropsOf(
                useUiSettingsStore.getState().uiSettings.hiddenPropIds,
                items,
            ),
        );
    }, [queryClient]);

    // The window sends its camera only while the field shows it (#1207)
    const sendCameraWanted = useCallback(() => {
        window.electron.publishToView3d(VIEW3D_CAMERA_WANTED_CHANNEL, {
            wanted:
                useUiSettingsStore.getState().uiSettings.view3dCameraOnField ===
                true,
        });
    }, []);

    // Preview's Director Mode: the window follows the Cameras lane (fork #1519)
    const sendDirector = useCallback(() => {
        const on = directorModeActive();
        const { look, preview, cutBlocked } = useDirectorModeStore.getState();
        window.electron.publishToView3d(VIEW3D_DIRECTOR_CHANNEL, {
            on,
            look: on ? look : null,
            cutBlocked,
            preview:
                on && preview
                    ? {
                          cutId: preview.cutId,
                          transition: preview.transition,
                          durationMs: preview.durationMs,
                      }
                    : null,
        });
    }, []);

    // A hello gets everything the window follows
    const sendHelloState = useCallback(() => {
        sendClock();
        sendSelection();
        sendHiddenProps();
        sendCameraWanted();
        sendDirector();
    }, [
        sendClock,
        sendSelection,
        sendHiddenProps,
        sendCameraWanted,
        sendDirector,
    ]);

    // Window state, hello and venue requests. Main pushes the state when the
    // window opens or closes; a hello also means it's open. An editor that
    // (re)loads with a window already open asks, after subscribing.
    useEffect(() => {
        const electron = window.electron;
        if (!electron?.onView3dWindowState) return;
        let cancelled = false;
        void electron
            .isView3dOpen?.()
            .then((open) => {
                if (cancelled || open !== true) return;
                setWindowOpen(true);
                electron.publishToView3d(VIEW3D_INVALIDATE_CHANNEL, {
                    queryKeys: [[]],
                });
            })
            .catch((error: unknown) =>
                console.warn("3D View: couldn't ask whether it's open", error),
            );
        const cleanups = [
            electron.onView3dWindowState(setWindowOpen),
            electron.onView3dHello(() => {
                setWindowOpen(true);
                sendHelloState();
            }),
            electron.onView3dVenueChangeRequest((request) => {
                if (request?.uniformPack !== undefined) {
                    void storeUniformPackRequest(
                        request.uniformPack,
                        setUniformPack,
                    );
                    return;
                }
                if (request?.looks !== undefined) {
                    const looks = groupLooksChangeSchema.safeParse(
                        request.looks,
                    );
                    if (looks.success) updateGroupLooks(looks.data);
                    else
                        console.warn(
                            "3D View: ignored an invalid change to the show's looks",
                            looks.error,
                        );
                    return;
                }
                if (request?.people !== undefined) {
                    const people = peopleChangeSchema.safeParse(request.people);
                    if (people.success) updatePeople(people.data);
                    else
                        console.warn(
                            "3D View: ignored an invalid change to performers' looks",
                            people.error,
                        );
                    return;
                }
                if (request?.silkArtwork !== undefined) {
                    if (request.silkArtwork === null) {
                        setSilkArtwork(null);
                        return;
                    }
                    const artwork = silkArtworkImportSchema.safeParse(
                        request.silkArtwork,
                    );
                    if (artwork.success) setSilkArtwork(artwork.data);
                    else
                        console.warn(
                            "3D View: ignored an invalid silk Artwork",
                            artwork.error,
                        );
                    return;
                }
                // Director Mode from the 3D View's camera menu: it lives in Preview
                if (
                    request?.cut !== undefined ||
                    request?.director !== undefined
                ) {
                    applyDirectorRequest(request);
                    return;
                }
                if (request?.cameras !== undefined) {
                    const cameras = showCamerasSchema.safeParse(
                        request.cameras,
                    );
                    if (cameras.success) updateCameras(cameras.data);
                    else
                        console.warn(
                            "3D View: ignored an invalid camera change request",
                            cameras.error,
                        );
                    return;
                }
                const parsed = venueSettingsSchema.safeParse(request?.settings);
                if (!parsed.success) {
                    console.warn(
                        "3D View: ignored an invalid venue change request",
                        parsed.error,
                    );
                    return;
                }
                // Writes with history, then invalidates ["view3d_venue"],
                // which the relay below forwards to the window.
                updateVenue({
                    settings: parsed.data,
                    base: parseVenuePickBase(request?.base),
                });
            }),
        ];
        return () => {
            cancelled = true;
            cleanups.forEach((cleanup) => cleanup());
        };
    }, [
        sendHelloState,
        updateVenue,
        updateCameras,
        setSilkArtwork,
        setUniformPack,
        updateGroupLooks,
        updatePeople,
        setWindowOpen,
    ]);

    // Opens the window with the show when the app setting asks for it, or
    // while it was never answered (the window asks), in the background so the
    // editor keeps focus. This runs after the effect above, so the
    // window-state push and the window's hello aren't missed.
    useEffect(() => {
        const electron = window.electron;
        if (!electron?.openView3d || !electron.invoke) return;
        let cancelled = false;
        void Promise.resolve(
            electron.invoke("settings:get", VIEW3D_AUTO_OPEN_SETTING),
        ).then((autoOpen) => {
            const canAutoOpen = !isWebBuild && !electron.isPlaywrightSession;
            if (
                !cancelled &&
                view3dAutoOpenOnShow(autoOpen, { canAutoOpen }) === "open"
            )
                void electron.openView3d({ background: true });
        });
        return () => {
            cancelled = true;
        };
    }, []);

    // Clock: on play, pause, a move of the paused playhead, a drag's start and
    // end, a tempo or speed change, looping turned on or off, and a heartbeat while playing.
    useEffect(() => {
        if (!windowOpen) return;
        sendClock();
        if (!isPlaying) return;
        // Again after the audio player's effects in this commit, so a speed change has reached
        // the live clock
        let current = true;
        queueMicrotask(() => {
            if (current) sendClock();
        });
        const settle = setTimeout(sendClock, PLAY_SETTLE_MS);
        const heartbeat = setInterval(sendClock, CLOCK_HEARTBEAT_MS);
        return () => {
            current = false;
            clearTimeout(settle);
            clearInterval(heartbeat);
        };
    }, [
        windowOpen,
        isPlaying,
        heldBeat,
        countGrid,
        playbackSpeed,
        chosenSpeed,
        playLoops,
        scrubbing,
        sendClock,
    ]);

    useEffect(() => {
        if (windowOpen) sendSelection();
    }, [windowOpen, selectedPageId, selectedMarcherIdsKey, sendSelection]);

    const hiddenPropIds = useUiSettingsStore((s) => s.uiSettings.hiddenPropIds);
    const { data: items } = useQuery(allItemsQueryOptions());
    useEffect(() => {
        if (windowOpen) sendHiddenProps();
    }, [windowOpen, hiddenPropIds, items, sendHiddenProps]);

    const directorOn = useDirectorMode();
    const directorLook = useDirectorModeStore((s) => s.look);
    const directorPreview = useDirectorModeStore((s) => s.preview);
    const cutBlocked = useDirectorModeStore((s) => s.cutBlocked);
    useEffect(() => {
        if (windowOpen) sendDirector();
    }, [
        windowOpen,
        directorOn,
        directorLook,
        directorPreview,
        cutBlocked,
        sendDirector,
    ]);

    const cameraWanted = useUiSettingsStore(
        (s) => s.uiSettings.view3dCameraOnField === true,
    );
    useEffect(() => {
        if (windowOpen) sendCameraWanted();
    }, [windowOpen, cameraWanted, sendCameraWanted]);

    useEffect(() => {
        if (!windowOpen) return;
        return relayInvalidations(queryClient, (queryKeys) =>
            window.electron.publishToView3d(VIEW3D_INVALIDATE_CHANNEL, {
                queryKeys,
            }),
        );
    }, [windowOpen, queryClient]);

    useEffect(() => {
        if (!windowOpen) return;
        return relayTimelineChanges(() =>
            window.electron.publishToView3d(VIEW3D_INVALIDATE_CHANNEL, {
                queryKeys: [[...VIEW3D_TIMELINE_QUERY_KEY]],
            }),
        );
    }, [windowOpen]);

    // Held marks (the hold styles) follow the display version, not the change log
    const displayVersion = useTimelineDisplayStore((s) => s.version);
    const sentDisplayVersion = useRef(displayVersion);
    useEffect(() => {
        if (!windowOpen || sentDisplayVersion.current === displayVersion)
            return;
        sentDisplayVersion.current = displayVersion;
        window.electron.publishToView3d(VIEW3D_INVALIDATE_CHANNEL, {
            queryKeys: [[...VIEW3D_HOLD_STYLES_QUERY_KEY]],
        });
    }, [windowOpen, displayVersion]);
}

/**
 * Calls `send` once per microtask in which timeline changes were committed,
 * so the window rebuilds its resolver (`VIEW3D_TIMELINE_QUERY_KEY`).
 *
 * @returns a function that stops relaying
 */
export function relayTimelineChanges(send: () => void): () => void {
    let pending = false;
    let stopped = false;
    const unsubscribe = subscribeTimelineChanges(() => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
            pending = false;
            if (!stopped) send();
        });
    });
    return () => {
        stopped = true;
        unsubscribe();
    };
}

/** Mount point for `useView3dPublisher`; renders nothing. */
/**
 * Playback buttons and shortcuts in the 3D View window run the same actions
 * as the editor's own (ADR 0010 D-4, `view3d:playback-request`). An action
 * that is disabled right now does nothing, as in the editor. A held action (a
 * playback speed key) lasts until the window lets go of its key, or closes.
 */
export function useView3dPlaybackRequests() {
    useEffect(() => {
        const electron = window.electron;
        if (!electron?.onView3dPlaybackRequest) return;
        const held = new Map<
            View3dPlaybackAction,
            (reason: ReleaseReason) => void
        >();
        const letGo = (action: View3dPlaybackAction, reason: ReleaseReason) => {
            const release = held.get(action);
            held.delete(action);
            release?.(reason);
        };
        const letGoAll = () =>
            [...held.keys()].forEach((action) => letGo(action, "lost"));
        const cleanups = [
            electron.onView3dPlaybackRequest((request) => {
                if (request?.action === VIEW3D_SET_SPEED) {
                    const { speed } = request;
                    if (typeof speed === "number" && Number.isFinite(speed))
                        usePlaybackSpeedStore.getState().setSpeed(speed);
                    return;
                }
                if (!isView3dPlaybackAction(request?.action)) return;
                // A release, or a second press without one
                letGo(
                    request.action,
                    request.release === true ? "keyup" : "lost",
                );
                if (request.release === true) return;
                // The 3D View's keys and buttons arrive the same way
                const release = pressAction(request.action, "other");
                if (release) held.set(request.action, release);
            }),
        ];
        if (electron.onView3dWindowState)
            cleanups.push(
                electron.onView3dWindowState((open) => {
                    if (!open) letGoAll();
                }),
            );
        return () => {
            cleanups.forEach((cleanup) => cleanup());
            letGoAll();
        };
    }, []);
}

export function View3dPublisher() {
    useView3dPublisher();
    useView3dPlaybackRequests();
    return null;
}
