import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { parseDrillPackage } from "../package";
import { parseDrillDocument } from "../document";
import { BinaryReader, BinaryReaderError } from "../binaryReader";
import { followShow } from "./threeDzShows";
import { writeThreeDj } from "./threeDzWriter";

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

describe("crafted .3dz files fail fast instead of hanging", () => {
    it.each([1e7, 0.000001, -1.6, 0.001, 1000])(
        "refuses a grid scale of %s steps per unit",
        async (spu) => {
            // A follow show at 1e7 steps per unit took 83 s: the follow pass walked every
            // grid cell its trail covered
            const bytes = await writeThreeDj({
                ...followShow(),
                stepsPerUnit: { x: 1.6, y: spu },
            });
            await expect(parseDrillDocument(bytes)).rejects.toThrow(
                BinaryReaderError,
            );
        },
    );

    it("still reads the step sizes real fields use", async () => {
        for (const spu of [0.5, 1.6, 2]) {
            const document = await parseDrillDocument(
                await writeThreeDj({
                    ...followShow(),
                    stepsPerUnit: { x: spu, y: spu },
                }),
            );
            expect(document.grid.stepInches).toBeCloseTo(36 / spu, 5);
            // Measured in yards whatever the step
            expect(document.grid.stepsPerUnitX).toBeCloseTo(1.6, 5);
        }
    });

    it("a follow show with one performer jumping far across the field in one count", async () => {
        // Every grid cell between the two spots was scanned for start spots: billions of cells
        const show = followShow();
        const [first, ...rest] = show.markers;
        const track = first!.track.map((p, c) =>
            c === 8 && p ? { x: p.x + 1e5, y: p.y + 1e5 } : p,
        );
        const started = performance.now();
        await parseDrillDocument(
            await writeThreeDj({
                ...show,
                stepsPerUnit: { x: 100, y: 100 },
                markers: [{ ...first!, track }, ...rest],
            }),
        );
        expect(performance.now() - started).toBeLessThan(5_000);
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
