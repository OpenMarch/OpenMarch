import { expect, it } from "vitest";
import { createMetronomeWav } from "../metronome";
import { SAMPLE_RATE } from "../tone_creator";
import type { Beat } from "../utils";

const beat = (index: number, timestamp: number, duration: number): Beat => ({
    position: index,
    index,
    timestamp,
    duration,
    includeInMeasure: true,
});

/** The loudest sample of the click that starts at `seconds` */
const peak = (track: Float32Array, seconds: number) =>
    track
        .subarray(seconds * SAMPLE_RATE, (seconds + 0.2) * SAMPLE_RATE)
        .reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);

it("gives a beat that lasts no time no click, so count 1 is as loud as the rest", () => {
    const counts = [beat(1, 0, 0.5), beat(2, 0.5, 0.5), beat(3, 1, 0.5)];
    const track = createMetronomeWav([], [beat(0, 0, 0), ...counts]);
    expect(peak(track, 0)).toBeCloseTo(peak(track, 0.5));
    expect(peak(track, 1)).toBeCloseTo(peak(track, 0.5));
    expect(track).toEqual(createMetronomeWav([], counts));
});

it("is silent for a show with only its beat 0", () => {
    const track = createMetronomeWav([], [beat(0, 0, 0)]);
    expect(peak(track, 0)).toBe(0);
});
