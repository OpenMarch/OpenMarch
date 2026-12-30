import type { Locator, Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    longPress,
    tap,
    touchDrag,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// The Position lane (fork #1297): how performers hold what they hold, set for the selection from
// the playhead. A position lasts until the next; a toss is thrown by its number and starts at the
// length that number takes at the tempo there.
//
// Two rifles, a trumpet and a flag at 120 bpm. Measures start every 4 beats: measure 3 starts on beat 9.
const SHOW = seedShowSql({
    beats: 32,
    measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
    pageStarts: [1, 9, 17],
    marchers: [
        { id: 1, section: "Rifle", prefix: "R", order: 1 },
        { id: 2, section: "Rifle", prefix: "R", order: 2 },
        { id: 3, section: "Trumpet", prefix: "T", order: 1 },
        { id: 4, section: "Color Guard", prefix: "G", order: 1 },
    ],
    positions: Array.from({ length: 4 }, (): SeedPosition[] => [
        [1, 400, 300],
        [2, 500, 300],
        [3, 600, 300],
        [4, 700, 300],
    ]),
});
test.use({ seedSql: SHOW });

type SavedCue = {
    beat_id: number;
    value: string;
    settings_json: string;
    length: number | null;
    transition: number | null;
    who: string;
};

const positionCues = (show: Show) =>
    show.query<SavedCue>(
        `SELECT c.beat_id, c.value, c.settings_json, c.length, c.transition,
                (SELECT group_concat(marcher_id) FROM
                    (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE c.type = 'position' ORDER BY c.id`,
    );

const selectRifles = async (page: Page) => {
    await clickMarcher(page, "R1");
    await clickMarcher(page, "R2", { add: true });
};

const palette = async (page: Page, search: string) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill(search);
};

test("a toss placed from the command bar asks its number and starts at its natural length", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await selectRifles(page);

    // Only what the selection's equipment takes is offered: no horn positions for rifles
    await palette(page, "Position: Horns up");
    await expect(
        page.getByRole("option", { name: /^Position: Horns up/ }),
    ).toHaveCount(0);
    await page.getByRole("combobox").fill("Position: Rifle toss");
    await expect(page.getByRole("option").first()).toHaveText(
        /^Position: Rifle toss/,
    );
    await page.keyboard.press("Enter");
    const bar = page.getByTestId("docked-command-bar");
    await expect(bar.locator("label")).toHaveText(/^Toss number/);
    await page.getByTestId("docked-command-input").fill("6");
    await page.keyboard.press("Enter");
    await waitForIdle(page);

    // A six at 120 bpm is in the air for 3 counts: released on beat 9, caught on beat 12
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            {
                beat_id: 9,
                value: "builtin:rifle.toss",
                settings_json: '{"turns":6}',
                length: 3,
                transition: null,
                who: "1,2",
            },
        ]);
    // The first Position cue makes its lane appear, with the new cue picked
    const cue = page.getByTestId("position-lane-cue").first();
    await expect(cue).toHaveText("Toss 6");
    await expect(cue).toHaveClass(/ring-accent/);

    // One undo step
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => positionCues(show)).toEqual([]);
});

test("the field menu's Position submenu lists what fits the selection, and sets a lasting position", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await selectRifles(page);
    const r1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "R1")!;
    await page.mouse.click(r1.screen.x, r1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-position").click();
    const menu = page.getByTestId("field-menu-position-content");
    await expect(menu).toBeVisible();
    await expect(
        menu.getByTestId("field-menu-positionRifleToss"),
    ).toBeVisible();
    await expect(menu.getByTestId("field-menu-positionHornUp")).toHaveCount(0);
    await expect(menu.getByTestId("field-menu-positionFlagToss")).toHaveCount(
        0,
    );
    await menu.getByTestId("field-menu-positionRifleVertical").click();
    await waitForIdle(page);
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            {
                beat_id: 9,
                value: "builtin:rifle.vertical",
                settings_json: "{}",
                length: null,
                transition: null,
                who: "1,2",
            },
        ]);
    await expect(page.getByTestId("position-lane-cue").first()).toHaveText(
        "Vertical",
    );
});

