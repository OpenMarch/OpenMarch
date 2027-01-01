import { test, expect, type Show } from "../fixtures.mjs";
import type { Page } from "@playwright/test";
import {
    clearSelection,
    openFieldMenuOn,
    selectedDrillNumbers,
    showAnimate,
    showWorkspaceMode,
    toolbarTabNames,
    touchLayout,
    waitForField,
    waitForIdle,
    waitForSettledField,
    pickWho as pickWhoIn,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";
import { addFilter, addLines, addMenu } from "../cueAdd.mjs";

// The toolbar's who button and cue tabs: pick who, choose what, and the timeline says when. The
// field previews a choice while it's pointed at or typed; nothing is saved until it's chosen.
//
// Six guard and four trumpets over three pages of 8 counts.
const GUARD = [1, 2, 3, 4, 5, 6];
const TRUMPETS = [7, 8, 9, 10];
const at = (dy: number): SeedPosition[] => [
    ...GUARD.map((id): SeedPosition => [id, 480 + id * 50, 330 + dy]),
    ...TRUMPETS.map((id): SeedPosition => [id, 230 + id * 50, 250 + dy]),
];
test.use({
    seedSql: [
        ...seedShowSql({
            beats: 32,
            measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
            pageStarts: [1, 9, 17],
            marchers: [
                ...GUARD.map((id) => ({
                    id,
                    section: "Color Guard",
                    prefix: "G",
                    order: id,
                })),
                ...TRUMPETS.map((id) => ({
                    id,
                    section: "Trumpet",
                    prefix: "T",
                    order: id - 6,
                })),
            ],
            positions: [at(0), at(20), at(40), at(60)],
        }),
        "UPDATE pages SET notes = '<p>Silks up on 5</p>' WHERE id = 1",
    ],
});

type CueRow = {
    type: string;
    beat_id: number;
    value: string;
    length: number | null;
    transition: number | null;
    who: string;
};
const cues = (show: Show) =>
    show.query<CueRow>(
        `SELECT type, beat_id, value, length, transition,
            (SELECT group_concat(marcher_id) FROM
                (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c ORDER BY id`,
    );
const chip = (page: Page, key: string) => page.getByTestId(`cue-chip-${key}`);
const shot = (page: Page, name: string) =>
    page.screenshot({ path: test.info().outputPath(`${name}.png`) });

/** Picks a group in the who panel (in the touch layout, in its Select tab) */
const pickWho = (page: Page, name: string, add = false) =>
    pickWhoIn(page, name, { add });
/** Opens the field's menu on a marcher: a right-click, or a long press on a touch screen */
const openFieldMenu = openFieldMenuOn;
/**
 * Who is selected, as the toolbar says it: on the who button with a mouse; the touch layout has
 * no who button, and the open cue tab's line names them
 */
const whoSaid = (page: Page) =>
    page.getByTestId(touchLayout() ? "cue-who" : "who-button");
/** Opens a cue tab: they are Animate's, so the mode shows first */
async function openTab(page: Page, name: string) {
    await showAnimate(page);
    await page.getByRole("tab", { name, exact: true }).click();
}
const tabNames = toolbarTabNames;

test.beforeEach(async ({ show }) => {
    await waitForSettledField(show.page);
});

test("who, then what: a section picked in the who panel takes rifles at the playhead, in one undo step", async ({
    show,
}) => {
    const { page } = show;
    await openTab(page, "Equipment");
    // Nobody selected: no choices yet, only Add and how to start (UI-41)
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await expect(page.getByTestId("cue-start-hint")).toBeVisible();
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(6);
    await expect(whoSaid(page)).toContainText("Color Guard");

    await chip(page, "rifle").click();
    await expect.poll(() => cues(show)).toHaveLength(1);
    const [cue] = await cues(show);
    expect(cue).toMatchObject({
        type: "equipment",
        value: "builtin:equipment.rifle",
        length: null,
        who: "1,2,3,4,5,6",
    });
    // The new cue is picked and the line is its own: its name changes what it is
    await expect(page.getByTestId("cue-settings")).toHaveAttribute(
        "data-editing",
        "true",
    );
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await expect(page.getByTestId("cue-settings-what")).toHaveText("Rifle");
    await page.getByTestId("cue-settings-what").click();
    await page.getByTestId("cue-what-sabre").click();
    await expect
        .poll(async () => (await cues(show)).map((c) => c.value))
        .toEqual(["builtin:equipment.sabre"]);
    await shot(page, "equipment");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(async () => (await cues(show)).map((c) => c.value))
        .toEqual(["builtin:equipment.rifle"]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => cues(show)).toEqual([]);
});

test("a turn typed in the add menu previews on the field, and Enter saves it", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet");
    await openTab(page, "Facing");
    // Add lists what they can do on the playhead's count; its box reads a name with counts
    await page.getByTestId("cue-add-button").click();
    await expect(addMenu(page)).toBeVisible();
    const box = addFilter(page);
    // With a keyboard the box is ready to type in. On a touch screen it waits for a tap: focus
    // would raise the on-screen keyboard over the menu's lines
    if (touchLayout()) {
        await expect(box).not.toBeFocused();
        await box.click();
    }
    await expect(box).toBeFocused();
    await box.fill("back 4");
    expect(await addLines(page)).toEqual([["back", "Back · takes 4 counts"]]);
    await shot(page, "typing");
    // Only previewed so far
    expect(await cues(show)).toEqual([]);
    await box.press("Enter");
    await expect.poll(() => cues(show)).toHaveLength(1);
    expect((await cues(show))[0]).toMatchObject({
        type: "facing",
        value: "builtin:facing.back",
        transition: 5,
        who: "7,8,9,10",
    });
    // The turn's counts are beside it
    const turn = page.getByTestId("cue-settings-turn");
    await expect(turn).toHaveValue("4");
    await turn.fill("2");
    await turn.press("Enter");
    await expect.poll(async () => (await cues(show))[0]?.transition).toBe(3);
    await shot(page, "facing");
});

