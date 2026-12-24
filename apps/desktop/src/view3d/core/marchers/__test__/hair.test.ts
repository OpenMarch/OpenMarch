import { describe, expect, it } from "vitest";
import {
    HAIR_COLORS,
    HAIR_STYLES,
    hairFor,
    hairShape,
    styleWeights,
    wearsHair,
    type HairDetail,
    type HairStyle,
} from "../hair";
import { ROUND_HEAD, headReach } from "../hair/head";
import { HAIR_FLOATS } from "../hair/mesh";
import { hairlineAt } from "../hair/shapes";
import { SKIN_TONES, defaultPerformerBody, sectionUniform } from "../looks";

const FRAMES = ["feminine", "masculine"] as const;
const DETAILS: HairDetail[] = ["high", "low", "block"];
/** The styles with nothing that hangs. */
const TIGHT = HAIR_STYLES.slice(0, HAIR_STYLES.indexOf("lowPony"));

/** A shape's vertices that ride the head, not a strand. */
function onHead(style: HairStyle, detail: HairDetail) {
    const { data } = hairShape(style, detail);
    const points: [number, number, number][] = [];
    for (let i = 0; i < data.length; i += HAIR_FLOATS)
        if (data[i + 3] < 0) points.push([data[i], data[i + 1], data[i + 2]]);
    return points;
}

describe("whose hair is whose", () => {
    it("is the same for a performer every time", () => {
        for (let id = 0; id < 300; id++)
            expect(defaultPerformerBody(id).hair).toEqual(
                defaultPerformerBody(id).hair,
            );
        // pinned: a show keeps its performers' hair from one version to the next
        expect([1, 2, 3, 4, 5, 6].map((id) => hairFor(id, "feminine", 2).style))
            .toMatchInlineSnapshot(`
              [
                "bubblePony",
                "crop",
                "curls",
                "braid",
                "halfUp",
                "crop",
              ]
            `);
    });

    it("draws the styles by their weights on either frame, at every skin tone", () => {
        const n = 6000;
        for (const frame of FRAMES)
            for (let tone = 0; tone < SKIN_TONES.length; tone++) {
                const weights = styleWeights(frame, tone);
                const all = weights.reduce((sum, [, w]) => sum + w, 0);
                const drawn = new Map<HairStyle, number>();
                for (let id = 0; id < n; id++) {
                    const { style } = hairFor(id, frame, tone);
                    drawn.set(style, (drawn.get(style) ?? 0) + 1);
                }
                for (const [style, w] of weights) {
                    const share = w / all;
                    const off = Math.abs((drawn.get(style) ?? 0) / n - share);
                    // five standard errors
                    expect(off, `${frame} ${tone} ${style}`).toBeLessThan(
                        5 * Math.sqrt((share * (1 - share)) / n),
                    );
                }
            }
    });

    it("weighs the frames differently, with no style on one alone", () => {
        const share = (frame: (typeof FRAMES)[number], styles: HairStyle[]) => {
            const weights = styleWeights(frame, 2);
            const of = (list: [HairStyle, number][]) =>
                list.reduce((sum, [, w]) => sum + w, 0);
            return (
                of(weights.filter(([s]) => styles.includes(s))) / of(weights)
            );
        };
        for (const frame of FRAMES)
            for (let tone = 0; tone < SKIN_TONES.length; tone++)
                for (const [style, w] of styleWeights(frame, tone))
                    expect(w, `${frame} ${tone} ${style}`).toBeGreaterThan(0);
        const short: HairStyle[] = ["crop", "swept", "curls", "fade"];
        expect(share("masculine", short)).toBeGreaterThan(0.5);
        expect(share("feminine", short)).toBeLessThan(0.15);
    });

    it("draws natural colors: blond and copper on the lighter tones only, dark hair on every one", () => {
        const brightness = (c: number) =>
            0.299 * (c >> 16) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255);
        const drawn = (tone: number) =>
            Array.from({ length: 800 }, (_, id) =>
                brightness(hairFor(id, "feminine", tone).color),
            );
        const light = brightness(HAIR_COLORS.lightBrown);
        const dark = brightness(HAIR_COLORS.espresso) * 1.13;
        for (let tone = 0; tone < SKIN_TONES.length; tone++) {
            const all = drawn(tone);
            expect(all.some((l) => l <= dark)).toBe(true);
            if (tone < 2) expect(all.some((l) => l > light)).toBe(true);
            if (tone > 3) expect(all.every((l) => l < light)).toBe(true);
        }
    });

    it("spreads length and fullness a little", () => {
        for (let id = 0; id < 500; id++) {
            const { length, volume } = hairFor(id, "masculine", 3);
            expect(Math.abs(length - 1)).toBeLessThanOrEqual(0.14);
            expect(Math.abs(volume - 1)).toBeLessThanOrEqual(0.1);
        }
    });
});

