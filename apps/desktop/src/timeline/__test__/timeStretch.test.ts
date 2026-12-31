import { describe, expect, it } from "vitest";
import { recordingClip } from "../audioClips";
import { STRETCH_WINDOW, StretchPlayer } from "../timeStretch";

const RATE = 44100;
const QUANTUM = 128;

function sine(seconds: number, hz: number): Float32Array {
    const out = new Float32Array(Math.round(seconds * RATE));
    for (let i = 0; i < out.length; i++)
        out[i] = Math.sin((2 * Math.PI * hz * i) / RATE);
    return out;
}

/** A player with one recording at the show's start */
function playerWith(...channels: Float32Array[]): StretchPlayer {
    const player = new StretchPlayer(RATE);
    player.setSource(1, channels);
    player.setClips([recordingClip(1, 0)]);
    return player;
}

// Renders `frames` output frames from frame `start`, in render quanta, as the worklet does
function render(player: StretchPlayer, frames: number, start = 0) {
    const music = new Float32Array(frames);
    const second = new Float32Array(frames);
    const clicks = new Float32Array(frames);
    for (let f = 0; f < frames; f += QUANTUM) {
        const left = new Float32Array(QUANTUM);
        const right = new Float32Array(QUANTUM);
        const metronome = new Float32Array(QUANTUM);
        player.process([left, right], metronome, start + f);
        music.set(left.subarray(0, Math.min(QUANTUM, frames - f)), f);
        second.set(right.subarray(0, Math.min(QUANTUM, frames - f)), f);
        clicks.set(metronome.subarray(0, Math.min(QUANTUM, frames - f)), f);
    }
    return { music, right: second, clicks };
}

// Rising zero crossings per second over a stretch of output: the pitch
function pitch(samples: Float32Array, from: number, to: number): number {
    let crossings = 0;
    for (let i = from + 1; i < to; i++)
        if (samples[i - 1] < 0 && samples[i] >= 0) crossings++;
    return (crossings * RATE) / (to - from);
}

