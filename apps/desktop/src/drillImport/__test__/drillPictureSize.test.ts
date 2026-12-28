// @vitest-environment node
/** A picture of too many pixels is refused by its header, never decoded */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFloorImage } from "@/components/field/IndoorFloorPicker";
import { pngHeaderOnly } from "@/showAssets/modelImport/__test__/fixtures";
import { browserCropImage, browserCropToFrame } from "../drillFieldPicture";

const huge = pngHeaderOnly(20000, 20000);
const rect = { x: 0, y: 0, width: 10, height: 10 };

describe("a picture too large to decode", () => {
    const decode = vi.fn();
    vi.stubGlobal("createImageBitmap", decode);
    afterEach(() => decode.mockClear());

    it("is not cropped to a field", async () => {
        await expect(browserCropImage(huge, "image/png", rect)).rejects.toThrow(
            "too many pixels",
        );
        expect(decode).not.toHaveBeenCalled();
    });

    it("is not cropped to a floor's frame", async () => {
        await expect(
            browserCropToFrame(huge, { width: 2, height: 1 }),
        ).rejects.toThrow("too many pixels");
        expect(decode).not.toHaveBeenCalled();
    });

    it("is not read for the floor picker", async () => {
        expect(await readFloorImage(huge)).toBeNull();
        expect(decode).not.toHaveBeenCalled();
    });
});
