/**
 * Messages between a video export and `aacEncode.worker.ts`, which encodes the export's sound to
 * AAC with the bundled WebAssembly encoder (fork #1522).
 */

/**
 * FFmpeg's AAC encoder (`@mediabunny/aac-encoder`) starts its output with this many samples of its
 * own ("priming"), and mediabunny's MP4 can't mark them to be skipped. Measured in an export: the
 * sound came 1024 samples late. So exports drop the first this many samples of the show's sound:
 * it then lines up exactly, and only the first 23 ms (at 44.1 kHz) are lost.
 */
export const AAC_PRIMING_SAMPLES = 1024;

export type AacEncodeRequest =
    /** Encodes a moment of silence: answers whether the encoder works here at all */
    | { type: "probe" }
    | { type: "start"; sampleRate: number; numberOfChannels: number }
    /** The next stretch of sound, one array per channel, all the same length */
    | { type: "slice"; channels: Float32Array[] }
    | { type: "finish" };

/** One encoded AAC packet, as mediabunny's `EncodedPacket` holds it */
export interface AacPacketData {
    data: Uint8Array;
    type: "key" | "delta";
    timestamp: number;
    duration: number;
}

export type AacEncodeResponse =
    | { type: "probe"; ok: boolean }
    /** A slice is encoded: the export may send another */
    | { type: "sliced" }
    | {
          type: "encoded";
          decoderConfig: AudioDecoderConfig;
          packets: AacPacketData[];
      }
    | { type: "error"; message: string };
