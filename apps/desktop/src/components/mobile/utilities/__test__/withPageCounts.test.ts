import { describe, expect, it } from "vitest";
import { withPageCounts } from "../dots-to-om";

const pages = [
    { id: "1", startBeatIndex: 0, duration: 0 },
    { id: "2", startBeatIndex: 1, duration: 4 },
    { id: "3", startBeatIndex: 9, duration: 3 },
    { id: "4", startBeatIndex: 15, duration: 20 },
];

describe("withPageCounts", () => {
    it("gives the first set 0, each move its beats, and the last move its own counts", () => {
        // the last move ends 8 counts in (beat 23), while its duration runs to the end of the music
        expect(withPageCounts(pages, 23 * 480).map((p) => p.counts)).toEqual([
            0, 8, 6, 8,
        ]);
    });

    it("leaves counts out when the last move's end isn't known", () => {
        expect(withPageCounts(pages, undefined)).toEqual(pages);
    });

    it("a show of one page: the first set has 0", () => {
        expect(withPageCounts([pages[0]], 480)).toEqual([
            { ...pages[0], counts: 0 },
        ]);
    });
});
