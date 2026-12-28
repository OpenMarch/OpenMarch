import { test, expect } from "../fixtures.mjs";
import { expectCanvasMatchesShow, tap } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

// A toast's button works over an open modal (fork #1497). The Toaster is in <body>, where Radix
// puts `pointer-events: none` while a modal is open, and a press on the toast is outside the modal:
// the mouse click did nothing, and a finger's tap closed the modal. Here the modal is the command
// palette (the same outside-press rule as the Settings sheet and the shared Dialog).

test.use({
    seedSql: seedShowSql({
        beats: 16,
        pageStarts: [1],
        measureStarts: [1, 5, 9, 13],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [[[1, 400, 300]], [[1, 500, 300]]],
    }),
});

test.beforeEach(async ({ show }) => {
    await expectCanvasMatchesShow(show);
});

test("a toast's action works over an open modal, and the modal stays open", async ({
    show,
    touchScreen,
}) => {
    const { page } = show;
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("combobox");
    await expect(palette).toBeVisible();
    await expect
        .poll(() => page.evaluate(() => document.body.style.pointerEvents))
        .toBe("none");

    await page.evaluate(() => {
        const w = window as unknown as {
            __testToast: (message: string, options: unknown) => void;
            __toastActionRan?: number;
        };
        w.__toastActionRan = 0;
        w.__testToast("Exported", {
            duration: Infinity,
            action: {
                label: "Save file",
                onClick: () => {
                    w.__toastActionRan = (w.__toastActionRan ?? 0) + 1;
                },
            },
        });
    });
    const action = page.getByRole("button", { name: "Save file" });
    await expect(action).toBeVisible();

    if (touchScreen) {
        // The toast moves to the bottom when a modal opens: tap where it has settled
        let box = await action.boundingBox();
        await expect
            .poll(async () => {
                const next = await action.boundingBox();
                const still =
                    !!box && !!next && box.x === next.x && box.y === next.y;
                box = next;
                return still;
            })
            .toBe(true);
        if (!box) throw new Error("The toast's action has no box");
        await tap(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
    } else {
        await action.click();
    }

    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (window as unknown as { __toastActionRan?: number })
                        .__toastActionRan,
            ),
        )
        .toBe(1);
    await expect(palette).toBeVisible();
});
