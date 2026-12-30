import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    multiFingerTap,
    selectPage,
    waitForField,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

// Two pages. The first plays for 16 seconds, so a slow machine can still stop it midway
const at = (y: number) => [[1, 500, y] as const];
test.use({
    seedSql: seedShowSql({
        beats: 48,
        pageStarts: [1, 33],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [at(300), at(340), at(380)],
    }),
});

const notes = (page: Page) => page.locator(".ProseMirror");
// Page 0, then the two pages
const savedNotes = "SELECT notes FROM pages ORDER BY id";

// The transport buttons don't take the focus, so clicking one never blurs the notes (#1222)
test("notes are saved to the page they were typed on when Next is clicked", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Watch the drum major");
    await page.getByTestId("timeline-next").click();
    await expect(page.getByRole("heading", { name: "Page 2" })).toBeVisible();
    await expect(notes(page)).toHaveText("");

    // Still in the box, now on the next page
    await page.keyboard.type("Horns up");
    await page.getByTestId("timeline-previous").click();
    await expect(notes(page)).toHaveText("Watch the drum major");
    await waitForIdle(page);
    expect(await show.query(savedNotes)).toEqual([
        { notes: null },
        { notes: "<p>Watch the drum major</p>" },
        { notes: "<p>Horns up</p>" },
    ]);
});

test("notes are saved when Play is clicked, and by one undo step on a click away", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    // Edits wait for the undo triggers a show gets as it opens (#907), which is slow while playing
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("Watch");
    await page.getByTestId("timeline-play").click();
    await expect
        .poll(() => show.query(savedNotes), { timeout: 12_000 })
        .toEqual([{ notes: null }, { notes: "<p>Watch</p>" }, { notes: null }]);
    await page.getByTestId("timeline-play").click();
    await waitForIdle(page);

    await selectPage(show, "Page 2");
    await notes(page).click();
    await page.keyboard.type("Hold");
    await page.getByRole("heading", { name: "Page 2" }).click();
    await waitForIdle(page);
    expect(await show.query(savedNotes)).toEqual([
        { notes: null },
        { notes: "<p>Watch</p>" },
        { notes: "<p>Hold</p>" },
    ]);
    expect(
        await show.query(
            "SELECT COUNT(DISTINCT history_group) AS n FROM history_undo",
        ),
    ).toEqual([{ n: 2 }]);
});

test("undo in the notes stops at the page's own text", async ({ show }) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Alpha");
    // Past the editor's 0.5 s for joining edits into one undo step
    await page.waitForTimeout(700);
    await page.getByTestId("timeline-next").click();
    await expect(notes(page)).toHaveText("");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("");
    await page.keyboard.type("Beta");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("");
    await page.getByTestId("timeline-previous").click();
    await waitForIdle(page);
    expect(await show.query(savedNotes)).toEqual([
        { notes: null },
        { notes: "<p>Alpha</p>" },
        { notes: null },
    ]);
});

test("notes keep what was just saved when you come straight back and type on", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Alpha");
    await page.getByTestId("timeline-next").click();
    await page.getByTestId("timeline-previous").click();
    await expect(page.getByRole("heading", { name: "Page 1" })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("Z");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    expect(await show.query(savedNotes)).toEqual([
        { notes: null },
        { notes: "<p>AlphaZ</p>" },
        { notes: null },
    ]);
});

for (const [name, first, then] of [
    ["empty", "Alpha", ""],
    ["the same", "Go", "Hold"],
] as const)
    test(`undo stays on the page when both pages' notes are ${name}`, async ({
        show,
    }) => {
        const { page } = show;
        await selectPage(show, "Page 2");
        await notes(page).click();
        await page.keyboard.type(then || " ");
        if (!then) await page.keyboard.press("Backspace");
        await selectPage(show, "Page 1");
        await notes(page).click();
        await page.keyboard.type(first);
        await page.waitForTimeout(700);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.press("Backspace");
        if (then) await page.keyboard.type(then);
        await page.getByTestId("timeline-next").click();
        await expect(
            page.getByRole("heading", { name: "Page 2" }),
        ).toBeVisible();
        await notes(page).click();
        await page.keyboard.press("ControlOrMeta+z");
        await page.getByRole("heading", { name: "Page 2" }).click();
        await waitForIdle(page);
        const kept = then ? `<p>${then}</p>` : null;
        expect(await show.query(savedNotes)).toEqual([
            { notes: null },
            { notes: kept },
            { notes: kept },
        ]);
    });

