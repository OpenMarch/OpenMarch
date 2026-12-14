// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { registerDrawWaker, requestDraw, requestLitDraw } from "../drawWake";

describe("requestDraw", () => {
    it("does nothing before a scene registers, then reaches the registered waker", () => {
        expect(() => requestDraw(100)).not.toThrow();
        expect(() => requestLitDraw(100)).not.toThrow();
        const waker = vi.fn();
        const unregister = registerDrawWaker(waker);
        requestDraw(250);
        expect(waker).toHaveBeenCalledWith(250);
        unregister();
        requestDraw(10);
        expect(waker).toHaveBeenCalledTimes(1);
    });

    it("routes requestLitDraw to the lit waker when registered, else falls back to the draw waker", () => {
        const waker = vi.fn();
        const litWaker = vi.fn();
        const unregister = registerDrawWaker(waker, litWaker);
        requestDraw(100);
        requestLitDraw(250);
        expect(waker).toHaveBeenCalledWith(100);
        expect(litWaker).toHaveBeenCalledWith(250);
        unregister();

        const fallback = vi.fn();
        const offFallback = registerDrawWaker(fallback);
        requestLitDraw(300);
        expect(fallback).toHaveBeenCalledWith(300);
        offFallback();
    });

    it("keeps only the newest waker, and an old unregister doesn't remove a newer one", () => {
        const a = vi.fn();
        const b = vi.fn();
        const offA = registerDrawWaker(a);
        registerDrawWaker(b);
        offA();
        requestDraw(5);
        expect(a).not.toHaveBeenCalled();
        expect(b).toHaveBeenCalledWith(5);
    });
});
