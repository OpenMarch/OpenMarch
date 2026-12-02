import { act, cleanup, render, screen } from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { useInputModeStore } from "@/stores/InputModeStore";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import CoordinateRoundingSettings from "../CoordinateRoundingSettings";

const setMode = (preference: "touch" | "mouse") =>
    act(() => {
        useInputModeStore.getState().setPreference(preference);
    });

const show = () =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <CoordinateRoundingSettings />
        </TolgeeProvider>,
    );

const chips = () => [
    screen.getByRole("button", { name: /^X: / }),
    screen.getByRole("button", { name: /^Y: / }),
];

describe("CoordinateRoundingSettings step chips", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        setMode("mouse");
        localStorage.clear();
    });

    it("with a mouse, describe themselves in their tooltips and have no info tip", () => {
        setMode("mouse");
        show();
        for (const chip of chips())
            expect(chip.getAttribute("title")).toMatch(/^Left-click/);
        expect(
            screen.queryByRole("button", { name: "About the rounding steps" }),
        ).toBeNull();
    });

    it("in touch mode, explain themselves in an info tip in touch words", () => {
        setMode("touch");
        show();
        for (const chip of chips()) expect(chip).not.toHaveAttribute("title");
        const tip = screen.getByRole("button", {
            name: "About the rounding steps",
        });
        act(() => tip.click());
        expect(screen.getByTestId("info-tip-content").textContent).toMatch(
            /^Tap X or Y/,
        );
    });

    it("step through the step sizes to the field's lines, then back to None", () => {
        useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
        show();
        const [x] = chips();
        const seen: string[] = [];
        for (let i = 0; i < 6; i++) {
            act(() => x.click());
            seen.push(x.textContent ?? "");
        }
        expect(seen).toEqual([
            "X: ¼",
            "X: ½",
            "X: 1",
            "X: 2",
            "X: Lines",
            "X: None",
        ]);
    });

    it("rounding to lines turns the axis's step size off, and a step size turns lines off", () => {
        useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
        show();
        const [x] = chips();
        for (let i = 0; i < 5; i++) act(() => x.click());
        expect(
            useUiSettingsStore.getState().uiSettings.coordinateRounding,
        ).toMatchObject({ toLinesX: true, nearestXSteps: 0 });
        act(() => x.click());
        act(() => x.click());
        const rounding =
            useUiSettingsStore.getState().uiSettings.coordinateRounding;
        expect(rounding).toMatchObject({ nearestXSteps: 0.25 });
        // Left out of what's saved, as by default, so stored settings compare equal (#1436)
        expect(JSON.parse(JSON.stringify(rounding))).not.toHaveProperty(
            "toLinesX",
        );
    });
});