test.describe("with a single toss on beat 9", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 9, 'builtin:rifle.toss', '{"turns":1}', 1, NULL, 'Rifles')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (900, 2)",
        ],
    });

    const saved = async (show: Show) => {
        const [cue] = await positionCues(show);
        return cue && { turns: cue.settings_json, length: cue.length };
    };

    test("its number is typed in its menu, and its natural length follows", async ({
        show,
    }) => {
        const { page } = show;
        const cue = page.getByTestId("position-lane-cue").first();
        await expect(cue).toHaveText("Toss 1");
        await waitForIdle(page);
        await cue.click({ button: "right" });
        const field = page.getByTestId("cue-menu-toss-number");
        await expect(field).toHaveValue("1");
        // Past the rifle's range: kept at its most, a ten, which takes 5 counts at 120 bpm
        await field.fill("12");
        await field.press("Enter");
        await expect
            .poll(() => saved(show))
            .toEqual({ turns: '{"turns":10}', length: 5 });
        await expect(page.getByTestId("cue-menu-toss-number")).toHaveValue(
            "10",
        );
        // The cursor is still in the field: Escape closes the menu
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("cue-menu")).toHaveCount(0);
        await expect(cue).toHaveText("Toss 10");
        // One undo step puts the number and the length back
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => saved(show))
            .toEqual({ turns: '{"turns":1}', length: 1 });
    });

    test("a number typed and left in the field is written when the menu closes", async ({
        show,
    }) => {
        const { page } = show;
        const cue = page.getByTestId("position-lane-cue").first();
        await expect(cue).toHaveText("Toss 1");
        await waitForIdle(page);
        await cue.click({ button: "right" });
        await page.getByTestId("cue-menu-toss-number").fill("4");
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("cue-menu")).toHaveCount(0);
        await expect
            .poll(() => saved(show))
            .toEqual({ turns: '{"turns":4}', length: 2 });
    });

    test("Change to makes it a position, and one undo makes it the toss again", async ({
        show,
    }) => {
        const { page } = show;
        const cue = page.getByTestId("position-lane-cue").first();
        await expect(cue).toHaveText("Toss 1");
        await waitForIdle(page);
        await cue.click({ button: "right" });
        await page.getByTestId("cue-menu-change-to").click();
        const list = page.getByTestId("cue-menu-change-to-content");
        // Only what fits everyone on the cue: rifle values
        await expect(
            list.getByTestId("cue-menu-position-rifle.vertical"),
        ).toBeVisible();
        await expect(
            list.getByTestId("cue-menu-position-flag.toss"),
        ).toHaveCount(0);
        await list.getByTestId("cue-menu-position-rifle.vertical").click();
        await expect
            .poll(async () => (await positionCues(show))[0])
            .toMatchObject({
                value: "builtin:rifle.vertical",
                settings_json: "{}",
                length: null,
            });
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(async () => (await positionCues(show))[0])
            .toMatchObject({
                value: "builtin:rifle.toss",
                settings_json: '{"turns":1}',
                length: 1,
            });
    });

    test("Set toss number… asks inside this toss's range, and refuses the rest", async ({
        show,
    }) => {
        const { page } = show;
        const cue = page.getByTestId("position-lane-cue").first();
        await expect(cue).toHaveText("Toss 1");
        await waitForIdle(page);
        await cue.click();
        await palette(page, "Set toss number");
        await page.keyboard.press("Enter");
        const answer = page.getByTestId("docked-command-input");
        await expect(answer).toHaveValue("1");
        // not a number, and past a rifle's ten: nothing is written and the bar keeps asking
        for (const wrong of ["abc", "12", "2.5"]) {
            await answer.fill(wrong);
            await page.keyboard.press("Enter");
            await waitForIdle(page);
            expect(await saved(show)).toEqual({
                turns: '{"turns":1}',
                length: 1,
            });
            await expect(page.getByTestId("docked-command-bar")).toBeVisible();
        }
        await answer.fill("6");
        await page.keyboard.press("Enter");
        await expect
            .poll(() => saved(show))
            .toEqual({ turns: '{"turns":6}', length: 3 });
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => saved(show))
            .toEqual({ turns: '{"turns":1}', length: 1 });
    });

    test("dragging its end writes the length once, when it's let go", async ({
        show,
    }) => {
        const { page } = show;
        const cue = page.getByTestId("position-lane-cue").first();
        await expect(cue).toBeVisible();
        await waitForIdle(page);
        const box = (await cue.boundingBox())!;
        const perCount = box.width;
        await cue.hover();
        const end = cue.getByTestId("position-lane-cue-end");
        await expect(end).toBeAttached();
        const grip = (await end.boundingBox())!;
        const from = {
            x: grip.x + grip.width / 2,
            y: grip.y + grip.height / 2,
        };
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x + perCount * 2.5, from.y, { steps: 10 });
        // Mid-drag the show is unchanged: each length is a row in the 3D View's bake
        expect((await saved(show))?.length).toBe(1);
        await page.mouse.move(from.x + perCount * 3, from.y, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => (await saved(show))?.length).toBe(4);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(async () => (await saved(show))?.length).toBe(1);
    });
});

