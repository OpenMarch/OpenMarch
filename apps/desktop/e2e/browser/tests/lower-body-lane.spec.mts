import type { Locator, Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    goTo,
    longPress,
    tap,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// The Lower body lane: what performers' legs do while they stand on their dots, set for the
// selection from the playhead. A shape lasts until the next; a rond de jambe takes its counts.
//
// A rifle and a trumpet at 120 bpm. Measures start every 4 beats: measure 3 starts on beat 9.
// They stand still up to page 3 (beat 17), then march to its dots.
const SHOW = seedShowSql({
    beats: 32,
    measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
    pageStarts: [1, 9, 17],
    marchers: [
        { id: 1, section: "Rifle", prefix: "R", order: 1 },
        { id: 2, section: "Trumpet", prefix: "T", order: 1 },
    ],
    positions: Array.from({ length: 4 }, (_, page): SeedPosition[] => [
        [1, page === 3 ? 480 : 400, 300],
        [2, page === 3 ? 580 : 500, 300],
    ]),
});
test.use({ seedSql: SHOW });

const saved = async (show: Show) =>
    (
        await show.query<{
            beat_id: number;
            value: string;
            settings_json: string;
            length: number | null;
            transition: number | null;
            who: string;
        }>(
            `SELECT c.beat_id, c.value, c.settings_json, c.length, c.transition,
                    (SELECT group_concat(marcher_id) FROM
                        (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
             FROM cues c WHERE c.type = 'posture' ORDER BY c.id`,
        )
    ).map(({ settings_json, value, ...rest }) => ({
        ...rest,
        value: value.replace("builtin:posture.", ""),
        settings: JSON.parse(settings_json) as unknown,
    }));

const cueBar = (page: Page) => page.getByTestId("lower-body-lane-cue").first();
const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");

test("the field menu's Lower body submenu sets a shape for performers of any equipment, and shows its lane", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "R1");
    await clickMarcher(page, "T1", { add: true });
    const r1 = (await drawnMarchers(page)).find((m) => m.drillNumber === "R1")!;
    const openLunges = async () => {
        await page.mouse.click(r1.screen.x, r1.screen.y, { button: "right" });
        await page.getByTestId("field-menu-lower-body").click();
        await page.getByTestId("field-menu-lower-body-lunge").click();
    };
    await openLunges();
    await page.getByTestId("field-menu-lowerBodyLungeLeft").click();
    await expect
        .poll(() => saved(show))
        .toEqual([
            {
                beat_id: 9,
                value: "lunge",
                settings: { direction: 90 },
                length: null,
                transition: null,
                who: "1,2",
            },
        ]);
    // The first one makes its lane appear, with the new cue picked
    await expect(cueBar(page)).toHaveText("Lunge left");
    await expect(cueBar(page)).toHaveClass(/ring-accent/);
    // It is ticked now
    await waitForIdle(page);
    await openLunges();
    await expect(
        page.getByTestId("field-menu-lowerBodyLungeLeft"),
    ).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("field-menu")).toHaveCount(0);
    await undo(page);
    await expect.poll(() => saved(show)).toEqual([]);
});

test("the command bar sets a rond de jambe, which has a length", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m3");
    await waitForIdle(page);
    await clickMarcher(page, "R1");
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("Lower body: Rond de jambe outward");
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await saved(show))[0])
        .toMatchObject({
            value: "rondDeJambe",
            settings: { way: "outward", height: "ground" },
            who: "1",
        });
    expect((await saved(show))[0]!.length).toBeGreaterThan(0);
});

const cueSql = (beat: number) => [
    `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
     VALUES (900, 'posture', ${beat}, 'builtin:posture.lunge', '{"direction":90}', NULL, NULL, 'Everyone')`,
    "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (900, 1), (900, 2)",
];

