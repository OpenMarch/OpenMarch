import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    canvasScale,
    expectCanvasMatchesShow,
    selectPage,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";
import type { Query } from "../fixtures.mjs";

// Buttons registered as commands, with no default key (fork #1500, parts 1
// and 2): the command palette lists them under the button's name and running
// one does what the button does.

const PAGE_0: SeedPosition[] = [
    [1, 503, 304],
    [2, 603, 354],
];

test.use({
    seedSql: seedShowSql({
        beats: 16,
        pageStarts: [],
        measureStarts: [1, 5, 9, 13],
        marchers: PAGE_0.map(([id]) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [PAGE_0],
    }),
});

test.beforeEach(async ({ show }) => {
    await expectCanvasMatchesShow(show);
    await waitForIdle(show.page);
});

/** Opens the palette, searches for `name` and runs the command of that name. */
async function runFromPalette(page: Page, name: string) {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder("Search commands…").fill(name);
    const option = page.getByRole("option", { name }).first();
    await expect(option).toBeVisible();
    await expect(option).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page.getByPlaceholder("Search commands…")).toHaveCount(0);
}

test("the palette zooms the field in, out and back, as the zoom box's buttons do", async ({
    show,
}) => {
    const { page } = show;
    const reset = page.getByTestId("field-zoom-reset");
    await expect(reset).toHaveText("100%");
    const base = await canvasScale(page);

    await runFromPalette(page, "Zoom the field in");
    await expect(reset).toHaveText("120%");
    expect(await canvasScale(page)).toBeCloseTo(base * 1.2, 5);

    // The button does the same step
    await page.getByTestId("field-zoom-in").click();
    await expect(reset).toHaveText("144%");

    await runFromPalette(page, "Zoom the field out");
    await expect(reset).toHaveText("120%");

    await runFromPalette(page, "Reset field zoom and center");
    await expect(reset).toHaveText("100%");
    await expect.poll(() => canvasScale(page)).toBeCloseTo(base, 5);
});

test("the palette opens a sidebar panel and switches the toolbar's tab", async ({
    show,
}) => {
    const { page } = show;
    await runFromPalette(page, "Marchers panel");
    await expect(page.getByRole("heading", { name: "Marchers" })).toBeVisible();
    // Again closes it, as the button does
    await runFromPalette(page, "Marchers panel");
    await expect(page.getByRole("heading", { name: "Marchers" })).toHaveCount(
        0,
    );

    await expect(page.getByRole("tab", { name: "Alignment" })).toHaveAttribute(
        "aria-selected",
        "true",
    );
    await runFromPalette(page, "Select tab");
    await expect(page.getByRole("tab", { name: "Select" })).toHaveAttribute(
        "aria-selected",
        "true",
    );
});

test.describe("with keys of the user's own", () => {
    test.use({
        initScript: `localStorage.setItem("openmarch:shortcutOverrides", ${JSON.stringify(
            JSON.stringify({
                fieldZoomIn: ["Alt+Shift+I"],
                sidebarMarchers: ["Alt+Shift+M"],
                toolbarTabSelect: ["Alt+Shift+L"],
                toolbarTabAlignment: ["Alt+Shift+A"],
            }),
        )});`,
    });

    test("the key runs the command, and the button's tooltip shows it", async ({
        show,
    }) => {
        const { page } = show;
        const reset = page.getByTestId("field-zoom-reset");
        await expect(reset).toHaveText("100%");
        await page.keyboard.press("Alt+Shift+I");
        await expect(reset).toHaveText("120%");

        await page.getByTestId("field-zoom-in").hover();
        const tip = page.getByRole("tooltip");
        await expect(tip).toContainText("Zoom the field in");
        await expect(tip.locator(".shortcut-key").first()).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("zoom-tip.png") });
        await page.mouse.move(400, 400);

        await page.keyboard.press("Alt+Shift+M");
        await expect(
            page.getByRole("heading", { name: "Marchers" }),
        ).toBeVisible();
        await page.keyboard.press("Alt+Shift+M");
        await expect(
            page.getByRole("heading", { name: "Marchers" }),
        ).toHaveCount(0);

        await page.keyboard.press("Alt+Shift+L");
        await expect(page.getByRole("tab", { name: "Select" })).toHaveAttribute(
            "aria-selected",
            "true",
        );
        // A tab with a key is still drawn as the selected one: its underline shows
        const selected = page.getByRole("tab", { name: "Select" });
        await expect(selected).toHaveAttribute("data-state", "active");
        await expect(selected.locator("div").last()).toHaveCSS("opacity", "1");
        await expect(
            page.getByRole("tab", { name: "Alignment" }).locator("div").last(),
        ).toHaveCSS("opacity", "0");
        await page.screenshot({
            path: test.info().outputPath("tab-bound-active.png"),
        });
        await page.getByRole("tab", { name: "Select" }).hover();
        await expect(page.getByRole("tooltip")).toContainText("Select");
        await page.screenshot({ path: test.info().outputPath("tab-tip.png") });

        await page.keyboard.press("ControlOrMeta+k");
        await page.getByPlaceholder("Search commands…").fill("panel");
        await expect(
            page.getByRole("option", { name: "Marchers panel" }),
        ).toBeVisible();
        await page.screenshot({ path: test.info().outputPath("palette.png") });
    });
});

