import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import { clickMarcher, drawnMarchers, goTo, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

/** The inspector's coordinates are worked out again when the field changes, not only the position. */

// The blank show's field: 22.5 inch steps, 80 steps from the center to the goal line. Field units
// are half an inch, so T1 stands 16 steps from the 50 (900) at 22.5 inches
test.use({
    seedSql: seedShowSql({
        beats: 16,
        measureStarts: [1, 5, 9, 13],
        pageStarts: [1],
        marchers: [1, 2].map((id) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [
            [
                [1, 720, 300],
                [2, 600, 300],
            ],
            [
                [1, 720, 300],
                [2, 600, 400],
            ],
        ],
    }),
});

/** Side to side, as the inspector writes it */
const shown = (page: Page) => page.getByText(/^S1: .*yard line$/);

async function setStepSize(page: Page, inches: string) {
    const input = page.getByTestId("field-step-size");
    await input.fill(inches);
    await input.press("Enter");
    await waitForIdle(page);
}

for (const pickAgain of [true, false])
    test(`undoing a field change updates the selected marcher's coordinates${pickAgain ? " once it's picked again (control)" : ""}`, async ({
        show,
    }) => {
        const { page } = show;
        await expect
            .poll(async () => (await drawnMarchers(page)).length)
            .toBe(2);
        await goTo(page, "m3");
        await page.locator("#sidebar-launcher-field").click();
        await expect(page.getByTestId("field-step-size")).toBeVisible();
        await setStepSize(page, "30");
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await clickMarcher(page, "T1");
        await expect(shown(page)).toHaveText("S1: On 30 yard line");
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(async () => {
                const [row] = await show.query<{ json_data: string }>(
                    "SELECT json_data FROM field_properties",
                );
                return JSON.parse(row!.json_data).stepSizeInches;
            })
            .toBe(22.5);
        await waitForIdle(page);
        if (pickAgain) {
            await clickMarcher(page, "T2");
            await clickMarcher(page, "T1");
        }
        await expect(shown(page)).toHaveText("S1: On 40 yard line");
    });
