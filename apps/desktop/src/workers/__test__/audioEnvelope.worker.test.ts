import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordingClip } from "@/timeline/audioClips";
import { clipsEnvelope, loudness } from "@/timeline/audioEnvelope";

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
    const measured = (offset: number, minimumDuration: number) =>
        clipsEnvelope({
            clips: [recordingClip(5, offset)],
            loudness: new Map([[5, loudness(recording())]]),
            sampleRate,
            minimumDuration,
        });
    const load = (channels: Float32Array[]) =>
        send({
            type: "load",
            key: 5,
            channels,
            sampleRate,
            clips: [recordingClip(5, 0.75)],
            minimumDuration: 10,
        });

    it("sends a recording's samples back untouched, with the show's envelope", () => {
        const channels = recording();
        load(channels);
        expect(post).toHaveBeenCalledOnce();
        const [message, { transfer }] = post.mock.calls[0]!;
        expect(message.type).toBe("loaded");
        expect(message.channels).toBe(channels);
        expect(message.channels).toEqual(recording());
        expect(message.envelope).toEqual(measured(0.75, 10));
        expect(message.envelope.seconds).toBe(3.25);
        expect(transfer).toEqual([
            message.envelope.peaks.buffer,
            ...channels.map((c) => c.buffer),
        ]);
    });

    it("measures a moved recording again without its samples", () => {
        load(recording());
        post.mockClear();
        send({
            type: "measure",
            clips: [recordingClip(5, -0.5)],
            minimumDuration: 4,
        });
        const [message, { transfer }] = post.mock.calls[0]!;
        expect(message).toEqual({
            type: "measured",
            envelope: measured(-0.5, 4),
        });
        expect(message.envelope.seconds).toBe(2);
        expect(transfer).toEqual([message.envelope.peaks.buffer]);
    });

    it("says what went wrong", () => {
        send({ type: "load", key: 5, channels: null, sampleRate, clips: [] });
        expect(post.mock.calls[0]![0]).toMatchObject({ type: "error" });
    });
});
