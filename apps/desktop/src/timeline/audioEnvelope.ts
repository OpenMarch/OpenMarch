/**
 * The waveform lane's envelope. The audio worker measures a recording's loudness once; the
 * show's envelope is joined from that and its clips each time they move. Imports little, so the
 * worker loads little.
 */

import { placeClip, type AudioClip } from "./audioClips";

/**
 * The show's music's loudness over time, for the timeline's waveform lane (UI-12): the largest
 * absolute sample in each `1 / rate` seconds, across every channel, on the show's clock (each
 * recording where its clips place it). `null` with no audio loaded.
 */
export interface AudioEnvelope {
    readonly peaks: Float32Array;
    /** Envelope values per second */
    readonly rate: number;
    /**
     * How long the music is (the audio player gives the length before the silence it pads to
     * cover the show): the last value's slot can run past it
     */
    readonly seconds: number;
}

/** How many envelope values a second of audio gets: fine enough for 64px-a-beat zoom */
export const AUDIO_ENVELOPE_RATE = 200;

/** How many samples an envelope value covers */
const slotSamples = (sampleRate: number, rate: number) =>
    Math.max(1, Math.round(sampleRate / rate));

/** A recording's loudness in bins much shorter than an envelope value's slot */
export interface Loudness {
    /** The largest magnitude of any channel in each `bin` samples */
    readonly peaks: Float32Array;
    readonly bin: number;
    /** The recording's length in samples, which the last bin can run past */
    readonly length: number;
}

/**
 * A bin that divides the slot, so bins line up with slots where a recording isn't offset: 17 of
 * 221 samples at 44.1 kHz, 20 of 240 at 48 kHz. At most 20, under half a millisecond. A slot
 * with no divisor from 8 to 20 gets bins of 16.
 */
function binSamples(slot: number): number {
    for (let bin = Math.min(slot, 20); bin >= 8; bin--)
        if (slot % bin === 0) return bin;
    return Math.min(slot, 16);
}

/** All `clipsEnvelope` needs of a recording's samples */
export function loudness(
    channels: readonly Float32Array[],
    sampleRate: number,
    rate = AUDIO_ENVELOPE_RATE,
): Loudness {
    const length = channels[0]?.length ?? 0;
    const bin = binSamples(slotSamples(sampleRate, rate));
    const peaks = new Float32Array(Math.ceil(length / bin));
    for (const data of channels)
        for (let b = 0, start = 0; b < peaks.length; b++, start += bin) {
            const end = Math.min(start + bin, length);
            let peak = peaks[b]!;
            for (let i = start; i < end; i++) {
                const magnitude = Math.abs(data[i]!);
                if (magnitude > peak) peak = magnitude;
            }
            peaks[b] = peak;
        }
    return { peaks, bin, length };
}

/**
 * The show's envelope from its clips, faded as playback fades them. Each value is the loudest of
 * the bins its slot reaches into, so where an offset leaves bins across slots it can also take
 * in up to a bin's length, less a sample, either side. `seconds` is exactly where the last clip
 * ends; silence is added after it up to `minimumDuration`. Where clips overlap it has the louder
 * one, not their sum.
 */
export function clipsEnvelope({
    clips,
    recordings,
    sampleRate,
    minimumDuration = 0,
    rate = AUDIO_ENVELOPE_RATE,
}: {
    clips: readonly AudioClip[];
    recordings: ReadonlyMap<number, Loudness>;
    sampleRate: number;
    minimumDuration?: number;
    rate?: number;
}): AudioEnvelope {
    const placed = clips.flatMap((clip) => {
        const recording = recordings.get(clip.source);
        const span = recording && placeClip(clip, recording.length, sampleRate);
        return span ? { ...span, recording } : [];
    });
    const musicLength = placed.reduce(
        (end, clip) => Math.max(end, clip.end),
        0,
    );
    const length =
        musicLength / sampleRate >= minimumDuration
            ? musicLength
            : Math.ceil(minimumDuration * sampleRate);
    const window = slotSamples(sampleRate, rate);
    const peaks = new Float32Array(Math.ceil(length / window));
    for (const { recording, start, begin, end, fadeIn, fadeOut } of placed) {
        const { peaks: bins, bin } = recording;
        for (let from = Math.max(0, begin); from < end; ) {
            const slot = Math.floor(from / window);
            const to = Math.min((slot + 1) * window, end);
            const last = Math.floor((to - 1 - start) / bin);
            const faded = from < begin + fadeIn || to > end - fadeOut;
            let peak = peaks[slot]!;
            for (let b = Math.floor((from - start) / bin); b <= last; b++) {
                let value = bins[b]!;
                if (faded) {
                    // As loud as the fades leave any of the bin's samples in this slot: the
                    // last of them fading in, the first fading out
                    const first = Math.max(from, start + b * bin);
                    const past = Math.min(to, start + (b + 1) * bin);
                    value *= Math.min(1, (past - begin) / fadeIn);
                    value *= Math.min(1, (end - first) / fadeOut);
                }
                if (value > peak) peak = value;
            }
            peaks[slot] = peak;
            from = to;
        }
    }
    return {
        peaks,
        rate: sampleRate / window,
        seconds: musicLength / sampleRate,
    };
}
