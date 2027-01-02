import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { useInputModeStore } from "@/stores/InputModeStore";
import { PickOneHint } from "../PickOneHint";

describe("PickOneHint", () => {
    afterEach(async () => {
        cleanup();
        useInputModeStore.getState().setPreference("auto");
        await tolgee.changeLanguage("en");
    });

    it("follows a language change while it shows on a touch screen (#1442)", async () => {
        // A code the app ships no strings for, so nothing else loads over these
        tolgee.addStaticData({
            "x-test": {
                "shapes.placed.pickOneHintTouch": "Tap it again, translated",
            },
        });
        useInputModeStore.getState().setPreference("touch");
        render(<PickOneHint />);
        expect(
            screen.getByText("To pick one marcher, tap it again"),
        ).toBeVisible();

        await act(() => tolgee.changeLanguage("x-test"));

        expect(screen.getByText("Tap it again, translated")).toBeVisible();
    });
});
