import { describe, expect, it } from "vitest";
import { endlessIdOf } from "@/timeline/endlessTimeline";
import { playheadCueBeat, playheadCueCount } from "../useCueCommands";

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