test.describe("with a lunge on beat 9", () => {
    test.use({ seedSql: [...SHOW, ...cueSql(9)] });

    test("with the lunge picked, the command bar still puts the shape typed in full first", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m5");
        await waitForIdle(page);
        await clickMarcher(page, "R1");
        await cueBar(page).click();
        await expect(cueBar(page)).toHaveClass(/ring-accent/);
        await page.keyboard.press("ControlOrMeta+k");
        await page.getByRole("combobox").fill("Lower body: Kneel");
        await expect(page.getByRole("option").first()).toHaveText(
            /^Lower body: Kneel/,
        );
    });

    test("its menu changes the way it goes, by name or in degrees, and the shape", async ({
        show,
    }) => {
        const { page } = show;
        await expect(cueBar(page)).toHaveText("Lunge left");
        await waitForIdle(page);
        await cueBar(page).click({ button: "right" });
        const degrees = page.getByTestId("cue-menu-degrees");
        await expect(degrees).toHaveValue("90");
        await degrees.fill("30");
        await degrees.press("Enter");
        await expect
            .poll(async () => (await saved(show))[0]?.settings)
            .toEqual({ direction: 30 });
        await page.keyboard.press("Escape");
        await expect(cueBar(page)).toHaveText("Lunge 30°");

        await waitForIdle(page);
        await cueBar(page).click({ button: "right" });
        await page.getByTestId("cue-menu-direction").click();
        await page.getByTestId("cue-menu-direction-Right").click();
        await expect(cueBar(page)).toHaveText("Lunge right");

        await waitForIdle(page);
        await cueBar(page).click({ button: "right" });
        await page.getByTestId("cue-menu-change-to").click();
        await page.getByTestId("cue-menu-lower-body-kneel").click();
        await expect
            .poll(async () => (await saved(show))[0])
            .toMatchObject({ value: "kneel", settings: { direction: 270 } });
        await expect(cueBar(page)).toHaveText("Kneel right");
        await waitForIdle(page);
        await undo(page);
        await expect(cueBar(page)).toHaveText("Lunge right");
    });

    test.describe("with a finger", () => {
        test.use({
            touchScreen: true,
            initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
        });
        const center = async (locator: Locator) => {
            await locator.scrollIntoViewIfNeeded();
            const box = (await locator.boundingBox())!;
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };
        const press = async (page: Page, testId: string) =>
            tap(page, await center(page.getByTestId(testId)));

        test("a long press on a marcher and on a cue reach the same menus", async ({
            show,
        }) => {
            const { page } = show;
            await goTo(page, "m1");
            await waitForIdle(page);
            await longPress(page, await center(cueBar(page)));
            const degrees = page.getByTestId("cue-menu-degrees");
            expect(
                (await degrees.boundingBox())!.height,
            ).toBeGreaterThanOrEqual(43.5);
            await press(page, "cue-menu-change-to");
            await press(page, "cue-menu-lower-body-plie");
            await expect
                .poll(async () => (await saved(show))[0]?.value)
                .toBe("plie");
            await waitForIdle(page);
            await goTo(page, "m3");
            await waitForIdle(page);
            const t1 = (await drawnMarchers(page)).find(
                (m) => m.drillNumber === "T1",
            )!;
            await longPress(page, t1.screen);
            await press(page, "field-menu-lower-body");
            await press(page, "field-menu-lowerBodyStand");
            await expect
                .poll(async () => (await saved(show)).map((c) => c.who))
                .toEqual(["1", "2"]);
        });
    });
});

test.describe("with a lunge they march all through", () => {
    test.use({
        seedSql: [
            ...SHOW,
            ...cueSql(17),
            // standing again before they stop
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (901, 'posture', 25, 'builtin:posture.neutral', '{}', NULL, NULL, 'Everyone')`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (901, 1), (901, 2)",
        ],
    });

    test("its bar is hollow and says why", async ({ show }) => {
        const { page } = show;
        await expect(cueBar(page)).toHaveAttribute(
            "title",
            /they're marching here/,
        );
        await expect(cueBar(page)).toHaveAttribute("data-unfit", /.*/);
    });
});
