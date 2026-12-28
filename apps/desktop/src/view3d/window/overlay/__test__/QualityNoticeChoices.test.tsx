import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { rungOfTier } from "../../qualityLadder";
import { useView3dSceneStore } from "../../sceneStore";
import { QualityNotice } from "../QualityNotice";

const scene = () => useView3dSceneStore.getState();

beforeEach(() => {
    window.localStorage.clear();
    scene().setQualityMode("auto");
});
afterEach(() => {
    vi.unstubAllGlobals();
    useView3dSyncStore.setState({ clock: null });
    window.localStorage.clear();
});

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

it("pauses a show that plays, changes the quality once it has, and leaves it paused", () => {
    const pausePlayback = vi.fn();
    vi.stubGlobal("view3d", { pausePlayback });
    const setPlaying = (playing: boolean) =>
        act(() => {
            useView3dSyncStore.setState({
                clock: { playing } as ReturnType<
                    typeof useView3dSyncStore.getState
                >["clock"],
            });
        });
    render(<QualityNotice />);
    act(() => scene()._setRung(rungOfTier("low")));
    setPlaying(true);
    fireEvent.click(screen.getByTestId("view3d-quality-use-high"));
    expect(pausePlayback).toHaveBeenCalledOnce();
    // a heartbeat sent before the editor paused
    setPlaying(true);
    expect(scene()).toMatchObject({ qualityMode: "auto", tier: "low" });
    setPlaying(false);
    expect(scene()).toMatchObject({ qualityMode: "high", tier: "high" });
    setPlaying(true);
    setPlaying(false);
    expect(pausePlayback).toHaveBeenCalledOnce();
});
