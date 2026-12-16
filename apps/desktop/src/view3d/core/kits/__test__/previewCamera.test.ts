import { describe, expect, it } from "vitest";
import { setTexturePainting } from "../../environment";
import type { FieldFootprint, VenueKitId } from "../../types";
import { KIT_BUILDERS } from "../index";
import {
    isEnclosedKit,
    lightingVenueForKit,
    previewCameraFor,
} from "../previewCamera";

setTexturePainting(false);

const FOOTBALL_FOOTPRINT: FieldFootprint = {
    minX: -54.864,
    maxX: 54.864,
    minZ: -24.384,
    maxZ: 24.384,
};

const INDOOR_FOOTPRINT: FieldFootprint = {
    minX: -13.716,
    maxX: 13.716,
    minZ: -9.144,
    maxZ: 9.144,
};

const ALL_KITS: Array<{ id: VenueKitId; footprint: FieldFootprint }> = [
    { id: "hs", footprint: FOOTBALL_FOOTPRINT },
    { id: "bighs", footprint: FOOTBALL_FOOTPRINT },
    { id: "college", footprint: FOOTBALL_FOOTPRINT },
    { id: "pro", footprint: FOOTBALL_FOOTPRINT },
    { id: "markDiesel", footprint: FOOTBALL_FOOTPRINT },
    { id: "nightpound", footprint: INDOOR_FOOTPRINT },
    { id: "gym", footprint: INDOOR_FOOTPRINT },
    { id: "arena", footprint: INDOOR_FOOTPRINT },
    { id: "blank", footprint: FOOTBALL_FOOTPRINT },
];

describe("previewCameraFor", () => {
    for (const { id, footprint } of ALL_KITS) {
        it(`matches ${id}'s exact opening camera (cameras[0])`, () => {
            const kit = KIT_BUILDERS[id]({
                footprint,
                params: { homeColor: "#1d4ed8", awayColor: "#dc2626" },
                quality: "low",
                fieldStyle:
                    id === "gym" || id === "arena" || id === "nightpound"
                        ? "tarp"
                        : "turf",
            });
            try {
                const expected = kit.cameras[0];
                const actual = previewCameraFor(id, footprint);
                for (let i = 0; i < 3; i++) {
                    expect(actual.position[i]).toBeCloseTo(
                        expected.position[i],
                        1,
                    );
                    expect(actual.target[i]).toBeCloseTo(expected.target[i], 1);
                }
            } finally {
                kit.dispose();
            }
        });
    }

    it("matches markDiesel and hs on an off-origin footprint", () => {
        const offset: FieldFootprint = {
            minX: 10,
            maxX: 119.728,
            minZ: -5,
            maxZ: 43.768,
        };
        for (const id of ["hs", "markDiesel"] as const) {
            const kit = KIT_BUILDERS[id]({
                footprint: offset,
                params: { homeColor: "#1d4ed8", awayColor: "#dc2626" },
                quality: "low",
                fieldStyle: "turf",
            });
            try {
                const expected = kit.cameras[0];
                const actual = previewCameraFor(id, offset);
                for (let i = 0; i < 3; i++) {
                    expect(actual.position[i]).toBeCloseTo(
                        expected.position[i],
                        1,
                    );
                    expect(actual.target[i]).toBeCloseTo(expected.target[i], 1);
                }
            } finally {
                kit.dispose();
            }
        }
    });

    it("identifies enclosed venues and venue-specific lighting tables", () => {
        expect(isEnclosedKit("markDiesel")).toBe(true);
        expect(isEnclosedKit("nightpound")).toBe(true);
        expect(isEnclosedKit("pro")).toBe(true);
        expect(isEnclosedKit("hs")).toBe(false);
        expect(lightingVenueForKit("markDiesel")).toBe("markDiesel");
        expect(lightingVenueForKit("nightpound")).toBe("nightpound");
        expect(lightingVenueForKit("hs")).toBeUndefined();
    });
});