test("an empty answer to a new toss's number takes the default, a one", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await selectRifles(page);
    await palette(page, "Position: Rifle toss");
    await page.keyboard.press("Enter");
    const answer = page.getByTestId("docked-command-input");
    await answer.fill("six");
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    expect(await positionCues(show)).toEqual([]);
    await answer.fill("");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            expect.objectContaining({
                beat_id: 9,
                settings_json: '{"turns":1}',
                length: 1,
            }),
        ]);
});

test.describe("with a position for the rifles two counts on, and a lasting one before", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label) VALUES
              (900, 'position', 11, 'builtin:rifle.vertical', '{}', NULL, NULL, 'Rifles'),
              (901, 'position', 5, 'builtin:rifle.leftFlat', '{}', NULL, NULL, 'Rifles')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (900, 2), (901, 1), (901, 2)",
        ],
    });

    test("a six placed there is shortened to the room it has, and says so", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m3");
        await waitForIdle(page);
        await selectRifles(page);
        await palette(page, "Position: Rifle toss");
        await page.keyboard.press("Enter");
        await page.getByTestId("docked-command-input").fill("6");
        await page.keyboard.press("Enter");
        await expect(
            page.getByText(/It takes 3 counts here; shortened to 2 counts/),
        ).toBeVisible();
        await expect
            .poll(async () =>
                (await positionCues(show)).find(
                    (c) => c.value === "builtin:rifle.toss",
                ),
            )
            .toMatchObject({ beat_id: 9, length: 2 });
    });

    test("how long a change takes is set from the cue's menu, and undone in one step", async ({
        show,
    }) => {
        const { page } = show;
        const transitionOf = async () =>
            (
                await show.query<{ transition: number | null }>(
                    "SELECT transition FROM cues WHERE id = 900",
                )
            )[0]?.transition;
        const cue = page.locator(
            '[data-testid="position-lane-cue"][data-cue-id="900"]',
        );
        await expect(cue).toBeVisible();
        await waitForIdle(page);
        await cue.click({ button: "right" });
        await page.getByTestId("cue-menu-change-2").click();
        // two counts before its count: stored as 3, counted with the count it lands on
        await expect.poll(transitionOf).toBe(3);
        await expect(page.getByTestId("position-lane-lead")).toBeVisible();
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(transitionOf).toBe(null);
    });
});

// Found in the app: "Flag pop toss" comes first in the list and holds every word of "Flag toss"
test("the command bar puts the toss typed in full first, not the pop toss", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "G1");
    await palette(page, "Position: Flag toss");
    await expect(page.getByRole("option").first()).toHaveText(
        /^Position: Flag toss/,
    );
    await page.keyboard.press("Enter");
    await page.getByTestId("docked-command-input").fill("2");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            expect.objectContaining({
                value: "builtin:flag.toss",
                settings_json: '{"turns":2}',
                who: "4",
            }),
        ]);
});

// A value with a least length (`CueValue.minLength`): a sabre flourish needs 3 counts
test.describe("with the flag given a sabre", () => {
    const SABRE = [
        ...SHOW,
        `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
         VALUES (800, 'equipment', 1, 'builtin:equipment.sabre', '{}', NULL, NULL, 'G1')`,
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (800, 4)",
    ];
    const placeFlourish = async (page: Page) => {
        await goTo(page, "m3");
        await waitForIdle(page);
        await clickMarcher(page, "G1");
        await palette(page, "Position: Sabre flourish");
        await expect(page.getByRole("option").first()).toHaveText(
            /^Position: Sabre flourish/,
        );
        await page.keyboard.press("Enter");
    };
    const flourishLength = async (show: Show) =>
        (await positionCues(show)).find(
            (c) => c.value === "builtin:sabre.flourish",
        )?.length;

    test.describe("and nothing after", () => {
        test.use({ seedSql: SABRE });

        test("a flourish is placed at its three counts, and its end can't be dragged under them", async ({
            show,
        }) => {
            const { page } = show;
            await placeFlourish(page);
            await expect.poll(() => flourishLength(show)).toBe(3);
            const cue = page.getByTestId("position-lane-cue").first();
            await expect(cue).toHaveText("Flourish");
            await waitForIdle(page);
            const box = (await cue.boundingBox())!;
            const perCount = box.width / 3;
            await cue.hover();
            const grip = (await cue
                .getByTestId("position-lane-cue-end")
                .boundingBox())!;
            const from = {
                x: grip.x + grip.width / 2,
                y: grip.y + grip.height / 2,
            };
            // out two counts, then back past its start: it stops at three
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(from.x + perCount * 2, from.y, { steps: 8 });
            await page.mouse.up();
            await expect.poll(() => flourishLength(show)).toBe(5);
            await waitForIdle(page);
            await cue.hover();
            const wide = (await cue
                .getByTestId("position-lane-cue-end")
                .boundingBox())!;
            await page.mouse.move(wide.x + wide.width / 2, from.y);
            await page.mouse.down();
            await page.mouse.move(box.x - perCount, from.y, { steps: 12 });
            await page.mouse.up();
            await expect.poll(() => flourishLength(show)).toBe(3);
            // and the drop says why it stopped there, in the menu's words
            await expect(
                page.getByText("It needs at least 3 counts to play whole"),
            ).toBeVisible();
            // its menu greys the lengths under three, and says why
            await waitForIdle(page);
            await cue.click({ button: "right" });
            await expect(
                page.getByTestId("cue-menu-momentary-2"),
            ).toHaveAttribute("aria-disabled", "true");
            await expect(
                page.getByTestId("cue-menu-momentary-4"),
            ).not.toHaveAttribute("aria-disabled", "true");
        });
    });

    test.describe("and a position two counts on", () => {
        test.use({
            seedSql: [
                ...SABRE,
                `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
                 VALUES (801, 'position', 11, 'builtin:sabre.vertical', '{}', NULL, NULL, 'G1')`,
                "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (801, 4)",
            ],
        });

        test("a flourish with no room for its three counts isn't placed, and says so", async ({
            show,
        }) => {
            const { page } = show;
            await placeFlourish(page);
            await expect(
                page.getByText(/no room for the 3 counts it needs/),
            ).toBeVisible();
            await waitForIdle(page);
            expect(await flourishLength(show)).toBeUndefined();
        });
    });
});

