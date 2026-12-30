import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    longPress,
    readField,
    selectedDrillNumbers,
    tap,
    waitForField,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// The field menu's Select submenu (#1359), in the touch layout (with a mouse the toolbar's who
// button has these lists, and Select same section is in the menu itself: the last test): Select same section from one performer, the Select
// tab's Section, Family and Tag lists (Shift adds), and Holding, which took over from "Select by
// equipment". Entries are found by their role and name, as a screen reader or the keyboard reaches
// them; the selection is read from the field (`window.fieldTest`).
//
// Two trumpets, a flute and two guard. G1 holds a rifle from the first count on; G2 keeps the
// guard's own flag.
test.use({
    touchScreen: true,
    seedSql: [
        ...seedShowSql({
            beats: 32,
            measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
            pageStarts: [1, 9, 17],
            marchers: [
                { id: 1, section: "Trumpet", prefix: "T", order: 1 },
                { id: 2, section: "Trumpet", prefix: "T", order: 2 },
                { id: 3, section: "Flute", prefix: "F", order: 1 },
                { id: 4, section: "Color Guard", prefix: "G", order: 1 },
                { id: 5, section: "Color Guard", prefix: "G", order: 2 },
            ],
            positions: Array.from({ length: 4 }, (): SeedPosition[] => [
                [1, 400, 300],
                [2, 450, 300],
                [3, 500, 300],
                [4, 550, 300],
                [5, 600, 300],
            ]),
        }),
        `INSERT INTO cues (id, type, beat_id, value, length, label)
         VALUES (1, 'equipment', 1, 'builtin:equipment.rifle', NULL, 'G1')`,
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (1, 4)",
    ],
});

/** The open field menu. Its own role has no name (its anchor is hidden), so by its test id */
const menu = (page: Page) => page.getByTestId("field-menu");
/** A menu entry or submenu trigger, by its name */
const entry = (page: Page, name: string) =>
    page.getByRole("menuitem", { name, exact: true });
/** An open submenu, named by the entry that opened it */
const submenu = (page: Page, name: string) =>
    page.getByRole("menu", { name, exact: true });

async function rightClickMarcher(page: Page, drillNumber: string) {
    const marcher = (await drawnMarchers(page)).find(
        (m) => m.drillNumber === drillNumber,
    )!;
    await page.mouse.click(marcher.screen.x, marcher.screen.y, {
        button: "right",
    });
    await expect(menu(page)).toBeVisible();
}

/** Right-clicks empty field, well clear of the performers, from where T1 is drawn */
async function rightClickEmptyField(page: Page) {
    const t1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T1")!;
    const { zoom } = (await readField(page)).viewport;
    await page.mouse.click(t1.screen.x, t1.screen.y - 100 * zoom, {
        button: "right",
    });
    await expect(menu(page)).toBeVisible();
}

/** Opens Select › and then each submenu in `path`, by the names of their entries */
async function openSelect(page: Page, ...path: string[]) {
    for (const name of ["Select", ...path]) {
        await entry(page, name).hover();
        await expect(submenu(page, name)).toBeVisible();
    }
}

/** Presses the down arrow, one entry at a time, until `target` has the keyboard's focus */
async function arrowDownTo(page: Page, target: Locator) {
    const focused = () =>
        page.evaluate(() => document.activeElement?.textContent ?? "");
    for (let i = 0; i < 40; i++) {
        if (await target.evaluate((el) => el === document.activeElement))
            return;
        const before = await focused();
        await page.keyboard.press("ArrowDown");
        await expect.poll(focused).not.toBe(before);
    }
    await expect(target).toBeFocused();
}

test("Select › Select same section from one trumpet selects every trumpet; Section and Family pick by the Select tab's lists, Shift adding", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);

    // Right-clicking T1 selects it; Select same section takes in the other trumpet
    await rightClickMarcher(page, "T1");
    await openSelect(page);
    await entry(page, "Select same section").click();
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T1", "T2"]);

    // Shift-click a section adds it to the selection, as Shift does in the Select tab
    await rightClickMarcher(page, "T1");
    await openSelect(page, "Section");
    await submenu(page, "Section")
        .getByRole("menuitem", { name: "Flute" })
        .click({ modifiers: ["Shift"] });
    await expect
        .poll(() => selectedDrillNumbers(page))
        .toEqual(["F1", "T1", "T2"]);

    // Family lists only the families with performers (#1384); a plain click replaces: the guard
    await rightClickMarcher(page, "T1");
    await openSelect(page, "Family");
    await expect(submenu(page, "Family").getByRole("menuitem")).toHaveText([
        "Woodwind",
        "Brass",
        "Guard",
    ]);
    await submenu(page, "Family")
        .getByRole("menuitem", { name: "Guard" })
        .click();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G1", "G2"]);
});

test("from the keyboard: Shift+F10, the arrows to Select › Section, Enter picks a section and Shift+Enter adds a family", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);
    await clickMarcher(page, "T1");

    /** The arrows to the entry `name`, then the right arrow into its submenu: `first` has the focus */
    const into = async (name: string, first: Locator) => {
        await arrowDownTo(page, entry(page, name));
        await page.keyboard.press("ArrowRight");
        await expect(submenu(page, name)).toBeVisible();
        await expect(first).toBeFocused();
    };

    // The keyboard's right-click opens the menu; the arrows reach Select › Section › Flute
    await page.keyboard.press("Shift+F10");
    await expect(menu(page)).toBeVisible();
    await into("Select", entry(page, "Select same section"));
    await into("Section", entry(page, "Flute"));
    await page.keyboard.press("Enter");
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["F1"]);

    // Shift+Enter adds, as Shift-click does: Select › Family › Brass
    await page.keyboard.press("Shift+F10");
    await expect(menu(page)).toBeVisible();
    await into("Select", entry(page, "Select same section"));
    await into("Family", entry(page, "Woodwind"));
    await arrowDownTo(page, entry(page, "Brass"));
    await page.keyboard.press("Shift+Enter");
    await expect(menu(page)).toBeHidden();
    await expect
        .poll(() => selectedDrillNumbers(page))
        .toEqual(["F1", "T1", "T2"]);
});

