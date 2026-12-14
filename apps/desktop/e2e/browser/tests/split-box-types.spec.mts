import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions, type Position } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Split here on every kind of box (#1337): each layout placed in the real app,
// then the mark off every cut tried, off the back edge for the cuts between
// files and off the left edge for the cuts between ranks. Every cut shows
// scissors, and a click splits it with nobody moving: into the pieces the box
// tool makes, or, for a piece no shape fits, loose marchers, the scissors
// saying so beside them (owner, 2026-12-01).

const N = 16;
const HOME: SeedPosition[] = Array.from({ length: N }, (_, i) => [
    i + 1,
    460 + (i % 4) * 90,
    260 + Math.floor(i / 4) * 70,
]);
const ALL = HOME.map(([id]) => id);

const SEED = seedShowSql({
    beats: 16,
    pageStarts: [],
    measureStarts: [1, 5, 9, 13],
    marchers: HOME.map(([id]) => ({
        id,
        section: "Trumpet",
        prefix: "T",
        order: id,
    })),
    positions: [HOME],
});

type Point = { x: number; y: number };

/** How far off a shape's edge its split marks stand, on screen: two mouse reaches */
const MARK_OFF = 20;

async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher.screen.x + (p.x - marcher.x) * zoom,
        y: marcher.screen.y + (p.y - marcher.y) * zoom,
    };
}

const recipes = (show: Show) =>
    show.query<{ kind: string }>(
        "SELECT kind FROM timeline_shape_recipes ORDER BY id",
    );

const byId = (rows: readonly Position[]) =>
    [...rows].sort((a, b) => a.id - b.id);

interface BoxType {
    readonly name: string;
    /** Sets the open box's layout or fill before it's placed */
    readonly set: (page: Page) => Promise<void>;
    /** How many cuts there are between files and between ranks; -1: as the Outline lays out */
    readonly fileGaps: number;
    readonly rankGaps: number;
    /** Whether some cut between files leaves a piece no shape fits, going loose */
    readonly looseAcross?: boolean;
}

/** Picks the version named `name` ("Stagger 6 × 3") of layout `family` from the Layout menu */
const layout =
    (family: string, name: RegExp, then?: (page: Page) => Promise<void>) =>
    async (page: Page) => {
        await page.getByTestId("shape-layout-menu").click();
        const menu = page.getByTestId("shape-layout-menu-content");
        await expect(menu).toBeVisible();
        await menu.getByTestId(`shape-layout-menu-row-${family}`).hover();
        await menu
            .getByTestId("shape-layout-menu-versions")
            .getByRole("button", { name })
            .click();
        await expect(menu).toBeHidden();
        if (then) await then(page);
    };

const TYPES: BoxType[] = [
    {
        name: "Stagger 5/6/5",
        set: layout("stagger", /^Stagger 6 × 3/),
        // The outer cuts leave one marcher on their own
        looseAcross: true,
        fileGaps: 10,
        rankGaps: 2,
    },
    {
        name: "Short back 4/6/6",
        set: layout("shortBack", /^Short back 6 × 3/),
        fileGaps: 5,
        rankGaps: 2,
    },
    {
        name: "Short back 4/6/6, short line at the left",
        set: layout("shortBack", /^Short back 6 × 3/, async (page) => {
            await page.getByTestId("shape-layout-menu").click();
            await page.getByTestId("shape-layout-menu-row-shortBack").hover();
            await page.getByTestId("shape-layout-short-align-start").click();
            await page.keyboard.press("Escape");
        }),
        fileGaps: 5,
        rankGaps: 2,
    },
    {
        name: "Rounded 3/5/5/3",
        set: layout("rounded", /^Rounded 5 × 4/),
        looseAcross: true,
        fileGaps: 4,
        rankGaps: 3,
    },
    {
        name: "Notched 6/4/6",
        set: layout("notched", /^Notched 6 × 3/),
        looseAcross: true,
        fileGaps: 5,
        rankGaps: 2,
    },
    {
        name: "Outline",
        set: async (page) => {
            await page.getByTestId("shape-mode-menu").click();
            await page.getByTestId("shape-mode-outline").click();
            await expect(
                page.getByTestId("shape-mode-menu-content"),
            ).toBeHidden();
        },
        fileGaps: -1,
        rankGaps: -1,
    },
];

