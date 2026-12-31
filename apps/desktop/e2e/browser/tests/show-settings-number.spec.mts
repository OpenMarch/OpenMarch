import { test, expect } from "../fixtures.mjs";

// Show settings with a number it can't take: the box says what to enter once it's left, and Save
// waits. The same on the touch layout.
for (const touch of [false, true])
    test.describe(touch ? "on the touch layout" : "with a mouse", () => {
        if (touch)
            test.use({
                touchScreen: true,
                initScript:
                    "localStorage.setItem('openmarch:inputMode', 'touch');",
            });

        test("Show settings refuses a tempo that's too low", async ({
            show,
        }) => {
            const { page } = show;
            const press = async (name: string) => {
                const button = page.getByRole("button", { name });
                const box = (await button.boundingBox())!;
                const at = [
                    box.x + box.width / 2,
                    box.y + box.height / 2,
                ] as const;
                await (touch
                    ? page.touchscreen.tap(...at)
                    : page.mouse.click(...at));
            };
            const savedTempo = async () => {
                const [row] = await show.query<{ json_data: string }>(
                    "SELECT json_data FROM workspace_settings WHERE id = 1",
                );
                return row && JSON.parse(row.json_data).defaultTempo;
            };

            await page
                .getByRole("button", { name: "Show settings" })
                .first()
                .click();
            const tempo = page.getByRole("textbox", { name: "Default Tempo" });
            const save = page.getByRole("button", { name: "Save Changes" });
            const refusal = page.getByText(
                "Enter a whole number, 40 or higher",
            );
            await tempo.fill("10");
            await expect(save).toBeDisabled();
            await expect(refusal).toBeHidden();

            // Going for Save leaves the box, so it says why Save waits
            await press("Save Changes");
            await expect(refusal).toBeVisible();
            await expect(tempo).toHaveAttribute("aria-invalid", "true");
            await expect(
                page.getByText("Fix the number above to save"),
            ).toBeVisible();

            await tempo.fill("104");
            await expect(refusal).toBeHidden();
            await press("Save Changes");
            await expect.poll(savedTempo).toBe(104);
        });
    });
