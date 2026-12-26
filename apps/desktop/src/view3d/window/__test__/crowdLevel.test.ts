// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { KitResult } from "@/view3d/core/types";
import { syncCrowdLevel } from "../crowdLevel";
import { useView3dSceneStore } from "../sceneStore";

const store = useView3dSceneStore;

afterEach(() => store.setState({ kit: null, lighting: null }));

it("dims the crowd at night, except where the venue shades its stands", () => {
    const setLevel = vi.fn();
    store.setState({ lighting: "day" });
    const stop = syncCrowdLevel({ setLevel });
    expect(setLevel).toHaveBeenLastCalledWith(1);
    store.setState({ lighting: "night" });
    const night = setLevel.mock.lastCall![0] as number;
    expect(night).toBeGreaterThan(0.3);
    expect(night).toBeLessThan(0.8);
    for (const lightingVenue of ["pro", "markDiesel"]) {
        store.setState({ kit: { lightingVenue } as KitResult });
        expect(setLevel).toHaveBeenLastCalledWith(1);
    }
    stop();
    setLevel.mockClear();
    store.setState({ kit: null, lighting: "day" });
    expect(setLevel).not.toHaveBeenCalled();
});
