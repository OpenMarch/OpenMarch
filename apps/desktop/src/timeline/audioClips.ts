/**
 * Recordings placed in show time: what playback, the waveform lane and video export hear.
 * Between clips is silence. Pure, and imports nothing, so the audio worklet and workers can
 * use it.
 *
 * Clips aren't meant to overlap. Where they do, their samples are added together.
 */

/** A recording and where it goes. Its samples are held apart, under `source` */
export interface AudioClip {
    /** Which recording. Clips of one recording share its samples */
    readonly source: number;
    /** The show time in seconds of the recording's first sample; can be negative */
    readonly start: number;
    /** It is heard from this show time */
    readonly from: number;
    /** Up to this one; `Infinity` for as long as the recording lasts */
    readonly to: number;
}

/** A clip cut off before its recording ends fades out over this long */
export const CLIP_FADE_SECONDS = 0.05;
/**
 * A clip that starts partway into its recording fades in over this long: enough to take out the
 * click, and short, so a clip that starts on a beat keeps its attack
 */
export const CLIP_FADE_IN_SECONDS = 0.005;

/**
 * The whole of one recording, `offsetSeconds` into the show (negative: that much of it is
 * skipped). An offset under a millisecond counts as none.
 */
export function recordingClip(
    source: number,
    offsetSeconds: number,
): AudioClip {
    return {
        source,
        start: Math.abs(offsetSeconds) >= 0.001 ? offsetSeconds : 0,
        from: 0,
        to: Infinity,
    };
}

/** Where a clip is heard, in whole show samples */
export interface ClipSpan {
    /** The show sample of the recording's first sample */
    readonly start: number;
    /** The show samples it is heard at: `begin` up to, not including, `end` */
    readonly begin: number;
    readonly end: number;
    /**
     * How many samples from `begin` it fades in over; 0 when it starts with its recording or
     * with the show
     */
    readonly fadeIn: number;
    /** How many samples before `end` it fades out over; 0 when it isn't cut off */
    readonly fadeOut: number;
}

/** A span with its recording's samples */
export interface PlacedClip extends ClipSpan {
    readonly channels: readonly Float32Array[];
}

/**
 * A clip of a recording `length` samples long, in show samples, or null when none of it is
 * heard. Times round toward show time zero, so an offset moves a recording by as many samples
 * later as it does earlier.
 */
export function placeClip(
    clip: AudioClip,
    length: number,
    sampleRate: number,
): ClipSpan | null {
    const sample = (seconds: number) => Math.trunc(seconds * sampleRate);
    const start = sample(clip.start);
    const recordingEnd = start + length;
    const to = sample(clip.to);
    const begin = Math.max(start, sample(clip.from));
    const end = Math.min(to, recordingEnd);
    if (end <= begin) return null;
    const samples = (seconds: number) => Math.round(seconds * sampleRate);
    return {
        start,
        begin,
        end,
        fadeIn: begin > start && begin > 0 ? samples(CLIP_FADE_IN_SECONDS) : 0,
        fadeOut: to < recordingEnd ? samples(CLIP_FADE_SECONDS) : 0,
    };
}

/**
 * Adds the show's `channel`, from show sample `at` for `length` samples, to `out`, each sample
 * times `scale`'s at the same index. A recording with fewer channels repeats its last one.
 * The audio thread calls this every window, so it allocates nothing.
 */
export function addClips(
    out: Float32Array,
    clips: readonly PlacedClip[],
    channel: number,
    at: number,
    length: number,
    scale: Float32Array,
): void {
    for (let c = 0; c < clips.length; c++) {
        const { channels, start, begin, end, fadeIn, fadeOut } = clips[c]!;
        const samples = channels[Math.min(channel, channels.length - 1)]!;
        const shift = at - start;
        const from = Math.max(0, begin - at);
        const to = Math.min(length, end - at);
        // At full level from `full` up to `tail`
        const full = Math.min(to, Math.max(from, begin + fadeIn - at));
        const tail = Math.min(to, Math.max(full, end - fadeOut - at));
        // Fading in, and out too in a clip shorter than both
        for (let i = from; i < full; i++)
            out[i]! +=
                scale[i]! *
                samples[shift + i]! *
                ((at + i - begin + 1) / fadeIn) *
                Math.min(1, (end - at - i) / fadeOut);
        for (let i = full; i < tail; i++)
            out[i]! += scale[i]! * samples[shift + i]!;
        for (let i = tail; i < to; i++)
            out[i]! +=
                scale[i]! * samples[shift + i]! * ((end - at - i) / fadeOut);
    }
}
