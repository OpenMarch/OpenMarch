import { describe, expect, it } from "vitest";
import { endlessIdOf } from "@/timeline/endlessTimeline";
import {
    cueJustMade,
    playheadCueBeat,
    playheadCueCount,
} from "../useCueCommands";

// Beat 0 (home, no duration) and four counts: the compile counts beats 1–4 as counts 0–3
const beats = [{ id: 10 }, { id: 11 }, { id: 12 }, { id: 13 }, { id: 14 }];
const show = {
    beatIds: [11, 12, 13, 14],
    countOfBeat: new Map([
        [11, 0],
        [12, 1],
        [13, 2],
        [14, 3],
    ]),
};

describe("playheadCueBeat", () => {
    it("is the stored beat whose click is the playhead, home counting as the first", () => {
        expect(playheadCueBeat(beats, 0)).toEqual({ id: 11, index: 1 });
        expect(playheadCueBeat(beats, 3.2)).toEqual({ id: 13, index: 3 });
    });

    it("at the end of the last stored count is an endless beat, not none (fork #1545)", () => {
        expect(playheadCueBeat(beats, 5)).toEqual({
            id: endlessIdOf(5),
            index: 5,
        });
        expect(playheadCueBeat(beats, 8)).toEqual({
            id: endlessIdOf(8),
            index: 8,
        });
    });

    it("is none without beats", () => {
        expect(playheadCueBeat([], 3)).toBeNull();
    });
});

describe("playheadCueCount", () => {
    it("is a stored beat's count", () => {
        expect(playheadCueCount({ id: 13, index: 3 }, beats.length, show)).toBe(
            2,
        );
    });

    it("goes on past the stored counts", () => {
        const at = (index: number) =>
            playheadCueCount(
                { id: endlessIdOf(index), index },
                beats.length,
                show,
            );
        expect(at(5)).toBe(4);
        expect(at(8)).toBe(7);
    });

    it("is none for a stored beat the compile leaves out", () => {
        expect(
            playheadCueCount({ id: 10, index: 0 }, beats.length, show),
        ).toBeNull();
    });
});

describe("picking a Position cue just made (fork #1297)", () => {
    const cue = (id: number, extra: object = {}) =>
        ({
            id,
            type: "position",
            beatId: 109,
            value: "builtin:rifle.toss",
            settings: { turns: 6 },
            length: 3,
            transition: null,
            marcherIds: [1, 2],
            label: null,
            notes: null,
            createdAt: "",
            updatedAt: "",
            ...extra,
        }) as Parameters<typeof cueJustMade>[0][number];
    const made = {
        type: "position" as const,
        beatId: 109,
        valueId: "builtin:rifle.toss",
        length: 3,
        marcherId: 1,
        afterId: 7,
        at: 1000,
    };

    it("finds the cue made since, by where it is and what it does", () => {
        expect(cueJustMade([cue(5), cue(8)], made, 1200)?.id).toBe(8);
        expect(cueJustMade([cue(8, { length: 2 })], made, 1200)).toBeNull();
        expect(
            cueJustMade([cue(8, { marcherIds: [2] })], made, 1200),
        ).toBeNull();
    });

    it("never takes a cue that was there before, or one that turns up later", () => {
        // an older cue like it: the one that was undone is not this one
        expect(cueJustMade([cue(7)], made, 1200)).toBeNull();
        // a redo, or another cue like it, long after
        expect(cueJustMade([cue(8)], made, 1000 + 3001)).toBeNull();
    });
});
