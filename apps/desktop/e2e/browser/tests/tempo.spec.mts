import { test, expect } from "../fixtures.mjs";

// The music is edited on the timeline: Edit music holds the music file and its timing
test("Edit music offers the music file and an Import menu", async ({
    show,
}) => {
    const { page } = show;
    await expect(page.locator("#sidebar-launcher-music")).toHaveCount(0);
    await page.getByTestId("timeline-tempo-mode").click();
    await expect(page.getByTestId("tempo-add-music")).toBeVisible();
    await page.getByTestId("tempo-import").click();
    await expect(page.getByTestId("tempo-import-audio")).toBeVisible();
    await expect(page.getByTestId("tempo-import-score")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tempo-import-audio")).toBeHidden();
    // Escape closed only the menu
    await expect(page.getByRole("button", { name: "Done" })).toBeVisible();
});

// Tap tempo is the tapTempo action's key (T, #1493): it taps only while editing music, a held
// key taps once, and an open menu keeps it
test("T taps the tempo in Edit music, once per press", async ({ show }) => {
    const { page } = show;
    const panel = page.getByTestId("tap-tempo");
    await page.keyboard.press("t");
    await expect(panel).toHaveCount(0);
    await page.getByTestId("timeline-tempo-mode").click();
    await page.keyboard.press("t");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("1 tap");
    // A held T is one tap
    await page.keyboard.down("t");
    await page.keyboard.down("t");
    await page.keyboard.up("t");
    await expect(panel).toContainText("2 taps");
    // Not while a menu has the keys
    await page.getByTestId("tempo-import").click();
    await expect(page.getByTestId("tempo-import-audio")).toBeVisible();
    await page.keyboard.press("t");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tempo-import-audio")).toBeHidden();
    await expect(panel).toContainText("2 taps");
});

test("Import MusicXML says what it replaces, and Cancel changes nothing", async ({
    show,
}) => {
    const { page } = show;
    await page.getByTestId("timeline-tempo-mode").click();
    await page.getByTestId("tempo-import").click();
    await page.getByTestId("tempo-import-score").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("replace the show's");
    await expect(dialog).toContainText("stay on their counts");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    // Cancel closed only the dialog; Edit music is still on
    await expect(page.getByTestId("tempo-import")).toBeVisible();
});

/** A second of silence as a WAV, so the show has a music file */
function silentWavHex(): string {
    const rate = 8000;
    const data = Buffer.alloc(rate, 128);
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + data.length, 4);
    header.write("WAVEfmt ", 8); // cspell:disable-line
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate, 28);
    header.writeUInt16LE(1, 32);
    header.writeUInt16LE(8, 34);
    header.write("data", 36);
    header.writeUInt32LE(data.length, 40);
    return Buffer.concat([header, data]).toString("hex");
}

test.describe("with a music file", () => {
    test.use({
        seedSql: [
            `INSERT INTO audio_files (path, nickname, data, selected) VALUES ('/music/Opener.wav', 'Opener.wav', X'${silentWavHex()}', 1)`,
        ],
    });

    test("the music file's menu sets the music offset", async ({ show }) => {
        const { page } = show;
        await page.getByTestId("timeline-tempo-mode").click();
        const file = page.getByTestId("tempo-music-file");
        await expect(file).toContainText("Opener.wav");
        await file.click();
        await expect(page.getByTestId("tempo-music-offset")).toContainText(
            "0 s",
        );
        await page.getByTestId("tempo-music-offset").click();
        const input = page.getByTestId("tempo-music-offset-input");
        await expect(input).toHaveValue("0");
        await input.fill("0.5");
        await page.getByTestId("tempo-music-offset-set").click();
        await expect(page.getByRole("dialog")).toBeHidden();
        await file.click();
        await expect(page.getByTestId("tempo-music-offset")).toContainText(
            "0.5 s",
        );
    });
});
