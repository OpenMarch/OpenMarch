import { describe, expect, it } from "vitest";
import {
    INITIAL_LOADING_STATE,
    isSceneLoaded,
    isSceneSettled,
    type View3dLoadingState,
} from "../../sceneStore";
import { performersLoading, type DrawnPerformers } from "../performersLoading";

const DRAWN: DrawnPerformers = {
    empty: false,
    assetError: null,
    bodies: true,
    assetsFull: true,
    planned: true,
    showLoading: false,
    waiting: false,
};

/** The scene around the performers has loaded; they report `steps`, one after the other. */
const after = (...steps: Partial<DrawnPerformers>[]) => {
    let loading: View3dLoadingState = {
        ...INITIAL_LOADING_STATE,
        fieldReady: true,
        venueReady: true,
        crowdReady: true,
        fieldDetailReady: true,
    };
    for (const step of steps)
        loading = {
            ...loading,
            ...performersLoading({ ...DRAWN, ...step }, loading),
        };
    return {
        settled: isSceneSettled(loading),
        loaded: isSceneLoaded(loading),
        drawn: loading.performersReady,
    };
};

describe("performersLoading", () => {
    it("settles on bodies that play the show's plans", () => {
        expect(after({})).toEqual({ settled: true, loaded: true, drawn: true });
    });

    it("doesn't settle on bodies baked before the plans, nor while the planned ones are made", () => {
        // the assets were cached: they came before the show's plans
        const early = { planned: false };
        expect(after(early)).toEqual({
            settled: false,
            loaded: false,
            drawn: true,
        });
        expect(after(early, { ...early, waiting: true }).loaded).toBe(false);
        expect(after(early, { waiting: true }).settled).toBe(false);
        expect(after(early, { waiting: true }, {}).settled).toBe(true);
    });

    it("doesn't settle on plans made while the show was still being read", () => {
        const early = { showLoading: true };
        expect(after(early).loaded).toBe(false);
        expect(after(early, { waiting: true })).toMatchObject({
            settled: false,
            loaded: false,
        });
    });

    it("isn't settled while an edit's bake is made, but doesn't load again for it", () => {
        expect(after({}, { waiting: true })).toEqual({
            settled: false,
            loaded: true,
            drawn: true,
        });
        expect(after({}, { waiting: true }, {}).settled).toBe(true);
    });

    it("loads again for another show", () => {
        const gone = { bodies: false, planned: false, showLoading: true };
        const early = { planned: false };
        expect(after({}, gone).loaded).toBe(false);
        expect(after({}, gone, early, { waiting: true })).toMatchObject({
            settled: false,
            loaded: false,
        });
    });

    it("never waits for performers that aren't there or can't load", () => {
        const none = { bodies: false, assetsFull: false, planned: false };
        expect(after({ ...none, empty: true }).settled).toBe(true);
        expect(after({ ...none, assetError: "stage1" }).settled).toBe(true);
        expect(after({ assetsFull: false, assetError: "stage2" }).settled).toBe(
            true,
        );
    });
});
