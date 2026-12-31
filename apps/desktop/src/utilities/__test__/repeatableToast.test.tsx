import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastBasicLock } from "@/timeline/basicLockToast";
import Toaster from "@/components/ui/Toaster";

/** The toasts on screen, without those fading out */
const shown = () =>
    Array.from(
        document.querySelectorAll('[data-sonner-toast][data-removed="false"]'),
        (toast) => toast.querySelector("[data-title]")?.textContent,
    );
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("a refusal's toast raised again", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        render(<Toaster />);
    });
    afterEach(async () => {
        await wait(20_000);
        cleanup();
        vi.useRealTimers();
    });

    it("replaces the one on screen", async () => {
        toastBasicLock("First");
        await wait(1000);
        toastBasicLock("Second");
        await wait(100);
        expect(shown()).toEqual(["Second"]);
    });

    it("stays its full time when the last one is just closing", async () => {
        toastBasicLock("First");
        await wait(10);
        for (let i = 0; i < 1000 && shown().length > 0; i++) await wait(20);
        expect(shown()).toEqual([]);
        expect(screen.queryByText("First")).not.toBeNull();

        toastBasicLock("Second");
        await wait(1000);
        expect(shown()).toEqual(["Second"]);
        await wait(2000);
        expect(shown()).toEqual(["Second"]);
        await wait(3000);
        expect(shown()).toEqual([]);
    });
});