test("pointing at a choice saves nothing", async ({ show }) => {
    const { page } = show;
    await pickWho(page, "Trumpet");
    await openTab(page, "Facing");
    await chip(page, "side2").hover();
    await waitForIdle(page);
    await shot(page, "hover");
    expect(await cues(show)).toEqual([]);
});

test("a picked cue is the one being changed while the playhead is on its counts; let go of, a choice adds another cue", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard");
    await openTab(page, "Equipment");
    await chip(page, "flag").click();
    await expect.poll(() => cues(show)).toHaveLength(1);
    const first = (await cues(show))[0]!;
    await page.keyboard.press("g");
    await page.getByTestId("timeline-go-to").fill("m5");
    await page.getByTestId("timeline-go-to").press("Enter");
    // The flags last from their count on, so the playhead is still on the cue's counts: it
    // is the cue being changed, wherever in it the playhead is (UI-43)
    await expect(page.getByTestId("cue-settings")).toHaveAttribute(
        "data-editing",
        "true",
    );
    // The line is the picked cue's: Escape lets go of it, and the choices are back
    await expect(page.getByTestId("cue-chips")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("cue-settings")).toHaveCount(0);
    await expect(chip(page, "flag")).toHaveAttribute("aria-pressed", "true");
    await chip(page, "rifle").click();
    await expect.poll(() => cues(show)).toHaveLength(2);
    expect((await cues(show))[0]).toEqual(first);
    await expect(page.getByTestId("cue-settings-what")).toHaveText("Rifle");
    await waitForIdle(page);
    await shot(page, "second-cue");
});

test("the who panel adds with Shift, finds by search, and clears", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Trumpet");
    await pickWho(page, "Color Guard", true);
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(10);
    await shot(page, "who");
    if (touchLayout()) {
        // The touch layout's who panel is the Select tab: every group is listed to tap, so it
        // has no search, and a tap on a group replaces the selection
        await pickWho(page, "Trumpet");
    } else {
        await page.getByTestId("who-search").fill("trump");
        await page.getByTestId("who-search").press("Enter");
    }
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(4);
    // The who button's ✕; on a touch screen, a tap on empty field
    await clearSelection(page);
});

test("what the inspector held is on the field's line, the Alignment tab and the page button", async ({
    show,
}) => {
    const { page } = show;
    const touch = touchLayout();
    if (touch) {
        // Write on a tablet keeps its Inspector, docked at the side. Animate has none on any
        // layout (UI-43): what it held is where the mouse layout has it
        await expect(page.locator("#inspector-dock")).toBeVisible();
        await showAnimate(page);
    }
    await expect(page.locator("#inspector-dock")).toHaveCount(0);
    await expect(page.getByTestId("selection-readout")).toHaveCount(0);
    await pickWho(page, "Trumpet");
    await expect(page.getByTestId("selection-readout")).toHaveAttribute(
        "data-drill-numbers",
        "T1,T2,T3,T4",
    );
    if (!touch) {
        // Arranging is Write's, on its Alignment tab
        await expect(page.getByTestId("arrange-bar")).toBeVisible();
        await expect(
            page.getByRole("textbox", { name: "Rotation" }),
        ).toBeVisible();
    }
    await shot(page, "alignment");
    await page.getByTestId("selection-readout").click();
    await expect(page.getByTestId("selection-details")).toContainText(
        "4 Marchers",
    );
    await shot(page, "details");
    await page.keyboard.press("Escape");

    await page
        .getByRole("button", { name: "Page 1", exact: true })
        .and(page.locator("[data-timeline-range-page]"))
        .click();
    await expect(page.getByTestId("page-has-notes")).toBeVisible();
    await page.getByTestId("page-details").click();
    await expect(page.getByTestId("page-details-panel")).toContainText(
        "Silks up on 5",
    );
    await shot(page, "page-details");
});