test("Select › Holding selects who holds a rifle at the playhead; Select same section says why it can't run with nobody selected", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await goTo(page, "m2");
    await waitForIdle(page);

    // Nobody selected: Select same section is there, greyed out, saying why
    await rightClickEmptyField(page);
    await openSelect(page);
    const same = entry(page, "Select same section");
    await expect(same).toHaveAttribute("aria-disabled", "true");
    await same.hover();
    await expect(
        page.getByRole("tooltip", { name: "Select a performer first" }),
    ).toBeVisible();

    // Holding › Guard equipment › Select Rifles: only G1 holds one
    await openSelect(page, "Holding", "Guard equipment");
    await entry(page, "Select Rifles").click();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G1"]);

    // The Equipment submenu is still beside Facing, and no longer offers selecting
    await clickMarcher(page, "T1");
    await rightClickMarcher(page, "T1");
    await expect(entry(page, "Equipment")).toBeVisible();
    await expect(entry(page, "Holding")).toBeHidden();
});

test("on a tablet, a long press on a trumpet opens the menu, and tapping Select, then Select same section, selects every trumpet", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await waitForIdle(page);
    const t1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T1")!;
    await longPress(page, t1.screen);
    await expect(menu(page)).toBeVisible();
    /** A finger's tap on the middle of the entry named `name`: no pointer glides there first */
    const tapEntry = async (name: string) => {
        const box = (await entry(page, name).boundingBox())!;
        await tap(page, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
    };
    await tapEntry("Select");
    await expect(submenu(page, "Select")).toBeVisible();
    await tapEntry("Select same section");
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["T1", "T2"]);
});

/**
 * Opens the menu on empty field at 900 px across, as in the sims that found #1361: in the
 * 1600 px window Select › Holding › Guard equipment has no room on the right and opens to the
 * left, over the Select submenu. Each submenu opens by `open`, a hover or a finger's tap.
 */
async function openGuardEquipmentOnTheLeft(
    page: Page,
    open: (target: Locator) => Promise<void>,
) {
    const t1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "T1")!;
    const { zoom } = (await readField(page)).viewport;
    await page.mouse.click(900, t1.screen.y - 100 * zoom, { button: "right" });
    await expect(menu(page)).toBeVisible();
    for (const name of ["Select", "Holding", "Guard equipment"]) {
        await open(entry(page, name));
        await expect(submenu(page, name)).toBeVisible();
    }
    // It did open to the left of the Holding submenu that opened it
    const holding = (await submenu(page, "Holding").boundingBox())!;
    const guard = (await submenu(page, "Guard equipment").boundingBox())!;
    // (they overlap by a pixel and a fraction: the touch layout's wider rows land on part pixels)
    expect(guard.x + guard.width).toBeLessThanOrEqual(holding.x + 2);
}

/** The middle of an entry, in viewport pixels */
async function middleOf(target: Locator) {
    const box = (await target.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("a click straight onto an entry of a submenu that opened to the left runs it, with no hover on the entry first (#1361)", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await goTo(page, "m2");
    await waitForIdle(page);

    await openGuardEquipmentOnTheLeft(page, (target) => target.hover());
    // The pointer jumps from Guard equipment onto Select Rifles in one move and presses there
    const rifles = await middleOf(entry(page, "Select Rifles"));
    await page.mouse.click(rifles.x, rifles.y);
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G1"]);
});

test("on a tablet, a tap on an entry of a submenu that opened to the left runs it (#1361)", async ({
    show,
}) => {
    const { page } = show;
    await waitForField(page);
    await goTo(page, "m2");
    await waitForIdle(page);

    await openGuardEquipmentOnTheLeft(page, async (target) =>
        tap(page, await middleOf(target)),
    );
    await tap(page, await middleOf(entry(page, "Select Rifles")));
    await expect(menu(page)).toBeHidden();
    await expect.poll(() => selectedDrillNumbers(page)).toEqual(["G1"]);
});

test.describe("with a mouse", () => {
    test.use({ touchScreen: false });

    test("Select same section is one click in the menu; the who button finds who holds a rifle", async ({
        show,
    }) => {
        const { page } = show;
        await waitForField(page);
        await waitForIdle(page);
        await rightClickMarcher(page, "T1");
        await expect(page.getByTestId("field-menu-select")).toHaveCount(0);
        await entry(page, "Select same section").click();
        await expect
            .poll(() => selectedDrillNumbers(page))
            .toEqual(["T1", "T2"]);

        // The who button has whoever holds a rifle at the playhead
        await page.getByTestId("who-button").click();
        await page
            .getByTestId("who-panel")
            .getByRole("button", { name: /^Rifles/ })
            .click({ modifiers: ["Shift"] });
        await expect
            .poll(() => selectedDrillNumbers(page))
            .toEqual(["G1", "T1", "T2"]);
    });
});
