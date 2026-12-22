import { describe, expect, it } from "vitest";
import {
    HAIR_COLORS,
    HAIR_STYLES,
    WORN_HAIR_STYLES,
    hairColor,
    hairPieces,
    hairStyleFor,
    hairlineAt,
    wearsHair,
} from "../hair";
import { SKIN_TONES, sectionUniform } from "../looks";

describe("hairPieces", () => {
    const [hair] = hairPieces();
    const points: [number, number, number][] = [];
    for (let i = 0; i < hair.positions.length; i += 3)
        points.push([
            hair.positions[i],
            hair.positions[i + 1],
            hair.positions[i + 2],
        ]);

    it("rides the head", () => expect(hair.bone).toBe("head"));

    it("sits on the crown, clear of the head's top and sides", () => {
        const top = Math.max(...points.map((p) => p[1]));
        // the om-pose crown is at 1.80 m
        expect(top).toBeGreaterThan(1.805);
        expect(top).toBeLessThan(1.83);
        const side = Math.max(...points.map((p) => Math.abs(p[0])));
        // the head's sides are ±0.094
        expect(side).toBeGreaterThan(0.095);
        expect(side).toBeLessThan(0.115);
    });

    it("stops above the brow in front, over the ears at the sides and at the nape", () => {
        expect(hairlineAt(0)).toBeGreaterThan(hairlineAt(Math.PI / 2));
        expect(hairlineAt(Math.PI / 2)).toBeGreaterThan(hairlineAt(Math.PI));
        // in front of the face (z > 0.07) nothing hangs below the brow, which is above the eyes
        for (const p of points)
            if (p[2] > 0.07) expect(p[1]).toBeGreaterThan(1.7);
        const low = Math.min(...points.map((p) => p[1]));
        expect(low).toBeGreaterThan(1.64);
    });

    it("faces its normals out from the skull", () => {
        for (let i = 0; i < hair.positions.length; i += 3) {
            const out =
                hair.positions[i] * hair.normals[i] +
                (hair.positions[i + 1] - 1.7) * hair.normals[i + 1] +
                (hair.positions[i + 2] + 0.004) * hair.normals[i + 2];
            expect(out).toBeGreaterThan(-1e-9);
        }
    });
});

describe("hair styles", () => {
    it.each(HAIR_STYLES)(
        "%s rides the head, over the skull, faces out",
        (style) => {
            const pieces = hairPieces(style);
            for (const p of pieces) {
                expect(p.bone).toBe("head");
                expect(p.indices.length).toBeGreaterThan(0);
                const ys: number[] = [];
                for (let i = 1; i < p.positions.length; i += 3)
                    ys.push(p.positions[i]);
                // never above a hand's breadth over the crown (1.80), never below the jaw
                expect(Math.max(...ys)).toBeLessThan(1.86);
                expect(Math.min(...ys)).toBeGreaterThan(1.55);
            }
            // the shell's normals face out from the skull
            const [shell] = pieces;
            for (let i = 0; i < shell.positions.length; i += 3) {
                const out =
                    shell.positions[i] * shell.normals[i] +
                    (shell.positions[i + 1] - 1.7) * shell.normals[i + 1] +
                    (shell.positions[i + 2] + 0.004) * shell.normals[i + 2];
                expect(out).toBeGreaterThan(-1e-9);
            }
        },
    );

    it("keeps every style's hair off the eyes", () => {
        // the eyes span y 1.659–1.697 at the face's front
        for (const style of HAIR_STYLES)
            for (const p of hairPieces(style))
                for (let i = 0; i < p.positions.length; i += 3) {
                    const [x, y, z] = p.positions.slice(i, i + 3);
                    if (z > 0.07 && Math.abs(x) < 0.05)
                        expect(y, style).toBeGreaterThan(1.7);
                }
    });

    it("draws a performer's style the same every time, from the styles worn", () => {
        for (let seed = 0; seed < 50; seed++) {
            expect(hairStyleFor(seed)).toBe(hairStyleFor(seed));
            expect(WORN_HAIR_STYLES).toContain(hairStyleFor(seed));
        }
        const drawn = new Set(
            Array.from({ length: 200 }, (_, s) => hairStyleFor(s, HAIR_STYLES)),
        );
        expect(drawn.size).toBe(HAIR_STYLES.length);
    });
});

describe("hairColor", () => {
    it("is the same for a performer every time", () => {
        expect(hairColor(SKIN_TONES[2], 17)).toBe(hairColor(SKIN_TONES[2], 17));
    });

    it("draws from the palette, dark for the darker skin tones", () => {
        const dark = new Set<number>();
        const light = new Set<number>();
        for (let seed = 0; seed < 400; seed++) {
            for (const t of SKIN_TONES.slice(3)) dark.add(hairColor(t, seed));
            for (const t of SKIN_TONES.slice(0, 3))
                light.add(hairColor(t, seed));
        }
        expect(
            [...dark].every((c) =>
                HAIR_COLORS.slice(0, 3).includes(c as never),
            ),
        ).toBe(true);
        expect(light.size).toBe(HAIR_COLORS.length);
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
                    undefined,
                    {
                        tuba: "sousaphone",
                    },
                ),
            ),
        ).toBe(false);
    });
});