/** Everyone in a box drawn with the mouse, laid out by `type`, placed and left selected */
async function placeBox(show: Show, type: BoxType) {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("b");
    const a = await toScreen(page, { x: cf.x - 12 * S, y: cf.y - 40 * S });
    const b = await toScreen(page, { x: cf.x + 12 * S, y: cf.y - 24 * S });
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await type.set(page);
    await page.keyboard.press("Enter");
    await expect
        .poll(async () => (await recipes(show)).map((r) => r.kind))
        .toEqual(["block"]);
    await waitForIdle(page);
}

/** Where the marks for every cut stand: off the back between files, off the left between ranks */
async function markSpots(page: Page) {
    const drawn = (await drawnMarchers(page)).map((m) => m.screen);
    const distinct = (values: number[]) => {
        const sorted = [...values].sort((p, q) => p - q);
        return sorted.filter((v, i) => i === 0 || v - sorted[i - 1]! > 1);
    };
    const xs = distinct(drawn.map((p) => p.x));
    const ys = distinct(drawn.map((p) => p.y));
    const mid = (v: number[]) => v.slice(1).map((w, i) => (v[i]! + w) / 2);
    return {
        files: mid(xs).map((x) => ({ x, y: ys[0]! - MARK_OFF })),
        ranks: mid(ys).map((y) => ({ x: xs[0]! - MARK_OFF, y })),
    };
}

/**
 * Tries the mark at `at`: split there when scissors show, checking nobody moved, then undone and
 * the box selected again. Whether it split.
 */
async function tryMark(
    show: Show,
    at: Point,
    before: readonly Position[],
): Promise<string[] | null> {
    const { page } = show;
    const scissors = page.getByTestId("fieldSplitScissors");
    const showsAt = async (p: Point) => {
        await page.mouse.move(5, 5, { steps: 2 });
        await page.mouse.move(p.x, p.y, { steps: 6 });
        try {
            await expect(scissors).toBeVisible({ timeout: 600 });
            return true;
        } catch {
            return false;
        }
    };
    // The middle cut's mark off the back stands past the rotate knob, 3.6 reaches further on a box
    if (!(await showsAt(at)) && !(await showsAt({ x: at.x, y: at.y - 36 })))
        return null;
    const labels = await page.getByTestId("fieldSplitCount").allTextContents();
    const box = (await scissors.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await recipes(show)).length).toBe(2);
    const after = byId(await savedPositions(show, 0));
    expect(after).toHaveLength(before.length);
    after.forEach((p, i) => {
        expect(p.id).toBe(before[i]!.id);
        expect(Math.abs(p.x - before[i]!.x)).toBeLessThan(1e-3);
        expect(Math.abs(p.y - before[i]!.y)).toBeLessThan(1e-3);
    });
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(async () => (await recipes(show)).length).toBe(1);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+a");
    await waitForIdle(page);
    return labels;
}

test.describe("every kind of box, cut every way", () => {
    test.use({ seedSql: SEED, allowedPageErrors: [/Audio worklet error/] });

    test.beforeEach(async ({ show }) => {
        await expectCanvasMatchesShow(show);
    });

    for (const type of TYPES)
        test(`change: ${type.name}: scissors at every mark a split keeps everyone where they stand, and only there`, async ({
            show,
        }) => {
            test.setTimeout(120_000);
            const { page } = show;
            await placeBox(show, type);
            const before = byId(await savedPositions(show, 0));
            const marks = await markSpots(page);
            if (type.fileGaps >= 0) {
                expect(marks.files).toHaveLength(type.fileGaps);
                expect(marks.ranks).toHaveLength(type.rankGaps);
            }
            const across: string[][] = [];
            for (const at of marks.files) {
                const labels = await tryMark(show, at, before);
                expect(labels, `cut at x ${at.x}`).not.toBeNull();
                across.push(labels!);
            }
            for (const at of marks.ranks)
                expect(
                    await tryMark(show, at, before),
                    `cut at y ${at.y}`,
                ).not.toBeNull();
            // A piece no shape fits says it goes loose
            expect(across.some((l) => l.some((t) => t.includes("loose")))).toBe(
                type.looseAcross === true,
            );
        });
});
