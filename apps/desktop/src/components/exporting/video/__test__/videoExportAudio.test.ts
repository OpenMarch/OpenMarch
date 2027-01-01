// @vitest-environment node
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
    CLIP_FADE_SECONDS,
    recordingClip,
    type AudioClip,
} from "@/timeline/audioClips";
import { lazyAudioSlices } from "../videoExportAudio";

const SAMPLE_RATE = 1000; // 1 sample per millisecond keeps the math readable

/** Audio ramp [1, 2, 3, ...] so positions are easy to assert */
const ramp = (length: number) => Float32Array.from({ length }, (_, i) => i + 1);

/** One recording's slices, `offsetSeconds` into the show */
const oneRecording = (
    channels: Float32Array[],
    offsetSeconds: number,
    durationSeconds: number,
    sliceSeconds?: number,
) =>
    lazyAudioSlices({
        recordings: new Map([[7, channels]]),
        clips: [recordingClip(7, offsetSeconds)],
        sampleRate: SAMPLE_RATE,
        durationSeconds,
        sliceSeconds,
    });

/** Every slice of `channel`, joined */
const whole = (
    slices: ReturnType<typeof lazyAudioSlices>,
    channel = 0,
): number[] =>
    Array.from({ length: slices.count }, (_, i) => [
        ...slices.slice(i)[channel]!,
    ]).flat();

/**
 * How exports made one recording's sound before clips: copied at its offset into a buffer the
 * length of the show
 */
const wholeCopy = (
    data: Float32Array,
    offsetSeconds: number,
    durationSeconds: number,
): number[] => {
    const output = new Float32Array(Math.round(durationSeconds * SAMPLE_RATE));
    const offset = Math.floor(Math.abs(offsetSeconds) * SAMPLE_RATE);
    const source = offsetSeconds < 0 ? data.subarray(offset) : data;
    const at = Math.min(output.length, offsetSeconds > 0 ? offset : 0);
    output.set(source.subarray(0, output.length - at), at);
    return [...output];
};

describe("lazyAudioSlices with one recording", () => {
    it("has the samples exports had before clips", () => {
        fc.assert(
            fc.property(
                fc.integer({ min: 0, max: 3000 }),
                fc.integer({ min: 0, max: 3000 }),
                fc.integer({ min: -2500, max: 3500 }),
                fc.integer({ min: 1, max: 900 }),
                fc.integer({ min: 1, max: 2 }),
                (length, durationMs, offsetMs, sliceMs, channelCount) => {
                    const channels = Array.from(
                        { length: channelCount },
                        (_, c) => ramp(length).map((v) => v + c * 10000),
                    );
                    const slices = oneRecording(
                        channels,
                        offsetMs / 1000,
                        durationMs / 1000,
                        sliceMs / 1000,
                    );
                    channels.forEach((data, c) =>
                        expect(whole(slices, c)).toEqual(
                            wholeCopy(data, offsetMs / 1000, durationMs / 1000),
                        ),
                    );
                },
            ),
            { numRuns: 200 },
        );
    });

    it("starts later, or partway in, by its offset", () => {
        const later = whole(oneRecording([ramp(1000)], 0.5, 2));
        expect(later).toHaveLength(2000);
        expect([later[499], later[500], later[1499], later[1500]]).toEqual([
            0, 1, 1000, 0,
        ]);
        const partwayIn = whole(oneRecording([ramp(1000)], -0.5, 2));
        expect([partwayIn[0], partwayIn[499], partwayIn[500]]).toEqual([
            501, 1000, 0,
        ]);
    });

    it("makes one-second slices with a partial last one", () => {
        const slices = oneRecording([ramp(2500), ramp(2500)], 0, 2.5);
        expect(
            Array.from({ length: slices.count }, (_, i) =>
                slices.slice(i).map((channel) => channel.length),
            ),
        ).toEqual([
            [1000, 1000],
            [1000, 1000],
            [500, 500],
        ]);
    });

    it("is silent when the offset is past the end of the show", () => {
        const slices = oneRecording([ramp(100)], 3, 2);
        expect(slices.count).toBe(2);
        expect(slices.slice(1)).toEqual([new Float32Array(1000)]);
    });

    it("has no slices for no channels", () => {
        expect(oneRecording([], 0, 2).count).toBe(0);
    });
});

describe("lazyAudioSlices with several recordings", () => {
    const flat = (length: number, value: number) =>
        new Float32Array(length).fill(value);
    const clip = (
        source: number,
        start: number,
        from: number,
        to: number,
    ): AudioClip => ({ source, start, from, to });

    it("puts each at its own time, cut off at its own end, with silence between", () => {
        const slices = lazyAudioSlices({
            recordings: new Map([
                [1, [flat(5000, 1)]],
                [2, [flat(500, 2)]],
            ]),
            // Cut off at 1.2 s, across a slice; then silence until 2.5 s
            clips: [clip(1, 0, 0, 1.2), clip(2, 2.5, 2.5, Infinity)],
            sampleRate: SAMPLE_RATE,
            durationSeconds: 4,
        });
        const sound = whole(slices);
        const fade = CLIP_FADE_SECONDS * SAMPLE_RATE;
        expect(sound).toHaveLength(4000);
        expect(sound.slice(0, 1200 - fade).every((v) => v === 1)).toBe(true);
        expect(sound[1199]).toBeCloseTo(1 / fade, 6);
        expect(sound.slice(1200, 2500).every((v) => v === 0)).toBe(true);
        expect(sound.slice(2500, 3000).every((v) => v === 2)).toBe(true);
        expect(sound.slice(3000).every((v) => v === 0)).toBe(true);
    });

    it("plays a mono recording on both channels beside a stereo one", () => {
        const slices = lazyAudioSlices({
            recordings: new Map([
                [1, [flat(1000, 1)]],
                [2, [flat(1000, 2), flat(1000, 3)]],
            ]),
            clips: [clip(1, 0, 0, 1), clip(2, 1, 1, Infinity)],
            sampleRate: SAMPLE_RATE,
            durationSeconds: 2,
        });
        expect([0, 1].map((c) => whole(slices, c)[500])).toEqual([1, 1]);
        expect([0, 1].map((c) => whole(slices, c)[1500])).toEqual([2, 3]);
    });
});
