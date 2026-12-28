import AudioFile from "@/global/classes/AudioFile";
import { SAMPLE_RATE } from "@openmarch/metronome";

/**
 * The open show's music, read and decoded from the moment a show is known to be open. The timeline
 * can't be scaled before the music's length is known, and decoding a long song takes longer than
 * everything else it waits for, so it runs beside the rest instead of after it.
 */
let early: {
    /** `null` when the show has no music, or it couldn't be read: the player reads it itself */
    readonly music: Promise<{ id: number; decoded: AudioBuffer } | null>;
    /** The selection it was read for: the first one the player asks with */
    selection: unknown;
    /** `AudioFile.deletions` as it was asked for */
    readonly deletions: number;
} | null = null;

async function read(): Promise<{ id: number; decoded: AudioBuffer } | null> {
    // Reading the selected file selects one when none is. That is left to whoever needs it
    const files = await AudioFile.getAudioFilesDetails();
    if (!files.some((file) => file.selected)) return null;
    const { id, data } = await AudioFile.getSelectedAudioFile();
    if (!data) return null;
    // At the player's rate, so these are the samples its own context would decode
    const decoded = await new OfflineAudioContext(
        1,
        1,
        SAMPLE_RATE,
    ).decodeAudioData(data);
    return { id, decoded };
}

/** Starts reading the open show's music. Call it once, as the window learns a show is open. */
export function readOpeningMusic(): void {
    early = {
        // The player then reads the music itself, and says what's wrong with it
        music: read().catch((error: unknown) => {
            console.warn("Couldn't read the music ahead of time:", error);
            return null;
        }),
        selection: null,
        deletions: AudioFile.deletions,
    };
}

/**
 * The music `readOpeningMusic` decoded, or `null` when it isn't what `selection` (the selected audio
 * file) stands for. Whoever takes its samples calls `forgetOpeningMusic`.
 */
export async function openingMusic(selection: {
    readonly id: number;
}): Promise<AudioBuffer | null> {
    if (!early) return null;
    early.selection ??= selection;
    // Selected since, even with the same id: another file can have taken a deleted one's
    if (
        early.selection !== selection ||
        early.deletions !== AudioFile.deletions
    ) {
        forgetOpeningMusic();
        return null;
    }
    const mine = early;
    const music = await mine.music;
    // Its samples can have been taken meanwhile
    return early === mine && music?.id === selection.id ? music.decoded : null;
}

export function forgetOpeningMusic(): void {
    early = null;
}
