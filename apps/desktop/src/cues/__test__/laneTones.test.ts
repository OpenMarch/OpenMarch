// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LANE_FILL, LANE_TONES } from "../laneTones";
import { valueTone } from "../kindRows";

describe("laneTones: one color per thing held", () => {
    it("writes each tone's class from its color and strength", () => {
        // The field's pips read the color and the strength; the bars and dots take the class
        for (const [tone, { color, alpha, fill }] of Object.entries(
            LANE_TONES,
        )) {
            expect(fill.split(" ")[0], tone).toBe(
                `bg-${color}/${Math.round(alpha * 100)}`,
            );
            expect(LANE_FILL[tone as keyof typeof LANE_FILL]).toBe(fill);
        }
    });

    it("keeps the things a guard spins apart from each other and from the band", () => {
        const fills = ["flag", "rifle", "sabre", "winds", "battery"].map(
            (tone) => LANE_TONES[tone as keyof typeof LANE_TONES].fill,
        );
        expect(new Set(fills).size).toBe(fills.length);
    });
});

describe("valueTone: the color a cue's value has in the lane", () => {
    it("gives every flag one tone, and the band's instruments theirs", () => {
        expect(valueTone("builtin:equipment.flag")).toBe("flag");
        expect(valueTone("builtin:equipment.swingFlag")).toBe("flag");
        expect(valueTone("builtin:equipment.rifle")).toBe("rifle");
        expect(valueTone("builtin:equipment.sabre")).toBe("sabre");
        expect(valueTone("builtin:equipment.trumpet")).toBe("winds");
        expect(valueTone("builtin:equipment.snare")).toBe("battery");
        expect(valueTone("builtin:equipment.none")).toBe("none");
    });

    it("has no tone of its own for what takes each performer's own", () => {
        // Their own instrument, and one of the show's flags: the lane colors those by the performer
        expect(valueTone("builtin:equipment.usual")).toBeUndefined();
        expect(valueTone("show:flag:1")).toBeUndefined();
    });
});
