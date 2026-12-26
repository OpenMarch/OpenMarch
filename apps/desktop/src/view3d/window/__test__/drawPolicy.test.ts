import { describe, expect, it } from "vitest";
import { followsChained, noteChained } from "../drawWake";
import {
    BATTERY_FPS,
    FRAME_SLACK_MS,
    frameCapped,
    SHADOW_REFRESH_MS,
    createDrawState,
    createShadowState,
    refreshShadows,
    shadowsNeedUpdate,
    nextFrameDelay,
    noteFrame,
    wake,
    onlyOverlayChanged,
    onlyUnlitChanged,
    syncMovesCasters,
} from "../drawPolicy";

describe("nextFrameDelay", () => {
    it("draws every frame while something moves", () => {
        const s = createDrawState();
        expect(
            nextFrameDelay(s, 1000, {
                moving: true,
                onBattery: false,
                playing: false,
            }),
        ).toBe(0);
    });

    it("sleeps once nothing moves and the wake window has passed", () => {
        const s = createDrawState();
        wake(s, 0, 500);
        expect(
            nextFrameDelay(s, 400, {
                moving: false,
                onBattery: false,
                playing: false,
            }),
        ).toBe(0);
        expect(
            nextFrameDelay(s, 600, {
                moving: false,
                onBattery: false,
                playing: false,
            }),
        ).toBeNull();
    });

    it("caps the frame rate on battery by waiting out the rest of the frame", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        const d = nextFrameDelay(s, 1010, {
            moving: true,
            onBattery: true,
            playing: false,
        })!;
        expect(d).toBeCloseTo(1000 / BATTERY_FPS - 10 - FRAME_SLACK_MS, 6);
        expect(
            nextFrameDelay(s, 1050, {
                moving: true,
                onBattery: true,
                playing: false,
            }),
        ).toBe(0);
    });

    it("draws every frame on battery while the show plays (fork #1377)", () => {
        const s = createDrawState();
        noteFrame(s, 1000);
        expect(
            nextFrameDelay(s, 1010, {
                moving: true,
                onBattery: true,
                playing: true,
            }),
        ).toBe(0);
    });

    it("names the cap as on only on battery and not while playing", () => {
        expect(frameCapped(true, false)).toBe(true);
        expect(frameCapped(true, true)).toBe(false);
        expect(frameCapped(false, false)).toBe(false);
    });

    it("keeps the longest wake window", () => {
        const s = createDrawState();
        wake(s, 0, 3000);
        wake(s, 100, 200);
        expect(
            nextFrameDelay(s, 2000, {
                moving: false,
                onBattery: false,
                playing: false,
            }),
        ).toBe(0);
    });
});

describe("shadow refresh", () => {
    it("redraws shadows only inside the window after a change", () => {
        const s = createShadowState();
        expect(shadowsNeedUpdate(s, 0)).toBe(false);
        refreshShadows(s, 1000, SHADOW_REFRESH_MS);
        expect(shadowsNeedUpdate(s, 1001)).toBe(true);
        expect(shadowsNeedUpdate(s, 1000 + SHADOW_REFRESH_MS + 1)).toBe(false);
    });
});

describe("onlyUnlitChanged", () => {
    const base = { kit: 1, lighting: "day", cameras: [1], focus: [0, 0, 0] };
    it("is true when only camera fields changed", () => {
        expect(
            onlyUnlitChanged({ ...base, cameras: [2], focus: [1, 0, 0] }, base),
        ).toBe(true);
        expect(onlyUnlitChanged(base, base)).toBe(true);
    });
    it("is false when anything that casts or lights changed", () => {
        expect(onlyUnlitChanged({ ...base, lighting: "night" }, base)).toBe(
            false,
        );
        expect(onlyUnlitChanged({ ...base, kit: 2, cameras: [2] }, base)).toBe(
            false,
        );
    });
});

describe("onlyOverlayChanged", () => {
    const base = {
        kit: 1,
        lighting: "day",
        loading: { fieldReady: false },
        controlScheme: "trackpad",
    };
    it("is true when only loading or controlScheme changed", () => {
        expect(
            onlyOverlayChanged(
                { ...base, loading: { fieldReady: true } },
                base,
            ),
        ).toBe(true);
        expect(
            onlyOverlayChanged({ ...base, controlScheme: "mouse" }, base),
        ).toBe(true);
    });
    it("is false when any rendered scene field changed", () => {
        expect(onlyOverlayChanged({ ...base, kit: 2 }, base)).toBe(false);
        expect(onlyOverlayChanged({ ...base, lighting: "night" }, base)).toBe(
            false,
        );
    });
});

describe("syncMovesCasters", () => {
    const base = {
        clock: { seq: 1 },
        hiddenItemIds: new Set<number>(),
        selection: { selectedPageId: 3, selectedMarcherIds: [1] },
        cameraMove: null,
    };

    it("redraws shadows for a clock, hidden-prop or page change", () => {
        expect(syncMovesCasters({ ...base, clock: { seq: 2 } }, base)).toBe(
            true,
        );
        expect(
            syncMovesCasters({ ...base, hiddenItemIds: new Set([4]) }, base),
        ).toBe(true);
        expect(
            syncMovesCasters(
                {
                    ...base,
                    selection: { ...base.selection, selectedPageId: 4 },
                },
                base,
            ),
        ).toBe(true);
    });

    it("keeps the shadow map for a marcher selection or a 2D camera move", () => {
        expect(
            syncMovesCasters(
                {
                    ...base,
                    selection: {
                        selectedPageId: 3,
                        selectedMarcherIds: [1, 2],
                    },
                },
                base,
            ),
        ).toBe(false);
        expect(
            syncMovesCasters({ ...base, cameraMove: {} as never }, base),
        ).toBe(false);
    });
});

describe("chained frames (Automatic quality's samples)", () => {
    it("counts a frame only when the one before asked for it at once", () => {
        // The ladder reads before DrawWhenNeeded notes this frame.
        noteChained(1, true);
        expect(followsChained(2)).toBe(true);
        noteChained(2, false);
        // ...or after it, in the same frame.
        expect(followsChained(2)).toBe(true);
        // Frame 2 asked for nothing: frame 3 came after a wake-up.
        expect(followsChained(3)).toBe(false);
        noteChained(3, true);
        expect(followsChained(3)).toBe(false);
        expect(followsChained(4)).toBe(true);
    });
});
