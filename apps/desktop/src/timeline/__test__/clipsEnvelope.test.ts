import { describe, expect, it } from "vitest";
import { addClips, placeClip, recordingClip } from "../audioClips";
import { clipsEnvelope, loudness } from "../audioEnvelope";

const RATE = 44100;
/** 200 envelope values a second: 221 samples each at 44.1 kHz */
const WINDOW = 221;
/** ...of 13 loudness bins of 17 samples */
const BIN = 17;

function noise(length: number, seed: number): Float32Array {
    let state = seed;
    return Float32Array.from({ length }, () => {
        state = (state * 48271) % 2147483647;
        return (state / 2147483647) * 1.8 - 0.9;
    });
}

/**
 * The envelope as it was made from a copy of the music: the offset applied to it, silence added
 * up to the show's length, then the loudest sample of any channel in each slot. `wider` also
 * takes that many samples either side of a slot
 */
function fromCopy(
    channels: Float32Array[],
    offset: number,
    minimumDuration: number,
    { sampleRate = RATE, window = WINDOW, wider = 0 } = {},
) {
    const samples =
        Math.abs(offset) >= 0.001
            ? Math.floor(Math.abs(offset) * sampleRate)
            : 0;
    const shift = offset < 0 ? -samples : samples;
    const musicLength = Math.max(0, channels[0]!.length + shift);
    const length =
        musicLength / sampleRate >= minimumDuration
            ? musicLength
            : Math.ceil(minimumDuration * sampleRate);
    const peaks = new Float32Array(Math.ceil(length / window));
    for (let slot = 0; slot < peaks.length; slot++) {
        const from = Math.max(0, slot * window - wider);
        const to = Math.min(musicLength, (slot + 1) * window + wider);
        for (const channel of channels)
            for (let n = from; n < to; n++)
                peaks[slot] = Math.max(
                    peaks[slot]!,
                    Math.abs(channel[n - shift] ?? 0),
                );
    }
    return {
        peaks,
        rate: sampleRate / window,
        seconds: musicLength / sampleRate,
    };
}

describe("loudness", () => {
    it("is the largest magnitude of any channel in each bin, and how long it is", () => {
        const left = new Float32Array(40);
        const right = new Float32Array(40);
        left[3] = 0.25;
        right[16] = -0.5;
        left[17] = 0.125;
        right[39] = -0.75;
        expect(loudness([left, right], RATE)).toEqual({
            peaks: new Float32Array([0.5, 0.125, 0.75]),
            bin: BIN,
            length: 40,
        });
    });

    it.each([
        [44100, 17],
        [48000, 20],
        [22050, 11],
        [96000, 20],
        [1000, 5],
        // A slot of 199 samples has no divisor to use
        [39800, 16],
    ])("bins %s Hz by %s samples", (sampleRate, bin) => {
        expect(loudness([new Float32Array(1)], sampleRate).bin).toBe(bin);
    });
});

describe("clipsEnvelope", () => {
    const channels = [noise(RATE, 3), noise(RATE, 11)];
    const sources = new Map([[1, loudness(channels, RATE)]]);
    const envelopeAt = (offset: number, minimumDuration: number) =>
        clipsEnvelope({
            clips: [recordingClip(1, offset)],
            recordings: sources,
            sampleRate: RATE,
            minimumDuration,
        });

    // No offset, and offsets of whole bins, so bins still line up with slots
    it.each([0, 0.0004, (BIN * 1000) / RATE, (-BIN * 700) / RATE])(
        "of one recording is exactly as it was, for offset %s",
        (offset) => {
            for (const minimumDuration of [0, 1.2, 10])
                expect(envelopeAt(offset, minimumDuration)).toEqual(
                    fromCopy(channels, offset, minimumDuration),
                );
        },
    );

    it("is exactly as it was at 48 kHz too, for no offset", () => {
        const recording = [noise(48000, 5)];
        expect(
            clipsEnvelope({
                clips: [recordingClip(1, 0)],
                recordings: new Map([[1, loudness(recording, 48000)]]),
                sampleRate: 48000,
            }),
        ).toEqual(
            fromCopy(recording, 0, 0, { sampleRate: 48000, window: 240 }),
        );
    });

    it.each([0.75, 0.500013, -0.3, -0.700017, -5])(
        "of one recording is as it was to within a bin either side, for offset %s",
        (offset) => {
            const envelope = envelopeAt(offset, 2);
            const exact = fromCopy(channels, offset, 2);
            const widest = fromCopy(channels, offset, 2, { wider: BIN - 1 });
            expect(envelope.seconds).toBe(exact.seconds);
            expect(envelope.peaks).toHaveLength(exact.peaks.length);
            envelope.peaks.forEach((peak, slot) => {
                expect(peak).toBeGreaterThanOrEqual(exact.peaks[slot]!);
                expect(peak).toBeLessThanOrEqual(widest.peaks[slot]!);
            });
        },
    );

    it("joins several clips, silent between them and faded where one is cut", () => {
        const level = [new Float32Array(1000).fill(0.8)];
        const envelope = clipsEnvelope({
            // Slots and bins are 5 samples at this rate; two clips share one recording
            clips: [
                { source: 1, start: 0, from: 0, to: 0.4 },
                { source: 1, start: 0.6, from: 0.6, to: Infinity },
            ],
            recordings: new Map([[1, loudness(level, 1000)]]),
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
        expect(at(0.605)).toBe(loud);
        // The second plays to its recording's end, so it doesn't fade
        expect(at(1.595)).toBe(loud);
        expect(envelope.seconds).toBe(1.6);
        expect(envelope.peaks).toHaveLength(320);
    });

    it("fades each clip as playback does, however short", () => {
        const level = new Float32Array(1000).fill(0.8);
        // Cut in and out, too short for both fades, and cut in only
        const clips = [
            { source: 1, start: 0, from: 0.1, to: 0.3 },
            { source: 1, start: 0.3, from: 0.4, to: 0.42 },
            { source: 1, start: 0.3, from: 0.5, to: Infinity },
        ];
        const heard = new Float32Array(1300);
        addClips(
            heard,
            clips.map((clip) => ({
                ...placeClip(clip, level.length, 1000)!,
                channels: [level],
            })),
            0,
            0,
            heard.length,
            new Float32Array(heard.length).fill(1),
        );
        // A value a sample, so the envelope is what's heard
        const { peaks } = clipsEnvelope({
            clips,
            recordings: new Map([[1, loudness([level], 1000, 1000)]]),
            sampleRate: 1000,
            rate: 1000,
        });
        expect(peaks).toEqual(heard);
    });

    it("is silent where a clip's recording isn't there", () => {
        expect(
            clipsEnvelope({
                clips: [recordingClip(2, 0)],
                recordings: sources,
                sampleRate: RATE,
            }),
        ).toEqual({
            peaks: new Float32Array(0),
            rate: 44100 / 221,
            seconds: 0,
        });
    });
});
