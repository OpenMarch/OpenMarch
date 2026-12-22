// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueValueLookup } from "@openmarch/core";
import type { DrillCarry } from "@openmarch/drill-interop";
import { carryForSection, guardCarry } from "@/view3d/core/instruments/catalog";
import {
    carryForValue,
    slotEquipment,
} from "@/view3d/core/marchers/equipmentSpans";

// The Equipment values `planDrillCues` writes, one per kind of thing a drill says is held
const CARRIES: readonly DrillCarry[] = [
    "winds",
    "battery",
    "flag",
    "rifle",
    "sabre",
    "none",
];
const valueOf = (carry: DrillCarry) => `builtin:equipment.${carry}`;

describe("the Equipment values a drill import writes", () => {
    const lookup = cueValueLookup();

    it("are all built-in values that hold what the drill says", () => {
        for (const carry of CARRIES) {
            const value = lookup(valueOf(carry));
            expect(value?.type, carry).toBe("equipment");
            expect(value?.holds, carry).toBe(carry);
        }
    });

    it("swap a flag performer's model in the 3D View: flag, rifle, sabre, empty hands", () => {
        const flag6 = carryForSection("Color Guard");
        expect(carryForValue(valueOf("flag"), "flag", flag6)).toBe(flag6);
        expect(carryForValue(valueOf("rifle"), "rifle", flag6)).toEqual(
            guardCarry("rifle"),
        );
        expect(carryForValue(valueOf("sabre"), "sabre", flag6)).toEqual(
            guardCarry("sabre"),
        );
        expect(carryForValue(valueOf("none"), "none", flag6)).toBeNull();
    });

    it("draw a sabre for a Rifle-section sabre performer from count 0, and swap on each switch", () => {
        // what an imported sabre starter gets: the Rifle section, a sabre cue on beat 0, then
        // a flag from count 9 and back to the sabre from count 17
        const rifle = carryForSection("Rifle");
        const segment = (from: number, to: number, carry: DrillCarry) => ({
            from,
            to,
            kind: "equipment" as const,
            value: valueOf(carry),
            label: carry,
            settings: {},
            cueId: 1,
        });
        const segments = [
            segment(0, 9, "sabre"),
            segment(9, 17, "flag"),
            segment(17, 40, "sabre"),
        ];
        const holdsAt = (count: number): DrillCarry =>
            count >= 9 && count < 17 ? "flag" : "sabre";
        const equipment = slotEquipment(segments, holdsAt, rifle);
        expect(equipment).not.toBeNull();
        const held = equipment!.spans.map((s) => [
            s.from,
            equipment!.carries[s.held]?.model,
        ]);
        expect(held).toEqual([
            [0, "sabre"],
            [9, "flag6"],
            [17, "sabre"],
        ]);
    });

    it("keep a horn or drum player's own instrument for the drill's horn or drum", () => {
        const trumpet = carryForSection("Trumpet");
        const snare = carryForSection("Snare");
        expect(carryForValue(valueOf("winds"), "winds", trumpet)).toBe(trumpet);
        expect(carryForValue(valueOf("battery"), "battery", snare)).toBe(snare);
    });
});
