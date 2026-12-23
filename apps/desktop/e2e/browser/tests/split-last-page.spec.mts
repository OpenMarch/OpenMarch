import { test, expect } from "../fixtures.mjs";
import { selectPage, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

// Two pages of 8 counts
const at = (y: number) => [[1, 500, y] as const];
test.use({
    seedSql: seedShowSql({
        beats: 24,
        pageStarts: [1, 9],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [at(300), at(340), at(380)],
    }),
});

// The new page was drawn with the old page's count (#1225)
test("splitting the last page draws each half at its length", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 2");
    const counts = page.locator("#edit-page-form");
    await expect(counts).toContainText("Counts8");
    await page.getByRole("button", { name: "Split page" }).click();
    await expect
        .poll(() => show.query("SELECT last_page_counts AS n FROM utility"))
        .toEqual([{ n: 4 }]);
    await waitForIdle(page, 500);
    // Page 2 is beats 9 to 12 now, and the new page 2A beats 13 to 16
    const box = (name: string) =>
        page.locator(`[data-timeline-range-page][aria-label="${name}"]`);
    await expect(box("Page 2")).toHaveAttribute(
        "data-timeline-range-end",
        "12",
    );
    await expect(box("Page 2A")).toHaveAttribute(
        "data-timeline-range-end",
        "16",
    );
});
