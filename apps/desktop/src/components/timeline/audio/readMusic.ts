/**
 * One read of the selected audio file: its samples decoded, and their loudness measured by a
 * worker that ends once it has answered.
 */
import AudioFile from "@/global/classes/AudioFile";
import type { Loudness } from "@/timeline/audioEnvelope";
import EnvelopeWorker from "@/workers/audioEnvelope.worker.ts?worker";
import type {
    LoudnessRequest,
    LoudnessResponse,
} from "@/workers/audioEnvelope.worker";
import { forgetOpeningMusic, openingMusic } from "./openingMusic";

export interface LoadedMusic {
    channels: Float32Array[];
    loudness: Loudness;
    sampleRate: number;
}

export interface ReadMusicEvents {
    /** The file is read and being decoded */
    decoding: () => void;
    /** The samples, decoded and measured */
    loaded: (music: LoadedMusic) => void;
    /** The file was read, but can't be played */
    unplayable: (error: unknown) => void;
    /** The file couldn't be read */
    unread: (error: unknown) => void;
}

/**
 * Reads `file`, or silence `minimumDuration` long when the show has none. Returns a function that
 * gives up: nothing more is heard of the read, and its worker ends.
 */
export function readMusic(
    audioContext: Pick<AudioContext, "decodeAudioData">,
    file: AudioFile,
    minimumDuration: number,
    events: ReadMusicEvents,
): () => void {
    let isCancelled = false;
    let reading: Worker | null = null;

    const measure = (channels: Float32Array[], sampleRate: number) => {
        const worker = new EnvelopeWorker();
        reading = worker;
        const fail = (error: unknown) => {
            worker.terminate();
            if (!isCancelled) events.unplayable(error);
        };
        worker.onerror = fail;
        worker.onmessage = ({ data }: MessageEvent<LoudnessResponse>) => {
            if (data.type === "error") return fail(data.message);
            worker.terminate();
            if (!isCancelled)
                events.loaded({
                    channels: data.channels,
                    loudness: data.loudness,
                    sampleRate,
                });
        };
        const request: LoudnessRequest = { channels, sampleRate };
        worker.postMessage(
            request,
            channels.map((c) => c.buffer as ArrayBuffer),
        );
    };

    openingMusic(file)
        .then(async (decodedEarly) => {
            if (isCancelled) return;
            const data = decodedEarly
                ? undefined
                : (await AudioFile.getSelectedAudioFile(minimumDuration))?.data;
            if (isCancelled) return;

            try {
                if (!decodedEarly && !data)
                    throw new Error("The audio file has no data");
                events.decoding();

                // Decode audio in the main thread (AudioContext is available here)
                const decoded =
                    decodedEarly ??
                    (await audioContext.decodeAudioData(data!.slice(0)));

                if (isCancelled) return;
                // Its samples go to the worker
                forgetOpeningMusic();
                measure(
                    Array.from({ length: decoded.numberOfChannels }, (_, i) =>
                        decoded.getChannelData(i),
                    ),
                    decoded.sampleRate,
                );
            } catch (error) {
                if (!isCancelled) events.unplayable(error);
            }
        })
        .catch((error: unknown) => {
            if (!isCancelled) events.unread(error);
        });

    return () => {
        isCancelled = true;
        reading?.terminate();
    };
}
