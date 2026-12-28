import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { MAX_UNZIPPED_PACKAGE_BYTES, parseDrillPackage } from "../package";
import { writeThreeDj } from "./threeDzWriter";

const MB = 1024 * 1024;

/** A small package: one marcher, and `audioBytes` of silence that compresses to almost nothing */
async function packageWith(audioBytes: number) {
    const zip = new JSZip();
    zip.file(
        "show.3dj",
        await writeThreeDj({
            markers: [
                { id: "1", kind: "cast", label: "T1", track: [{ x: 0, y: 0 }] },
            ],
            sets: [{ name: "1", count: 0 }],
        }),
    );
    zip.file("music.wav", new Uint8Array(audioBytes));
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** `bytes` with every size the zip lists for `name` replaced by `size` */
function withListedSize(bytes: Uint8Array, name: string, size: number) {
    const out = bytes.slice();
    const view = new DataView(out.buffer);
    const text = new TextDecoder("latin1").decode(out);
    for (
        let at = text.indexOf(name);
        at >= 0;
        at = text.indexOf(name, at + 1)
    ) {
        // A local header's name starts 30 bytes in, a central directory entry's 46
        if (view.getUint32(at - 30, true) === 0x04034b50)
            view.setUint32(at - 8, size, true);
        if (view.getUint32(at - 46, true) === 0x02014b50)
            view.setUint32(at - 22, size, true);
    }
    return out;
}

const TOO_LARGE = /unzips to more than \d+ MB/;

describe("a package's unzipped size", () => {
    it("reads a package within the limit", async () => {
        const show = await parseDrillPackage(await packageWith(MB), {
            maxUnzippedBytes: 2 * MB,
        });
        expect(show.audio?.data.length).toBe(MB);
    });

    it("refuses one whose listed sizes pass the limit", async () => {
        const bytes = withListedSize(
            await packageWith(16),
            "music.wav",
            MAX_UNZIPPED_PACKAGE_BYTES + 1,
        );
        await expect(parseDrillPackage(bytes)).rejects.toThrow(TOO_LARGE);
    });

    it("refuses one that unzips past the limit while listing less", async () => {
        const bytes = withListedSize(
            await packageWith(4 * MB),
            "music.wav",
            16,
        );
        await expect(
            parseDrillPackage(bytes, { maxUnzippedBytes: MB }),
        ).rejects.toThrow(TOO_LARGE);
    });
});