describe("StretchPlayer", () => {
    it("at 1× plays the source exactly, after the first half window's fade in", () => {
        const source = sine(2, 330).map((v, i) => v * Math.cos(i / 900));
        const player = playerWith(source);
        const from = 0.5 * RATE;
        player.schedule({ kind: "play", frame: 0, position: from, rate: 1 });
        const { music } = render(player, RATE);
        for (let i = STRETCH_WINDOW / 2; i < RATE; i += 97)
            expect(music[i]).toBeCloseTo(source[from + i], 5);
    });

    it("keeps the pitch at other speeds, and covers the show at their rate", () => {
        const source = sine(20, 440);
        for (const rate of [0.5, 2, 8]) {
            const player = playerWith(source);
            player.schedule({ kind: "play", frame: 0, position: 0, rate });
            const { music } = render(player, 2 * RATE);
            expect(pitch(music, 0.2 * RATE, 2 * RATE)).toBeCloseTo(440, -1);
            expect(player.positionAt(2 * RATE)).toBe(2 * RATE * rate);
        }
    });

    it("a speed change keeps the position where the change lands", () => {
        const player = playerWith(sine(10, 220));
        player.schedule({ kind: "play", frame: 0, position: 1000, rate: 1 });
        render(player, RATE);
        // Arrives late, applies as if on time
        player.schedule({ kind: "rate", frame: RATE / 2, rate: 2 });
        render(player, RATE + QUANTUM);
        expect(player.positionAt(RATE / 2)).toBe(1000 + RATE / 2);
        expect(player.positionAt(RATE)).toBe(1000 + RATE / 2 + RATE);
    });

    it("plays each click unstretched when the show reaches its beat", () => {
        const click = Float32Array.from({ length: 400 }, (_, i) => 1 - i / 400);
        const beat = RATE / 2;
        const track = new Float32Array(4 * RATE);
        const onsets = Float64Array.from(
            [0, 1, 2, 3, 4, 5, 6, 7],
            (b) => b * beat,
        );
        for (const at of onsets) track.set(click, at);
        const player = playerWith(new Float32Array(4 * RATE));
        player.setMetronome(track, onsets);
        player.schedule({ kind: "play", frame: 0, position: 0, rate: 2 });
        const { clicks } = render(player, RATE);
        // At 2× the beats come every quarter second, each click at its own length
        for (const start of [0, RATE / 4, RATE / 2, (3 * RATE) / 4]) {
            expect(clicks[start]).toBeCloseTo(1, 5);
            expect(clicks[start + 200]).toBeCloseTo(0.5, 5);
            expect(clicks[start + 400]).toBe(0);
        }
    });

    it("at 8× cuts each click where the next starts, so they never pile up", () => {
        const click = new Float32Array(3000).fill(0.9);
        const beat = RATE / 2;
        const onsets = Float64Array.from({ length: 40 }, (_, b) => b * beat);
        const track = new Float32Array(21 * RATE);
        for (const at of onsets) track.set(click, at);
        const player = playerWith(new Float32Array(21 * RATE));
        player.setMetronome(track, onsets);
        player.schedule({ kind: "play", frame: 0, position: 0, rate: 8 });
        const { clicks } = render(player, RATE);
        // A beat every 2756 output samples, each click 3000 long: never two at once
        expect(Math.max(...clicks)).toBeCloseTo(0.9, 5);
        expect(clicks[Math.floor(beat / 8) - 1]).toBeLessThan(0.05);
    });

    it("a new click track while playing clicks from the next beat, not every beat since play", () => {
        const click = Float32Array.from({ length: 400 }, (_, i) => 1 - i / 400);
        const beat = RATE / 2;
        const onsets = Float64Array.from({ length: 20 }, (_, b) => b * beat);
        const track = new Float32Array(11 * RATE);
        for (const at of onsets) track.set(click, at);
        const player = playerWith(new Float32Array(11 * RATE));
        player.setMetronome(track, onsets);
        player.schedule({ kind: "play", frame: 0, position: 0, rate: 1 });
        // Up to the quantum just before beat 8: eight beats have passed
        const now = Math.floor((4 * RATE) / QUANTUM) * QUANTUM;
        render(player, now);
        // The new track mustn't play them all at once
        player.setMetronome(track.slice(), onsets.slice());
        const { clicks } = render(player, RATE, now);
        expect(Math.max(...clicks)).toBeCloseTo(1, 5);
        expect(clicks[4 * RATE - now]).toBeCloseTo(1, 5);
        expect(clicks[4 * RATE - now + beat]).toBeCloseTo(1, 5);
    });

    it("a replaced recording while playing carries on from where the show is", () => {
        const source = sine(4, 330).map((v, i) => v * Math.cos(i / 900));
        const player = playerWith(source);
        player.schedule({ kind: "play", frame: 0, position: 0, rate: 1 });
        const now = 345 * QUANTUM;
        render(player, now);
        player.setSource(1, [source.slice()]);
        const { music } = render(player, RATE, now);
        for (let i = STRETCH_WINDOW / 2; i < RATE; i += 97)
            expect(music[i]).toBeCloseTo(source[now + i], 5);
    });

    it("a stop before a queued play starts keeps it stopped", () => {
        const player = playerWith(sine(2, 440));
        // Play is pressed, then Stop before the play's start lands
        player.schedule({
            kind: "play",
            frame: RATE / 10,
            position: 0,
            rate: 1,
        });
        player.schedule({ kind: "stop", frame: RATE / 100 });
        const { music } = render(player, RATE / 2);
        expect(Math.max(...music.map(Math.abs))).toBe(0);
        expect(player.isPlaying).toBe(false);
    });

    it("is silent once stopped", () => {
        const player = playerWith(sine(2, 440));
        player.schedule({ kind: "play", frame: 0, position: 0, rate: 1 });
        player.schedule({ kind: "stop", frame: RATE / 4 });
        const { music } = render(player, RATE / 2);
        expect(Math.max(...music.subarray(RATE / 4).map(Math.abs))).toBe(0);
        expect(player.isPlaying).toBe(false);
    });
});