// Found in the app: a numbered toss chosen in the field menu asks its number in the command bar,
// whose heading is the action's name with its {item} filled in
test("a toss from the field menu asks its number under its own name, and is one undo step", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await selectRifles(page);
    const r1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "R1")!;
    await page.mouse.click(r1.screen.x, r1.screen.y, { button: "right" });
    await page.getByTestId("field-menu-position").click();
    await page
        .getByTestId("field-menu-position-content")
        .getByTestId("field-menu-positionRifleToss")
        .click();
    const bar = page.getByTestId("docked-command-bar");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("Position: Rifle toss");
    await expect(bar.locator("label")).toHaveText(/^Toss number/);
    await page.getByTestId("docked-command-input").fill("6");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => positionCues(show))
        .toEqual([
            expect.objectContaining({
                beat_id: 9,
                value: "builtin:rifle.toss",
                settings_json: '{"turns":6}',
                length: 3,
                who: "1,2",
            }),
        ]);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => positionCues(show)).toEqual([]);
});

// A figure is kept long enough to be drawn once: a cone needs its four counts
test("a cone is placed at four counts, and its end can't be dragged under them", async ({
    show,
}) => {
    const { page } = show;
    const coneLength = async () =>
        (await positionCues(show)).find((c) => c.value === "builtin:flag.cone")
            ?.length;
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "G1");
    await palette(page, "Position: Flag cone");
    await expect(page.getByRole("option").first()).toHaveText(
        /^Position: Flag cone/,
    );
    await page.keyboard.press("Enter");
    await expect.poll(coneLength).toBe(4);
    const cue = page.getByTestId("position-lane-cue").first();
    await expect(cue).toBeVisible();
    await waitForIdle(page);
    const box = (await cue.boundingBox())!;
    await cue.hover();
    const grip = (await cue
        .getByTestId("position-lane-cue-end")
        .boundingBox())!;
    const y = grip.y + grip.height / 2;
    await page.mouse.move(grip.x + grip.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 5, y, { steps: 12 });
    await page.mouse.up();
    await expect(
        page.getByText("It needs at least 4 counts to play whole"),
    ).toBeVisible();
    await waitForIdle(page);
    expect(await coneLength()).toBe(4);
    await cue.click({ button: "right" });
    await expect(page.getByTestId("cue-menu-momentary-2")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await expect(page.getByTestId("cue-menu-momentary-8")).not.toHaveAttribute(
        "aria-disabled",
        "true",
    );
});

// The third wave of moves: the flutter starts at two counts, two eights, and one count of it is
// a whole one
test("a flutter is placed at its two counts, and its menu offers one", async ({
    show,
}) => {
    const { page } = show;
    const flutter = async () =>
        (await positionCues(show)).find(
            (c) => c.value === "builtin:flag.flutter",
        );
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "G1");
    await palette(page, "Position: Flag flutter");
    await expect(page.getByRole("option").first()).toHaveText(
        /^Position: Flag flutter/,
    );
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await flutter())?.length).toBe(2);
    const cue = page.getByTestId("position-lane-cue").first();
    await expect(cue).toBeVisible();
    await expect(cue).toHaveText("Flutter");
    await waitForIdle(page);
    await cue.click({ button: "right" });
    await expect(page.getByTestId("cue-menu-momentary-1")).not.toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await expect(page.getByTestId("cue-menu-momentary-2")).not.toHaveAttribute(
        "aria-disabled",
        "true",
    );
});

