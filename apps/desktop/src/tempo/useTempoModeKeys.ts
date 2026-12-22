/**
 * Tempo mode's key guard, for as long as the editor's timeline is on screen: while tempo mode is
 * on, a capture-phase guard leaves only navigation keys on (`installTempoKeyGuard`). It used to
 * live in the Edit music button, which the touch transport doesn't show (tablet 3.5, #888):
 * mounted from the timeline panel, it works whichever control turned tempo mode on. Shift+T, which
 * turns tempo mode on and off, is the `toggleTempoMode` action's key (#1493).
 */
import { useEffect } from "react";
import { installTempoKeyGuard } from "./tempoShortcuts";

export function useTempoModeKeys(): void {
    // Tempo mode leaves only navigation keys on (and its own)
    useEffect(() => installTempoKeyGuard(), []);
}
