/**
 * Preview's Director Mode (fork #1519): camera work in one switch. While it is on, Preview shows
 * the camera list, the cameras on the field and the Cameras lane (each can be hidden), and the 3D
 * View follows the lane's cuts. Clicking a camera while paused looks through it in the 3D View
 * (`look`), until the playhead moves or the show plays; nothing is written.
 *
 * Not saved with the show. The show/hide choices are kept in this browser (`localStorage`).
 */
import { create } from "zustand";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { cameraLaneAvailable } from "./available";
import type { TransitionPreview } from "./previewLoop";

const SHOWN_KEY = "director.shown";

interface Shown {
    readonly fieldCameras: boolean;
    readonly lane: boolean;
}

function readShown(): Shown {
    try {
        const raw = JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}") as {
            fieldCameras?: unknown;
            lane?: unknown;
        };
        return {
            fieldCameras: raw.fieldCameras !== false,
            lane: raw.lane !== false,
        };
    } catch {
        return { fieldCameras: true, lane: true };
    }
}

function writeShown(shown: Shown) {
    try {
        localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
    } catch {
        // Kept for this session only
    }
}

interface DirectorModeState {
    /** The switch, as set; {@link useDirectorMode} adds where it applies */
    readonly on: boolean;
    /** The camera looked through while paused, or null */
    readonly look: string | null;
    /** The camera the pointer is over, in the list or on the field: its view shows on the field */
    readonly hover: string | null;
    /** The transition pointed at in a cut's menu, playing on a loop, and when it started */
    readonly preview:
        | (TransitionPreview & { readonly startedAt: number })
        | null;
    readonly shown: Shown;
    /**
     * Why Cut here can't add a cut now, as the camera list works it out, for the 3D View's banner:
     * for any camera at the playhead, and for the camera looked through.
     */
    readonly cutBlocked: { playhead: string | null; look: string | null };
    /** A cut asked for from the 3D View, which the camera list adds (`n` counts the asks) */
    readonly cutRequest: { cameraId: string; n: number } | null;
    /**
     * Director Mode was turned on from the 3D View while the editor was in Editor: turning it off
     * goes back to Editor, so the field can be edited again.
     */
    readonly returnToEditor: boolean;
    readonly setOn: (on: boolean) => void;
    readonly toggle: () => void;
    readonly setLook: (cameraId: string | null) => void;
    readonly setHover: (cameraId: string | null) => void;
    readonly setPreview: (preview: TransitionPreview | null) => void;
    readonly setShown: (part: keyof Shown, shown: boolean) => void;
    readonly setCutBlocked: (blocked: {
        playhead: string | null;
        look: string | null;
    }) => void;
    readonly requestCut: (cameraId: string) => void;
}

export const useDirectorModeStore = create<DirectorModeState>((set) => ({
    on: false,
    look: null,
    hover: null,
    preview: null,
    shown: readShown(),
    cutBlocked: { playhead: null, look: null },
    cutRequest: null,
    returnToEditor: false,
    setOn: (on) => set({ on, look: null, hover: null, preview: null }),
    toggle: () =>
        set((s) => ({ on: !s.on, look: null, hover: null, preview: null })),
    setLook: (look) => set({ look }),
    setHover: (hover) => set({ hover }),
    setPreview: (preview) =>
        set((s) =>
            !preview
                ? s.preview
                    ? { preview: null }
                    : s
                : s.preview?.cutId === preview.cutId &&
                    s.preview.transition === preview.transition &&
                    s.preview.durationMs === preview.durationMs
                  ? s
                  : { preview: { ...preview, startedAt: performance.now() } },
        ),
    setShown: (part, value) =>
        set((s) => {
            const shown = { ...s.shown, [part]: value };
            writeShown(shown);
            return { shown };
        }),
    setCutBlocked: (blocked) =>
        set((s) =>
            s.cutBlocked.playhead === blocked.playhead &&
            s.cutBlocked.look === blocked.look
                ? s
                : { cutBlocked: blocked },
        ),
    requestCut: (cameraId) =>
        set((s) => ({
            cutRequest: { cameraId, n: (s.cutRequest?.n ?? 0) + 1 },
        })),
}));

/** Whether Director Mode applies now: on, in Preview, where the camera lane is offered. */
export function directorModeActive(): boolean {
    return (
        useDirectorModeStore.getState().on &&
        usePreviewModeStore.getState().isPreview &&
        cameraLaneAvailable()
    );
}

/** {@link directorModeActive}, as a hook */
export function useDirectorMode(): boolean {
    const on = useDirectorModeStore((s) => s.on);
    const preview = usePreviewModeStore((s) => s.isPreview);
    return on && preview && cameraLaneAvailable();
}

/**
 * Director Mode turned on or off from the 3D View. On opens Preview, where it lives; if that left
 * Editor, turning it off (from either window) goes back to Editor.
 */
export function setDirectorModeFrom3d(on: boolean): void {
    const preview = usePreviewModeStore.getState();
    if (on && !preview.isPreview) {
        preview.setPreview(true);
        useDirectorModeStore.setState({ returnToEditor: true });
    }
    useDirectorModeStore.getState().setOn(on);
}

// Leaving Preview ends a look-through and forgets the pointed-at camera
usePreviewModeStore.subscribe((state, prev) => {
    if (prev.isPreview && !state.isPreview)
        useDirectorModeStore.setState({
            look: null,
            hover: null,
            preview: null,
            returnToEditor: false,
        });
});

// Director Mode that took the editor out of Editor gives it back when it ends
useDirectorModeStore.subscribe((state, prev) => {
    if (!prev.on || state.on || !state.returnToEditor) return;
    useDirectorModeStore.setState({ returnToEditor: false });
    usePreviewModeStore.getState().setPreview(false);
});
