/**
 * What the performers report to the scene's loading state (`sceneStore.ts`):
 * whether they're drawn, whether that's their full motion, and whether it's
 * the motion the show asks for now.
 */
import { bakeHoldsLoading, type View3dLoadingState } from "../sceneStore";

export interface DrawnPerformers {
    /** The show has no performers. */
    empty: boolean;
    /** Their models couldn't load: nothing is held up for them. */
    assetError: "stage1" | "stage2" | null;
    /** Their bodies are in the scene. */
    bodies: boolean;
    /** The bodies drawn have every height class and pack the show needs. */
    assetsFull: boolean;
    /** The bodies drawn play the show's plans, rather than standing until those are made. */
    planned: boolean;
    /** The show's drill or counts are still being read, so plans made now aren't the show's. */
    showLoading: boolean;
    /** The bodies drawn stand in for ones still being made (`useMarcherBodies`). */
    waiting: boolean;
}

export function performersLoading(
    drawn: DrawnPerformers,
    loading: View3dLoadingState,
): Pick<
    View3dLoadingState,
    "performersReady" | "performersFullReady" | "performersCurrent"
> {
    const { empty, assetError, bodies, assetsFull, waiting } = drawn;
    const planned = drawn.planned && !drawn.showLoading;
    return {
        performersReady: empty || bodies || assetError === "stage1",
        performersFullReady:
            empty ||
            assetError !== null ||
            // Bodies made before the plans stand, whatever the show has them do. And while the
            // full bake is sampled, the first stage is still what's drawn
            (bodies &&
                assetsFull &&
                planned &&
                !bakeHoldsLoading(waiting, loading)),
        performersCurrent:
            empty ||
            (bodies
                ? !waiting && (planned || assetError !== null)
                : assetError !== null),
    };
}
