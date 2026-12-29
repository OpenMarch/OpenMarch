/**
 * Whether the marchers' art is still on its way (`MarcherFlats.composing`): they keep what they
 * wear until it's in, so it must end when composing fails or takes too long.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const atlas = vi.hoisted(() => ({
    acquire: (): Promise<unknown> => new Promise(() => {}),
}));
vi.mock("../flatsAtlas", () => ({
    acquireFlats: () => atlas.acquire(),
    releaseFlats: () => undefined,
    holdFlats: () => () => undefined,
    loadFlatsLut: () => Promise.resolve({}),
    loadFlatsGeometry: () => Promise.resolve({ layout: {} }),
    peekFlatsResources: () => null,
}));

const { ART_WAIT_MS, useMarcherFlats } = await import("../useMarcherFlats");

const looks = (artwork?: string) => [
    {
        uniform: { options: { artwork } },
        body: { bodyType: "average", heightClass: 0 },
    } as never,
];
const wear = (artwork?: string) => {
    const l = looks(artwork);
    return renderHook(() => useMarcherFlats(l, "high"));
};

describe("waiting for the marchers' art", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockReturnValue();
        vi.spyOn(console, "info").mockReturnValue();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("is over at once with no art to wear", () => {
        expect(wear().result.current.composing).toBe(false);
    });

    it("lasts until the art is composed", async () => {
        atlas.acquire = () => Promise.resolve({ bytes: 1 });
        const { result } = wear("sample");
        expect(result.current.composing).toBe(true);
        await act(async () => vi.advanceTimersByTimeAsync(0));
        expect(result.current.composing).toBe(false);
        expect(result.current.flats.size).toBe(1);
    });

    it("ends when composing fails", async () => {
        atlas.acquire = () => Promise.reject(new Error("damaged"));
        const { result } = wear("sample");
        expect(result.current.composing).toBe(true);
        await act(async () => vi.advanceTimersByTimeAsync(0));
        expect(result.current.composing).toBe(false);
        expect(result.current.flats.size).toBe(0);
    });

    it("ends when composing never answers", async () => {
        atlas.acquire = () => new Promise(() => {});
        const { result } = wear("sample");
        await act(async () => vi.advanceTimersByTimeAsync(ART_WAIT_MS - 1));
        expect(result.current.composing).toBe(true);
        await act(async () => vi.advanceTimersByTimeAsync(1));
        expect(result.current.composing).toBe(false);
    });
});
