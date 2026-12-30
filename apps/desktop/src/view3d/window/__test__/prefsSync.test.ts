import { afterEach, describe, expect, it } from "vitest";
import {
    LEARNED_RUNG_STORAGE_KEY,
    QUALITY_STORAGE_KEY,
} from "../qualityPreference";
import { RESOLUTION_STORAGE_KEY } from "../renderPrefs";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { startPrefsSync, useView3dSceneStore } from "../sceneStore";

/** What the browser does in this window when another one saves a key. */
function savedElsewhere(key: string, value: string) {
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent("storage", { key }));
}

describe("startPrefsSync", () => {
    let stop = () => {};
    afterEach(() => {
        stop();
        localStorage.clear();
    });

    it("picks up quality and resolution saved in Settings", () => {
        stop = startPrefsSync();
        savedElsewhere(QUALITY_STORAGE_KEY, "low");
        savedElsewhere(RESOLUTION_STORAGE_KEY, "fast");

        const s = useView3dSceneStore.getState();
        expect(s.qualityMode).toBe("low");
        expect(s.tier).toBe("low");
        expect(s.buildQuality).toBe("low");
        expect(s.resolution).toBe("fast");
    });

    it("keeps an automatic step to low when the quality is unchanged", () => {
        stop = startPrefsSync();
        savedElsewhere(QUALITY_STORAGE_KEY, "auto");
        useView3dSceneStore.getState()._setRung(5);
        savedElsewhere(RESOLUTION_STORAGE_KEY, "balanced");
        savedElsewhere(QUALITY_STORAGE_KEY, "auto");
        const s = useView3dSceneStore.getState();
        expect(s.tier).toBe("low");
        expect(s.renderScale).toBe(0.75);
        expect(s.autoLowered).toBe(true);
    });

    it("waits for a show that plays to stop before the quality changes", () => {
        const setPlaying = (playing: boolean) =>
            useView3dSyncStore.setState({
                clock: { playing } as ReturnType<
                    typeof useView3dSyncStore.getState
                >["clock"],
            });
        useView3dSceneStore.getState().setQualityMode("high");
        stop = startPrefsSync();
        setPlaying(true);
        savedElsewhere(QUALITY_STORAGE_KEY, "low");
        expect(useView3dSceneStore.getState().tier).toBe("high");
        setPlaying(false);
        expect(useView3dSceneStore.getState().tier).toBe("low");
        useView3dSyncStore.setState({ clock: null });
    });

    it("stops listening", () => {
        useView3dSceneStore.setState({ resolution: "sharp" });
        startPrefsSync()();
        savedElsewhere(RESOLUTION_STORAGE_KEY, "fast");
        expect(useView3dSceneStore.getState().resolution).toBe("sharp");
    });
});

describe("software WebGL", () => {
    afterEach(() => {
        useView3dSceneStore.getState()._setSoftwareGl(false);
        useView3dSceneStore.getState().setQualityMode("auto");
        localStorage.clear();
    });

    it("stays on low whatever quality is chosen", () => {
        const stop = startPrefsSync();
        const store = useView3dSceneStore.getState();
        store.setQualityMode("high");
        store._setSoftwareGl(true);
        expect(useView3dSceneStore.getState().tier).toBe("low");

        store.setQualityMode("auto");
        expect(useView3dSceneStore.getState().tier).toBe("low");
        savedElsewhere(QUALITY_STORAGE_KEY, "high");
        expect(useView3dSceneStore.getState().qualityMode).toBe("high");
        expect(useView3dSceneStore.getState().tier).toBe("low");
        expect(useView3dSceneStore.getState().buildQuality).toBe("low");
        stop();
    });

    it("draws the chosen quality on a GPU", () => {
        const store = useView3dSceneStore.getState();
        store.setQualityMode("high");
        store._setSoftwareGl(false);
        expect(useView3dSceneStore.getState().tier).toBe("high");
    });
});

describe("tiers and Automatic", () => {
    afterEach(() => {
        useView3dSceneStore.getState().setQualityMode("auto");
        localStorage.clear();
    });

    it("builds Medium and High alike, Low lighter", () => {
        const store = useView3dSceneStore.getState();
        store.setQualityMode("medium");
        expect(useView3dSceneStore.getState()).toMatchObject({
            tier: "medium",
            buildQuality: "high",
            rung: null,
            renderScale: 1,
        });
        store.setQualityMode("high");
        expect(useView3dSceneStore.getState().buildQuality).toBe("high");
        store.setQualityMode("low");
        expect(useView3dSceneStore.getState().buildQuality).toBe("low");
    });

    it("starts Automatic on Medium, or the rung it learned here", () => {
        const store = useView3dSceneStore.getState();
        store.setQualityMode("auto");
        expect(useView3dSceneStore.getState()).toMatchObject({
            tier: "medium",
            rung: 2,
        });
        localStorage.setItem(
            LEARNED_RUNG_STORAGE_KEY,
            JSON.stringify({ v: 1, rung: 1, tier: "high" }),
        );
        store.setQualityMode("high");
        store.setQualityMode("auto");
        expect(useView3dSceneStore.getState()).toMatchObject({
            tier: "high",
            renderScale: 0.75,
            rung: 1,
        });
    });

    it("never rebuilds on an automatic step, even down to Low", () => {
        const store = useView3dSceneStore.getState();
        store.setQualityMode("auto");
        for (const rung of [0, 3, 4, 6, 2]) {
            store._setRung(rung);
            expect(useView3dSceneStore.getState().buildQuality).toBe("high");
        }
        expect(useView3dSceneStore.getState().tier).toBe("medium");
        expect(useView3dSceneStore.getState().autoLowered).toBe(false);
    });
});

describe("heavy imported models (#1091)", () => {
    it("draws heavy models in full again when the viewer picks a quality", () => {
        const store = useView3dSceneStore.getState();
        store._lightenHeavyModels();
        expect(useView3dSceneStore.getState().heavyModelsLightened).toBe(true);
        store.setQualityMode("high");
        expect(useView3dSceneStore.getState().heavyModelsLightened).toBe(false);
    });
});
