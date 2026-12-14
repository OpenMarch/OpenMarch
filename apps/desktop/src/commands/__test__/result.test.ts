import { describe, expect, it } from "vitest";
import { isJsonSafe, isValidResult } from "../result";

describe("isJsonSafe", () => {
    it("takes plain JSON", () => {
        expect(
            isJsonSafe({
                a: [1, "two", true, null, { b: [] }],
                c: -0.5,
            }),
        ).toBe(true);
    });

    it.each([
        ["a Set", { ids: new Set([1]) }],
        ["a Map", { ids: new Map([[1, 2]]) }],
        ["a Date", { at: new Date(0) }],
        ["undefined", { a: undefined }],
        ["NaN", { a: NaN }],
        ["Infinity", [Infinity]],
        ["a BigInt", { a: BigInt(1) }],
        ["a function", { a: () => 1 }],
        ["a class instance", { a: new (class Point {})() }],
        ["a symbol key", { [Symbol("x")]: 1 }],
    ])("refuses %s, which JSON would change or drop", (_name, value) => {
        expect(isJsonSafe(value)).toBe(false);
    });

    it("refuses a cycle but takes the same object twice", () => {
        const shared = { a: 1 };
        expect(isJsonSafe({ x: shared, y: shared })).toBe(true);
        const cycle: Record<string, unknown> = {};
        cycle.self = cycle;
        expect(isJsonSafe(cycle)).toBe(false);
    });
});

describe("isValidResult", () => {
    it("takes a success and a refusal", () => {
        expect(
            isValidResult({
                ok: true,
                summary: "Done.",
                changed: { marchers: [1, 2] },
                warnings: [{ code: "check_failed", message: "Hm." }],
            }),
        ).toBe(true);
        expect(
            isValidResult({
                ok: false,
                code: "not_found",
                reason: "Not there.",
                param: "marchers",
                ids: [9],
            }),
        ).toBe(true);
    });

    it("refuses an unknown refusal code, a field outside the schema and a non-snake warning code", () => {
        expect(isValidResult({ ok: false, code: "nope", reason: "No." })).toBe(
            false,
        );
        expect(isValidResult({ ok: true, summary: "Done.", extra: 1 })).toBe(
            false,
        );
        expect(
            isValidResult({
                ok: true,
                summary: "Done.",
                warnings: [{ code: "Check-Failed", message: "Hm." }],
            }),
        ).toBe(false);
    });

    it("refuses a result that isn't JSON-safe even when its shape matches", () => {
        expect(
            isValidResult({
                ok: true,
                summary: "Done.",
                changed: { marchers: [NaN] },
            }),
        ).toBe(false);
    });
});