// Part 2: the page commands act on the selected page, and the selection edits
// that take a number ask for it in the command bar.
test.describe("page and selection-edit commands", () => {
    const AT: SeedPosition[] = [
        [1, 503, 304],
        [2, 603, 354],
    ];
    test.use({
        seedSql: seedShowSql({
            beats: 24,
            pageStarts: [1, 9],
            measureStarts: [1, 5, 9, 13, 17, 21],
            marchers: AT.map(([id]) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [AT, AT, AT],
        }),
    });

    /** The page flags' start beats. */
    const pageStarts = async (show: { query: Query }) =>
        (
            await show.query<{ start_beat: number }>(
                "SELECT start_beat FROM pages ORDER BY start_beat",
            )
        ).map((r) => r.start_beat);

    test("the palette splits and deletes the selected page, and not the first page", async ({
        show,
    }) => {
        const { page } = show;
        expect(await pageStarts(show)).toEqual([0, 1, 9]);

        // The show opens on its first page: nothing to split or delete, and it says why
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByPlaceholder("Search commands…").fill("Delete page");
        const off = page.getByRole("option", { name: "Delete page" }).first();
        await expect(off).toBeVisible();
        await expect(off).toContainText(
            "Not on the first page, the start of the show",
        );
        await page.screenshot({
            path: test.info().outputPath("first-page-reason.png"),
        });
        await page.keyboard.press("Enter");
        await page.keyboard.press("Escape");
        await expect(page.getByPlaceholder("Search commands…")).toHaveCount(0);
        expect(await pageStarts(show)).toEqual([0, 1, 9]);

        await selectPage(show, "Page 1");
        await runFromPalette(page, "Split page");
        await expect.poll(() => pageStarts(show)).toEqual([0, 1, 5, 9]);
        await waitForIdle(page);

        // The Inspector's button does the same to the page it shows
        await selectPage(show, "Page 1");
        await page.getByRole("button", { name: "Split page" }).click();
        await expect.poll(() => pageStarts(show)).toEqual([0, 1, 3, 5, 9]);
        await waitForIdle(page);

        await selectPage(show, "Page 1");
        await runFromPalette(page, "Delete page");
        await expect.poll(() => pageStarts(show)).toHaveLength(4);
    });

    test("the palette asks for a rounding step and sets it", async ({
        show,
    }) => {
        const { page } = show;
        const chip = page.getByRole("button", { name: /^X: / });
        await expect(chip).toHaveText("X: None");

        await runFromPalette(page, "Coordinate rounding: X step");
        const answer = page.getByTestId("docked-command-input");
        await expect(answer).toHaveValue("1");
        await expect(page.getByTestId("docked-command-bar")).toContainText(
            "X step size, in steps",
        );
        await page.screenshot({
            path: test.info().outputPath("rounding-step-bar.png"),
        });
        await answer.fill("0.25");
        await answer.press("Enter");
        await expect(page.getByTestId("docked-command-bar")).toHaveCount(0);
        await expect(chip).toHaveText("X: ¼");
        await expect(page.getByRole("button", { name: /^Y: / })).toHaveText(
            "Y: None",
        );
    });
});
