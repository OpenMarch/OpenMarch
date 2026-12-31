// @vitest-environment node
/** Floor art a person picks by hand is read and cropped at any size: only a drill's is limited */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFloorImage } from "@/components/field/IndoorFloorPicker";
import { pngHeaderOnly } from "@/showAssets/modelImport/__test__/fixtures";
import { browserCropToFrame } from "../drillFieldPicture";

const large = pngHeaderOnly(20000, 10000);

describe("floor art of many pixels picked by hand", () => {
    const decode = vi.fn(async () => ({
        width: 20000,
        height: 10000,
        close: () => {},
    }));
    vi.stubGlobal("createImageBitmap", decode);
    vi.stubGlobal(
        "FileReader",
        class {
            result = "data:image/png;base64,";
            onload?: () => void;
            readAsDataURL() {
                this.onload?.();
            }
        },
    );
    afterEach(() => decode.mockClear());

    it("is read for the floor picker", async () => {
        expect(await readFloorImage(large)).toMatchObject({
            width: 20000,
            height: 10000,
        });
    });

    it("is cropped to the floor's frame, unless it has that shape already", async () => {
        expect(
            await browserCropToFrame(large, { width: 2, height: 1 }),
        ).toBeNull();
        expect(decode).toHaveBeenCalledTimes(1);
    });
});
