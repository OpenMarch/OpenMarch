/**
 * Web Worker that measures the waveform lane's envelope off the main thread. It keeps each
 * recording's loudness, so a recording that moves is measured again without its samples.
 */
import type { AudioClip } from "@/timeline/audioClips";
import {
    clipsEnvelope,
    loudness,
    type AudioEnvelope,
} from "@/timeline/audioEnvelope";

/** Where the recordings go and how long the show is, at least */
interface Placement {
    clips: AudioClip[];
    minimumDuration: number;
}

export type EnvelopeRequest = Placement &
    (
        | {
              /** A decoded recording. Its samples come back with the envelope */
              type: "load";
              key: number;
              channels: Float32Array[];
              sampleRate: number;
          }
        | { type: "measure" }
    );

export type EnvelopeResponse =
    | { type: "loaded"; channels: Float32Array[]; envelope: AudioEnvelope }
    | { type: "measured"; envelope: AudioEnvelope }
    | { type: "error"; message: string };

const recordings = new Map<number, Float32Array>();
let sampleRate = 0;

onmessage = (e: MessageEvent<EnvelopeRequest>) => {
    try {
        const request = e.data;
        if (request.type === "load") {
            sampleRate = request.sampleRate;
            recordings.set(request.key, loudness(request.channels));
        }
        const envelope = clipsEnvelope({
            clips: request.clips,
            loudness: recordings,
            sampleRate,
            minimumDuration: request.minimumDuration,
        });
        const response: EnvelopeResponse =
            request.type === "load"
                ? { type: "loaded", channels: request.channels, envelope }
                : { type: "measured", envelope };
        // Transfer the buffers to avoid copying
        const transfer: Transferable[] = [envelope.peaks.buffer];
        if (request.type === "load")
            for (const channel of request.channels)
                transfer.push(channel.buffer);
        postMessage(response, { transfer });
    } catch (error) {
        const response: EnvelopeResponse = {
            type: "error",
            message: error instanceof Error ? error.message : "Unknown error",
        };
        postMessage(response);
    }
};
