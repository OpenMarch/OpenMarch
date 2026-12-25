import { renderHook, act } from "@testing-library/react";
import {
    UiSettings,
    defaultSettings,
    parseSettings,
    useUiSettingsStore,
} from "../UiSettingsStore";
import type { ElectronApi } from "electron/preload";
import { describe, expect, it, vi, beforeEach } from "vitest";

window.electron = {
    sendLockX: vi.fn(),
    sendLockY: vi.fn(),
} as Partial<ElectronApi> as ElectronApi;

const createLocalStorageMock = () => {
    let store: Record<string, string> = {};
    return {
        getItem: vi.fn((key: string) => store[key] ?? null),
        setItem: vi.fn((key: string, value: string) => {
            store[key] = value;
        }),
        removeItem: vi.fn((key: string) => {
            delete store[key];
        }),
        clear: vi.fn(() => {
            store = {};
        }),
    };
};

const localStorageMock = createLocalStorageMock();
Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: localStorageMock as unknown as Storage,
});

describe("uiSettings Store", () => {
    const initialSettings: UiSettings = {
        ...defaultSettings,
        nextPaths: true,
        gridLines: true,
        halfLines: true,
        timelinePixelsPerSecond: 16,
        mouseSettings: {
            ...defaultSettings.mouseSettings,
            zoomSensitivity: 4,
        },
    };

    beforeEach(() => {
        localStorageMock.clear();
        const { result } = renderHook(() => useUiSettingsStore());
        // Reset the settings to the initial state
        act(() => result.current.setUiSettings({ ...initialSettings }));
        vi.clearAllMocks();
    });

    it("uiSettingsStore - initial settings", async () => {
        // Expect the initial state to be an empty array
        const { result } = renderHook(() => useUiSettingsStore());
        expect(result.current.uiSettings).toEqual(initialSettings);
    });

    it("uiSettingsStore - set is playing", async () => {
        const { result } = renderHook(() => useUiSettingsStore());

        const expectedSettings = {
            ...initialSettings,
            isPlaying: true,
        };

        // Expect isPlaying to be true
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect isPlaying to be false
        expectedSettings.isPlaying = false;
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);
    });

    // TODO: Re-enable this test when collisions are re-enabled
    it.todo("uiSettingsStore - set showCollisions", async () => {
        const { result } = renderHook(() => useUiSettingsStore());

        const expectedSettings = {
            ...initialSettings,
            showCollisions: false,
        };

        // Expect showCollisions to be false
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect showCollisions to be true
        expectedSettings.showCollisions = true;
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);
    });

    it("uiSettingsStore - set lockX and lockY", async () => {
        const { result } = renderHook(() => useUiSettingsStore());

        const expectedSettings = {
            ...initialSettings,
            lockX: true,
            lockY: false,
        };

        // Expect lockX to be true and lockY to be false
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect lockY to be true and lockX to be false
        expectedSettings.lockX = false;
        expectedSettings.lockY = true;
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect both to be false
        expectedSettings.lockX = false;
        expectedSettings.lockY = false;
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect both to be true
        expectedSettings.lockX = true;
        expectedSettings.lockY = true;
        act(() => result.current.setUiSettings({ ...expectedSettings }));
        expect(result.current.uiSettings).toEqual(expectedSettings);
    });

    it('uiSettingsStore - expect that lockX and lockY cannot both be true when "type" is passed', async () => {
        const { result } = renderHook(() => useUiSettingsStore());

        const expectedSettings = {
            ...initialSettings,
            lockX: true,
            lockY: false,
        };

        // Set lockX to true and lockY to false initially
        act(() => result.current.setUiSettings({ ...expectedSettings }));

        // Expect that changing lockY to true will also change lockX to false
        expectedSettings.lockY = true;
        act(() =>
            result.current.setUiSettings({ ...expectedSettings }, "lockY"),
        );
        expectedSettings.lockX = false;
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect that changing lockX to true will also change lockY to false
        expectedSettings.lockX = true;
        act(() =>
            result.current.setUiSettings({ ...expectedSettings }, "lockX"),
        );
        expectedSettings.lockY = false;
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect that lockY will be false
        expectedSettings.lockX = true;
        expectedSettings.lockY = true;
        act(() =>
            result.current.setUiSettings({ ...expectedSettings }, "lockX"),
        );
        expectedSettings.lockY = false;
        expect(result.current.uiSettings).toEqual(expectedSettings);

        // Expect that lockX will be false
        expectedSettings.lockX = true;
        expectedSettings.lockY = true;
        act(() =>
            result.current.setUiSettings({ ...expectedSettings }, "lockY"),
        );
        expectedSettings.lockX = false;
        expect(result.current.uiSettings).toEqual(expectedSettings);
    });

    it("keeps the settings object and skips the save when a timeline setter gets the same value", () => {
        const store = useUiSettingsStore.getState();
        const before = store.uiSettings;

        store.setTimelinePixelsPerBeat(before.timelinePixelsPerBeat);
        store.setTimelineZoomFitted(before.timelineZoomFitted);
        store.setPixelsPerSecond(before.timelinePixelsPerSecond);
        store.setTimelineCompact(before.timelineCompact);

        expect(useUiSettingsStore.getState().uiSettings).toBe(before);
        expect(localStorageMock.setItem).not.toHaveBeenCalled();

        store.setTimelinePixelsPerBeat(before.timelinePixelsPerBeat + 4);
        expect(
            useUiSettingsStore.getState().uiSettings.timelinePixelsPerBeat,
        ).toBe(before.timelinePixelsPerBeat + 4);
        expect(localStorageMock.setItem).toHaveBeenCalledTimes(1);
    });

    it("does not re-render a component reading one field when the timeline zoom is saved", () => {
        let renders = 0;
        renderHook(() => {
            renders++;
            return useUiSettingsStore((s) => s.uiSettings.nextPaths);
        });
        expect(renders).toBe(1);

        act(() => {
            const store = useUiSettingsStore.getState();
            store.setTimelinePixelsPerBeat(
                store.uiSettings.timelinePixelsPerBeat + 2,
            );
            store.setTimelineZoomFitted(!store.uiSettings.timelineZoomFitted);
        });
        expect(renders).toBe(1);

        act(() =>
            useUiSettingsStore.getState().setUiSettings({
                ...useUiSettingsStore.getState().uiSettings,
                nextPaths: !useUiSettingsStore.getState().uiSettings.nextPaths,
            }),
        );
        expect(renders).toBe(2);
    });
});

