/**
 * The viewer picks a quality (3D View settings, or the notice after Automatic
 * went to Low). While the show plays, the editor is asked to pause it where it
 * is, and the quality changes once it has. The show stays paused.
 */
import { dropWaitingChange, onceStopped, showPlays } from "./onceStopped";
import type { QualityMode } from "./qualityPreference";
import { useView3dSceneStore } from "./sceneStore";

export function chooseQuality(mode: QualityMode): void {
    const { qualityMode, setQualityMode } = useView3dSceneStore.getState();
    if (showPlays()) {
        if (mode === qualityMode) {
            dropWaitingChange();
            return;
        }
        window.view3d.pausePlayback();
    }
    onceStopped(() => setQualityMode(mode));
}
