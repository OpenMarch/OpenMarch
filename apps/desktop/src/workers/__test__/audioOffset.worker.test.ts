import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audioEnvelope } from "@/timeline/audioEnvelope";

/** Runs the worker's own handler in the test. */
describe("the audio offset worker", () => {
    const post = vi.fn();
    beforeEach(async () => {
        vi.resetModules();
        post.mockClear();
        vi.stubGlobal("postMessage", post);
        vi.stubGlobal("onmessage", null);
        await import("../audioOffset.worker");
    });
    afterEach(() => vi.unstubAllGlobals());

    const run = async (offsetSeconds: number, minimumDuration: number) => {
        const sampleRate = 1000;
        const channelData = [0.3, 0.7].map((level) =>
            Float32Array.from({ length: 2500 }, (_, i) => level * Math.sin(i)),
        );
        await (
            globalThis.onmessage as unknown as (e: unknown) => Promise<void>
        )({
            data: {
                type: "processAudio",
                audioBuffer: {
                    numberOfChannels: 2,
                    length: 2500,
                    sampleRate,
                    channelData,
                },
                offsetSeconds,
                minimumDuration,
                encodeWaveform: false,
            },
        });
        expect(post).toHaveBeenCalledOnce();
        return post.mock.calls[0]!;
    };

    it.each([
        { offset: 0, minimum: 0, seconds: 2.5 },
        { offset: 0.75, minimum: 10, seconds: 3.25 },
        { offset: -0.5, minimum: 10, seconds: 2 },
    ])(
        "sends the processed music's envelope, $seconds s long, for offset $offset",
        async ({ offset, minimum, seconds }) => {
            const [message, { transfer }] = await run(offset, minimum);
            const { audioBuffer, envelope } = message;
            const expected = audioEnvelope({
                ...audioBuffer,
                getChannelData: (channel: number) =>
                    audioBuffer.channelData[channel],
            });
            expect(envelope).toEqual({ ...expected, seconds });
            expect(transfer).toContain(envelope.peaks.buffer);
        },
    );
});
