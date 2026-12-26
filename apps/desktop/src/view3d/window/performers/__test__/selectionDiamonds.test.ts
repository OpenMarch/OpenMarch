import { describe, expect, it } from "vitest";
import {
    fakeShowPositions,
    linearTrack,
} from "@/view3d/__test__/fakePositions";
import { RING_Y, buildPerformerSlots } from "../performerData";
import {
    DIAMOND_BASE_M,
    diamondMinPx,
    SelectionDiamonds,
    writeDiamondMatrices,
} from "../selectionDiamonds";

const track = linearTrack({ x: 0, y: 0 }, { x: 10, y: 0 });
const slots = buildPerformerSlots(
    [1, 2, 3],
    fakeShowPositions(
        new Map([
            [1, track],
            [2, track],
            [3, track],
        ]),
    ),
);

describe("selection diamonds", () => {
    const write = (selected: number[], placed: number[]) => {
        const matrices = new Float32Array(3 * 16);
        const count = writeDiamondMatrices(
            slots,
            new Set(selected),
            Float32Array.of(1, 2, 3, 4, 5, 6),
            Uint8Array.from(placed),
            [1, 1, 1.1],
            Float32Array.of(0, 0, 0.5),
            matrices,
        );
        return { count, matrices };
    };

    it("stand over each selected performer's head, by their height and platform", () => {
        const { count, matrices } = write([1, 3], [1, 1, 1]);
        expect(count).toBe(2);
        expect([matrices[12], matrices[14]]).toEqual([1, 2]);
        expect(matrices[13]).toBeCloseTo(RING_Y + DIAMOND_BASE_M);
        expect([matrices[28], matrices[30]]).toEqual([5, 6]);
        expect(matrices[29]).toBeCloseTo(RING_Y + 0.5 + DIAMOND_BASE_M * 1.1);
    });

    it("skip selected performers who are off the field", () => {
        expect(write([1, 3], [0, 1, 1]).count).toBe(1);
        expect(write([], [1, 1, 1]).count).toBe(0);
    });

    it("shrink on screen as more are selected, but never for a few", () => {
        expect(diamondMinPx(5)).toBe(diamondMinPx(1));
        expect(diamondMinPx(300)).toBeLessThan(diamondMinPx(40));
        expect(diamondMinPx(40)).toBeLessThan(diamondMinPx(5));
    });

    it("aren't drawn at all with nobody to mark", () => {
        const diamonds = new SelectionDiamonds(3, "rgb(150, 126, 255)");
        expect(diamonds.mesh.visible).toBe(false);
        diamonds.show(2);
        expect([diamonds.mesh.visible, diamonds.mesh.count]).toEqual([true, 2]);
        diamonds.show(0);
        expect(diamonds.mesh.visible).toBe(false);
        diamonds.dispose();
    });
});
