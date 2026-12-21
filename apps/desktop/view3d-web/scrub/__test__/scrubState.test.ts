// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseState, planOf } from "../scrubState";

describe("the scrub page's toss readout", () => {
    const plan = (search: string) => planOf(parseState(search));

    it("says the number a toss plays: a flag toss asked for as a 9 is its 4, and plans the 4's events", () => {
        const [nine, four] = [9, 4].map((turns) =>
            plan(`?piece=flag&move=flag.toss&turns=${turns}&length=3&bpm=120`),
        );
        expect(nine.toss?.turns).toBe(4);
        expect(nine.toss).toEqual(four.toss);
        expect(nine.events).toEqual(four.events);
        expect(nine.events.find((e) => e.work)?.work?.turns).toBe(4);
    });

    it("a sabre blade toss asked for as a 7 is its 3; a rifle toss keeps its 9", () => {
        expect(
            plan("?piece=sabre&move=sabre.bladeToss&turns=7&length=2").toss
                ?.turns,
        ).toBe(3);
        expect(
            plan("?piece=rifle&move=rifle.toss&turns=9&length=4").toss?.turns,
        ).toBe(9);
    });
});
