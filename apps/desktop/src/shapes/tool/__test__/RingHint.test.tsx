import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { useInputModeStore } from "@/stores/InputModeStore";
import { RingHint } from "../FavoritesRing";

const setMode = (preference: "touch" | "mouse") => {
    act(() => {
        useInputModeStore.getState().setPreference(preference);
    });
};

describe("RingHint", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        cleanup();
        setMode("mouse");
        localStorage.clear();
    });

    it("says Click with a mouse", () => {
        setMode("mouse");
        const { container } = render(<RingHint />);
        expect(container.textContent).toBe(
            "Click a shape, or anywhere else to close",
        );
    });

    it("says Tap in touch mode", () => {
        setMode("touch");
        const { container } = render(<RingHint />);
        expect(container.textContent).toBe(
            "Tap a shape, or anywhere else to close",
        );
    });
});
