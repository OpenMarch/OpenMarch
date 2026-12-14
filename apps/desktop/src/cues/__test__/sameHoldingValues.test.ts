import { describe, expect, it } from "vitest";
import { sameHoldingValues } from "../useCueCommands";

describe("sameHoldingValues (Select same equipment, #1382)", () => {
    const held: Record<number, string | null> = {
        1: "builtin:equipment.flag",
        2: "builtin:equipment.flag",
        3: "builtin:equipment.rifle",
        4: "builtin:equipment.none",
        5: null,
    };
    const heldBy = (id: number) => held[id];

    it("is what the selection holds, each value once", () => {
        expect(sameHoldingValues([1, 2], heldBy)).toEqual([
            "builtin:equipment.flag",
        ]);
        expect(sameHoldingValues([1, 3, 2], heldBy)).toEqual([
            "builtin:equipment.flag",
            "builtin:equipment.rifle",
        ]);
    });

    it("keeps empty hands as a value, and skips performers with no value or no count", () => {
        expect(sameHoldingValues([4, 5, 9], heldBy)).toEqual([
            "builtin:equipment.none",
        ]);
        expect(sameHoldingValues([1], () => undefined)).toEqual([]);
        expect(sameHoldingValues([], heldBy)).toEqual([]);
    });
});
