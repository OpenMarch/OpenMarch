import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTexture } from "three";
import {
    createScratch,
    GlyphAtlas,
    TextBatch,
    writeDistanceField,
    type TextLabel,
} from "../sdfText";

/** A glyph atlas without a canvas: every character is 1 unit wide. */
const stubAtlas = () =>
    ({
        texture: new DataTexture(new Uint8Array(4), 1, 1),
        glyph: () => ({ advance: 1 }),
        measure: (text: string) => [...text].length,
        writeGlyph: () => {},
    }) as unknown as GlyphAtlas;

const BLACK = [0, 0, 0, 1] as const;
const FAINT = [0, 0, 0, 0.75] as const;

const label = (
    text: string,
    color: TextLabel["color"],
    weight?: number,
): TextLabel => ({
    text,
    size: 14,
    color,
    weight,
});

const colors = (batch: TextBatch) =>
    Array.from(
        batch.mesh.geometry.getAttribute("aColor").array as Float32Array,
    );

const weights = (batch: TextBatch) =>
    Array.from(
        batch.mesh.geometry.getAttribute("aWeight").array as Float32Array,
    );

describe("TextBatch.setColors", () => {
    it("recolors every glyph of each label without laying the text out again", () => {
        const batch = new TextBatch(stubAtlas());
        batch.setLabels([
            label("T1", BLACK),
            label("", BLACK),
            label("B", BLACK),
        ]);
        const glyphs = batch.mesh.geometry.getAttribute("aGlyph");
        const color = batch.mesh.geometry.getAttribute("aColor");
        const version = color.version;

        batch.setColors((i) => (i === 0 ? FAINT : BLACK));

        // Same buffers, so nothing is reallocated or re-uploaded but the colors
        expect(batch.mesh.geometry.getAttribute("aGlyph")).toBe(glyphs);
        expect(batch.mesh.geometry.getAttribute("aColor")).toBe(color);
        expect(color.version).toBeGreaterThan(version);
        // T1's two glyphs are faint; B (label 2) stays black
        expect(colors(batch)).toEqual([...FAINT, ...FAINT, ...BLACK]);
    });

    it("does nothing before any labels are laid out", () => {
        const batch = new TextBatch(stubAtlas());
        expect(() => batch.setColors(() => FAINT)).not.toThrow();
    });
});

describe("TextBatch.setWeights", () => {
    it("draws every label as the font draws it unless it says otherwise", () => {
        const batch = new TextBatch(stubAtlas());
        batch.setLabels([label("T1", BLACK), label("B", BLACK, 0.02)]);
        expect(weights(batch)).toEqual([0, 0, Math.fround(0.02)]);
    });

    it("thins each label's glyphs without laying the text out again or recoloring", () => {
        const batch = new TextBatch(stubAtlas());
        batch.setLabels([
            label("T1", BLACK),
            label("", BLACK),
            label("M12", BLACK),
        ]);
        const geometry = batch.mesh.geometry;
        const others = ["aGlyph", "aUv", "aScaleRot", "aColor", "aAnchor"].map(
            (name) => {
                const attr = geometry.getAttribute(name);
                return { name, attr, version: attr.version };
            },
        );
        const weight = geometry.getAttribute("aWeight");
        const version = weight.version;

        batch.setWeights((i) => (i === 2 ? 0.03 : 0));

        // Only the weight buffer is rewritten and uploaded
        expect(geometry.getAttribute("aWeight")).toBe(weight);
        expect(weight.version).toBeGreaterThan(version);
        for (const { name, attr, version } of others) {
            expect(geometry.getAttribute(name), name).toBe(attr);
            expect(attr.version, name).toBe(version);
        }
        // T1's two glyphs as drawn; M12's three thinner
        const thin = Math.fround(0.03);
        expect(weights(batch)).toEqual([0, 0, thin, thin, thin]);
        expect(colors(batch)).toEqual([
            ...BLACK,
            ...BLACK,
            ...BLACK,
            ...BLACK,
            ...BLACK,
        ]);
    });

    it("does nothing before any labels are laid out", () => {
        const batch = new TextBatch(stubAtlas());
        expect(() => batch.setWeights(() => 0.03)).not.toThrow();
    });
});

