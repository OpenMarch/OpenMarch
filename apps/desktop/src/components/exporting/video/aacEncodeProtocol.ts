/**
 * Messages between a video export and `aacEncode.worker.ts`, which encodes the export's sound to
 * AAC with the bundled WebAssembly encoder (fork #1522).
 */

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
    /** Below 0 for the encoder's lead-in, which the MP4 marks to be skipped */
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
