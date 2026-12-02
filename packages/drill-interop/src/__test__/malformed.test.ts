import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { parseDrillPackage } from "../package";
import { BinaryReader, BinaryReaderError } from "../binaryReader";

const be32 = (n: number) => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, n, false);
    return b;
};
const ascii = (s: string) => new TextEncoder().encode(s);
const concat = (...parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
};
const packageOf = async (document: Uint8Array) => {
    const zip = new JSZip();
    zip.file("show.3dj", document);
    return zip.generateAsync({ type: "uint8array" });
};

describe("damaged .3dz files throw instead of hanging", () => {
    it("a chunk with a negative length", async () => {
        // A SEL2 chunk whose length points back at itself looped forever
        const document = concat(
            ascii("3DJV"),
            be32(0),
            ascii("SEL2"),
            be32(-8),
        );
        await expect(
            parseDrillPackage(await packageOf(document)),
        ).rejects.toThrow(BinaryReaderError);
    });

    it("a performer label longer than the file", async () => {
        // A cast entry claiming a 2 GB label ran out of memory building the string
        const cast = concat(
            new Uint8Array([0, 1]),
            new Uint8Array(8),
            new Uint8Array([0x7f, 0xff, 0xff, 0xff]),
        );
        const document = concat(
            ascii("3DJV"),
            be32(0),
            ascii("CST7"),
            be32(cast.length),
            cast,
            ascii("END."),
        );
        await expect(
            parseDrillPackage(await packageOf(document)),
        ).rejects.toThrow(BinaryReaderError);
    });

    it("a file shorter than its tag", async () => {
        await expect(
            parseDrillPackage(await packageOf(ascii("3D"))),
        ).rejects.toThrow("Not a recognized drill document");
    });
});

describe("BinaryReader bounds", () => {
    const reader = () => new BinaryReader(new Uint8Array([1, 2, 3, 4]));

    it("refuses negative and oversized lengths", () => {
        for (const read of [
            (r: BinaryReader) => r.skip(-1),
            (r: BinaryReader) => r.skip(5),
            (r: BinaryReader) => r.ascii(5),
            (r: BinaryReader) => r.utf8(-2),
            (r: BinaryReader) => r.slice(10),
            (r: BinaryReader) => r.seek(9),
        ])
            expect(() => read(reader())).toThrow(BinaryReaderError);
    });

    it("still reads up to the last byte", () => {
        const r = reader();
        expect(r.ascii(2)).toBe("\u0001\u0002");
        r.skip(1);
        expect(r.slice(1)).toEqual(new Uint8Array([4]));
        expect(r.remaining).toBe(0);
    });
});
