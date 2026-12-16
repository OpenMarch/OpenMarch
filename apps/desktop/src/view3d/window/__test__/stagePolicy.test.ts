// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    canParallelCompile,
    shouldDeferStageWhilePlaying,
} from "../stagePolicy";

describe("canParallelCompile", () => {
    it("is true only on hardware GPUs that advertise KHR_parallel_shader_compile", () => {
        expect(canParallelCompile(true, false)).toBe(true);
        expect(canParallelCompile(false, false)).toBe(false);
    });

    it("is false on software WebGL even when ANGLE advertises KHR_parallel_shader_compile", () => {
        expect(canParallelCompile(true, true)).toBe(false);
        expect(canParallelCompile(false, true)).toBe(false);
    });
});

describe("shouldDeferStageWhilePlaying", () => {
    it("defers background kit and crowd stages on software WebGL even with parallel compile advertised", () => {
        const angleSoftware = {
            softwareGl: true,
            hasParallelExtension: true,
            isExplicitChange: false,
        };
        expect(shouldDeferStageWhilePlaying("kit", angleSoftware)).toBe(true);
        expect(shouldDeferStageWhilePlaying("crowd", angleSoftware)).toBe(true);
        expect(shouldDeferStageWhilePlaying("fieldDetail", angleSoftware)).toBe(
            true,
        );
    });

    it("defers background kit and crowd stages on hardware GPUs lacking parallel compile", () => {
        const noParallelGpu = {
            softwareGl: false,
            hasParallelExtension: false,
            isExplicitChange: false,
        };
        expect(shouldDeferStageWhilePlaying("kit", noParallelGpu)).toBe(true);
        expect(shouldDeferStageWhilePlaying("crowd", noParallelGpu)).toBe(true);
        expect(shouldDeferStageWhilePlaying("fieldDetail", noParallelGpu)).toBe(
            true,
        );
    });

    it("lets hardware GPUs with parallel compile stream kit and crowd during playback, while still deferring initial fieldDetail", () => {
        const hardwareGpu = {
            softwareGl: false,
            hasParallelExtension: true,
            isExplicitChange: false,
        };
        expect(shouldDeferStageWhilePlaying("kit", hardwareGpu)).toBe(false);
        expect(shouldDeferStageWhilePlaying("crowd", hardwareGpu)).toBe(false);
        expect(shouldDeferStageWhilePlaying("fieldDetail", hardwareGpu)).toBe(
            true,
        );
    });

    it("never defers explicit viewer-requested changes on any driver", () => {
        for (const softwareGl of [false, true]) {
            for (const hasParallelExtension of [false, true]) {
                const explicit = {
                    softwareGl,
                    hasParallelExtension,
                    isExplicitChange: true,
                };
                expect(shouldDeferStageWhilePlaying("kit", explicit)).toBe(
                    false,
                );
                expect(
                    shouldDeferStageWhilePlaying("fieldDetail", explicit),
                ).toBe(false);
            }
        }
    });
});
