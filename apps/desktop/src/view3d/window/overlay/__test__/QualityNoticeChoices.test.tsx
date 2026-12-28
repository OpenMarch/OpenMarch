import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { rungOfTier } from "../../qualityLadder";
import { useView3dSceneStore } from "../../sceneStore";
import { QualityNotice } from "../QualityNotice";

const scene = () => useView3dSceneStore.getState();

beforeEach(() => {
    window.localStorage.clear();
    scene().setQualityMode("auto");
});
afterEach(() => window.localStorage.clear());

it.each([
    ["view3d-quality-keep-low", "low"],
    ["view3d-quality-use-high", "high"],
] as const)("%s fixes the quality, so Automatic stops", (button, mode) => {
    render(<QualityNotice />);
    act(() => scene()._setRung(rungOfTier("low")));
    fireEvent.click(screen.getByTestId(button));
    expect(scene()).toMatchObject({
        qualityMode: mode,
        tier: mode,
        rung: null,
    });
    expect(screen.queryByTestId("view3d-quality-notice")).toBeNull();
});
