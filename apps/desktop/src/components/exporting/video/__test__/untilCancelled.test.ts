import { afterEach, describe, expect, it, vi } from "vitest";
import type { AacTrack } from "../aacWorker";
import { untilCancelled } from "../encodeVideo";

const TRACK = { decoderConfig: {}, packets: [] } as unknown as AacTrack;

function encoding() {
    let resolve!: (track: AacTrack) => void;
    let reject!: (error: Error) => void;
    const track = new Promise<AacTrack>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { track, cancel: vi.fn(), resolve, reject };
}

describe("untilCancelled", () => {
    afterEach(() => vi.useRealTimers());

    it("gives the encoded sound", async () => {
        const aac = encoding();
        aac.resolve(TRACK);
        await expect(untilCancelled(aac, () => false)).resolves.toBe(TRACK);
        expect(aac.cancel).not.toHaveBeenCalled();
    });

    it("stops the encoding and gives null soon after Cancel", async () => {
        vi.useFakeTimers();
        const aac = encoding();
        let cancelled = false;
        const result = untilCancelled(aac, () => cancelled);
        await vi.advanceTimersByTimeAsync(1000);
        cancelled = true;
        await vi.advanceTimersByTimeAsync(250);
        await expect(result).resolves.toBeNull();
        expect(aac.cancel).toHaveBeenCalledOnce();
    });

    it("passes a failed encoding on", async () => {
        const aac = encoding();
        aac.reject(new Error("The AAC encoder stopped responding"));
        await expect(untilCancelled(aac, () => false)).rejects.toThrow(
            "stopped responding",
        );
    });
});
