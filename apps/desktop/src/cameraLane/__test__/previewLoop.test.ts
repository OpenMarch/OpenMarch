// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PREVIEW_HOLD_MS, previewT } from "../previewLoop";

describe("previewT", () => {
    it("holds on the outgoing camera, plays the transition, holds on the incoming one, and loops", () => {
        const d = 2000;
        expect(previewT(0, d)).toBe(0);
        expect(previewT(PREVIEW_HOLD_MS - 1, d)).toBe(0);
        expect(previewT(PREVIEW_HOLD_MS + 1000, d)).toBeCloseTo(0.5);
        expect(previewT(PREVIEW_HOLD_MS + d + 10, d)).toBe(1);
        expect(previewT(PREVIEW_HOLD_MS * 2 + d + 1, d)).toBe(0);
    });

    it("gives a cut time to show both cameras", () => {
        expect(previewT(PREVIEW_HOLD_MS + 300, 0)).toBeCloseTo(0.5);
    });
});
