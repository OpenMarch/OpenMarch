import { describe, expect, it } from "vitest";
import { recordingClip } from "../audioClips";
import { clipsEnvelope, loudness } from "../audioEnvelope";

const RATE = 44100;
/** 200 envelope values a second: 221 samples each at 44.1 kHz */
const WINDOW = 221;

function noise(length: number, seed: number): Float32Array {
    let state = seed;
    return Float32Array.from({ length }, () => {
        state = (state * 48271) % 2147483647;
        return (state / 2147483647) * 1.8 - 0.9;
    });
}

/**
 * The envelope as it was made from a copy of the music: the offset applied to it, silence added
 * up to the show's length, then the loudest sample of any channel in each slot
 */
function fromCopy(
    channels: Float32Array[],
    offset: number,
    minimumDuration: number,
) {
    const samples =
        Math.abs(offset) >= 0.001 ? Math.floor(Math.abs(offset) * RATE) : 0;
    const shift = offset < 0 ? -samples : samples;
    const musicLength = Math.max(0, channels[0]!.length + shift);
    const length =
        musicLength / RATE >= minimumDuration
            ? musicLength
            : Math.ceil(minimumDuration * RATE);
    const peaks = new Float32Array(Math.ceil(length / WINDOW));
    for (const channel of channels)
        for (let n = 0; n < musicLength; n++) {
            const slot = Math.floor(n / WINDOW);
            peaks[slot] = Math.max(
                peaks[slot]!,
                Math.abs(channel[n - shift] ?? 0),
            );
        }
    return { peaks, rate: RATE / WINDOW, seconds: musicLength / RATE };
}

describe("loudness", () => {
    it("is each sample's largest magnitude in any channel", () => {
        expect(
            loudness([
                new Float32Array([0.5, -0.25, 0]),
                new Float32Array([-0.125, -0.75, 0]),
            ]),
        ).toEqual(new Float32Array([0.5, 0.75, 0]));
    });
});

describe("clipsEnvelope", () => {
    const channels = [noise(RATE, 3), noise(RATE, 11)];
    const sources = new Map([[1, loudness(channels)]]);

    it.each([0, 0.0004, 0.75, 0.500013, -0.3, -0.700017, -5])(
        "of one recording is as it was, for offset %s",
        (offset) => {
            for (const minimumDuration of [0, 1.2, 10])
                expect(
                    clipsEnvelope({
                        clips: [recordingClip(1, offset)],
                        loudness: sources,
                        sampleRate: RATE,
                        minimumDuration,
                    }),
                ).toEqual(fromCopy(channels, offset, minimumDuration));
        },
    );

    it("joins several clips, silent between them and faded where one is cut", () => {
        const level = new Float32Array(1000).fill(0.8);
        const envelope = clipsEnvelope({
            // Slots are 5 samples at this rate; two clips share one recording
            clips: [
                { source: 1, start: 0, from: 0, to: 0.4 },
                { source: 1, start: 0.6, from: 0.6, to: Infinity },
            ],
            loudness: new Map([[1, level]]),
            sampleRate: 1000,
        });
        const at = (seconds: number) =>
            envelope.peaks[Math.round(seconds * 200)];
        const loud = Math.fround(0.8);
        expect(at(0.1)).toBe(loud);
        // Halfway through the 50 ms fade, then silence until the second clip
        expect(at(0.375)).toBeCloseTo(0.4, 5);
        expect(at(0.45)).toBe(0);
        expect(at(0.595)).toBe(0);
        expect(at(0.6)).toBe(loud);
        // The second plays to its recording's end, so it doesn't fade
        expect(at(1.595)).toBe(loud);
        expect(envelope.seconds).toBe(1.6);
        expect(envelope.peaks).toHaveLength(320);
    });

    it("is silent where a clip's recording isn't there", () => {
        expect(
            clipsEnvelope({
                clips: [recordingClip(2, 0)],
                loudness: sources,
                sampleRate: RATE,
            }),
        ).toEqual({
            peaks: new Float32Array(0),
            rate: 44100 / 221,
            seconds: 0,
        });
    });
});
