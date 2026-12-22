import { create } from "zustand";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";

/**
 * Tracks whether playback was started by an outside AI agent (and which one), so
 * `AgentIndicator` can show "Playing · <agent>" while agent-initiated playback is running.
 * Automatically clears as soon as playback stops (from the person, the driver, or an agent)
 * or when a show opens/closes.
 */

let playbackRunSeq = 0;

interface AgentPlaybackState {
    /** Sanitized display name of the agent that started the current playback run, or `null`. */
    readonly playingAgent: string | null;
    /** Monotonic run id for the current agent-owned playback session, or `null`. */
    readonly runId: number | null;
    readonly setPlayingAgent: (agent: string | null) => number | null;
    readonly clear: () => void;
}

export const useAgentPlaybackStore = create<AgentPlaybackState>((set) => ({
    playingAgent: null,
    runId: null,
    setPlayingAgent: (playingAgent) => {
        if (playingAgent === null) {
            set((state) =>
                state.playingAgent === null && state.runId === null
                    ? state
                    : { playingAgent: null, runId: null },
            );
            return null;
        }
        const runId = ++playbackRunSeq;
        set({ playingAgent, runId });
        return runId;
    },
    clear: () =>
        set((state) =>
            state.playingAgent === null && state.runId === null
                ? state
                : { playingAgent: null, runId: null },
        ),
}));

// Whenever playback stops for any reason, clear the agent playback owner.
useIsPlayingStore.subscribe((state, prevState) => {
    if (prevState.isPlaying && !state.isPlaying) {
        useAgentPlaybackStore.getState().clear();
    }
});

/** Records which agent started playback (or `null` to clear) and returns its run id. */
export const setAgentPlaybackOwner = (agent: string | null): number | null =>
    useAgentPlaybackStore.getState().setPlayingAgent(agent);

/** Clears the agent playback owner. */
export const clearAgentPlaybackOwner = (): void =>
    useAgentPlaybackStore.getState().clear();
