import { test, expect } from "../fixtures.mjs";
import { openSettings } from "../app.mjs";

// Settings › Keyboard shortcuts, key search (#1495): the keyboard button in the
// search field waits for a key, and the list becomes every action on it, in
// any scope. Escape leaves key search and Settings stays open.

test("pressing a key in key search lists every action on it, and Escape leaves key search with Settings still open", async ({
    show,
}) => {
    const settings = await openSettings(show.page, "Keyboard shortcuts");
    const rows = settings.locator("[data-shortcut-row]");
    const record = settings.locator("[data-key-search-record]");
    // Key search's live region: what it's waiting for, or the key it lists
    const status = settings.locator("[data-key-search-status]");
    const all = await rows.count();
    // The nudge sizes are folded: only the plain arrows' rows show
    await expect(
        settings.getByRole("button", { name: "More nudge sizes (20)" }),
    ).toHaveAttribute("aria-expanded", "false");

    await record.click();
    await expect(status).toContainText("Press a key");
    await settings.keyboard.press("ArrowUp");

    // The marchers' nudge, and the Edit field mode's line nudge: two scopes
    await expect(rows).toHaveCount(2);
    await expect(
        settings.locator('[data-shortcut-row="moveSelectedMarchersUp"]'),
    ).toContainText("Nudge up");
    await expect(
        settings.locator('[data-shortcut-row="fieldEditNudgeUp"]'),
    ).toBeVisible();
    await expect(status).toContainText("Shortcuts on");

    // A key with a modifier reaches into the folded nudge sizes
    await record.click();
    await settings.keyboard.press("Shift+ArrowUp");
    await expect(
        settings.locator('[data-shortcut-row="moveSelectedMarchersUpFine"]'),
    ).toBeVisible();

    // A key nothing uses says so
    await record.click();
    await settings.keyboard.press("Alt+Shift+F9");
    await expect(rows).toHaveCount(0);
    await expect(settings.getByText("Nothing is bound to")).toBeVisible();

    // Escape leaves a listed key, then one more leaves a waiting search; the
    // section is still open behind both
    await settings.keyboard.press("Escape");
    await expect(rows).toHaveCount(all);
    await expect(
        settings.getByRole("searchbox", { name: "Search shortcuts" }),
    ).toBeFocused();
    await record.click();
    await settings.keyboard.press("Escape");
    await expect(status).toBeEmpty();
    await expect(record).toHaveAttribute("aria-pressed", "false");
    await expect(
        settings.getByRole("heading", { name: "Keyboard shortcuts", level: 1 }),
    ).toBeVisible();

    // Nothing was saved: looking a key up records no shortcut
    await settings.getByRole("radio", { name: "Changed" }).click();
    await expect(settings.getByText("No shortcuts changed yet")).toBeVisible();
});
