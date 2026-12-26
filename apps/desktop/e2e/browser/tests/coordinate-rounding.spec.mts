import { test, expect } from "../fixtures.mjs";

for (const [typed, leave, shown] of [
    ["3", "a press outside", "X: 3"],
    ["3", "Escape", "X: None"],
    ["abc", "a press outside", "X: None"],
] as const)
    test(`a custom rounding step of ${typed} left with ${leave} is ${shown}`, async ({
        show,
        touchScreen,
    }) => {
        test.skip(touchScreen, "The touch toolbar has no X chip");
        const { page } = show;
        const chip = page.getByRole("button", { name: /^X: / });
        await expect(chip).toHaveText("X: None");
        await page.getByRole("button", { name: "Coordinate Rounding" }).click();
        const settings = page.getByRole("dialog");
        await settings.getByRole("radio", { name: "Custom" }).first().click();
        const step = settings.getByRole("textbox").first();
        await step.fill(typed);
        if (leave === "Escape") await page.keyboard.press("Escape");
        else await page.getByTestId("threeField").click();
        await expect(settings).toBeHidden();
        await expect(chip).toHaveText(shown);
        expect(
            await page.evaluate(() =>
                localStorage.getItem("openmarch:uiSettings"),
            ),
        ).not.toContain('"nearestXSteps":null');
    });
