import { useMemo, useRef } from "react";
import { pickSubject, usePickStore } from "@/shapes/tool/pickByHand";
import {
    shapeInSightNow,
    useShapeInSight,
} from "@/shapes/field/marchersHidden";
import {
    spotlightKeeper,
    spotlightOf,
    type FieldSpotlight,
} from "./fieldSpotlight";

/**
 * The field's spotlight (`fieldSpotlight.ts`) read from the app's state: the one place that says
 * whether a focused task is on and whose it is. Every layer that steps back asks here.
 */

const keepNow = spotlightKeeper();

/** {@link useFieldSpotlight} outside React (the editor's hit tests, the field test API) */
export function fieldSpotlightNow(): FieldSpotlight | null {
    return keepNow(
        spotlightOf({
            picking: pickSubject()?.ids() ?? null,
            inSight: shapeInSightNow(),
        }),
    );
}

/**
 * The spotlight now, or null. Changes only when a task starts or ends (or its shape goes out of
 * sight), so a component that reads it doesn't re-render while the task goes on.
 */
export function useFieldSpotlight(): FieldSpotlight | null {
    const picking = usePickStore((s) => s.session !== null);
    const inSight = useShapeInSight();
    const keep = useRef(spotlightKeeper()).current;
    return useMemo(
        () =>
            keep(
                spotlightOf({
                    // A session's marchers are the same from its start to its end
                    picking: picking ? (pickSubject()?.ids() ?? null) : null,
                    inSight,
                }),
            ),
        [picking, inSight, keep],
    );
}