// A parallel toss needs half a count before it to prepare. Right behind a catch it has none:
// it is placed all the same, and its bar says the 3D View doesn't play it
test.describe("with a toss caught on beat 9", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 8, 'builtin:rifle.toss', '{"turns":1}', 1, NULL, 'Rifles')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (900, 2)",
        ],
    });

    test("a parallel toss from the field menu is placed there, and flagged as having no room to prepare", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m3");
        await waitForIdle(page);
        await selectRifles(page);
        const r1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "R1",
        )!;
        await page.mouse.click(r1.screen.x, r1.screen.y, { button: "right" });
        await page.getByTestId("field-menu-position").click();
        await page
            .getByTestId("field-menu-position-content")
            .getByTestId("field-menu-positionRifleParallelToss")
            .click();
        const bar = page.getByTestId("docked-command-bar");
        await expect(bar).toContainText("Position: Rifle parallel toss");
        await expect(bar.locator("label")).toHaveText(/^Toss number/);
        await page.getByTestId("docked-command-input").fill("2");
        await page.keyboard.press("Enter");
        await expect
            .poll(async () => (await positionCues(show))[1])
            .toEqual(
                expect.objectContaining({
                    beat_id: 9,
                    value: "builtin:rifle.parallelToss",
                    settings_json: '{"turns":2}',
                    who: "1,2",
                }),
            );
        const flagged = page.locator(
            '[data-testid="position-lane-cue"][data-unprepared]',
        );
        await expect(flagged).toHaveCount(1);
        await expect(flagged).toHaveAttribute(
            "title",
            /Not played: it needs half a count before it to prepare/,
        );
    });
});

// Two flags, two looks: a spin too short to turn still plays something and keeps its bar, with a
// warning's edge; a toss with no room to prepare isn't played, and is hollow and struck through
test.describe("with a flourish a count short, and a parallel toss on the first count", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label) VALUES
             (900, 'position', 1, 'builtin:rifle.parallelToss', '{"turns":1}', 1, NULL, NULL),
             (901, 'position', 5, 'builtin:rifle.flourish', '{}', 2, NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (901, 1)",
        ],
    });

    test("the short one keeps its bar with a warning edge, the unplayed one is hollow, and the count-1 bar is clear of the row's name", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        const cueBar = (id: number) =>
            page.locator(
                `[data-testid="position-lane-cue"][data-cue-id="${id}"]`,
            );
        const look = (id: number) =>
            cueBar(id).evaluate((el) => {
                const style = getComputedStyle(el);
                return {
                    hollow: style.backgroundColor === "rgba(0, 0, 0, 0)",
                    struck: style.textDecorationLine.includes("line-through"),
                    edge: style.borderTopStyle,
                    edgeWidth: style.borderTopWidth,
                };
            });
        await expect(cueBar(901)).toHaveAttribute(
            "title",
            /Too short here: it needs 3 counts to play whole/,
        );
        expect(await look(901)).toEqual({
            hollow: false,
            struck: false,
            edge: "solid",
            edgeWidth: "2px",
        });
        await expect(cueBar(900)).toHaveAttribute(
            "title",
            /Not played: it needs half a count before it to prepare\. Move it later, or lengthen the move before it\./,
        );
        expect(await look(900)).toMatchObject({
            hollow: true,
            struck: true,
            edge: "dashed",
        });
        // nothing over the count-1 bar: its middle is its own, so its tooltip can be reached
        const box = (await cueBar(900).boundingBox())!;
        const name = (await page
            .getByTestId("position-lane-row-name")
            .first()
            .boundingBox())!;
        expect(name.x).toBeGreaterThanOrEqual(box.x + box.width - 1);
        expect(
            await page.evaluate(
                ([x, y]) =>
                    document
                        .elementFromPoint(x!, y!)
                        ?.closest("[data-cue-id]")
                        ?.getAttribute("data-cue-id"),
                [box.x + box.width / 2, box.y + box.height / 2],
            ),
        ).toBe("900");
    });
});

