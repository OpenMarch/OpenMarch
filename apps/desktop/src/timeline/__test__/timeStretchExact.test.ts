/**
 * At 1× one recording must play exactly the samples it did before the player took a list of
 * clips, when the offset was applied to a copy of the recording. The expected output here is
 * that old behavior written out: the offset copy, then two half-overlapped Hann windows.
 */
import { describe, expect, it } from "vitest";
import { recordingClip } from "../audioClips";
import { STRETCH_WINDOW, StretchPlayer } from "../timeStretch";

const RATE = 44100;
const QUANTUM = 128;
const HOP = STRETCH_WINDOW / 2;
const HANN = Float32Array.from(
    { length: STRETCH_WINDOW },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / STRETCH_WINDOW),
);

/** The copy the offset worker used to make: silence before, or the start cut off */
function offsetCopy(source: Float32Array, seconds: number): Float32Array {
    if (Math.abs(seconds) < 0.001) return source;
    const samples = Math.floor(Math.abs(seconds) * RATE);
    if (seconds < 0) return source.slice(samples);
    const out = new Float32Array(source.length + samples);
    out.set(source, samples);
    return out;
}

/** What the engine plays at 1× from sample `position` of `signal` */
function expected(
    signal: Float32Array,
    position: number,
    frames: number,
): Float32Array {
    const out = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
        const sample = signal[position + f] ?? 0;
        const j = f % HOP;
        // The window before, then this one, each added into a Float32Array
        const before = f < HOP ? 0 : Math.fround(HANN[HOP + j]! * sample);
        out[f] = before + HANN[j]! * sample;
    }
    return out;
}

function noise(length: number, seed: number): Float32Array {
    let state = seed;
    return Float32Array.from({ length }, () => {
        state = (state * 48271) % 2147483647;
        return (state / 2147483647) * 1.8 - 0.9;
    });
}

function render(player: StretchPlayer, frames: number): Float32Array[] {
    const out = [new Float32Array(frames), new Float32Array(frames)];
    for (let f = 0; f < frames; f += QUANTUM) {
        const quantum = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
        player.process(quantum, new Float32Array(QUANTUM), f);
        for (let c = 0; c < 2; c++)
            out[c]!.set(
                quantum[c]!.subarray(0, Math.min(QUANTUM, frames - f)),
                f,
            );
    }
    return out;
}

/** A player with one recording placed `offset` seconds into the show */
function playerWith(channels: Float32Array[], offset: number): StretchPlayer {
    const player = new StretchPlayer(RATE);
    player.setSource(1, channels);
    player.setClips([recordingClip(1, offset)]);
    return player;
}

describe("one recording at 1×", () => {
    const left = noise(RATE, 7);
    const right = noise(RATE, 99);
    // Offsets that fall between samples, so the rounding shows
    it.each([0, 0.0004, 0.25, 0.500013, -0.3, -0.700017, -5])(
        "plays the same samples as the offset copy did, for offset %s",
        (offset) => {
            for (const position of [0, 12345]) {
                const player = playerWith([left, right], offset);
                player.schedule({ kind: "play", frame: 0, position, rate: 1 });
                const [l, r] = render(player, RATE);
                expect(l).toEqual(
                    expected(offsetCopy(left, offset), position, RATE),
                );
                expect(r).toEqual(
                    expected(offsetCopy(right, offset), position, RATE),
                );
            }
        },
    );
});
