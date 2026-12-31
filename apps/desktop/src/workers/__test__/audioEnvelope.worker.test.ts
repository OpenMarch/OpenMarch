import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loudness } from "@/timeline/audioEnvelope";

/** Runs the worker's own handler in the test. */
describe("the audio envelope worker", () => {
    const post = vi.fn();
    beforeEach(async () => {
        vi.resetModules();
        post.mockClear();
        vi.stubGlobal("postMessage", post);
        vi.stubGlobal("onmessage", null);
        await import("../audioEnvelope.worker");
    });
    afterEach(() => vi.unstubAllGlobals());

    const send = (data: unknown) =>
        (globalThis.onmessage as unknown as (e: unknown) => void)({ data });

    const sampleRate = 1000;
    const recording = () =>
        [0.3, 0.7].map((level) =>
            Float32Array.from({ length: 2500 }, (_, i) => level * Math.sin(i)),
        );

    it("sends a recording's samples back untouched, with its loudness", () => {
        const channels = recording();
        send({ channels, sampleRate });
        expect(post).toHaveBeenCalledOnce();
        const [message, { transfer }] = post.mock.calls[0]!;
        expect(message.type).toBe("loaded");
        expect(message.channels).toBe(channels);
        expect(message.channels).toEqual(recording());
        expect(message.loudness).toEqual(loudness(recording(), sampleRate));
        expect(transfer).toEqual([
            message.loudness.peaks.buffer,
            ...channels.map((c) => c.buffer),
        ]);
    });

    it("says what went wrong", () => {
        send({ channels: null, sampleRate });
        expect(post.mock.calls[0]![0]).toMatchObject({ type: "error" });
    });
});
