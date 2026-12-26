// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    LEARNED_RUNG_STORAGE_KEY,
    QUALITY_STORAGE_KEY,
    loadLearnedRung,
    loadQualityMode,
    parseLearnedRung,
    parseQualityMode,
    saveLearnedRung,
    saveQualityMode,
    startQuality,
} from "../qualityPreference";

function memoryStorage(): Storage {
    const data = new Map<string, string>();
    return {
        get length() {
            return data.size;
        },
        clear: () => data.clear(),
        getItem: (key) => data.get(key) ?? null,
        key: (index) => [...data.keys()][index] ?? null,
        removeItem: (key) => void data.delete(key),
        setItem: (key, value) => void data.set(key, String(value)),
    };
}

const broken = {
    getItem: () => {
        throw new Error("blocked");
    },
    setItem: () => {
        throw new Error("blocked");
    },
} as unknown as Storage;

describe("quality preference", () => {
    it("defaults to auto for missing or unknown values", () => {
        expect(parseQualityMode(null)).toBe("auto");
        expect(parseQualityMode("ultra")).toBe("auto");
        expect(loadQualityMode(memoryStorage())).toBe("auto");
    });

    it("round-trips every choice, Medium included", () => {
        const storage = memoryStorage();
        for (const mode of ["low", "medium", "high", "auto"] as const) {
            saveQualityMode(mode, storage);
            expect(storage.getItem(QUALITY_STORAGE_KEY)).toBe(mode);
            expect(loadQualityMode(storage)).toBe(mode);
        }
    });

    it("falls back to auto when storage throws", () => {
        expect(loadQualityMode(broken)).toBe("auto");
        expect(() => saveQualityMode("high", broken)).not.toThrow();
    });
});

describe("the learned rung", () => {
    it("round-trips as a versioned record", () => {
        const storage = memoryStorage();
        saveLearnedRung(3, storage);
        expect(JSON.parse(storage.getItem(LEARNED_RUNG_STORAGE_KEY)!)).toEqual({
            v: 1,
            rung: 3,
            tier: "medium",
        });
        expect(loadLearnedRung(storage)).toBe(3);
    });

    it("rejects anything else", () => {
        for (const value of [
            null,
            undefined,
            42,
            "",
            "3",
            "not json",
            "null",
            "[]",
            '{"rung":3,"tier":"medium"}',
            '{"v":2,"rung":3,"tier":"medium"}',
            '{"v":1,"rung":3.5,"tier":"medium"}',
            '{"v":1,"rung":-1,"tier":"high"}',
            '{"v":1,"rung":7,"tier":"low"}',
            // A rung that no longer means the tier it was saved as.
            '{"v":1,"rung":3,"tier":"high"}',
        ])
            expect(parseLearnedRung(value)).toBeNull();
        expect(parseLearnedRung('{"v":1,"rung":0,"tier":"high"}')).toBe(0);
    });

    it("reads nothing from blocked storage", () => {
        expect(loadLearnedRung(broken)).toBeNull();
        expect(() => saveLearnedRung(2, broken)).not.toThrow();
    });
});

describe("startQuality", () => {
    const gpu = { softwareGl: false, learnedRung: null };

    it("starts Automatic on Medium, or the learned rung", () => {
        expect(startQuality("auto", gpu)).toEqual({
            tier: "medium",
            renderScale: 1,
            rung: 2,
        });
        expect(startQuality("auto", { ...gpu, learnedRung: 1 })).toEqual({
            tier: "high",
            renderScale: 0.75,
            rung: 1,
        });
    });

    it("starts a fixed mode on its tier, with no rung", () => {
        for (const tier of ["low", "medium", "high"] as const)
            expect(startQuality(tier, gpu)).toEqual({
                tier,
                renderScale: 1,
                rung: null,
            });
    });

    it("starts on Low on software WebGL, whatever was learned or chosen", () => {
        const soft = { softwareGl: true, learnedRung: null };
        expect(startQuality("auto", soft)).toEqual({
            tier: "low",
            renderScale: 1,
            rung: 4,
        });
        expect(startQuality("auto", { ...soft, learnedRung: 1 }).rung).toBe(4);
        expect(startQuality("auto", { ...soft, learnedRung: 6 }).rung).toBe(6);
        expect(startQuality("high", soft).tier).toBe("low");
    });
});
