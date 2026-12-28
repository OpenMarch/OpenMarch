/** The waveform lane's envelope, on its own so the audio worker loads nothing else with it. */

/**
 * The selected audio's loudness over time, for the timeline's waveform lane (UI-12): the largest
 * absolute sample in each `1 / rate` seconds, across every channel, on the show's clock (the
 * audio player publishes it after applying the audio offset). `null` with no audio loaded.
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

/** The envelope of decoded audio (an `AudioBuffer`, or anything shaped like one). */
export function audioEnvelope(
    buffer: {
        readonly numberOfChannels: number;
        readonly sampleRate: number;
        readonly length: number;
        getChannelData(channel: number): Float32Array;
    },
    rate = AUDIO_ENVELOPE_RATE,
): AudioEnvelope {
    const window = Math.max(1, Math.round(buffer.sampleRate / rate));
    const peaks = new Float32Array(Math.ceil(buffer.length / window));
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const data = buffer.getChannelData(channel);
        // Window by window, so a long show's millions of samples cost no division each
        for (
            let slot = 0, start = 0;
            slot < peaks.length && start < data.length;
            slot++, start += window
        ) {
            const end = Math.min(start + window, data.length);
            let peak = peaks[slot]!;
            for (let i = start; i < end; i++) {
                const magnitude = Math.abs(data[i]!);
                if (magnitude > peak) peak = magnitude;
            }
            peaks[slot] = peak;
        }
    }
    return {
        peaks,
        rate: buffer.sampleRate / window,
        seconds: buffer.length / buffer.sampleRate,
    };
}
