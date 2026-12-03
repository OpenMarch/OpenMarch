/**
 * Keeps the field's painted pools of light (`core/field/lightPools.ts`) in
 * step with the kit's lamps and the applied lighting preset: lit at night,
 * gone by day. It only writes uniforms; the lighting change that calls it
 * already draws a frame.
 */
import { Vector3, type Vector3Tuple } from "three";
import { lightingValues } from "@/view3d/core/environment";
import {
    lampsToWorld,
    lightPoolsOf,
    type FieldSurface,
} from "@/view3d/core/field";
import { useView3dSceneStore } from "./sceneStore";

const v = new Vector3();

/** Starts syncing `surface`'s pools with the scene store; returns the stop. */
export function syncLightPools(
    surface: Pick<FieldSurface, "setLightPools">,
): () => void {
    const sync = () => {
        const { kit, lighting } = useView3dSceneStore.getState();
        if (!kit?.lamps?.length || !lighting) {
            surface.setLightPools([], 0);
            return;
        }
        const k = lightingValues(lighting, kit.lightingVenue).kit;
        kit.root.updateMatrixWorld();
        const toWorld = (p: Vector3Tuple): Vector3Tuple =>
            v
                .set(...p)
                .applyMatrix4(kit.root.matrixWorld)
                .toArray();
        surface.setLightPools(
            lightPoolsOf(lampsToWorld(kit.lamps, toWorld)),
            k.lampsOn ? k.lampScale : 0,
        );
    };
    sync();
    return useView3dSceneStore.subscribe((state, prev) => {
        if (state.kit !== prev.kit || state.lighting !== prev.lighting) sync();
    });
}
