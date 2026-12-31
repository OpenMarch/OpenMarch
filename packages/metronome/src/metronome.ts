import { type Measure, type Beat } from "./utils";
import { SAMPLE_RATE } from "./tone_creator";
import { BEAT_STYLE_FUNCTIONS, type BeatStyleId } from "./tones";

/**
 * How loud the loudest click is on its own, of 1: the app's volume can double it without clipping.
 * Clicks that overlap add up.
 */
const CLICK_PEAK = 0.5;

/**
 * Generate a metronome .wav file for a given list of Measure objects.
 *
 * @param measures Array of Measure objects
 * @param beats Optional array of Beat objects. If not provided, beats will be extracted from measures. A beat with no duration gets no click.
 * @param accentMeasure Whether to use an accented click for the first beat of each measure
 * @param onlyMeasuresClicks Whether to play clicks only for the first beat of each measure
 * @param beatStyle The style of the beat click sound to use
 * @returns
 */
export function createMetronomeWav(
    measures: Measure[],
    beats?: Beat[],
    accentMeasure: boolean = true,
    onlyMeasuresClicks: boolean = false,
    beatStyle: BeatStyleId = "default",
): Float32Array {
    // Extract beats from measures if not provided
    const allBeats = beats ?? measures.flatMap((m) => m.beats);

    if (allBeats.length === 0) throw new Error("No beats provided.");
    // A beat that lasts no time (a show's beat 0, before count 1) has no click of its own: it would
    // double the click it shares a moment with
    const clicked = allBeats.filter((b) => b.duration > 0);
    // Find indexes of first-measure beats
    const firstBeatIndices = new Set<number>(
        measures
            .map((m) => m.beats[0]?.index ?? undefined)
            .filter((b) => b != null) as number[],
    );

    // Get click sounds
    const click = BEAT_STYLE_FUNCTIONS[beatStyle].beat();
    const accentClick = accentMeasure
        ? BEAT_STYLE_FUNCTIONS[beatStyle].measure()
        : click;

    // Create the output array
    const lastBeat = allBeats[allBeats.length - 1];
    const totalDuration = lastBeat!.timestamp + 1;
    const maxMetronomeSeconds = 1800;
    const safeDuration = Math.min(totalDuration, maxMetronomeSeconds);
    const totalSamples = Math.ceil(safeDuration * SAMPLE_RATE);
    const output = new Float32Array(totalSamples);

    // The samples the clicks fill, start and end; the rest of the track is silence
    const clickRanges: [number, number][] = [];

    // Add clicks sound at each Beat's timestamp
    for (const beat of clicked) {
        const startSample = Math.floor(beat.timestamp * SAMPLE_RATE);

        // Skip beats if only playing measure clicks
        if (onlyMeasuresClicks && !firstBeatIndices.has(beat.index)) continue;

        // Adjust click if required
        const beatClick = firstBeatIndices.has(beat.index)
            ? accentClick
            : click;

        const endSample = Math.min(
            startSample + beatClick.length,
            output.length,
        );

        // Add click
        for (let i = 0; i < endSample - startSample; i++) {
            output[startSample + i]! += beatClick[i]!;
        }
        clickRanges.push([Math.max(0, startSample), endSample]);
    }

    // Scale the clicks to `CLICK_PEAK`, and further if overlapping ones would clip. Only the clicks
    // are read: a long show is mostly silence, and going over all of it twice held up opening the
    // show
    const ranges = mergeRanges(clickRanges);
    let maxAbs = 0;
    for (const [start, end] of ranges)
        maxAbs = Math.max(maxAbs, peakOf(output, start, end));
    const loudestClick = Math.max(peakOf(click), peakOf(accentClick));
    const divisor = Math.max(maxAbs, loudestClick / CLICK_PEAK);
    for (const [start, end] of ranges) {
        for (let i = start; i < end; i++) {
            output[i]! /= divisor;
        }
    }

    return output;
}

/** The loudest sample from `start` up to `end`. */
function peakOf(samples: Float32Array, start = 0, end = samples.length) {
    let peak = 0;
    for (let i = start; i < end; i++) {
        const absVal = Math.abs(samples[i]!);
        if (absVal > peak) peak = absVal;
    }
    return peak;
}

/** The same samples as `ranges`, each covered once, so overlapping clicks aren't scaled twice. */
function mergeRanges(ranges: [number, number][]): [number, number][] {
    const merged: [number, number][] = [];
    for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
        const last = merged[merged.length - 1];
        if (last && start <= last[1]) last[1] = Math.max(last[1], end);
        else merged.push([start, end]);
    }
    return merged;
}
