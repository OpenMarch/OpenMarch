import { create } from "zustand";

/**
 * Temporary field highlight set by an agent (`show_on_field` in default `"highlight"` mode).
 * Drawn on top of the 2D field without touching `SelectedMarchersStore`, and cleared on the
 * person's next click/tap anywhere, after `AGENT_HIGHLIGHT_TIMEOUT_MS`, or when a show
 * opens/closes.
 */

/** How long a temporary agent highlight stays up before fading away on its own, in ms. */
export const AGENT_HIGHLIGHT_TIMEOUT_MS = 8_000;

export interface AgentFieldHighlight {
    /** Marcher and prop ids currently highlighted on the field (deduplicated, in request order). */
    readonly marcherIds: readonly number[];
    /** Sanitized agent display name shown in the highlight badge (e.g. "Claude Desktop"). */
    readonly agent: string;
    /** Monotonic counter so repeated highlights replay their brief entrance fade. */
    readonly token: number;
}

let highlightSeq = 0;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
let pointerDismissAttached = false;

function onGlobalPointerDown(): void {
    clearAgentHighlight();
}

function stopDismissWatchers(): void {
    if (dismissTimer !== null) {
        clearTimeout(dismissTimer);
        dismissTimer = null;
    }
    if (pointerDismissAttached && typeof window !== "undefined") {
        window.removeEventListener("pointerdown", onGlobalPointerDown, {
            capture: true,
        });
        pointerDismissAttached = false;
    }
}

function startDismissWatchers(): void {
    stopDismissWatchers();
    dismissTimer = setTimeout(() => {
        dismissTimer = null;
        clearAgentHighlight();
    }, AGENT_HIGHLIGHT_TIMEOUT_MS);
    if (typeof window !== "undefined") {
        window.addEventListener("pointerdown", onGlobalPointerDown, {
            capture: true,
        });
        pointerDismissAttached = true;
    }
}

interface AgentHighlightState {
    readonly highlight: AgentFieldHighlight | null;
    readonly setHighlight: (
        marcherIds: readonly number[],
        agent: string,
    ) => void;
    readonly clear: () => void;
}

export const useAgentHighlightStore = create<AgentHighlightState>((set) => ({
    highlight: null,
    setHighlight: (marcherIds, agent) => {
        if (marcherIds.length === 0) {
            stopDismissWatchers();
            set((state) =>
                state.highlight === null ? state : { highlight: null },
            );
            return;
        }
        set({
            highlight: {
                marcherIds: [...marcherIds],
                agent,
                token: ++highlightSeq,
            },
        });
        startDismissWatchers();
    },
    clear: () => {
        stopDismissWatchers();
        set((state) =>
            state.highlight === null ? state : { highlight: null },
        );
    },
}));

/** Sets (or clears, when `marcherIds` is empty) the temporary agent field highlight. */
export const setAgentHighlight = (
    marcherIds: readonly number[],
    agent: string,
): void => useAgentHighlightStore.getState().setHighlight(marcherIds, agent);

/** Clears any active temporary agent field highlight. */
export const clearAgentHighlight = (): void =>
    useAgentHighlightStore.getState().clear();
