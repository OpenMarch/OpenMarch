import { test, expect } from "../fixtures.mjs";
import { expectCanvasMatchesShow } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

const seedShow = seedShowSql({
    beats: 16,
    measureStarts: [1, 5, 9, 13],
    pageStarts: [1],
    marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
    positions: [[[1, 400, 300]], [[1, 600, 300]]],
});

for (const music of [false, true])
    test.describe(music ? "music the app can't decode" : "no music", () => {
        test.use({
            allowedPageErrors: music ? [/Audio decode error/] : [],
            seedSql: music
                ? [
                      ...seedShow,
                      // Stands in for a file the picker allows but Chromium can't decode, such as an
                      // Apple Lossless .m4a
                      `INSERT INTO audio_files (path, nickname, data, selected) VALUES ('/music/show.m4a', 'show.m4a', x'00000000', 1)`,
                  ]
                : seedShow,
        });

        test(`Play moves the marchers in a show with ${music ? "music the app can't decode" : "no music (control)"}`, async ({
            show,
        }) => {
            const { page } = show;
            await expectCanvasMatchesShow(show);
            if (music)
                await expect(
                    page.getByText("Failed to decode audio file").first(),
                ).toBeVisible();
            await page.waitForTimeout(1500);
            // Said once, though the show's offset and length load after the music
            await expect(
                page.getByText("Failed to decode audio file"),
            ).toHaveCount(music ? 1 : 0);
            await page.keyboard.press("Space");
            const seen = await page.evaluate(
                () =>
                    new Promise<number[]>((resolve) => {
                        const xs: number[] = [];
                        const start = performance.now();
                        const read = () => {
                            xs.push(window.fieldTest!.marchers()[0]!.x);
                            if (performance.now() - start < 2500)
                                requestAnimationFrame(read);
                            else resolve(xs);
                        };
                        read();
                    }),
            );
            expect(
                seen.filter((x) => x > 401 && x < 599).length,
                "frames drawn mid-move",
            ).toBeGreaterThan(5);
        });
    });