describe("venue on the field settings (#1207)", () => {
    it("are off by default", () => {
        expect(defaultSettings.fieldVenue).toBe("off");
        expect(defaultSettings.view3dCameraOnField).toBe(false);
        expect(parseSettings("{}").fieldVenue).toBe("off");
    });

    it("keep a saved look and what's around the field", () => {
        const parsed = parseSettings(
            JSON.stringify({
                fieldVenue: "soft",
                fieldVenueLast: "soft",
                fieldVenueAround: "stands",
                view3dCameraOnField: true,
            }),
        );
        expect(parsed).toMatchObject({
            fieldVenue: "soft",
            fieldVenueLast: "soft",
            fieldVenueAround: "stands",
            view3dCameraOnField: true,
        });
    });

    it("fall back when a saved value isn't one of the choices", () => {
        const parsed = parseSettings(
            JSON.stringify({
                fieldVenue: "neon",
                fieldVenueLast: "off",
                fieldVenueAround: 3,
            }),
        );
        expect(parsed.fieldVenue).toBe("off");
        expect(parsed.fieldVenueLast).toBe("faint");
        expect(parsed.fieldVenueAround).toBe("edge");
    });
});

describe("line order setting", () => {
    it("starts off", () => {
        expect(parseSettings("{}").lineOrder).toBe("off");
    });

    it("drops the old While selected default, so Off reaches everyone", () => {
        const parsed = parseSettings(
            JSON.stringify({ marcherOrder: "selected" }),
        );
        expect(parsed.lineOrder).toBe("off");
        expect("marcherOrder" in parsed).toBe(false);
    });

    it("carries an Always picked before over", () => {
        const parsed = parseSettings(
            JSON.stringify({ marcherOrder: "always" }),
        );
        expect(parsed.lineOrder).toBe("always");
        expect("marcherOrder" in parsed).toBe(false);
    });

    it("keeps a line order already set", () => {
        const parsed = parseSettings(
            JSON.stringify({ marcherOrder: "always", lineOrder: "selected" }),
        );
        expect(parsed.lineOrder).toBe("selected");
    });
});