test.describe("with a flag's carry on the count its carve ends", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 5, 'builtin:flag.slam', '{}', NULL, NULL, NULL),
                    (901, 'position', 9, 'builtin:flag.carve', '{}', 4, NULL, NULL),
                    (902, 'position', 13, 'builtin:flag.carry', '{}', NULL, NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 4), (901, 4), (902, 4)",
        ],
    });

    test("the carry is the next bar in their one row, not a cue that fits nobody", async ({
        show,
    }) => {
        const { page } = show;
        await waitForIdle(page);
        const cueBar = (id: number) =>
            page.locator(
                `[data-testid="position-lane-cue"][data-cue-id="${id}"]`,
            );
        await expect(page.getByTestId("position-lane-row")).toHaveCount(1);
        await expect(cueBar(902)).toHaveText("Carry");
        await expect(cueBar(902)).not.toHaveAttribute("data-unfit");
        await expect(
            page.getByTestId("position-lane").locator("[data-caught]"),
        ).toHaveCount(0);
        // it starts where the carve ends, on the same line
        const carve = (await cueBar(901).boundingBox())!;
        const carry = (await cueBar(902).boundingBox())!;
        expect(carry.y).toBeCloseTo(carve.y, 0);
        expect(Math.abs(carry.x - (carve.x + carve.width))).toBeLessThan(3);

        // and on that count the field menu has them in carry because of the cue, not a catch
        await goTo(page, "m4");
        await waitForIdle(page);
        await clickMarcher(page, "G1");
        const g1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "G1",
        )!;
        await page.mouse.click(g1.screen.x, g1.screen.y, { button: "right" });
        await page.getByTestId("field-menu-position").click();
        const carryEntry = page.getByTestId("field-menu-positionFlagCarry");
        await expect(carryEntry).toHaveAttribute("aria-checked", "true");
        await expect(
            page.getByTestId("field-menu-positionFlagCarry-reason-icon"),
        ).toHaveCount(0);
    });
});

// A spin's cue may last: it keeps going until the performers' next position
test("a spin is set, moved, and kept going until the next cue, and the position under it stops it", async ({
    show,
}) => {
    const { page } = show;
    const cues = async () =>
        (await positionCues(show)).map((c) => [c.beat_id, c.value, c.length]);
    const SPIN = "builtin:rifle.dropSpin";
    const openPositions = async () => {
        const r1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "R1",
        )!;
        await page.mouse.click(r1.screen.x, r1.screen.y, { button: "right" });
        await page.getByTestId("field-menu-position").click();
    };
    await goTo(page, "m3");
    await waitForIdle(page);
    await selectRifles(page);
    await openPositions();
    await page.getByTestId("field-menu-positionRifleDropSpin").click();
    await expect.poll(cues).toEqual([[9, SPIN, 2]]);
    const cue = page.getByTestId("position-lane-cue").first();
    await expect(cue).toHaveClass(/ring-accent/);
    await waitForIdle(page);

    // dragged by its middle, two counts earlier
    const box = (await cue.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x - box.width / 2, y, { steps: 10 });
    await page.mouse.up();
    await expect.poll(cues).toEqual([[7, SPIN, 2]]);
    await waitForIdle(page);

    await cue.click({ button: "right" });
    const keep = page.getByTestId("cue-menu-cueMakeLasting");
    await expect(keep).toHaveText("Keep going until the next cue");
    await keep.click();
    await expect.poll(cues).toEqual([[7, SPIN, null]]);
    // still the spin's own bar, not a faint one for where they stay after a catch
    await expect(cue).toHaveText("Drop spin");
    await expect(
        page.getByTestId("position-lane").locator("[data-caught]"),
    ).toHaveCount(0);
    await waitForIdle(page);

    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(cues).toEqual([[7, SPIN, 2]]);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect.poll(cues).toEqual([[7, SPIN, null]]);
    await waitForIdle(page);

    // right flat, the position under it, can be set again: that stops the spin
    await openPositions();
    const flat = page.getByTestId("field-menu-positionRifleRightFlat");
    await expect(flat).not.toHaveAttribute("aria-checked", "true");
    await flat.click();
    await expect.poll(cues).toEqual([
        [7, SPIN, null],
        [9, "builtin:rifle.rightFlat", null],
    ]);
});

test.describe("with a spin, then a position eight counts after it starts", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 5, 'builtin:rifle.dropSpin', '{}', 4, NULL, NULL),
                    (901, 'position', 13, 'builtin:rifle.vertical', '{}', NULL, NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (901, 1)",
        ],
    });

    test("the spin's end dragged to the position keeps it going, and dragged back gives it a length", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        const bar = page.locator(
            '[data-testid="position-lane-cue"][data-cue-id="900"]',
        );
        const first = (await bar.boundingBox())!;
        const count = first.width / 4;
        const dragEnd = async (counts: number) => {
            const box = (await bar.boundingBox())!;
            const x = box.x + box.width - 2;
            const y = box.y + box.height / 2;
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + counts * count, y, { steps: 6 });
            await page.mouse.up();
            await waitForIdle(page);
        };
        const length = async () => (await positionCues(show))[0]!.length;
        await dragEnd(4);
        await expect.poll(length).toBeNull();
        // still one spin, with a spin's round ends, up to the position
        await expect(bar).toHaveClass(/rounded-full/);
        expect((await bar.boundingBox())!.width).toBeCloseTo(count * 8, -1);
        await dragEnd(-2);
        await expect.poll(length).toBe(6);
    });
});

