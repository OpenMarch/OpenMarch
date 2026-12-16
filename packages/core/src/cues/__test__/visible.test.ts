import { describe, expect, it } from "vitest";
import {
    compileCues,
    visibleAt,
    type CueInput,
    type CueMarcher,
} from "../index";

/** 32 counts; beat ids 101.. so ids never equal counts. */
const beats = Array.from({ length: 32 }, (_, i) => ({
    id: 101 + i,
    duration: 0.5,
}));
const beatAt = (c: number) => 101 + c;

const trumpet: CueMarcher = { id: 1, section: "Trumpet", carries: "winds" };
const prop: CueMarcher = {
    id: 3,
    section: "Prop",
    carries: "none",
    type: "prop",
};
const pit: CueMarcher = {
    id: 4,
    section: "Pit",
    carries: "none",
    type: "equipment",
};

const visible = (
    id: number,
    count: number,
    on: boolean,
    marcherIds: readonly number[],
): CueInput => ({
    id,
    type: "visible",
    beatId: beatAt(count),
    value: `builtin:visible.${on ? "on" : "off"}`,
    marcherIds,
});

describe("Visible (fork #1245)", () => {
    it("is on the field before any cue", () => {
        const compiled = compileCues({
            beats,
            marchers: [trumpet, prop],
            cues: [],
        });
        expect(visibleAt(compiled, 1, 0)).toBe(true);
        expect(visibleAt(compiled, 3, 20)).toBe(true);
    });

    it("goes off and comes back on at once, from each cue's click", () => {
        const compiled = compileCues({
            beats,
            marchers: [trumpet],
            cues: [visible(1, 0, false, [1]), visible(2, 8, true, [1])],
        });
        expect(visibleAt(compiled, 1, 0)).toBe(false);
        expect(visibleAt(compiled, 1, 7.99)).toBe(false);
        expect(visibleAt(compiled, 1, 8)).toBe(true);
        expect(visibleAt(compiled, 1, 31)).toBe(true);
    });

    it("reaches a prop, as a performer, but not equipment", () => {
        const compiled = compileCues({
            beats,
            marchers: [trumpet, prop, pit],
            cues: [visible(1, 4, false, [3, 4])],
        });
        expect(visibleAt(compiled, 3, 3)).toBe(true);
        expect(visibleAt(compiled, 3, 4)).toBe(false);
        // Equipment takes no cues: it stays on the field
        expect(visibleAt(compiled, 4, 4)).toBe(true);
        expect(compiled.segments(4, "visible")).toEqual([]);
    });
});
