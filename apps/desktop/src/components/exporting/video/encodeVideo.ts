import tolgee from "@/global/singletons/Tolgee";
import {
    AudioBufferSource,
    CanvasSource,
    EncodedAudioPacketSource,
    Output,
    Quality,
    QUALITY_HIGH,
    StreamTarget,
} from "mediabunny";
import { isWebBuild } from "@/utilities/webBuild";
import { recordingClip } from "@/timeline/audioClips";
import { lazyAudioSlices, type AudioSlices } from "./videoExportAudio";
import { chooseEncodingTarget } from "./encodingTarget";
import type { AacEncoding, AacTrack } from "./aacWorker";

const KEYFRAME_INTERVAL_SECONDS = 2;
const AUDIO_SLICE_SECONDS = 1;
/** What the clips call the selected recording, the only one an export has */
const SELECTED_RECORDING = 0;
/** The sound is decoded at this rate, whatever the file's */
const EXPORT_SAMPLE_RATE = 44100;

/**
 * Why a video has no sound: this browser can't encode it (web only), or the show's music couldn't
 * be decoded.
 */
export type SilentVideoReason = "browser" | "music";

export type VideoExportResult =
    | {
          state: "completed";
          path: string;
          /** Null when it has a sound track (a silent one if the show has no music file) */
          silentBecause: SilentVideoReason | null;
      }
    | { state: "cancelled" };

/** What draws the picture: the 2D field or the 3D View (fork #1522). */
export interface VideoFrameSource {
    /**
     * Gets ready to draw, after the save location is chosen and before the first frame: the
     * expensive part (loading a scene) waits until the export is sure to happen.
     */
    prepare(): Promise<void>;
    /** Draws the frame at `timeSeconds` into `ctx`, `width` × `height` pixels. */
    renderFrame(
        ctx: CanvasRenderingContext2D,
        timeSeconds: number,
    ): void | Promise<void>;
    /** Frees what `prepare` made, whether the export finished, failed or was cancelled. */
    dispose(): void;
}

export interface EncodeVideoArgs {
    durationSeconds: number;
    width: number;
    height: number;
    fps: number;
    /** Raw bytes of the selected audio file */
    audioData: ArrayBuffer;
    /** Same offset that live playback applies (workspace setting) */
    audioOffsetSeconds: number;
    source: VideoFrameSource;
    onProgress?: (fraction: number) => void;
    isCancelled?: () => boolean;
}

/**
 * Decode the audio file; slices fitted to exactly the show duration are
 * made on demand (see `lazyAudioSlices`) so the decoded samples are the
 * only full copy in memory.
 */
async function prepareAudio(
    audioData: ArrayBuffer,
    audioOffsetSeconds: number,
    durationSeconds: number,
): Promise<{
    slices: AudioSlices;
    sampleRate: number;
    numberOfChannels: number;
}> {
    // OfflineAudioContext decodes without touching audio hardware and
    // resamples to the context's rate, giving a deterministic sample rate.
    const decodeContext = new OfflineAudioContext(2, 2, EXPORT_SAMPLE_RATE);
    const decoded = await decodeContext.decodeAudioData(audioData.slice(0));

    const channelData: Float32Array[] = [];
    for (let i = 0; i < decoded.numberOfChannels; i++) {
        channelData.push(decoded.getChannelData(i));
    }

    return {
        slices: lazyAudioSlices({
            recordings: new Map([[SELECTED_RECORDING, channelData]]),
            clips: [recordingClip(SELECTED_RECORDING, audioOffsetSeconds)],
            sampleRate: decoded.sampleRate,
            durationSeconds,
            sliceSeconds: AUDIO_SLICE_SECONDS,
        }),
        sampleRate: decoded.sampleRate,
        numberOfChannels: decoded.numberOfChannels,
    };
}

function channelsToAudioBuffer(
    slice: Float32Array[],
    sampleRate: number,
): AudioBuffer {
    const buffer = new AudioBuffer({
        numberOfChannels: slice.length,
        length: slice[0].length,
        sampleRate,
    });
    slice.forEach((data, channel) =>
        // Cast: lib.dom expects Float32Array<ArrayBuffer>, ours is ArrayBufferLike
        buffer.copyToChannel(data as never, channel),
    );
    return buffer;
}

/** How often Cancel is checked while the sound finishes encoding (ms) */
const CANCEL_POLL_MS = 200;

/**
 * The worker's encoded sound, or null as soon as Cancel is pressed (the encoding is then
 * stopped). Rejects if the encoding fails.
 */
export async function untilCancelled(
    aac: AacEncoding,
    isCancelled: () => boolean,
): Promise<AacTrack | null> {
    let poll = 0;
    const cancelled = new Promise<null>((resolve) => {
        poll = window.setInterval(() => {
            if (!isCancelled()) return;
            aac.cancel();
            resolve(null);
        }, CANCEL_POLL_MS);
    });
    try {
        return await Promise.race([aac.track, cancelled]);
    } finally {
        window.clearInterval(poll);
    }
}

/**
 * Encodes a video file from a frame source, with the show's audio (the 2D field export and,
 * since fork #1522, the 3D View's). Each frame is drawn onto a 2D canvas that MediaBunny's
 * CanvasSource captures, and streamed to disk through the main process (OPFS on the web).
 * Audio is appended in one-second slices interleaved with the video frames so both tracks start
 * at timestamp 0 and stay memory-bounded.
 */
