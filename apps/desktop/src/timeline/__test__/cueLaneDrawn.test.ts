import { describe, expect, it } from "vitest";
import { laneDraws } from "../cueLaneDrawn";

describe("which cue lanes the timeline draws (UI-41)", () => {
    it("draws every shown lane in Write", () => {
        expect(laneDraws({ animate: false, open: false, pinned: false })).toBe(
            true,
        );
    });

    it("draws only the open tab's lane in Animate, and one kept in view", () => {
        expect(laneDraws({ animate: true, open: true, pinned: false })).toBe(
            true,
        );
        expect(laneDraws({ animate: true, open: false, pinned: false })).toBe(
            false,
        );
        expect(laneDraws({ animate: true, open: false, pinned: true })).toBe(
            true,
        );
    });

    it("draws every shown lane in Animate while no cue tab is open", () => {
        // The tablet's Select tab: a tap on a lane's name is how its tab opens
        expect(
            laneDraws({
                animate: true,
                open: false,
                pinned: false,
                anyOpen: false,
            }),
        ).toBe(true);
    });
});