const level = (value: number, seconds: number) =>
    new Float32Array(Math.round(seconds * RATE)).fill(value);

function noise(length: number, seed: number): Float32Array {
    let state = seed;
    return Float32Array.from({ length }, () => {
        state = (state * 48271) % 2147483647;
        return (state / 2147483647) * 1.8 - 0.9;
    });
}

/** The largest jump between neighboring samples from `from` to `to` */
function largestStep(samples: Float32Array, from: number, to: number): number {
    let step = 0;
    for (let i = from + 1; i < to; i++)
        step = Math.max(step, Math.abs(samples[i]! - samples[i - 1]!));
    return step;
}

function playing(player: StretchPlayer, rate = 1, position = 0): StretchPlayer {
    player.schedule({ kind: "play", frame: 0, position, rate });
    return player;
}

describe("StretchPlayer with clips", () => {
    const at = (seconds: number) => Math.round(seconds * RATE);

    it.each([0.5003, -0.700017])(
        "plays a recording placed at %s s as it played an offset copy, at any speed",
        (offset) => {
            const left = noise(3 * RATE, 5);
            const right = noise(3 * RATE, 6);
            const samples = Math.floor(Math.abs(offset) * RATE);
            const copy = (source: Float32Array) => {
                if (offset < 0) return source.slice(samples);
                const out = new Float32Array(source.length + samples);
                out.set(source, samples);
                return out;
            };
            for (const rate of [0.5, 1, 1.37, 2, 8]) {
                const placed = new StretchPlayer(RATE);
                placed.setSource(1, [left, right]);
                placed.setClips([recordingClip(1, offset)]);
                const copied = playerWith(copy(left), copy(right));
                const a = render(playing(placed, rate, 1000), RATE);
                const b = render(playing(copied, rate, 1000), RATE);
                expect(a.music).toEqual(b.music);
                expect(a.right).toEqual(b.right);
            }
        },
    );

    /** 0.5 cut off at 0.2 s, then 0.25 from 0.4 s */
    const twoClips = () => {
        const player = new StretchPlayer(RATE);
        player.setSource(1, [level(0.5, 0.5)]);
        player.setSource(2, [level(0.25, 0.5)]);
        player.setClips([
            { source: 1, start: 0, from: 0, to: 0.2 },
            { source: 2, start: 0.4, from: 0.4, to: Infinity },
        ]);
        return player;
    };

    it("plays each clip in its own time, silent between, fading the cut one", () => {
        const { music } = render(playing(twoClips()), at(1.2));
        expect(music[at(0.1)]).toBeCloseTo(0.5, 6);
        expect(music[at(0.175)]).toBeCloseTo(0.25, 3);
        expect(music.subarray(at(0.2), at(0.4)).every((v) => v === 0)).toBe(
            true,
        );
        expect(music[at(0.5)]).toBeCloseTo(0.25, 6);
        // Its recording's own end, so no fade
        expect(music[at(0.9) - 1]).toBeCloseTo(0.25, 6);
        expect(music.subarray(at(0.9)).every((v) => v === 0)).toBe(true);
    });

    it("cuts without a click at any speed", () => {
        for (const rate of [0.5, 1, 2]) {
            const { music } = render(playing(twoClips(), rate), at(0.3 / rate));
            expect(music[at(0.1 / rate)]).toBeCloseTo(0.5, 2);
            expect(
                largestStep(music, at(0.1 / rate), music.length),
            ).toBeLessThan(0.002);
            expect(music[at(0.26 / rate)]).toBe(0);
        }
    });

    it("cuts in without a click at any speed", () => {
        for (const rate of [0.5, 1, 2]) {
            const player = new StretchPlayer(RATE);
            player.setSource(1, [level(0.5, 0.5)]);
            player.setClips([{ source: 1, start: 0, from: 0.2, to: Infinity }]);
            const { music } = render(playing(player, rate), at(0.4 / rate));
            expect(music[at(0.14 / rate)]).toBe(0);
            expect(music[at(0.3 / rate)]).toBeCloseTo(0.5, 2);
            // 5 ms of fade: about 0.002 a sample
            expect(
                largestStep(music, at(0.1 / rate), music.length),
            ).toBeLessThan(0.004);
        }
    });

    it("plays a mono recording on both channels beside a stereo one", () => {
        const player = new StretchPlayer(RATE);
        player.setSource(1, [level(0.5, 0.2)]);
        player.setSource(2, [level(0.25, 0.2), level(-0.75, 0.2)]);
        player.setClips([
            recordingClip(1, 0),
            { source: 2, start: 0.3, from: 0.3, to: Infinity },
        ]);
        const { music, right } = render(playing(player), at(0.5));
        expect(music[at(0.1)]).toBeCloseTo(0.5, 6);
        expect(right[at(0.1)]).toBeCloseTo(0.5, 6);
        expect(music[at(0.4)]).toBeCloseTo(0.25, 6);
        expect(right[at(0.4)]).toBeCloseTo(-0.75, 6);
    });

    it("moves a clip while playing, without losing its place or dropping out", () => {
        const source = noise(3 * RATE, 9);
        const flat = level(0.5, 3);
        const player = new StretchPlayer(RATE);
        const steady = new StretchPlayer(RATE);
        player.setSource(1, [source]);
        steady.setSource(1, [flat]);
        for (const p of [player, steady]) {
            p.setClips([recordingClip(1, 0)]);
            playing(p);
        }
        const now = 100 * QUANTUM;
        render(player, now);
        render(steady, now);
        player.setClips([recordingClip(1, -0.5)]);
        steady.setClips([recordingClip(1, -0.5)]);
        const { music } = render(player, RATE, now);
        for (let i = STRETCH_WINDOW; i < RATE; i += 97)
            expect(music[i]).toBeCloseTo(source[now + i + at(0.5)]!, 5);
        expect(player.positionAt(now)).toBe(now);
        for (const value of render(steady, RATE, now).music)
            expect(value).toBeCloseTo(0.5, 6);
    });

    it("reads every placement of a recording from the same samples", () => {
        const source = level(0.5, 0.2);
        const player = new StretchPlayer(RATE);
        player.setSource(1, [source]);
        player.setClips([recordingClip(1, 0)]);
        player.setClips([
            recordingClip(1, 0),
            { source: 1, start: 0.3, from: 0.3, to: Infinity },
        ]);
        // A change to the samples is heard in both, so neither holds a copy
        source.fill(0.125);
        const { music } = render(playing(player), at(0.5));
        expect(music[at(0.1)]).toBeCloseTo(0.125, 6);
        expect(music[at(0.4)]).toBeCloseTo(0.125, 6);
    });

    it("keeps playing as other recordings come and go", () => {
        const player = playerWith(level(0.5, 3));
        playing(player);
        const now = 50 * QUANTUM;
        render(player, now);
        player.setSource(2, [level(0, 1), level(0, 1)]);
        const added = render(player, now, now);
        player.removeSource(2);
        const removed = render(player, now, 2 * now);
        for (const out of [added.music, added.right, removed.right])
            for (const value of out) expect(value).toBeCloseTo(0.5, 6);
    });

    it("counts the metronome with no recording ever sent", () => {
        const track = new Float32Array(RATE).fill(0.5);
        const player = new StretchPlayer(RATE);
        player.setMetronome(track, Float64Array.from([0]));
        const { music, right, clicks } = render(playing(player), at(0.1));
        expect(clicks[0]).toBe(0.5);
        for (const channel of [music, right])
            expect(channel.every((v) => v === 0)).toBe(true);
    });

    it("is silent for a clip whose recording is gone or empty", () => {
        const player = playerWith(level(0.5, 1));
        player.removeSource(1);
        player.setSource(2, []);
        player.setClips([recordingClip(1, 0), recordingClip(2, 0)]);
        const { music } = render(playing(player), at(0.5));
        expect(music.every((v) => v === 0)).toBe(true);
    });
});
