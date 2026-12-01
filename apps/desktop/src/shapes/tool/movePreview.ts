import { create } from "zustand";
import { usePickStore } from "./pickByHand";
import { useShapeToolStore } from "./shapeToolStore";

/**
 * Previewing the move to the open shape, or to a selected placed one (09-who-goes-where.md, owner):
 * the marchers walk from where they start to their spots, so who goes where can be seen in motion.
 * `t` is how far along the move, 0 to 1, or null with no preview showing. Play runs it through
 * once, quickly, and a second press stops it; the editor's slider scrubs it. Outside React, like the shape tool's store.
 */

/** How long a play takes, start to end, in ms: quick, whatever the move's length */
export const PREVIEW_MS = 2000;
/** How long it stays at the end once played through, in ms */
const HOLD_MS = 700;

export const useMovePreviewStore = create<{
    t: number | null;
    playing: boolean;
}>(() => ({ t: null, playing: false }));

let frame: number | null = null;
let hold: ReturnType<typeof setTimeout> | null = null;

function cancel() {
    if (frame !== null) cancelAnimationFrame(frame);
    if (hold !== null) clearTimeout(hold);
    frame = null;
    hold = null;
}

/** Plays the move from where the preview is (from the start when none shows or it's at the end) */
export function playMovePreview(): void {
    cancel();
    const now = useMovePreviewStore.getState().t;
    const from = now === null || now >= 1 ? 0 : now;
    const start = performance.now() - from * PREVIEW_MS;
    useMovePreviewStore.setState({ t: from, playing: true });
    const step = () => {
        const t = Math.min(1, (performance.now() - start) / PREVIEW_MS);
        useMovePreviewStore.setState({ t });
        if (t < 1) {
            frame = requestAnimationFrame(step);
            return;
        }
        frame = null;
        useMovePreviewStore.setState({ playing: false });
        // Played through: it rests on the end a moment, then the shape shows as before
        hold = setTimeout(() => {
            hold = null;
            useMovePreviewStore.setState({ t: null });
        }, HOLD_MS);
    };
    frame = requestAnimationFrame(step);
}

/**
 * Space while picking by hand (owner, 2026-11-30), and the Preview button: plays the move, or stops
 * it while it plays. Stopping goes back to the shape as it was, as a DAW's Stop goes back to where
 * play started (owner, 2026-12-01: pausing part way left no way out); the slider holds it part way
 */
export function toggleMovePreview(): void {
    if (useMovePreviewStore.getState().playing) stopMovePreview();
    else playMovePreview();
}

/** The slider: the preview held at `t` */
export function scrubMovePreview(t: number): void {
    cancel();
    useMovePreviewStore.setState({
        t: Math.max(0, Math.min(1, t)),
        playing: false,
    });
}

/** No preview showing */
export function stopMovePreview(): void {
    cancel();
    const s = useMovePreviewStore.getState();
    if (s.t !== null || s.playing)
        useMovePreviewStore.setState({ t: null, playing: false });
}

// It's of the shape as it is: the shape closing, changing or being dealt out again ends it. A
// pointer moving over the field changes the tool too, so only what it shows counts
useShapeToolStore.subscribe((state, prev) => {
    const now = state.tool;
    const was = prev.tool;
    // No open shape before or after: a placed shape's preview isn't this one's
    if (!now && !was) return;
    if (
        !now ||
        now.params === null ||
        now.params !== was?.params ||
        now.assignment !== was?.assignment ||
        now.marchers !== was?.marchers ||
        now.spots !== was?.spots ||
        now.kind !== was?.kind ||
        // A press on the shape (a drag, a handle)
        (now.gesture && now.gesture !== was?.gesture)
    )
        stopMovePreview();
});

// Picking by hand starting or ending, or a press while picking, ends it too: what's picked shows
usePickStore.subscribe((state, prev) => {
    const now = state.session;
    const was = prev.session;
    if (
        now?.kind !== was?.kind ||
        (now?.drag && !was?.drag) ||
        now?.pairs !== was?.pairs ||
        now?.marchers !== was?.marchers ||
        now?.spots !== was?.spots ||
        now?.first !== was?.first
    )
        stopMovePreview();
});
