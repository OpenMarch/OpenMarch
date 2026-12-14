import { ReactNode, useEffect } from "react";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";

/** Stops playback in the store (`IsPlayingStore`) when the show closes (this unmounts). */
export function IsPlayingProvider({ children }: { children: ReactNode }) {
    useEffect(() => () => useIsPlayingStore.getState().setIsPlaying(false), []);
    return children;
}

/** Whether the show is playing and its setter, from `IsPlayingStore`. */
export function useIsPlaying() {
    return useIsPlayingStore();
}
