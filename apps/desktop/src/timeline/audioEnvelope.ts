/** The waveform lane's envelope, on its own so the audio worker loads little else with it. */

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

/** Each sample's largest magnitude across a recording's channels: all `clipsEnvelope` reads */
export function loudness(channels: readonly Float32Array[]): Float32Array {
    const out = new Float32Array(channels[0]?.length ?? 0);
    for (const data of channels)
        for (let i = 0; i < out.length; i++) {
            const magnitude = Math.abs(data[i]!);
            if (magnitude > out[i]!) out[i] = magnitude;
        }
    return out;
}

/**
 * The show's envelope from its clips, each read from its recording's `loudness`, faded where the
 * clip is cut. `seconds` is where the last clip ends; silence is added after it up to
 * `minimumDuration`. Where clips overlap it has the louder one, not their sum.
 */
export function clipsEnvelope({
    clips,
    loudness,
    sampleRate,
    minimumDuration = 0,
    rate = AUDIO_ENVELOPE_RATE,
}: {
    clips: readonly AudioClip[];
    loudness: ReadonlyMap<number, Float32Array>;
    sampleRate: number;
    minimumDuration?: number;
    rate?: number;
}): AudioEnvelope {
    const placed = clips.flatMap((clip) => {
        const samples = loudness.get(clip.source);
        return (samples && placeClip(clip, [samples], sampleRate)) || [];
    });
    const musicLength = placed.reduce(
        (end, clip) => Math.max(end, clip.end),
        0,
    );
    const length =
        musicLength / sampleRate >= minimumDuration
            ? musicLength
            : Math.ceil(minimumDuration * sampleRate);
    const window = Math.max(1, Math.round(sampleRate / rate));
    const peaks = new Float32Array(Math.ceil(length / window));
    for (const { channels, start, begin, end, fade } of placed) {
        const samples = channels[0]!;
        // Window by window, so a long show's millions of samples cost no division each
        for (let n = Math.max(0, begin); n < end; ) {
            const slot = Math.floor(n / window);
            const stop = Math.min((slot + 1) * window, end);
            let peak = peaks[slot]!;
            for (; n < stop; n++) {
                let value = samples[n - start]!;
                if (n >= end - fade) value *= (end - n) / fade;
                if (value > peak) peak = value;
            }
            peaks[slot] = peak;
        }
    }
    return {
        peaks,
        rate: sampleRate / window,
        seconds: musicLength / sampleRate,
    };
}
