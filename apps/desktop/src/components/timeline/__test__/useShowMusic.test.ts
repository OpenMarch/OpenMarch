/**
 * What the player reads, decodes and sends the engine as the show's music and its place change.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AudioFile from "@/global/classes/AudioFile";
import { recordingClip } from "@/timeline/audioClips";
import { useShowMusic } from "../audio/useShowMusic";

const { workers } = vi.hoisted(() => ({ workers: [] as FakeWorker[] }));

/** A worker that keeps what it was sent; the test answers it */
interface FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null;
    onerror: ((error: unknown) => void) | null;
    requests: any[];
    terminated: boolean;
    postMessage: (request: unknown) => void;
    terminate: () => void;
}

vi.mock("@/workers/audioEnvelope.worker.ts?worker", () => ({
    default: class {
        onmessage = null;
        onerror = null;
        requests: unknown[] = [];
        terminated = false;
        constructor() {
            workers.push(this as unknown as FakeWorker);
        }
        postMessage(request: unknown) {
            this.requests.push(request);
        }
        terminate() {
            this.terminated = true;
        }
    },
}));

const envelope = (seconds: number) => ({
    peaks: new Float32Array(1),
    rate: 200,
    seconds,
});

const channels = [new Float32Array([0.5]), new Float32Array([0.25])];
const decoded = {
    numberOfChannels: 2,
    sampleRate: 44100,
    getChannelData: (i: number) => channels[i]!,
} as unknown as AudioBuffer;

const read = vi.fn();
const decode = vi.fn();
const unreadable = vi.fn();
const audioContext = { decodeAudioData: decode };
const newEngine = () => ({ send: vi.fn() });
const file = (id: number) => ({ id }) as AudioFile;

