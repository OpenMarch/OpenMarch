import { describe, expect, it } from "vitest";
import {
    INITIAL_LOADING_STATE,
    type View3dLoadingState,
} from "../../sceneStore";
import { loadingSummary } from "../LoadingIndicator";

const state = (patch: Partial<View3dLoadingState>): View3dLoadingState => ({
    ...INITIAL_LOADING_STATE,
    ...patch,
});

describe("loadingSummary", () => {
    it("walks cleanly through progressive loading stages and clears when done", () => {
        expect(loadingSummary(state({}))?.stage).toBe("field");

        const both = loadingSummary(state({ fieldReady: true }));
        expect(both?.stage).toBe("venueAndPerformers");
        expect(both?.key).toBe("view3d.loading.venueAndPerformers");

        const venueOnly = loadingSummary(
            state({ fieldReady: true, performersReady: true }),
        );
        expect(venueOnly?.stage).toBe("venue");

        const performersOnly = loadingSummary(
            state({ fieldReady: true, venueReady: true }),
        );
        expect(performersOnly?.stage).toBe("performers");

        const crowdOnly = loadingSummary(
            state({
                fieldReady: true,
                venueReady: true,
                performersReady: true,
            }),
        );
        expect(crowdOnly?.stage).toBe("crowd");

        const details = loadingSummary(
            state({
                fieldReady: true,
                venueReady: true,
                performersReady: true,
                crowdReady: true,
            }),
        );
        expect(details?.stage).toBe("details");
        expect(details!.progress).toBeGreaterThan(both!.progress);

        const done = loadingSummary({
            fieldReady: true,
            venueReady: true,
            crowdReady: true,
            fieldDetailReady: true,
            performersReady: true,
            performersFullReady: true,
            // an edit's bake is being made: no notice for that
            performersCurrent: false,
            directionChangesReady: true,
        });
        expect(done).toBeNull();
    });
});
