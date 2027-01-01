import { describe, expect, test } from "vitest";
import { createMetronomeWav } from "../metronome";
import { SAMPLE_RATE } from "../tone_creator";
import { BEAT_STYLE_FUNCTIONS, type BeatStyleId } from "../tones";
import type { Beat, Measure } from "../utils";

/** A plain loop: the longest track here has 79 million samples */
function peakOf(samples: Float32Array) {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
        const absVal = Math.abs(samples[i]!);
        if (absVal > peak) peak = absVal;
    }
    return peak;
}

/** The track scaled over every sample, silence included: what the track must equal. */
function fullPassTrack(
    measures: Measure[],
    beats: Beat[],
    accent: boolean,
    onlyMeasures: boolean,
    style: BeatStyleId,
): Float32Array {
    const firsts = new Set(measures.map((m) => m.beats[0]?.index));
    const click = BEAT_STYLE_FUNCTIONS[style].beat();
    const accentClick = accent ? BEAT_STYLE_FUNCTIONS[style].measure() : click;
    const seconds = Math.min(beats[beats.length - 1]!.timestamp + 1, 1800);
    const output = new Float32Array(Math.ceil(seconds * SAMPLE_RATE));
    for (const beat of beats) {
        // A beat that lasts no time has no click
        if (beat.duration <= 0) continue;
        if (onlyMeasures && !firsts.has(beat.index)) continue;
        const start = Math.floor(beat.timestamp * SAMPLE_RATE);
        const sound = firsts.has(beat.index) ? accentClick : click;
        for (let i = 0; i < sound.length && start + i < output.length; i++)
            output[start + i]! += sound[i]!;
    }
    // The loudest click at half of full scale, or less where overlapping ones would clip
    const loudest = Math.max(peakOf(click), peakOf(accentClick));
    const divisor = Math.max(peakOf(output), loudest / 0.5);
    for (let i = 0; i < output.length; i++)
        if (output[i] !== 0) output[i]! /= divisor;
    return output;
}

const show = (durations: number[], countsPerMeasure = 4) => {
    let timestamp = 0;
    const beats: Beat[] = durations.map((duration, index) => {
        const beat = {
            position: index,
            duration,
            includeInMeasure: true,
            index,
            timestamp,
        };
        timestamp += duration;
        return beat;
    });
    const measures: Measure[] = [];
    for (let i = 0; i < beats.length; i += countsPerMeasure) {
        const own = beats.slice(i, i + countsPerMeasure);
        measures.push({
            startBeat: own[0]!,
            number: measures.length + 1,
            duration: own.reduce((sum, b) => sum + b.duration, 0),
            counts: own.length,
            beats: own,
            timestamp: own[0]!.timestamp,
        });
    }
    return { beats, measures };
};

describe("the metronome track", () => {
    const shows = {
        steady: show(Array.from({ length: 16 }, () => 0.5)),
        // Clicks that overlap, some several deep, so their sum has to be scaled down
        fast: show(Array.from({ length: 60 }, (_, i) => (i % 9) / 400)),
        "changing tempo": show(
            Array.from({ length: 40 }, (_, i) => 0.2 + ((i * 7) % 11) / 13),
        ),
        // Longer than the track is allowed to be
        endless: show([0.5, 1799, 0.5, 100, 0.5]),
    };
    for (const [name, { beats, measures }] of Object.entries(shows))
        for (const style of ["default", "sharp", "smooth"] as const)
            for (const [accent, onlyMeasures] of [
                [true, false],
                [false, false],
                [true, true],
            ] as const)
                test(`${name}, ${style}, accent ${accent}, measures only ${onlyMeasures}`, () => {
                    const args = [accent, onlyMeasures, style] as const;
                    const track = createMetronomeWav(measures, beats, ...args);
                    const expected = fullPassTrack(measures, beats, ...args);
                    expect(track.length).toBe(expected.length);
                    expect(
                        Buffer.compare(
                            Buffer.from(track.buffer),
                            Buffer.from(expected.buffer),
                        ),
                    ).toBe(0);
                });

    for (const style of ["default", "sharp", "smooth"] as const)
        for (const accent of [true, false])
            for (const onlyMeasures of [true, false])
                test(`the loudest click is at half of full scale: ${style}, accent ${accent}, measures only ${onlyMeasures}`, () => {
                    const { beats, measures } = shows.steady;
                    const args = [accent, onlyMeasures, style] as const;
                    const track = createMetronomeWav(measures, beats, ...args);
                    expect(peakOf(track)).toBeCloseTo(0.5, 1);
                    expect(peakOf(track)).toBeLessThanOrEqual(0.5);
                });

    test("the fast show needs scaling, so the scaling is covered", () => {
        const { beats, measures } = shows.fast;
        const click = BEAT_STYLE_FUNCTIONS.default.beat();
        expect(peakOf(createMetronomeWav(measures, beats))).toBe(1);
        expect(click.length / SAMPLE_RATE).toBeGreaterThan(9 / 400);
    });
});
