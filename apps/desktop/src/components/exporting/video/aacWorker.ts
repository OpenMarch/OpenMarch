/**
 * Runs `aacEncode.worker.ts` for a video export: whether it works here at all (`aacWorkerWorks`),
 * and encoding an export's sound with it (`encodeAacInWorker`). See the worker for why.
 */
import { EncodedPacket } from "mediabunny";
import AacEncodeWorker from "./aacEncode.worker.ts?worker";
import type { AacEncodeRequest, AacEncodeResponse } from "./aacEncodeProtocol";
import type { AudioSlices } from "./videoExportAudio";

/** How long the check may take before the export does without it (ms) */
const PROBE_TIMEOUT_MS = 20_000;
/** Slices sent ahead of the encoder, so the whole sound isn't copied into the worker at once */
const SLICES_AHEAD = 4;
/** How long the encoder may go without a word before the export gives up on it (ms) */
const STALL_TIMEOUT_MS = 30_000;

let probe: Promise<boolean> | null = null;

/**
 * Whether the worker can encode AAC: it loads, compiles the encoder and encodes a moment of
 * silence. A yes holds for the session; after a no, the next export asks again.
 */
export function aacWorkerWorks(): Promise<boolean> {
    probe ??= new Promise<boolean>((resolve) => {
        let worker: Worker;
        try {
            worker = new AacEncodeWorker();
        } catch {
            resolve(false);
            return;
        }
        const done = (ok: boolean) => {
            window.clearTimeout(timer);
            worker.terminate();
            resolve(ok);
        };
        const timer = window.setTimeout(() => done(false), PROBE_TIMEOUT_MS);
        worker.onmessage = (event: MessageEvent<AacEncodeResponse>) =>
            done(event.data.type === "probe" && event.data.ok);
        worker.onerror = () => done(false);
        worker.postMessage({ type: "probe" } satisfies AacEncodeRequest);
    }).then((ok) => {
        if (!ok) probe = null;
        return ok;
    });
    return probe;
}

export interface AacTrack {
    decoderConfig: AudioDecoderConfig;
    /** In decode order; the encoder's lead-in comes before 0 */
    packets: EncodedPacket[];
}

export interface AacEncoding {
    /** Rejects if the encoder fails, or when cancelled */
    track: Promise<AacTrack>;
    cancel(): void;
}

/** Encodes an export's sound to AAC in the worker, while the caller does other work. */
export function encodeAacInWorker(
    slices: AudioSlices,
    sampleRate: number,
    numberOfChannels: number,
): AacEncoding {
    const worker = new AacEncodeWorker();
    const send = (request: AacEncodeRequest, transfer: Transferable[] = []) =>
        worker.postMessage(request, transfer);
    let next = 0;
    let inFlight = 0;
    const sendMore = () => {
        while (inFlight < SLICES_AHEAD && next < slices.count) {
            const channels = slices.slice(next++);
            inFlight++;
            send(
                { type: "slice", channels },
                channels.map((channel) => channel.buffer),
            );
        }
        if (next === slices.count && inFlight === 0) {
            next++;
            send({ type: "finish" });
        }
    };

    let cancel = () => {};
    const track = new Promise<AacTrack>((resolve, reject) => {
        let stall = 0;
        const fail = (message: string) => {
            window.clearTimeout(stall);
            worker.terminate();
            reject(new Error(message));
        };
        // The encoder's own worker can die without a word: don't wait for it forever
        const heard = () => {
            window.clearTimeout(stall);
            stall = window.setTimeout(
                () => fail("The AAC encoder stopped responding"),
                STALL_TIMEOUT_MS,
            );
        };
        heard();
        cancel = () => fail("The sound encoding was cancelled");
        worker.onerror = (event) =>
            fail(event.message || "The AAC encoder stopped");
        worker.onmessage = (event: MessageEvent<AacEncodeResponse>) => {
            const response = event.data;
            heard();
            if (response.type === "sliced") {
                inFlight--;
                sendMore();
            } else if (response.type === "error") {
                fail(response.message);
            } else if (response.type === "encoded") {
                window.clearTimeout(stall);
                worker.terminate();
                resolve({
                    decoderConfig: response.decoderConfig,
                    packets: response.packets.map(
                        (packet) =>
                            new EncodedPacket(
                                packet.data,
                                packet.type,
                                packet.timestamp,
                                packet.duration,
                            ),
                    ),
                });
            }
        };
    });
    send({ type: "start", sampleRate, numberOfChannels });
    sendMore();
    return { track, cancel: () => cancel() };
}
