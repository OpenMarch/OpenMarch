/**
 * One read of the selected audio file: its samples decoded and measured by a new envelope
 * worker, which keeps their loudness to measure them again wherever they move.
 */
import AudioFile from "@/global/classes/AudioFile";
import { recordingClip } from "@/timeline/audioClips";
import type { AudioEnvelope } from "@/timeline/audioEnvelope";
import EnvelopeWorker from "@/workers/audioEnvelope.worker.ts?worker";
import type {
    EnvelopeRequest,
    EnvelopeResponse,
} from "@/workers/audioEnvelope.worker";
import { forgetOpeningMusic, openingMusic } from "./openingMusic";

/** Where the music goes and how long the show is: a change to these reads nothing again */
export interface Placement {
    offsetSeconds: number;
    minimumDuration: number;
}

export type LoadedMusic = Extract<EnvelopeResponse, { type: "loaded" }>;

export interface ReadMusicEvents {
    /** The file is read and being decoded */
    decoding: () => void;
    /** The samples are back with their envelope. The worker is the caller's to end now */
    loaded: (worker: Worker, music: LoadedMusic) => void;
    /** The worker's envelope for a later `measure` request */
    measured: (envelope: AudioEnvelope) => void;
    /** The file was read, but can't be played */
    unplayable: (error: unknown) => void;
    /** The file couldn't be read */
    unread: (error: unknown) => void;
}

/**
 * Reads `file` as it is to go at `placement`. Returns a function that gives up: nothing more is
 * heard of the read, and its worker ends unless `loaded` already has it.
 */
export function readMusic(
    audioContext: Pick<AudioContext, "decodeAudioData">,
    file: AudioFile,
    placement: Placement,
    events: ReadMusicEvents,
): () => void {
    let isCancelled = false;
    /** Until the caller has it */
    let reading: Worker | null = null;

    const measure = (channels: Float32Array[], sampleRate: number) => {
        const worker = new EnvelopeWorker();
        reading = worker;
        const fail = (error: unknown) => {
            if (!isCancelled) events.unplayable(error);
            worker.terminate();
        };
        worker.onerror = fail;
        worker.onmessage = ({ data }: MessageEvent<EnvelopeResponse>) => {
            if (data.type === "measured") events.measured(data.envelope);
            else if (data.type === "loaded") {
                if (isCancelled) return;
                reading = null;
                worker.onerror = (error) =>
                    console.error("Audio envelope error", error);
                events.loaded(worker, data);
            } else if (reading === worker) fail(data.message);
            else console.error("Audio envelope error", data.message);
        };
        const request: EnvelopeRequest = {
            type: "load",
            key: file.id,
            channels,
            sampleRate,
            clips: [recordingClip(file.id, placement.offsetSeconds)],
            minimumDuration: placement.minimumDuration,
        };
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
                : (
                      await AudioFile.getSelectedAudioFile(
                          placement.minimumDuration,
                      )
                  )?.data;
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