test.describe("with a toss, while the show plays", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 9, 'builtin:rifle.toss', '{"turns":6}', 5, NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1)",
        ],
    });

    test("its menu changes nothing, each entry saying to pause, and works again once paused", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m5");
        await waitForIdle(page);
        const before = await positionCues(show);
        await page.keyboard.press("Space");
        await page
            .locator('[data-testid="position-lane-cue"][data-cue-id="900"]')
            .click({ button: "right" });
        const pause = "Pause to change position";
        for (const id of [
            "cue-menu-toss-number-row",
            "cue-menu-cueNaturalLength",
            "cue-menu-cueMoveToPlayhead",
            "cue-menu-momentary-2",
            "cue-menu-cueDelete",
        ]) {
            const entry = page.getByTestId(id);
            await expect(entry).toHaveAttribute("aria-disabled", "true");
            await expect(entry).toHaveAccessibleDescription(pause);
        }
        const number = page.getByTestId("cue-menu-toss-number");
        await expect(number).toBeDisabled();
        await page.getByTestId("cue-menu-change-to").click();
        const vertical = page.getByTestId("cue-menu-position-rifle.vertical");
        await expect(vertical).toHaveAccessibleDescription(pause);
        await vertical.press("Enter");
        await expect(number).toBeVisible();
        // the show's end stops it, and the open menu's entries come back
        await expect(number).toBeEnabled({ timeout: 20_000 });
        expect(await positionCues(show)).toEqual(before);
        await number.fill("2");
        await number.press("Enter");
        await expect
            .poll(async () => (await positionCues(show))[0]!.settings_json)
            .toBe('{"turns":2}');
    });
});

test.describe("with the guard given a swing flag", () => {
    test.use({
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (800, 'equipment', 1, 'builtin:equipment.swingFlag', '{}', NULL, NULL, 'G1')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (800, 4)",
        ],
    });

    test("the field menu and the command bar offer swing flag values, and no other flag's", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m3");
        await waitForIdle(page);
        await clickMarcher(page, "G1");
        const g1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "G1",
        )!;
        await page.mouse.click(g1.screen.x, g1.screen.y, { button: "right" });
        await page.getByTestId("field-menu-position").click();
        const menu = page.getByTestId("field-menu-position-content");
        await expect(menu.getByRole("menuitem")).toHaveText([
            "Up 45",
            "Side",
            "High",
            "Circle",
            "Reverse circle",
            "Low sweep",
            "Over the top",
            "Toss",
        ]);
        // down 45 is where a swing flag is until its first cue
        await expect(
            menu.getByTestId("field-menu-positionSwingDown45"),
        ).toHaveAttribute("aria-checked", "true");
        await menu.getByTestId("field-menu-positionSwingCircle").click();
        await expect
            .poll(() => positionCues(show))
            .toEqual([
                expect.objectContaining({
                    value: "builtin:swing.circle",
                    length: 4,
                    who: "4",
                }),
            ]);
        await expect(page.getByTestId("position-lane-cue").first()).toHaveText(
            "Circle",
        );
        await waitForIdle(page);

        // the toss asks a number inside its own range, 1 or 2
        await goTo(page, "m5");
        await waitForIdle(page);
        await palette(page, "Position: Flag toss");
        await expect(
            page.getByRole("option", { name: /^Position: Flag toss/ }),
        ).toHaveCount(0);
        await page.getByRole("combobox").fill("Position: Swing flag toss");
        await expect(page.getByRole("option").first()).toHaveText(
            /^Position: Swing flag toss/,
        );
        await page.keyboard.press("Enter");
        const answer = page.getByTestId("docked-command-input");
        await answer.fill("3");
        await page.keyboard.press("Enter");
        await waitForIdle(page);
        expect(await positionCues(show)).toHaveLength(1);
        await answer.fill("2");
        await page.keyboard.press("Enter");
        await expect
            .poll(async () => (await positionCues(show))[1])
            .toMatchObject({
                beat_id: 17,
                value: "builtin:swing.toss",
                settings_json: '{"turns":2}',
            });
    });
});

