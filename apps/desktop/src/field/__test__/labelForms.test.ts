// @vitest-environment node
import { describe, expect, it } from "vitest";
import { autoLabelScale, labelsTouch, type LabelBox } from "../labelForms";

const box = (x: number, y = 0) => ({ x, y, width: 34, height: 14 });

describe("labels that touch", () => {
    it("finds a pair that would touch, wherever it is in the list", () => {
        // 2 steps (24 units) apart touch; the last one is far away
        expect(labelsTouch([box(0), box(24), box(200)])).toBe(true);
        expect(labelsTouch([box(0), box(200), box(224)])).toBe(true);
        expect(labelsTouch([box(0), box(200)])).toBe(false);
        expect(labelsTouch([box(0)])).toBe(false);
        // Single-character labels, taller than they are wide, one above the other
        const tall = (y: number): LabelBox => ({
            x: 0,
            y,
            width: 7.7,
            height: 14,
        });
        expect(labelsTouch([tall(9.6), tall(21.6)])).toBe(true);
        expect(labelsTouch([tall(9.6), tall(23.6)])).toBe(false);
    });

    it("lets labels in different rows be", () => {
        expect(labelsTouch([box(0, 0), box(10, 40)])).toBe(false);
    });

    it("agrees with checking every pair, off the field's edges too", () => {
        let seed = 7;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const everyPair = (boxes: readonly LabelBox[], gap = 2) =>
            boxes.some((a, i) =>
                boxes
                    .slice(0, i)
                    .some(
                        (b) =>
                            Math.abs(a.x - b.x) <
                                (a.width + b.width) / 2 + gap &&
                            Math.abs(a.y - b.y) < (a.height + b.height) / 2,
                    ),
            );
        const answers = new Set<boolean>();
        for (let round = 0; round < 2000; round++) {
            const spread = 100 + random() ** 3 * 4000;
            // Some rounds with every label taller than it is wide
            const widest = 6 + random() * 44;
            const boxes = Array.from({ length: 6 }, () => ({
                x: (random() - 0.3) * spread,
                y: (random() - 0.3) * spread,
                width: widest * (0.6 + random() * 0.4),
                height: 14,
            }));
            const touch = everyPair(boxes);
            answers.add(touch);
            expect(labelsTouch(boxes)).toBe(touch);
        }
        expect(answers.size).toBe(2);
    });
});

describe("auto label size", () => {
    const row = (gap: number) => (scale: number) =>
        [0, 1, 2].map((i) => ({
            x: i * gap,
            y: 0,
            width: 34 * scale,
            height: 14 * scale,
        }));

    it("keeps the full size while no labels touch", () => {
        expect(autoLabelScale(row(100))).toBe(1);
    });

    it("shrinks every label to the largest size where none touch", () => {
        expect(autoLabelScale(row(32))).toBe(0.85);
    });

    it("stops at the smallest readable size", () => {
        expect(autoLabelScale(row(5))).toBe(0.6);
    });
});