describe("Show facing setting (fork #1316)", () => {
    it("starts off", () => {
        expect(parseSettings("{}").facingArrows).toBe(false);
    });

    it("carries the first builds' Facing choice over: Everyone on; Not front (that build's default) and Off off", () => {
        const from = (facingMarks: string) =>
            parseSettings(JSON.stringify({ facingMarks }));
        expect(from("turned").facingArrows).toBe(false);
        expect(from("everyone").facingArrows).toBe(true);
        expect(from("off").facingArrows).toBe(false);
        expect("facingMarks" in from("turned")).toBe(false);
    });

    it("keeps a toggle already set", () => {
        const parsed = parseSettings(
            JSON.stringify({ facingMarks: "everyone", facingArrows: false }),
        );
        expect(parsed.facingArrows).toBe(false);
    });
});

describe("Follow-the-leader switch, removed", () => {
    it("drops a saved followTheLeader, on or off", () => {
        for (const followTheLeader of [true, false])
            expect(
                "followTheLeader" in
                    parseSettings(JSON.stringify({ followTheLeader })),
            ).toBe(false);
    });
});

describe("Show on field's drill numbers (fork #1332)", () => {
    const from = (stored: object) => parseSettings(JSON.stringify(stored));

    it("start as full drill numbers at the Auto size", () => {
        expect(parseSettings("{}")).toMatchObject({
            marcherLabels: "names",
            marcherLabelSize: "auto",
        });
    });

    it("carry Auto over as full drill numbers with the Auto size", () => {
        expect(from({ marcherLabels: "auto" })).toMatchObject({
            marcherLabels: "names",
            marcherLabelSize: "auto",
        });
        expect(
            from({ marcherLabels: "auto", marcherLabelSize: "normal" }),
        ).toMatchObject({ marcherLabels: "names", marcherLabelSize: "auto" });
    });

    it("keep a Small or Large size picked with Auto, not shrinking the labels", () => {
        expect(
            from({ marcherLabels: "auto", marcherLabelSize: "large" }),
        ).toMatchObject({ marcherLabels: "names", marcherLabelSize: "large" });
        expect(
            from({ marcherLabels: "auto", marcherLabelSize: "small" }),
        ).toMatchObject({ marcherLabels: "names", marcherLabelSize: "small" });
    });

    it("keep a form picked by hand at the size it had, normal when none was set", () => {
        expect(from({ marcherLabels: "numbers" })).toMatchObject({
            marcherLabels: "numbers",
            marcherLabelSize: "normal",
        });
        expect(
            from({ marcherLabels: "off", marcherLabelSize: "small" }),
        ).toMatchObject({ marcherLabels: "off", marcherLabelSize: "small" });
    });

    it("keep only valid remembered choices and section names", () => {
        expect(
            from({
                fieldShowLast: {
                    marcherLabels: "numbers",
                    shapes: "off",
                    lineOrder: "always",
                    equipmentIcons: 3,
                },
                equipmentIconSections: ["Color Guard", 4],
            }),
        ).toMatchObject({
            fieldShowLast: { marcherLabels: "numbers", lineOrder: "always" },
            equipmentIconSections: ["Color Guard"],
        });
    });
});

describe("props hidden or named one by one", () => {
    it("keeps each prop's choice and drops the bare row ids older versions saved", () => {
        const saved = { "3": true, "4@2026-01-02 03:04:05": true };
        const kept = { "4@2026-01-02 03:04:05": true };
        const parsed = parseSettings(
            JSON.stringify({ hiddenPropIds: saved, propNameOverrides: saved }),
        );
        expect(parsed.hiddenPropIds).toEqual(kept);
        expect(parsed.propNameOverrides).toEqual(kept);
    });

    it("reads a damaged setting as none", () => {
        expect(
            parseSettings(JSON.stringify({ hiddenPropIds: "all" }))
                .hiddenPropIds,
        ).toEqual({});
    });
});
