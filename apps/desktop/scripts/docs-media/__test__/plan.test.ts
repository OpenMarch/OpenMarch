import { describe, expect, it } from "vitest";
import { plan } from "../refresh.mjs";
import { loadShots } from "../shot-list.mjs";

describe("planning a refresh's shards", () => {
    it("counts a shot at its own cost, or else its kind's, in each theme", async () => {
        const shots = await loadShots();
        const own = shots.find((s: any) => s.cost && !s.themes);
        const still = shots.find(
            (s: any) => s.kind === "still" && !s.cost && !s.themes,
        );
        const clip = shots.find(
            (s: any) => s.kind === "clip" && !s.cost && !s.themes,
        );
        const costOf = async (shot: any) =>
            (await plan({ only: [shot.id] })).cost;
        expect(await costOf(own)).toBe(2 * own.cost);
        expect(await costOf(still)).toBe(2);
        expect(await costOf(clip)).toBe(6);
    });

    it("makes no more shards than shots: an empty one would record every shot", async () => {
        // Each costs enough for several shards
        const only = ["3d-pick-seat", "3d-lens-type"];
        const { cost, shards } = await plan({ only });
        expect(cost).toBeGreaterThan(100);
        expect(shards.map((s: any) => s.shots).sort()).toEqual(only.sort());
    });
});
