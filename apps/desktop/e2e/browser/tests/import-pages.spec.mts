// cspell:words filechooser
import { test, expect, type Show } from "../fixtures.mjs";
import { waitForIdle } from "../app.mjs";
import { fourFourShowSql } from "../seed.mjs";

// 4 measures of 4/4 and no pages after home: too few counts for the file below
test.use({ seedSql: fourFourShowSql(4) });

const saved = async (show: Show) => ({
    pages: await show.query(
        `SELECT beats.position AS start, pages.is_subset, pages.notes
         FROM pages INNER JOIN beats ON beats.id = pages.start_beat
         ORDER BY beats.position`,
    ),
    beats: await show.query("SELECT id, duration, position FROM beats"),
    measures: await show.query("SELECT id, start_beat FROM measures"),
    utility: await show.query("SELECT last_page_counts FROM utility"),
});

// #251: a bad row is named and stops the import; the fixed file adds its pages, and one undo
// takes the pages and the counts they needed away
test("imports pages from a CSV file and undoes them in one step", async ({
    show,
}) => {
    const { page } = show;
    const before = await saved(show);
    await page.keyboard.press("ControlOrMeta+k");
    await page
        .getByPlaceholder("Search commands…")
        .fill("Import pages from CSV");
    await page
        .getByRole("option", { name: "Import pages from CSV" })
        .first()
        .click();

    const dialog = page.getByRole("dialog", { name: "Import pages from CSV" });
    const choose = async (text: string) => {
        const chooser = page.waitForEvent("filechooser");
        await dialog.getByRole("button", { name: "Choose CSV file" }).click();
        await (
            await chooser
        ).setFiles({
            name: "pages.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(text),
        });
    };

    await choose("counts,subset\n8,no\n7.5,no\n");
    await expect(dialog.getByRole("alert")).toContainText(
        'Line 3: "7.5" is not a whole number of counts',
    );
    await expect(
        dialog.getByRole("button", { name: "Import", exact: true }),
    ).toBeDisabled();

    await choose("counts,subset,notes\n8,no,Opener\n4,yes,\n16,no,\n");
    await expect(
        dialog.getByRole("row").filter({ hasText: "Opener" }),
    ).toHaveText("18-Opener");
    await expect(dialog.getByRole("cell", { name: "1A" })).toBeVisible();
    expect(await saved(show)).toEqual(before);

    // Two clicks before the button can be drawn off: still one import
    await dialog
        .getByRole("button", { name: "Import 3 pages" })
        .evaluate((button: HTMLElement) => {
            button.click();
            button.click();
        });
    await expect(dialog).toBeHidden();
    const ruler = page.getByTestId("timeline-page-ruler");
    const boxes = ruler.getByRole("button", { name: /^Page / });
    await expect(boxes).toHaveCount(4);
    await expect(
        ruler.getByRole("button", { name: "Page 1A", exact: true }),
    ).toBeVisible();
    const after = await saved(show);
    expect(after.pages.slice(1)).toEqual([
        { start: 1, is_subset: 0, notes: "<p>Opener</p>" },
        { start: 9, is_subset: 1, notes: null },
        { start: 13, is_subset: 0, notes: null },
    ]);
    expect(after.utility).toEqual([{ last_page_counts: 16 }]);
    // Home's count and the 28 the pages need
    expect(after.beats).toHaveLength(29);

    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(boxes).toHaveCount(1);
    expect(await saved(show)).toEqual(before);
});
