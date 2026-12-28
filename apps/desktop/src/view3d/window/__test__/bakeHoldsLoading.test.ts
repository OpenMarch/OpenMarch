import { describe, expect, it } from "vitest";
import {
    INITIAL_LOADING_STATE,
    bakeHoldsLoading,
    type View3dLoadingState,
} from "../sceneStore";

const settled = Object.fromEntries(
    Object.keys(INITIAL_LOADING_STATE).map((k) => [k, true]),
) as unknown as View3dLoadingState;

describe("bakeHoldsLoading", () => {
    it("keeps an opening scene from settling until the bake is in", () => {
        const opening = { ...settled, crowdReady: false };
        expect(bakeHoldsLoading(true, opening)).toBe(true);
        expect(bakeHoldsLoading(false, opening)).toBe(false);
    });

    it("leaves a settled scene settled while an edit's bake is made", () => {
        expect(bakeHoldsLoading(true, settled)).toBe(false);
    });
});