// Every save reads the pages again, and one page's read can land before the other's write
test("notes typed while going back and forth between pages are all kept", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    const typed = ["", ""];
    for (let i = 0; i < 10; i++) {
        const text = `${i}.`;
        await page.keyboard.press("ControlOrMeta+End");
        await page.keyboard.type(text);
        typed[i % 2] += text;
        await page
            .getByTestId(i % 2 ? "timeline-previous" : "timeline-next")
            .click();
        await expect(
            page.getByRole("heading", { name: i % 2 ? "Page 1" : "Page 2" }),
        ).toBeVisible();
    }
    await waitForIdle(page);
    const saved = await show.query<{ notes: string | null }>(savedNotes);
    expect(saved.slice(1)).toEqual(
        typed.map((text) => ({ notes: `<p>${text}</p>` })),
    );
});

test("the box shows the notes an undo brings back", async ({ show }) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Alpha");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("");
    await waitForIdle(page);
    expect((await show.query(savedNotes))[1]).toEqual({ notes: null });
});

/** A two-finger tap on the field: undo, with the cursor left in the notes */
const undoByTap = async (page: Page) => {
    const field = (await page.getByTestId("threeField").boundingBox())!;
    await multiFingerTap(
        page,
        { x: field.x + field.width / 2, y: field.y + field.height / 2 },
        2,
    );
};

test("text typed over an undone note is saved, even when it says the same", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Alpha");
    await expect.poll(() => savedOnPage1(show)).toBe("<p>Alpha</p>");
    await waitForIdle(page);
    await undoByTap(page);
    await expect(notes(page)).toHaveText("");
    await expect(notes(page)).toBeFocused();
    expect(await savedOnPage1(show)).toBeNull();
    await page.keyboard.type("Alpha");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    expect(await savedOnPage1(show)).toBe("<p>Alpha</p>");
});

// Saved after the undo instead, the typing would clear the redo stack
test("an undo while the notes wait to be saved takes back what was typed, and redo brings it back", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await notes(page).click();
    await page.keyboard.type("Alpha");
    // Leaving the box ends the undo step
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type("B");
    await undoByTap(page);
    await expect(notes(page)).toHaveText("Alpha");
    // Longer than the notes wait to be saved
    await page.waitForTimeout(1500);
    await waitForIdle(page);
    expect(await savedOnPage1(show)).toBe("<p>Alpha</p>");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(notes(page)).toHaveText("AlphaB");
    await waitForIdle(page);
    expect(await savedOnPage1(show)).toBe("<p>AlphaB</p>");
});

const savedOnPage1 = async (show: Show) =>
    (await show.query<{ notes: string | null }>(savedNotes))[1].notes;
const undoSteps = async (show: Show) =>
    (
        await show.query<{ n: number }>(
            "SELECT COUNT(DISTINCT history_group) AS n FROM history_undo",
        )
    )[0].n;

// Reload and Quit don't blur the notes, so what is typed can't wait for that (#1328)
test("notes are saved while the cursor stays where it is, as one undo step", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("Watch major");
    for (let i = 0; i < "major".length; i++)
        await page.keyboard.press("ArrowLeft");
    for (const [typed, saved] of [
        ["the ", "<p>Watch the major</p>"],
        ["drum ", "<p>Watch the drum major</p>"],
    ]) {
        await page.keyboard.type(typed);
        await expect.poll(() => savedOnPage1(show)).toBe(saved);
        // The pages have been read again too
        await waitForIdle(page);
        await expect(notes(page)).toBeFocused();
    }
    await page.keyboard.type("(!) ");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    expect(await savedOnPage1(show)).toBe("<p>Watch the drum (!) major</p>");
    expect(await undoSteps(show)).toBe(1);
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("");
});

test("notes still being typed are there after a reload", async ({ show }) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("Alpha");
    await expect.poll(() => savedOnPage1(show)).toBe("<p>Alpha</p>");
    await page.reload();
    await waitForField(page);
    await selectPage(show, "Page 1");
    await expect(notes(page)).toHaveText("Alpha");
});

test("typing that never pauses is saved as it goes, with nothing lost or moved", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("[]");
    await page.keyboard.press("ArrowLeft");
    const started = Date.now();
    let typed = "";
    let savedWhileTyping: string | null = null;
    while (!savedWhileTyping && Date.now() - started < 15_000) {
        const letter = "abcdefghij"[typed.length % 10];
        await page.keyboard.type(letter);
        typed += letter;
        await page.waitForTimeout(200);
        savedWhileTyping = await savedOnPage1(show);
    }
    expect(savedWhileTyping).toMatch(/^<p>\[[a-j]+\]<\/p>$/);
    // On through the pages being read again
    for (const letter of "again") {
        await page.keyboard.type(letter);
        typed += letter;
    }
    await expect(notes(page)).toBeFocused();
    await expect(notes(page)).toHaveText(`[${typed}]`);
    await expect.poll(() => savedOnPage1(show)).toBe(`<p>[${typed}]</p>`);
    expect(await undoSteps(show)).toBe(1);
});