// eslint-disable-next-line max-lines-per-function
export async function encodeVideo(
    args: EncodeVideoArgs,
): Promise<VideoExportResult> {
    const {
        durationSeconds,
        width,
        height,
        fps,
        source,
        onProgress,
        isCancelled = () => false,
    } = args;

    const encodingTarget = await chooseEncodingTarget(width, height, {
        web: isWebBuild,
    });
    let audioCodec = encodingTarget.audioCodec;

    // Prompt for the save location before doing any expensive work
    const started = await window.electron.export.videoStart(
        encodingTarget.fileExtension,
    );
    if (!started) return { state: "cancelled" };
    const { sessionId, filePath } = started;

    const totalFrames = Math.ceil(durationSeconds * fps);
    // Desktop without its own AAC encoder (Linux): the sound is encoded in a worker
    let aac: AacEncoding | null = null;

    try {
        // A silent export (web, no audio encoder) skips decoding entirely
        const audio = audioCodec
            ? await prepareAudio(
                  args.audioData,
                  args.audioOffsetSeconds,
                  durationSeconds,
              ).catch((error: unknown) => {
                  // The drill is worth having without its music; the dialog says it's missing
                  console.error("Audio decode error", error);
                  return null;
              })
            : null;
        const silentBecause = !audioCodec ? "browser" : !audio ? "music" : null;
        if (!audio) audioCodec = null;

        if (audio && encodingTarget.audio === "worker") {
            const { encodeAacInWorker } = await import("./aacWorker");
            aac = encodeAacInWorker(
                audio.slices,
                audio.sampleRate,
                audio.numberOfChannels,
            );
            // Awaited after the picture is ready; meanwhile a failure isn't unhandled
            aac.track.catch(() => undefined);
        }

        try {
            await source.prepare();
        } catch (error) {
            // Cancel pressed while the picture was still loading
            if (!isCancelled()) throw error;
        }
        const aacTrack = aac ? await untilCancelled(aac, isCancelled) : null;
        if (isCancelled()) {
            aac?.cancel();
            await window.electron.export.videoEnd(sessionId, false);
            return { state: "cancelled" };
        }

        const frameCanvas = document.createElement("canvas");
        frameCanvas.width = width;
        frameCanvas.height = height;
        const frameContext = frameCanvas.getContext("2d");
        if (!frameContext)
            throw new Error(
                tolgee.t(
                    "exportCoordinates.videoNoCanvas",
                    "Could not create export canvas",
                ),
            );

        const videoSource = new CanvasSource(frameCanvas, {
            codec: encodingTarget.videoCodec,
            // By bitrate: Chrome takes several times longer to encode at a constant quality,
            // which mediabunny chooses otherwise
            quality: new Quality({ quality: "high", preferBitrate: true }),
        });
        const audioSource = aacTrack
            ? new EncodedAudioPacketSource("aac")
            : audioCodec
              ? new AudioBufferSource({
                    codec: audioCodec,
                    bitrate: QUALITY_HIGH,
                })
              : null;

        const output = new Output({
            format: encodingTarget.format,
            target: new StreamTarget(
                new WritableStream({
                    async write(chunk) {
                        await window.electron.export.videoChunk(
                            sessionId,
                            chunk.data,
                            chunk.position,
                        );
                    },
                }),
                // Smaller chunks on the web, where tablets have little memory
                isWebBuild
                    ? { chunked: true, chunkSize: 4 * 1024 * 1024 }
                    : { chunked: true },
            ),
        });
        output.addVideoTrack(videoSource, {
            frameRate: fps,
            // Required by fastStart "reserve"; video packets are 1:1 to frames
            maximumPacketCount: totalFrames + 1,
        });
        if (audioSource && audio)
            output.addAudioTrack(audioSource, {
                // AAC packets hold 1024 samples, Opus 960; 1 packet per 512
                // samples is a safe upper bound for the reserved space
                maximumPacketCount:
                    Math.ceil((durationSeconds * audio.sampleRate) / 512) + 16,
            });
        await output.start();

        let nextAudioSlice = 0;
        let nextAacPacket = 0;
        const flushAudioUntil = async (seconds: number) => {
            if (audioSource instanceof EncodedAudioPacketSource) {
                const packets = aacTrack?.packets ?? [];
                while (
                    nextAacPacket < packets.length &&
                    packets[nextAacPacket].timestamp <= seconds
                ) {
                    await audioSource.add(
                        packets[nextAacPacket],
                        nextAacPacket === 0
                            ? { decoderConfig: aacTrack!.decoderConfig }
                            : undefined,
                    );
                    nextAacPacket++;
                }
                return;
            }
            if (!audioSource || !audio) return;
            while (
                nextAudioSlice < audio.slices.count &&
                nextAudioSlice * AUDIO_SLICE_SECONDS <= seconds
            ) {
                await audioSource.add(
                    channelsToAudioBuffer(
                        audio.slices.slice(nextAudioSlice),
                        audio.sampleRate,
                    ),
                );
                nextAudioSlice++;
            }
        };

        for (let frame = 0; frame < totalFrames; frame++) {
            if (isCancelled()) {
                await output.cancel();
                await window.electron.export.videoEnd(sessionId, false);
                return { state: "cancelled" };
            }

            const timestampSeconds = frame / fps;
            await flushAudioUntil(timestampSeconds);
            await source.renderFrame(frameContext, timestampSeconds);

            await videoSource.add(timestampSeconds, 1 / fps, {
                keyFrame: frame % (fps * KEYFRAME_INTERVAL_SECONDS) === 0,
            });
            onProgress?.((frame + 1) / totalFrames);
        }

        await flushAudioUntil(Infinity);
        await output.finalize();

        const finalPath = await window.electron.export.videoEnd(
            sessionId,
            true,
        );
        return {
            state: "completed",
            path: finalPath ?? filePath,
            silentBecause,
        };
    } catch (error) {
        aac?.cancel();
        await window.electron.export
            .videoEnd(sessionId, false)
            .catch(() => undefined);
        throw error;
    } finally {
        source.dispose();
    }
}