// Every lane action with a finger (docs/conventions/tablet-parity.md): the long press opens the
// menus a right-click does, a tap picks a cue, and a picked cue's end has a 44 px hit area.
test.describe("with a finger", () => {
    test.use({
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
        seedSql: [
            ...SHOW,
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (900, 'position', 9, 'builtin:rifle.toss', '{"turns":6}', 3, NULL, 'Rifles')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (900, 2)",
        ],
    });

    const center = async (locator: Locator) => {
        await locator.scrollIntoViewIfNeeded();
        const box = (await locator.boundingBox())!;
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const press = async (page: Page, testId: string) =>
        tap(page, await center(page.getByTestId(testId)));

    test("a long press on a marcher sets a position from the field menu", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m5");
        await waitForIdle(page);
        const g1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "G1",
        )!;
        await longPress(page, g1.screen);
        await press(page, "field-menu-position");
        await press(page, "field-menu-positionFlagRightShoulder");
        await waitForIdle(page);
        await expect
            .poll(() => positionCues(show))
            .toContainEqual({
                beat_id: 17,
                value: "builtin:flag.rightShoulder",
                settings_json: "{}",
                length: null,
                transition: null,
                who: "4",
            });
    });

    test("a long press on a cue says where it is, and its menu changes the number and the value", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        const cue = page.getByTestId("position-lane-cue").first();
        await longPress(page, await center(cue));
        await expect(page.getByTestId("cue-menu-where")).toHaveText(
            /^Page \d+ count \d+$/,
        );
        const number = page.getByTestId("cue-menu-toss-number");
        expect((await number.boundingBox())!.height).toBeGreaterThanOrEqual(
            43.5,
        );
        await tap(page, await center(number));
        await number.fill("4");
        await number.press("Enter");
        await expect
            .poll(async () => (await positionCues(show))[0]!.settings_json)
            .toBe('{"turns":4}');
        await press(page, "cue-menu-change-to");
        await press(page, "cue-menu-position-rifle.vertical");
        await expect
            .poll(async () => (await positionCues(show))[0]!.value)
            .toBe("builtin:rifle.vertical");
    });

    test("a tap picks a cue, and a finger drags its end", async ({ show }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        const cue = page.getByTestId("position-lane-cue").first();
        await tap(page, await center(cue));
        await expect(cue).toHaveClass(/ring-accent/);
        const box = (await cue.boundingBox())!;
        const count = box.width / 3;
        const end = { x: box.x + box.width + 8, y: box.y + box.height / 2 };
        await touchDrag(page, end, { x: end.x + count * 2, y: end.y });
        await expect
            .poll(async () => (await positionCues(show))[0]!.length)
            .toBe(5);
    });

    test("a toss is set by its number, dragged, undone and redone", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m5");
        await waitForIdle(page);
        const r1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "R1",
        )!;
        await longPress(page, r1.screen);
        await press(page, "field-menu-position");
        await press(page, "field-menu-positionRifleToss");
        const answer = page.getByTestId("docked-command-input");
        await tap(page, await center(answer));
        await answer.fill("5");
        await answer.press("Enter");
        const made = async () => {
            const cue = (await positionCues(show))[1];
            return cue && [cue.beat_id, cue.settings_json, cue.length];
        };
        await expect.poll(made).toEqual([17, '{"turns":5}', 3]);
        await waitForIdle(page);

        const cue = page.locator(
            '[data-testid="position-lane-cue"][data-value="builtin:rifle.toss"]',
        );
        const bar = cue.filter({ hasText: "5" });
        const from = await center(bar);
        const count = (await bar.boundingBox())!.width / 3;
        await touchDrag(page, from, { x: from.x + count * 2, y: from.y });
        await expect.poll(made).toEqual([19, '{"turns":5}', 3]);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(made).toEqual([17, '{"turns":5}', 3]);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+Shift+z");
        await expect.poll(made).toEqual([19, '{"turns":5}', 3]);
    });

    test("a spin is kept going from its menu, with a finger", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m5");
        await waitForIdle(page);
        const g1 = (await drawnMarchers(page)).find(
            (m) => m.drillNumber === "G1",
        )!;
        await longPress(page, g1.screen);
        await press(page, "field-menu-position");
        await press(page, "field-menu-positionFlagCone");
        const cone = async () =>
            (await positionCues(show)).find(
                (c) => c.value === "builtin:flag.cone",
            )?.length;
        await expect.poll(cone).toBe(4);
        await waitForIdle(page);
        const bar = page.locator(
            '[data-testid="position-lane-cue"][data-value="builtin:flag.cone"]',
        );
        await longPress(page, await center(bar));
        await press(page, "cue-menu-cueMakeLasting");
        await expect.poll(cone).toBeNull();
    });
});