describe("writeDistanceField", () => {
    const CELL = 64;

    /** A cell's canvas pixels, with each pixel's alpha (0 to 255) from `alpha`. */
    const cellImage = (alpha: (x: number, y: number) => number) => {
        const img = new Uint8ClampedArray(CELL * CELL * 4);
        for (let p = 0; p < CELL * CELL; p++)
            img[p * 4 + 3] = alpha(p % CELL, Math.floor(p / CELL));
        return img;
    };

    /** The field worked out pixel by pixel over the whole cell, with no shortcuts. */
    const wholeCell = (img: Uint8ClampedArray) => {
        const ink: number[][] = [];
        const blank: number[][] = [];
        for (let p = 0; p < CELL * CELL; p++) {
            const a = img[p * 4 + 3] / 255;
            const at = [p % CELL, Math.floor(p / CELL)];
            const d = 0.5 - a;
            if (a > 0) ink.push([...at, a < 1 && d > 0 ? d * d : 0]);
            if (a < 1) blank.push([...at, a > 0 && d < 0 ? d * d : 0]);
        }
        const nearest = (from: number[][], x: number, y: number) =>
            from.reduce(
                (best, [fx, fy, d]) =>
                    Math.min(best, (x - fx) ** 2 + (y - fy) ** 2 + d),
                1e20,
            );
        return Uint8Array.from({ length: CELL * CELL }, (_, p) => {
            const x = p % CELL;
            const y = Math.floor(p / CELL);
            const d =
                Math.sqrt(nearest(ink, x, y)) - Math.sqrt(nearest(blank, x, y));
            const value = Math.round(255 - 255 * (d / 12 + 0.25));
            return Math.max(0, Math.min(255, value));
        });
    };

    it.each<[string, (x: number, y: number) => number]>([
        ["a blank cell", () => 0],
        ["one pixel", (x, y) => (x === 30 && y === 20 ? 255 : 0)],
        [
            "a ring with soft edges",
            (x, y) =>
                255 *
                Math.max(
                    0,
                    Math.min(1, 6.3 - Math.abs(Math.hypot(x - 30, y - 34) - 9)),
                ),
        ],
        [
            "two strokes, one running off the cell",
            (x, y) => (x >= 58 || (x > 8 && x < 12 && y > 40) ? 255 : 0),
        ],
    ])("matches the whole cell for %s", (_, alpha) => {
        const img = cellImage(alpha);
        const scratch = createScratch();
        // Left over from the glyph before
        scratch.outer.fill(3);
        scratch.inner.fill(3);
        const out = new Uint8Array(CELL * CELL);
        writeDistanceField(img, out, 0, CELL, scratch);
        expect(out).toEqual(wholeCell(img));
    });
});

describe("GlyphAtlas", () => {
    /** A 2D context that "draws" each character as its own block of ink; the text it drew. */
    const stubCanvas = () => {
        const drawn: string[] = [];
        let ink = "";
        const context = {
            clearRect: () => (ink = ""),
            fillText: (ch: string) => {
                ink = ch;
                drawn.push(ch);
            },
            measureText: (ch: string) => ({ width: ch.charCodeAt(0) / 4 }),
            getImageData: (_x: number, _y: number, w: number, h: number) => {
                const data = new Uint8ClampedArray(w * h * 4);
                if (ink !== " ")
                    for (let y = 10; y < 40; y++)
                        for (let x = 10; x < 10 + (ink.charCodeAt(0) % 30); x++)
                            data[(y * w + x) * 4 + 3] = x === 10 ? 128 : 255;
                return { data };
            },
        };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
            context as unknown as null,
        );
        return drawn;
    };
    const pixels = (atlas: GlyphAtlas) =>
        Array.from(atlas.texture.image.data as Uint8Array);

    // Sheets are kept per font, so each test has its own
    afterEach(() => vi.restoreAllMocks());

    it("draws a glyph the first time it is used, and once", () => {
        const drawn = stubCanvas();
        const atlas = new GlyphAtlas("Once");
        expect(drawn).toEqual([]);
        const uploads = atlas.texture.version;

        const first = atlas.glyph("A");
        expect(atlas.texture.version).toBeGreaterThan(uploads);
        const uploaded = atlas.texture.version;
        expect(atlas.glyph("A")).toBe(first);
        expect(atlas.measure("AA")).toBe(first.advance * 2);

        expect(drawn).toEqual(["A"]);
        expect(atlas.texture.version).toBe(uploaded);
    });

    it("makes the same atlas in any order", () => {
        stubCanvas();
        const chars = Array.from({ length: 95 }, (_, i) =>
            String.fromCharCode(32 + i),
        );
        const forward = new GlyphAtlas("Forward");
        const backward = new GlyphAtlas("Backward");
        const glyphs = chars.map((ch) => forward.glyph(ch));
        for (const ch of [...chars].reverse()) backward.glyph(ch);

        expect(chars.map((ch) => backward.glyph(ch))).toEqual(glyphs);
        expect(pixels(backward)).toEqual(pixels(forward));
        // Every glyph has a cell of its own
        expect(new Set(glyphs.map(({ x, y }) => `${x},${y}`)).size).toBe(95);
    });

    it("shares its glyphs with other atlases of the font, each uploading them itself", () => {
        const drawn = stubCanvas();
        const first = new GlyphAtlas("Shared");
        const second = new GlyphAtlas("Shared");
        const before = second.texture.version;

        const glyph = first.glyph("A");
        expect(second.texture.version).toBe(before);
        expect(second.glyph("A")).toBe(glyph);
        expect(second.texture.version).toBeGreaterThan(before);

        expect(drawn).toEqual(["A"]);
        expect(pixels(second)).toEqual(pixels(first));
    });

    it("draws ? for a character outside the atlas", () => {
        const drawn = stubCanvas();
        const atlas = new GlyphAtlas("Outside");
        for (const ch of ["é", "日", "😀", "\n", "\u007f"])
            expect(atlas.glyph(ch)).toBe(atlas.glyph("?"));
        expect(drawn).toEqual(["?"]);
    });
});
