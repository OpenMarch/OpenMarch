/**
 * Window side of the 3D View sync (ADR 0010 D-4, docs/3d/design.md §7).
 *
 * Holds the editor's latest clock, selection and hidden props. Scene code reads
 * `showMs()` inside `useFrame` (`useView3dSyncStore.getState().showMs()`),
 * not through React renders.
 */
import { create } from "zustand";
import type { QueryClient } from "@tanstack/react-query";
import {
    clockAgeMs,
    VIEW3D_CAMERA_MOVE_CHANNEL,
    VIEW3D_CAMERA_WANTED_CHANNEL,
    VIEW3D_DIRECTOR_CHANNEL,
    VIEW3D_CLOCK_CHANNEL,
    VIEW3D_HIDDEN_PROPS_CHANNEL,
    VIEW3D_INVALIDATE_CHANNEL,
    VIEW3D_SELECTION_CHANNEL,
    isView3dCameraWanted,
    isView3dClock,
    isView3dHiddenProps,
    isView3dDirector,
    isView3dInvalidate,
    isView3dSelection,
    newerClock,
    parseCameraMove,
    showTimeAt,
    wallNowMs,
    type View3dCameraMove,
    type View3dClock,
    type View3dDirector,
    type View3dSelection,
} from "./protocol";

export interface View3dSyncState {
    /** The newest clock from the editor, or null before the first one. */
    clock: View3dClock | null;
    /** When `clock` was sent, on this window's own timer (`performance.now()`). */
    clockSentAtMs: number;
    selection: View3dSelection;
    /** `items.id` of the props hidden on the field in the editor */
    hiddenItemIds: ReadonlySet<number>;
    /** The 2D field shows the camera, so the window sends it (`view3d:camera`) */
    cameraWanted: boolean;
    /** The newest camera move from the 2D field; a new object for every move */
    cameraMove: View3dCameraMove | null;
    /** Preview's Director Mode (fork #1519) */
    director: View3dDirector;
    /** Keeps `clock` unless `incoming` has a newer `seq`. */
    receiveClock: (incoming: View3dClock) => void;
    receiveSelection: (selection: View3dSelection) => void;
    receiveHiddenItemIds: (ids: readonly number[]) => void;
    /**
     * The show time, in milliseconds, at `nowMs` on this window's own timer
     * (`performance.now()`). 0 before the first clock.
     */
    showMs: (nowMs?: number) => number;
}

const EMPTY_SELECTION: View3dSelection = {
    selectedPageId: null,
    selectedMarcherIds: [],
};

export const useView3dSyncStore = create<View3dSyncState>()((set, get) => ({
    clock: null,
    clockSentAtMs: 0,
    selection: EMPTY_SELECTION,
    hiddenItemIds: new Set(),
    cameraWanted: false,
    cameraMove: null,
    director: {
        on: false,
        look: null,
        cutBlocked: { playhead: null, look: null },
    },
    receiveClock: (incoming) =>
        set((state) => {
            const clock = newerClock(state.clock, incoming);
            if (clock === state.clock) return state;
            // The system clock only says how old the message is. From there this window's
            // own timer counts, which runs evenly and is right again with the next message.
            return {
                clock,
                clockSentAtMs:
                    performance.now() - clockAgeMs(clock, wallNowMs()),
            };
        }),
    receiveSelection: (selection) => set({ selection }),
    receiveHiddenItemIds: (ids) => set({ hiddenItemIds: new Set(ids) }),
    showMs: (nowMs = performance.now()) => {
        const { clock, clockSentAtMs } = get();
        return clock ? showTimeAt(clock, nowMs - clockSentAtMs) : 0;
    },
}));

/** Invalidates the editor's query keys in the window's own query client. */
export function applyInvalidate(
    queryClient: QueryClient,
    queryKeys: unknown[][],
) {
    for (const queryKey of queryKeys) {
        void (queryKey.length === 0
            ? queryClient.invalidateQueries()
            : queryClient.invalidateQueries({ queryKey }));
    }
}

/**
 * Feeds the store and the window's query client from the editor, then says
 * hello so the editor sends a fresh clock, selection and hidden props.
 *
 * @returns a function that stops listening.
 */
export function startView3dSync(
    api: Pick<Window["view3d"], "on" | "hello">,
    queryClient: QueryClient,
): () => void {
    const { receiveClock, receiveSelection, receiveHiddenItemIds } =
        useView3dSyncStore.getState();
    const cleanups = [
        api.on(VIEW3D_CLOCK_CHANNEL, (payload) => {
            if (isView3dClock(payload)) receiveClock(payload);
        }),
        api.on(VIEW3D_SELECTION_CHANNEL, (payload) => {
            if (isView3dSelection(payload)) receiveSelection(payload);
        }),
        api.on(VIEW3D_HIDDEN_PROPS_CHANNEL, (payload) => {
            if (isView3dHiddenProps(payload))
                receiveHiddenItemIds(payload.hiddenItemIds);
        }),
        api.on(VIEW3D_CAMERA_WANTED_CHANNEL, (payload) => {
            if (isView3dCameraWanted(payload))
                useView3dSyncStore.setState({ cameraWanted: payload.wanted });
        }),
        api.on(VIEW3D_DIRECTOR_CHANNEL, (payload) => {
            if (isView3dDirector(payload))
                useView3dSyncStore.setState({
                    director: {
                        on: payload.on,
                        look: payload.look,
                        preview: payload.preview ?? null,
                        cutBlocked: payload.cutBlocked,
                    },
                });
        }),
        api.on(VIEW3D_CAMERA_MOVE_CHANNEL, (payload) => {
            const cameraMove = parseCameraMove(payload);
            if (cameraMove) useView3dSyncStore.setState({ cameraMove });
        }),
        api.on(VIEW3D_INVALIDATE_CHANNEL, (payload) => {
            if (isView3dInvalidate(payload)) {
                applyInvalidate(queryClient, payload.queryKeys);
            }
        }),
    ];
    api.hello();
    return () => cleanups.forEach((cleanup) => cleanup());
}
