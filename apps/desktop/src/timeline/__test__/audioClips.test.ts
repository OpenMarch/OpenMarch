import { describe, expect, it } from "vitest";
import {
    addClips,
    CLIP_FADE_SECONDS,
    placeClip,
    recordingClip,
    type PlacedClip,
} from "../audioClips";

const RATE = 1000;
const FADE = CLIP_FADE_SECONDS * RATE;
const ONES = new Float32Array(4096).fill(1);
const level = (value: number, length: number) =>
    new Float32Array(length).fill(value);

/** Channel `channel` of the placed clips from show sample `at` */
function read(
    clips: PlacedClip[],
    at: number,
    length: number,
    channel = 0,
): number[] {
    const out = new Float32Array(length);
    addClips(out, clips, channel, at, length, ONES);
    return [...out];
}

const place = (
    clip: { start?: number; from?: number; to?: number },
    channels: Float32Array[],
): PlacedClip | null => {
    const span = placeClip(
        { source: 1, start: 0, from: 0, to: Infinity, ...clip },
        channels[0]?.length ?? 0,
        RATE,
    );
    return span && { ...span, channels };
};

describe("recordingClip", () => {
    it("places the whole recording at its offset, heard from the show's start", () => {
        expect(recordingClip(4, -0.25)).toEqual({
            source: 4,
            start: -0.25,
            from: 0,
            to: Infinity,
        });
    });

    it("ignores an offset under a millisecond", () => {
        expect(recordingClip(4, 0.0009).start).toBe(0);
        expect(recordingClip(4, -0.0009).start).toBe(0);
        expect(recordingClip(4, 0.001).start).toBe(0.001);
    });
});

describe("placeClip", () => {
    const channels = [level(1, 500)];

    it("rounds the offset down to a whole sample, either way", () => {
        expect(place({ start: 0.0129 }, channels)!.start).toBe(12);
        expect(place({ start: -0.0129 }, channels)!.start).toBe(-12);
    });

    it("doesn't fade a recording that plays to its own end", () => {
        for (const to of [Infinity, 0.5, 2])
            expect(place({ to }, channels)).toMatchObject({
                begin: 0,
                end: 500,
                fade: 0,
            });
    });

    it("fades one that is cut off before its end", () => {
        expect(place({ to: 0.4 }, channels)).toMatchObject({
            end: 400,
            fade: FADE,
        });
    });

    it("is nothing when nothing of the recording is heard", () => {
        expect(place({ start: -0.5 }, channels)).toBeNull();
        expect(place({ from: 1 }, channels)).toBeNull();
        expect(place({ start: 1, to: 0.5 }, channels)).toBeNull();
        expect(place({}, [])).toBeNull();
    });
});

describe("addClips", () => {
    it("is the recording inside its range and nothing outside it", () => {
        const source = Float32Array.from({ length: 10 }, (_, i) => i + 1);
        const clip = place({ start: -0.002, from: 0.003 }, [source])!;
        // Show sample 0 is the recording's third; it is heard from show sample 3
        expect(read([clip], 0, 10)).toEqual([0, 0, 0, 6, 7, 8, 9, 10, 0, 0]);
        expect(read([clip], 5, 4)).toEqual([8, 9, 10, 0]);
    });

    it("fades a cut over its last 50 ms, wherever it is read from", () => {
        const clip = place({ to: 0.2 }, [level(1, 500)])!;
        const whole = read([clip], 0, 210);
        expect(whole[200 - FADE - 1]).toBe(1);
        expect(whole[200 - FADE]).toBe(1);
        expect(whole[200 - FADE / 2]).toBeCloseTo(0.5, 6);
        expect(whole[199]).toBeCloseTo(1 / FADE, 6);
        expect(whole[200]).toBe(0);
        expect(read([clip], 160, 45)).toEqual(whole.slice(160, 205));
    });

    it("gives a mono recording to both channels", () => {
        const mono = place({}, [level(0.5, 4)])!;
        const stereo = place({ start: 0.006 }, [
            level(0.25, 4),
            level(0.75, 4),
        ])!;
        expect(read([mono, stereo], 0, 10, 0)).toEqual([
            0.5, 0.5, 0.5, 0.5, 0, 0, 0.25, 0.25, 0.25, 0.25,
        ]);
        expect(read([mono, stereo], 0, 10, 1)).toEqual([
            0.5, 0.5, 0.5, 0.5, 0, 0, 0.75, 0.75, 0.75, 0.75,
        ]);
    });

    it("adds clips that overlap together", () => {
        const a = place({}, [level(0.25, 4)])!;
        const b = place({ start: 0.002 }, [level(0.5, 4)])!;
        expect(read([a, b], 0, 6)).toEqual([0.25, 0.25, 0.75, 0.75, 0.5, 0.5]);
    });
});