test("Write has the placing tabs and Animate the cue tabs, each keeping its open tab; Preview goes back to the mode it came from", async ({
    show,
}) => {
    const { page } = show;
    const selected = (name: string) =>
        expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute(
            "aria-selected",
            "true",
        );
    expect(await tabNames(page)).toEqual([
        "File",
        "Alignment",
        "Shapes",
        "Paths",
    ]);
    await selected("Alignment");
    await page.getByRole("tab", { name: "Shapes", exact: true }).click();

    await showAnimate(page);
    // The motion tabs first, and Animate opens on the first of them (UI-36)
    expect(await tabNames(page)).toEqual([
        "Position",
        "Posture",
        "Facing",
        "Equipment",
        "Visible",
    ]);
    await selected("Position");
    // Who, before what: the who button, or the touch layout's Select tab
    await expect(
        touchLayout()
            ? page.getByRole("tab", { name: "Select", exact: true })
            : page.getByTestId("who-button"),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Facing", exact: true }).click();
    await shot(page, "animate");

    await showWorkspaceMode(page, "write");
    await selected("Shapes");
    await showAnimate(page);
    await selected("Facing");

    // Preview from Animate: its key and Escape both come back to Animate
    await page.keyboard.press("Alt+p");
    await expect(page.getByTestId("workspace-view-preview")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("workspace-view-animate")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await selected("Facing");
    // The modes' own keys
    await page.keyboard.press("Alt+w");
    await selected("Shapes");
    await page.keyboard.press("Alt+a");
    await selected("Facing");
});

test("the right-click menu opens a tab with its add menu ready to type, and Enter sets it", async ({
    show,
}) => {
    const { page } = show;
    await pickWho(page, "Color Guard");
    await expect.poll(() => selectedDrillNumbers(page)).toHaveLength(6);
    // Write has no cue tab: the entry shows Animate, then the tab
    expect(await tabNames(page)).toEqual([
        "File",
        "Alignment",
        "Shapes",
        "Paths",
    ]);
    await openFieldMenu(page, "G3");
    await shot(page, "menu");
    if (touchLayout()) {
        // A long press's menu has the items themselves, by family, to tap: nothing to type
        await page.getByTestId("field-menu-equipment").click();
        await page.getByTestId("field-menu-equipment-guard").click();
        await page.getByTestId("field-menu-equipmentRifle").click();
    } else {
        await page.getByTestId("field-menu-tab-equipment").click();
        await expect(
            page.getByTestId("workspace-view-animate"),
        ).toHaveAttribute("aria-checked", "true");
        await expect(addMenu(page)).toBeVisible();
        await expect(addFilter(page)).toBeFocused();
        await page.keyboard.type("rifle");
        await page.keyboard.press("Enter");
    }
    await expect
        .poll(async () => (await cues(show)).map((c) => [c.value, c.who]))
        .toEqual([["builtin:equipment.rifle", "1,2,3,4,5,6"]]);
});

for (const [width, height] of [
    [1600, 1000],
    [1100, 720],
    [800, 640],
] as const)
    test(`the toolbar fits a ${width} px window`, async ({ show }) => {
        const { page } = show;
        await page.setViewportSize({ width, height });
        await waitForField(page);
        await pickWho(page, "Color Guard");
        await openTab(page, "Equipment");
        // The cue's settings join the row: the field below doesn't move
        const fieldTop = async () =>
            (await page.locator("#sidebar-launcher-props").boundingBox())!.y;
        const before = await fieldTop();
        await chip(page, "flag").click();
        await expect(page.getByTestId("cue-settings")).toBeVisible();
        await waitForIdle(page);
        expect(await fieldTop()).toBe(before);
        await shot(page, `narrow-${width}`);
        // The touch layout has no who button: its Select tab is in the tab row
        const inRow = touchLayout()
            ? ["cue-settings-delete", "toolbar-equipment-tab"]
            : ["cue-settings-delete", "who-button", "open-view3d"];
        for (const id of inRow) {
            const box = await page.getByTestId(id).boundingBox();
            if (id === "open-view3d" && !box) continue;
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        }
        // What doesn't fit is left out of the row, and More… lists everything (UI-41). The
        // line is the picked cue's until it is let go of
        if (width >= 1600) return;
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("cue-settings")).toHaveCount(0);
        const more = page.getByTestId("cue-add-button");
        await expect(more).toHaveText("More…");
        const box = (await more.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await more.click();
        await expect(addMenu(page)).toBeVisible();
        await shot(page, `more-${width}`);
        await addFilter(page).fill("trumpet");
        await page.keyboard.press("Enter");
        await expect
            .poll(async () => (await cues(show)).map((c) => c.value))
            .toEqual(["builtin:equipment.trumpet"]);
        await expect(page.getByTestId("cue-settings-what")).toHaveText(
            "Trumpet",
        );
    });
