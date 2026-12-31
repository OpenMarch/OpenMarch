import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { seedShowSql } from "../seed.mjs";
import { waitForField } from "../app.mjs";

/**
 * The PDF library draws only PNG and JPEG, so an export hands the PDFs a converted field image
 * when the show's is anything else (#1258). The harness writes that image beside the charts.
 */

/** 4 by 1 pictures: a red WebP and GIF, and a half see-through blue WebP. */
const IMAGES = {
    WebP: "524946461c000000574542505650384c0f0000002f030000000710fd8ffe0722a2ff0100",
    GIF: "474946383961040001008000004c6971ff000021f90405000000002c00000000040001000002028c53003b",
    "see-through WebP":
        "524946461c000000574542505650384c0f0000002f030000100710d1ff020622a2ff0100",
    PNG: "89504e470d0a1a0a0000000d4948445200000004000000010802000000765e989a0000000d49444154789c6338a1a10147001efd04610bd608430000000049454e44ae426082",
};

/** 4000 by 2000 WebPs: all red, and with the right half see-through. */
const LARGE_IMAGES = {
    opaque:
        "5249464674010000574542505650384c680100002f9fcff3010710fd8ffe070ca46d33fff6b73f11fdcff0" +
        "9ffffce73ffff9cf7ffef3".repeat(30) +
        "9ffffce77f6500",
    "see-through":
        "5249464698010000574542505650384c8b0100002f9fcff3110f10f31ff31f0c326108fd4b8bc0b788fe4f4087cff0" +
        "fcc77f".repeat(122) +
        "ff0100",
};

const seedSql = (image: string) => [
    ...seedShowSql({
        beats: 16,
        measureStarts: [1, 5, 9, 13],
        pageStarts: [1],
        marchers: [{ id: 1, section: "Trumpet", prefix: "T", order: 1 }],
        positions: [[[1, 400, 300]], [[1, 600, 300]]],
    }),
    `UPDATE field_properties SET
        json_data = json_set(json_data, '$.showFieldImage', json('true')),
        image = X'${image}'`,
];

async function exportDrillCharts(page: Page) {
    await page.getByRole("tab", { name: "File" }).click();
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("tab", { name: "Drill Charts" }).click();
    const exportButton = page
        .getByRole("dialog")
        .getByRole("button", { name: "Export", exact: true });
    await expect(exportButton).toBeEnabled();
    await exportButton.click();
    await expect(page.getByText("Drill charts exported as PDF")).toBeVisible({
        timeout: 60_000,
    });
}

/** The converted field image an export wrote. */
const convertedPath = (show: Show) =>
    path.join(
        path.dirname(show.videoExportPath),
        "exported-drill-charts",
        "field-image",
    );

/** The first pixel of an image, as the browser decodes it. */
const firstPixel = (page: Page, image: Buffer) =>
    page.evaluate(
        async (bytes) => {
            const bitmap = await createImageBitmap(
                new Blob([Uint8Array.from(bytes)]),
            );
            const context = new OffscreenCanvas(
                bitmap.width,
                bitmap.height,
            ).getContext("2d")!;
            context.drawImage(bitmap, 0, 0);
            return {
                size: [bitmap.width, bitmap.height],
                rgba: [...context.getImageData(0, 0, 1, 1).data],
            };
        },
        [...image],
    );

for (const [name, image] of Object.entries(IMAGES))
    test.describe(`a ${name} field image`, () => {
        test.use({ seedSql: seedSql(image) });

        test("reaches the drill chart PDFs in a format they draw", async ({
            show,
        }) => {
            const { page } = show;
            await waitForField(page);
            await exportDrillCharts(page);

            const file = convertedPath(show);
            if (name === "PNG") {
                // Drawn as it is
                expect(fs.existsSync(file)).toBe(false);
                return;
            }
            const converted = fs.readFileSync(file);
            expect(converted.toString("hex")).toMatch(/^(89504e47|ffd8)/);
            const { size, rgba } = await firstPixel(page, converted);
            expect(size).toEqual([4, 1]);
            const original = await firstPixel(page, Buffer.from(image, "hex"));
            for (const [i, channel] of rgba.entries())
                expect(
                    Math.abs(channel - original.rgba[i]!),
                ).toBeLessThanOrEqual(3);
        });
    });

for (const [kind, image] of Object.entries(LARGE_IMAGES))
    test.describe(`a large ${kind} field image`, () => {
        test.use({ seedSql: seedSql(image) });

        test("is scaled down, in a format every PDF draws quickly", async ({
            show,
        }) => {
            const { page } = show;
            await waitForField(page);
            await exportDrillCharts(page);

            const converted = fs.readFileSync(convertedPath(show));
            // PDFKit takes a PNG's see-through part out for each PDF, so an opaque one is a JPEG
            expect(converted.toString("hex")).toMatch(
                kind === "opaque" ? /^ffd8/ : /^89504e47/,
            );
            const { size, rgba } = await firstPixel(page, converted);
            expect(size).toEqual([3000, 1500]);
            for (const [i, channel] of [255, 0, 0, 255].entries())
                expect(Math.abs(channel - rgba[i]!)).toBeLessThanOrEqual(3);
        });
    });