test("notes just typed are saved before the show closes", async ({
    show,
    target,
}) => {
    test.skip(target !== "browser", "Sends the main process's own message");
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("Alpha");
    // Quit and Close File ask for the thumbnail, and close the show once it is answered
    await page.evaluate(
        () =>
            new Promise<void>((answered) => {
                const w = window as any;
                const send = w.__omIpcSend;
                w.__omIpcSend = (channel: string, args: unknown[]) => {
                    if (channel === "get-svg-response-1") answered();
                    return send(channel, args);
                };
                w.__omIpcEmit("get-svg-on-close", "1");
            }),
    );
    expect(await savedOnPage1(show)).toBe("<p>Alpha</p>");
});

test("undo in the notes still works after they are saved, and is saved too", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.keyboard.type("Alpha");
    await expect.poll(() => savedOnPage1(show)).toBe("<p>Alpha</p>");
    await waitForIdle(page);
    await page.keyboard.type("Beta");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("Alpha");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(notes(page)).toHaveText("");
    await expect.poll(() => savedOnPage1(show)).toBeNull();
    await expect(notes(page)).toBeFocused();
});

test("a save doesn't end a word an input method is composing", async ({
    show,
}) => {
    const { page } = show;
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await notes(page).click();
    await page.evaluate(() => {
        const w = window as any;
        w.compositions = [];
        for (const type of ["compositionstart", "compositionend"])
            document.addEventListener(type, () => w.compositions.push(type));
    });
    const keyboard = await page.context().newCDPSession(page);
    const compose = (text: string) =>
        keyboard.send("Input.imeSetComposition", {
            text,
            selectionStart: text.length,
            selectionEnd: text.length,
        });
    await compose("に");
    await expect.poll(() => savedOnPage1(show)).toBe("<p>に</p>");
    await waitForIdle(page);
    await compose("にほ");
    await compose("にほん");
    expect(await page.evaluate(() => (window as any).compositions)).toEqual([
        "compositionstart",
    ]);
    await keyboard.send("Input.insertText", { text: "日本" });
    await expect(notes(page)).toHaveText("日本");
    await page.getByRole("heading", { name: "Page 1" }).click();
    await waitForIdle(page);
    expect(await savedOnPage1(show)).toBe("<p>日本</p>");
    expect(await undoSteps(show)).toBe(1);
});

test.describe("when saving fails", () => {
    test.use({ allowedPageErrors: [/./] });

    test("the notes are kept, and saved the next time the box or page is left", async ({
        show,
        target,
    }) => {
        test.skip(target !== "browser", "Fails the browser's own IPC call");
        const { page } = show;
        await selectPage(show, "Page 1");
        await page.evaluate(() => {
            const w = window as any;
            const invoke = w.__omIpcInvoke;
            w.failed = 0;
            w.__omIpcInvoke = (channel: string, args: unknown[]) => {
                if (
                    w.failing !== false &&
                    /^update "pages"/i.test(`${args[0]}`)
                ) {
                    w.failed++;
                    return Promise.reject(new Error("disk full"));
                }
                return invoke(channel, args);
            };
        });
        const failed = () => page.evaluate(() => (window as any).failed);
        await notes(page).click();
        await page.keyboard.type("Alpha");
        await page.getByRole("heading", { name: "Page 1" }).click();
        await expect.poll(failed).toBeGreaterThan(0);
        await waitForIdle(page);
        const failedOnce = await failed();
        // More typed and taken back: it still isn't what the show has
        await notes(page).click();
        await page.keyboard.press("ControlOrMeta+End");
        await page.keyboard.type("Z");
        await page.keyboard.press("Backspace");
        await page.getByTestId("timeline-next").click();
        await expect.poll(failed).toBeGreaterThan(failedOnce);
        // One try as the page is left, and one before it if a slow machine paused in the typing. Not
        // over and over
        await page.waitForTimeout(1500);
        await waitForIdle(page, 500);
        expect(await failed()).toBeLessThanOrEqual(failedOnce + 2);

        await page.evaluate(() => ((window as any).failing = false));
        await page.getByTestId("timeline-previous").click();
        await expect(notes(page)).toHaveText("Alpha");
        await page.getByTestId("timeline-next").click();
        await waitForIdle(page);
        expect(await show.query(savedNotes)).toEqual([
            { notes: null },
            { notes: "<p>Alpha</p>" },
            { notes: null },
        ]);
    });
});
