// Shared by the shot files: guard work set up the way a user does it (equipment, positions, spins
// and tosses from the command palette), for the pictures in the Position cues and 3D View pages.
import { ensureSelected } from "./select.mjs";

/** Selects the marchers with these drill numbers: a click, then Shift-clicks. */
export async function selectMarchers(page, labels) {
    const points = await page.evaluate(
        (want) =>
            window.fieldTest
                .marchers()
                .filter((m) => want.includes(m.label))
                .map((m) => ({ x: m.screen.x, y: m.screen.y })),
        labels,
    );
    await page.keyboard.press("Escape");
    for (const [i, p] of points.entries())
        await page.mouse.click(p.x, p.y, {
            modifiers: i === 0 ? [] : ["Shift"],
        });
    await ensureSelected(page, labels);
    await page.mouse.move(800, 985);
    await page.waitForTimeout(300);
}

/** Runs a command by its name in the command palette, answering a question it asks. */
export async function runCommand(page, name, answer) {
    const mac = await page.evaluate(() => window.electron.isMacOS);
    await page.keyboard.press(mac ? "Meta+k" : "Control+k");
    await page.getByRole("combobox").fill(name);
    const option = page.getByRole("option").first();
    await option.waitFor();
    await page.waitForTimeout(400);
    const text = (await option.innerText()).trim();
    if (!text.startsWith(name))
        throw new Error(`the palette's first result is "${text}", not ${name}`);
    await page.keyboard.press("Enter");
    if (answer !== undefined) {
        await page.getByTestId("docked-command-input").fill(String(answer));
        await page.keyboard.press("Enter");
    }
    await page.waitForTimeout(700);
}

/** Moves the playhead `counts` counts later (earlier when negative). */
export async function stepCounts(page, counts) {
    const key = counts > 0 ? "Shift+KeyE" : "Shift+KeyQ";
    for (let i = 0; i < Math.abs(counts); i++) await page.keyboard.press(key);
    await page.waitForTimeout(400);
}

/**
 * Gives `labels` a list of `[counts to step first, command, toss number]`, starting at the
 * playhead: the marchers stay selected from one to the next.
 */
export async function giveWork(page, labels, work) {
    await selectMarchers(page, labels);
    for (const [step, name, number] of work) {
        await stepCounts(page, step);
        await runCommand(page, name, number);
    }
}