beforeEach(() => {
    workers.length = 0;
    read.mockReset().mockResolvedValue({ data: new ArrayBuffer(8) });
    decode.mockReset().mockResolvedValue(decoded);
    unreadable.mockReset();
    vi.spyOn(AudioFile, "getSelectedAudioFile").mockImplementation(read);
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function show(initial: Partial<Parameters<typeof useShowMusic>[0]> = {}) {
    const engine = newEngine();
    const props = {
        audioContext,
        engine,
        selectedAudioFile: file(1),
        ready: true,
        offsetSeconds: 0.5,
        minimumDuration: 20,
        onUnreadable: unreadable,
        ...initial,
    };
    const hook = renderHook((p) => useShowMusic(p), { initialProps: props });
    let current = props;
    const change = (next: Partial<typeof props>) =>
        act(async () => {
            current = { ...current, ...next };
            hook.rerender(current);
        });
    return { engine, change, result: hook.result, unmount: hook.unmount };
}

/** The `n`th worker, once the file is decoded and sent to it */
async function worker(n = 0): Promise<FakeWorker> {
    await waitFor(() => expect(workers[n]?.requests).toHaveLength(1));
    return workers[n]!;
}
const answer = (from: FakeWorker, data: unknown) =>
    act(async () => from.onmessage!({ data }));
const loaded = (from: FakeWorker, seconds = 1) =>
    answer(from, { type: "loaded", channels, envelope: envelope(seconds) });
const sent = (engine: ReturnType<typeof newEngine>) =>
    engine.send.mock.calls.map(([message]) => message);

/** A show whose first file is loaded, with the engine's messages cleared */
async function playing() {
    const shown = show();
    const first = await worker();
    await loaded(first);
    shown.engine.send.mockClear();
    return { ...shown, first };
}

describe("useShowMusic", () => {
    it("reads and decodes the music once, then sends it and where it goes", async () => {
        const { engine, result } = show();
        const first = await worker();
        expect(first.requests[0]).toEqual({
            type: "load",
            key: 1,
            channels,
            sampleRate: 44100,
            clips: [recordingClip(1, 0.5)],
            minimumDuration: 20,
        });
        expect(result.current.loaded).toBe(false);
        expect(result.current.processing).toBe(true);
        await loaded(first);
        expect(sent(engine)).toEqual([
            { type: "source", key: 1, channels },
            { type: "clips", clips: [recordingClip(1, 0.5)] },
        ]);
        expect(result.current).toEqual({
            loaded: true,
            processing: false,
            envelope: envelope(1),
            failed: false,
        });
        expect(read).toHaveBeenCalledOnce();
        expect(decode).toHaveBeenCalledOnce();
    });

    it("moves the music without reading, decoding or copying it again", async () => {
        const { engine, change, result, first } = await playing();
        await change({ offsetSeconds: -1 });
        expect(sent(engine)).toEqual([
            { type: "clips", clips: [recordingClip(1, -1)] },
        ]);
        expect(result.current.processing).toBe(false);
        expect(first.requests[1]).toEqual({
            type: "measure",
            clips: [recordingClip(1, -1)],
            minimumDuration: 20,
        });
        await answer(first, { type: "measured", envelope: envelope(2) });
        expect(result.current.envelope).toEqual(envelope(2));
        expect(read).toHaveBeenCalledOnce();
        expect(decode).toHaveBeenCalledOnce();
        expect(workers).toHaveLength(1);
    });

    it("only measures again when the show gets longer", async () => {
        const { engine, change, first } = await playing();
        await change({ minimumDuration: 30 });
        expect(sent(engine)).toEqual([]);
        expect(first.requests[1]).toMatchObject({
            type: "measure",
            minimumDuration: 30,
        });
        expect(read).toHaveBeenCalledOnce();
    });

    it("uses where the music moved to while it was being read", async () => {
        const { engine, change, result } = show();
        const first = await worker();
        await change({ offsetSeconds: 3 });
        await loaded(first);
        expect(sent(engine)[1]).toEqual({
            type: "clips",
            clips: [recordingClip(1, 3)],
        });
        // Measured where it no longer is, so not shown
        expect(result.current.envelope).toBeNull();
        expect(first.requests[1]).toMatchObject({
            type: "measure",
            clips: [recordingClip(1, 3)],
        });
        await answer(first, { type: "measured", envelope: envelope(4) });
        expect(result.current.envelope).toEqual(envelope(4));
    });

    it("lets go of the file before when another is picked", async () => {
        const { engine, change, result, first } = await playing();
        await change({ selectedAudioFile: file(2) });
        const second = await worker(1);
        // The music and lane before stay until the new one is in
        expect(first.terminated).toBe(false);
        expect(result.current.envelope).toEqual(envelope(1));
        await loaded(second, 7);
        expect(sent(engine)).toEqual([
            { type: "removeSource", key: 1 },
            { type: "source", key: 2, channels },
            { type: "clips", clips: [recordingClip(2, 0.5)] },
        ]);
        expect(first.terminated).toBe(true);
        expect(result.current.envelope).toEqual(envelope(7));
    });

    it("sends nothing from a file another has replaced before it was read", async () => {
        const { engine, change } = show();
        const first = await worker();
        await change({ selectedAudioFile: file(2) });
        expect(first.terminated).toBe(true);
        const second = await worker(1);
        await loaded(second);
        expect(sent(engine)).toEqual([
            { type: "source", key: 2, channels },
            { type: "clips", clips: [recordingClip(2, 0.5)] },
        ]);
    });

    it("plays a file that can't be decoded as silence, and says so once", async () => {
        const { engine, change, result, first } = await playing();
        decode.mockRejectedValue(new Error("not audio"));
        await change({ selectedAudioFile: file(2) });
        await waitFor(() => expect(result.current.failed).toBe(true));
        expect(sent(engine)).toEqual([{ type: "removeSource", key: 1 }]);
        expect(first.terminated).toBe(true);
        expect(result.current).toMatchObject({
            loaded: true,
            processing: false,
            envelope: null,
        });
        // Tried again after a move, as the offset can have been what was wrong
        await change({ offsetSeconds: 2 });
        await waitFor(() => expect(decode).toHaveBeenCalledTimes(3));
        expect(unreadable).toHaveBeenCalledOnce();
    });

    it("plays silence when the worker can't measure the file", async () => {
        const { result } = show();
        const first = await worker();
        await answer(first, { type: "error", message: "broke" });
        expect(result.current).toMatchObject({ loaded: true, failed: true });
        expect(first.terminated).toBe(true);
        expect(unreadable).toHaveBeenCalledOnce();
    });

    it("keeps the music when the same file can't be read again", async () => {
        const { engine, change, result, first } = await playing();
        read.mockRejectedValue(new Error("busy"));
        await change({ selectedAudioFile: file(1) });
        await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
        await change({ offsetSeconds: 1 });
        expect(sent(engine)).toEqual([
            { type: "clips", clips: [recordingClip(1, 1)] },
        ]);
        expect(first.terminated).toBe(false);
        expect(first.requests[1]).toMatchObject({ type: "measure" });
        expect(result.current.failed).toBe(false);
        expect(unreadable).not.toHaveBeenCalled();
    });

    it("sends the music to a new engine, which has none", async () => {
        const { change, result, first } = await playing();
        await change({ engine: null as never });
        expect(first.terminated).toBe(true);
        expect(result.current.loaded).toBe(false);
        const engine = newEngine();
        await change({ engine });
        await loaded(await worker(1));
        expect(sent(engine)[0]).toMatchObject({ type: "source", key: 1 });
    });

    it("lets go of its worker when the player goes", async () => {
        const { unmount, first } = await playing();
        unmount();
        expect(first.terminated).toBe(true);
    });
});
