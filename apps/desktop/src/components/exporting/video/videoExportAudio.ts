/**
 * The sound of a video export: the show's recordings where their clips place them, as playback
 * hears them, fitted to exactly the show's length so that sound and picture start and end
 * together.
 */
import { addClips, placeClip, type AudioClip } from "@/timeline/audioClips";

/**
 * An export's sound as consecutive slices made on demand, so only the decoded recordings and one
 * slice are in memory, not a full mix as well.
 */
export interface AudioSlices {
    count: number;
    /** One new array per channel: silence where no clip is heard */
    slice: (index: number) => Float32Array[];
}

export function lazyAudioSlices({
    recordings,
    clips,
    sampleRate,
    durationSeconds,
    sliceSeconds = 1,
}: {
    /** Decoded recordings by their clips' `source`, one array per channel, all at `sampleRate` */
    recordings: ReadonlyMap<number, readonly Float32Array[]>;
    clips: readonly AudioClip[];
    sampleRate: number;
    /** The slices together last exactly this long: later music is left out */
    durationSeconds: number;
    sliceSeconds?: number;
}): AudioSlices {
    const placed = clips.flatMap((clip) => {
        const channels = recordings.get(clip.source);
        const span =
            channels?.length &&
            placeClip(clip, channels[0]!.length, sampleRate);
        return span ? { ...span, channels } : [];
    });
    const channelCount = Math.max(
        0,
        ...Array.from(recordings.values(), (channels) => channels.length),
    );
    const targetLength = Math.round(durationSeconds * sampleRate);
    const sliceLength = Math.max(1, Math.round(sliceSeconds * sampleRate));
    const unchanged = new Float32Array(sliceLength).fill(1);

    return {
        count: channelCount === 0 ? 0 : Math.ceil(targetLength / sliceLength),
        slice(index) {
            const start = index * sliceLength;
            const length = Math.max(
                0,
                Math.min(sliceLength, targetLength - start),
            );
            return Array.from({ length: channelCount }, (_, channel) => {
                const out = new Float32Array(length);
                addClips(out, placed, channel, start, length, unchanged);
                return out;
            });
        },
    };
}