describe("what the styles look like", () => {
    it("has a hairline above the brow, by the ears and at the nape", () => {
        expect(hairlineAt(0)).toBeGreaterThan(1.72);
        expect(hairlineAt(Math.PI / 2)).toBeLessThan(1.7);
        expect(hairlineAt(Math.PI)).toBeLessThan(hairlineAt(Math.PI / 2));
        expect(hairlineAt(1)).toBeCloseTo(hairlineAt(-1));
    });

    it.each(HAIR_STYLES)("%s keeps off the eyes and the face", (style) => {
        for (const detail of ["high", "low"] as const)
            for (const [x, y, z] of onHead(style, detail))
                // the eyes are at 1.678
                if (z > 0.07 && Math.abs(x) < 0.05)
                    expect(y, detail).toBeGreaterThan(1.7);
    });

    it.each(HAIR_STYLES)("%s covers the crown and the back", (style) => {
        // every scalp point over the hairline has hair farther out
        const points = onHead(style, "high");
        const top = Math.max(...points.map((p) => p[1]));
        expect(top).toBeGreaterThan(1.8);
        expect(top).toBeLessThan(1.95);
        const back = points.filter(
            ([x, y, z]) => z < 0 && Math.abs(x) < 0.03 && y > 1.66 && y < 1.74,
        );
        expect(
            back.some(([x, y, z]) => headReach(ROUND_HEAD, x, y, z) > 1),
        ).toBe(true);
    });

    it("hangs only from the styles that swing", () => {
        for (const style of HAIR_STYLES)
            for (const detail of DETAILS) {
                const { data, strands } = hairShape(style, detail);
                expect(strands.length > 0, style).toBe(!TIGHT.includes(style));
                for (let i = 0; i < data.length; i++)
                    if (!Number.isFinite(data[i]))
                        throw new Error(`${style} ${detail}: ${i}`);
                for (let i = 3; i < data.length; i += HAIR_FLOATS)
                    if (data[i] >= strands.length)
                        throw new Error(`${style} ${detail}: no such strand`);
            }
    });

    it("is under 1,600 triangles near the camera, 260 far from it and 200 on the block head", () => {
        const triangles = (style: HairStyle, detail: HairDetail) =>
            hairShape(style, detail).data.length / HAIR_FLOATS / 3;
        for (const s of HAIR_STYLES) {
            expect(triangles(s, "high"), s).toBeLessThan(1600);
            expect(triangles(s, "low"), s).toBeLessThan(260);
            expect(triangles(s, "block"), s).toBeLessThan(200);
        }
    });
});

describe("wearsHair", () => {
    it("shows hair on the bare heads: the front ensemble and the guard", () => {
        for (const s of ["Marimba", "Synthesizer", "Color Guard", "Rifle"])
            expect(wearsHair(sectionUniform(s))).toBe(true);
    });

    it("hides it under a shako or a sousaphone's beret", () => {
        for (const s of ["Trumpet", "Snare", "Drum Major"])
            expect(wearsHair(sectionUniform(s))).toBe(false);
        expect(
            wearsHair(
                sectionUniform(
                    "Tuba",
                    "up",
                    undefined,
                    undefined,
                    undefined,
                    undefined,
                    { tuba: "sousaphone" },
                ),
            ),
        ).toBe(false);
    });
});
