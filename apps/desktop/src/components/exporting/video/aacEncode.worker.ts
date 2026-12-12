/**
 * Encodes a video export's sound to AAC with the bundled WebAssembly build of FFmpeg's AAC
 * encoder (`@mediabunny/aac-encoder`), for the desktop app where Chromium can't encode AAC itself
 * (Linux). The desktop page may not compile WebAssembly (ADR 0010 D-15); this worker may, under
 * its own policy (`src/security/appCsp.ts`), so the export can still be an MP4.
 *
 * The sound arrives in slices after a `start`. On `finish` the worker answers with the encoded
 * packets and their decoder config, for the export to put in its MP4 next to the picture.
 */
import { registerAacEncoder } from "@mediabunny/aac-encoder";
import {
    ALL_FORMATS,
    AudioSample,
    AudioSampleSource,
    BufferSource,
    BufferTarget,
    canEncodeAudio,
    EncodedPacketSink,
    Input,
    Mp4OutputFormat,
    Output,
    QUALITY_HIGH,
} from "mediabunny";
import {
    AAC_PRIMING_SAMPLES,
    type AacEncodeRequest,
    type AacEncodeResponse,
    type AacPacketData,
} from "./aacEncodeProtocol";

interface Session {
    output: Output;
    source: AudioSampleSource;
    target: BufferTarget;
    sampleRate: number;
    numberOfChannels: number;
    /** Where the next slice starts, in seconds */
    timestamp: number;
    /** Samples still to drop from the start (`AAC_PRIMING_SAMPLES`); as many of silence end it */
    toSkip: number;
}

let encoderReady: Promise<void> | null = null;

function ensureEncoder(): Promise<void> {
    encoderReady ??= (async () => {
        if (!(await canEncodeAudio("aac"))) registerAacEncoder();
    })();
    return encoderReady;
}

async function start(
    sampleRate: number,
    numberOfChannels: number,
): Promise<Session> {
    await ensureEncoder();
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat(), target });
    const source = new AudioSampleSource({
        codec: "aac",
        bitrate: QUALITY_HIGH,
    });
    output.addAudioTrack(source);
    await output.start();
    return {
        output,
        source,
        target,
        sampleRate,
        numberOfChannels,
        timestamp: 0,
        toSkip: AAC_PRIMING_SAMPLES,
    };
}

async function addSlice(
    session: Session,
    given: Float32Array[],
): Promise<void> {
    const skip = Math.min(session.toSkip, given[0]?.length ?? 0);
    session.toSkip -= skip;
    const channels = skip ? given.map((data) => data.subarray(skip)) : given;
    const length = channels[0]?.length ?? 0;
    if (length === 0) return;
    const planar = new Float32Array(length * session.numberOfChannels);
    for (let channel = 0; channel < session.numberOfChannels; channel++)
        planar.set(
            channels[channel] ?? new Float32Array(length),
            channel * length,
        );
    const sample = new AudioSample({
        data: planar,
        format: "f32-planar",
        numberOfChannels: session.numberOfChannels,
        sampleRate: session.sampleRate,
        timestamp: session.timestamp,
    });
    try {
        await session.source.add(sample);
    } finally {
        sample.close();
    }
    session.timestamp += length / session.sampleRate;
}

/** Finishes the MP4 and reads its packets back out */
async function finish(
    session: Session,
): Promise<Extract<AacEncodeResponse, { type: "encoded" }>> {
    // As much silence as was dropped, so the sound keeps its length
    const silence = new Float32Array(AAC_PRIMING_SAMPLES - session.toSkip);
    session.toSkip = 0;
    await addSlice(
        session,
        Array.from({ length: session.numberOfChannels }, () => silence),
    );
    await session.output.finalize();
    const buffer = session.target.buffer;
    if (!buffer) throw new Error("The AAC encoder wrote nothing");
    const input = new Input({
        source: new BufferSource(buffer),
        formats: ALL_FORMATS,
    });
    const track = await input.getPrimaryAudioTrack();
    const decoderConfig = await track?.getDecoderConfig();
    if (!track || !decoderConfig)
        throw new Error("The AAC encoder's output has no sound track");
    const packets: AacPacketData[] = [];
    for await (const packet of new EncodedPacketSink(track).packets())
        packets.push({
            // A copy: the packets are views into one buffer, and each is sent on its own
            data: packet.data.slice(),
            type: packet.type,
            timestamp: packet.timestamp,
            duration: packet.duration,
        });
    return { type: "encoded", decoderConfig, packets };
}

const post = (response: AacEncodeResponse) => {
    const transfer =
        response.type === "encoded"
            ? response.packets.map((packet) => packet.data.buffer)
            : [];
    postMessage(response, { transfer });
};

/** A tenth of a second of silence, through the whole path */
async function probe(): Promise<boolean> {
    try {
        const sampleRate = 44100;
        const session = await start(sampleRate, 2);
        const silence = new Float32Array(sampleRate / 10);
        await addSlice(session, [silence, silence]);
        const { packets } = await finish(session);
        return packets.length > 0;
    } catch (error) {
        console.warn("The AAC encoder doesn't work here:", error);
        return false;
    }
}

let session: Session | null = null;
let failed = false;
// One message at a time, in order: each waits for the one before
let queue = Promise.resolve();

async function handle(request: AacEncodeRequest): Promise<void> {
    switch (request.type) {
        case "probe":
            post({ type: "probe", ok: await probe() });
            return;
        case "start":
            failed = false;
            session = await start(request.sampleRate, request.numberOfChannels);
            return;
        case "slice":
            if (failed || !session) return;
            await addSlice(session, request.channels);
            post({ type: "sliced" });
            return;
        case "finish": {
            if (failed || !session) return;
            const done = session;
            session = null;
            post(await finish(done));
            return;
        }
    }
}

onmessage = (event: MessageEvent<AacEncodeRequest>) => {
    queue = queue
        .then(() => handle(event.data))
        .catch((error: unknown) => {
            failed = true;
            session = null;
            post({
                type: "error",
                message: error instanceof Error ? error.message : String(error),
            });
        });
};
