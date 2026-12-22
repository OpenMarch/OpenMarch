/**
 * Keeps the crowd as bright as the applied lighting preset wants the stands
 * (`LightingValues.standsLevel`): dimmer at night, so the performers on the
 * field are the brightest thing in the picture. It only changes material
 * colors; the lighting change that calls it already draws a frame.
 */
import { lightingValues, type Crowd } from "@/view3d/core/environment";
import { useView3dSceneStore } from "./sceneStore";

/** Starts syncing `crowd`'s level with the scene store; returns the stop. */
export function syncCrowdLevel(crowd: Pick<Crowd, "setLevel">): () => void {
    const sync = () => {
        const { kit, lighting } = useView3dSceneStore.getState();
        crowd.setLevel(
            lighting
                ? (lightingValues(lighting, kit?.lightingVenue).standsLevel ??
                      1)
                : 1,
        );
    };
    sync();
    return useView3dSceneStore.subscribe((state, prev) => {
        if (state.kit !== prev.kit || state.lighting !== prev.lighting) sync();
    });
}
