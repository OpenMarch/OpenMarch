// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    TIERS,
    TIER_SETTINGS,
    classifyTierChange,
    drawsShadows,
    pixelRatioFor,
} from "../qualityTiers";

describe("the tiers", () => {
    it("draws what each tier promises", () => {
        expect(TIER_SETTINGS).toEqual({
            low: {
                build: "low",
                shadows: false,
                shadowMapMax: 0,
                bloom: false,
                pixelRatioCap: 1,
            },
            medium: {
                build: "high",
                shadows: true,
                shadowMapMax: 2048,
                bloom: false,
                pixelRatioCap: 1.5,
            },
            high: {
                build: "high",
                shadows: true,
                shadowMapMax: 4096,
                bloom: true,
                pixelRatioCap: 2,
            },
        });
    });

    it("casts sun shadows only on a tier with shadows over a high build", () => {
        expect(drawsShadows("high", "high")).toBe(true);
        expect(drawsShadows("medium", "high")).toBe(true);
        expect(drawsShadows("low", "high")).toBe(false);
        // A low build casts nothing: a map would cost and show nothing.
        expect(drawsShadows("medium", "low")).toBe(false);
    });
});

describe("classifyTierChange", () => {
    it("switches High and Medium live, with no rebuild", () => {
        for (const [a, b] of [
            ["high", "medium"],
            ["medium", "high"],
        ] as const) {
            expect(classifyTierChange(a, b)).toEqual({
                live: ["shadowMapMax", "bloom", "pixelRatioCap"],
                rebuild: null,
            });
        }
    });

    it("rebuilds only for a change to or from Low's build", () => {
        expect(classifyTierChange("medium", "low")).toEqual({
            live: ["shadows", "shadowMapMax", "pixelRatioCap"],
            rebuild: "low",
        });
        expect(classifyTierChange("low", "high").rebuild).toBe("high");
    });

    it("changes nothing for the same tier", () => {
        for (const tier of TIERS)
            expect(classifyTierChange(tier, tier)).toEqual({
                live: [],
                rebuild: null,
            });
    });
});

describe("pixelRatioFor", () => {
    const at = (
        devicePixelRatio: number,
        tier: "low" | "medium" | "high",
        more: Partial<Parameters<typeof pixelRatioFor>[0]> = {},
    ) =>
        pixelRatioFor({
            devicePixelRatio,
            tier,
            renderScale: 1,
            resolutionCap: 2,
            onBattery: false,
            ...more,
        });

    it("caps a HiDPI screen at the tier's ratio", () => {
        expect(at(2, "high")).toBe(2);
        expect(at(2, "medium")).toBe(1.5);
        expect(at(2, "low")).toBe(1);
        expect(at(3, "high")).toBe(2);
    });

    it("draws a 1x screen at 1x on every tier", () => {
        for (const tier of TIERS) expect(at(1, tier)).toBe(1);
    });

    it("follows the Resolution setting's cap and battery", () => {
        expect(at(2, "high", { resolutionCap: 1.5 })).toBe(1.5);
        expect(at(2, "medium", { resolutionCap: 1 })).toBe(1);
        expect(at(2, "high", { onBattery: true })).toBe(1);
    });

    it("scales by Automatic's render scale", () => {
        expect(at(2, "high", { renderScale: 0.75 })).toBe(1.5);
        expect(at(2, "medium", { renderScale: 0.75 })).toBeCloseTo(1.125);
        expect(at(1, "low", { renderScale: 0.5 })).toBe(0.5);
    });

    it("survives odd inputs", () => {
        expect(at(Number.NaN, "high")).toBe(1);
        expect(at(2, "high", { renderScale: 0 })).toBe(2);
        expect(at(2, "high", { renderScale: 4 })).toBe(2);
    });
});
