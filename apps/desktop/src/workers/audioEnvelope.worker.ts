/**
 * Web Worker that measures a decoded recording's loudness off the main thread, for the waveform
 * lane's envelope. It answers once; whoever started it ends it.
 */
import { loudness, type Loudness } from "@/timeline/audioEnvelope";

export interface LoudnessRequest {
    /** A decoded recording. Its samples come back with its loudness */
    channels: Float32Array[];
    sampleRate: number;
}

export type LoudnessResponse =
    | { type: "loaded"; channels: Float32Array[]; loudness: Loudness }
    | { type: "error"; message: string };

onmessage = (e: MessageEvent<LoudnessRequest>) => {
    try {
        const { channels, sampleRate } = e.data;
        const measured = loudness(channels, sampleRate);
        const response: LoudnessResponse = {
            type: "loaded",
            channels,
            loudness: measured,
        };
        // Transfer the buffers to avoid copying
        postMessage(response, {
            transfer: [measured.peaks.buffer, ...channels.map((c) => c.buffer)],
        });
    } catch (error) {
        const response: LoudnessResponse = {
            type: "error",
            message: error instanceof Error ? error.message : "Unknown error",
        };
        postMessage(response);
    }
};
