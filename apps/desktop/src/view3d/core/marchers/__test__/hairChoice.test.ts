import { describe, expect, it } from "vitest";
import {
    DOWN_STYLES,
    HAIR_STYLES,
    SHORT_STYLES,
    UP_STYLES,
    chosenHair,
    hairChoiceOf,
    hairFor,
    hairGroupOf,
    hairShape,
} from "../hair";
import { SKIN_TONES, defaultPerformerBody } from "../looks";

const FRAMES = ["feminine", "masculine"] as const;
const everyone = Array.from({ length: 600 }, (_, id) => ({
    id,
    frame: FRAMES[id % 2],
    tone: id % SKIN_TONES.length,
}));

describe("how a group wears its hair", () => {
    it("leaves everyone their own by default", () => {
        for (const { id, frame, tone } of everyone)
            expect(chosenHair("varied", id, frame, tone)).toEqual(
                hairFor(id, frame, tone),
            );
        expect(defaultPerformerBody(7)).toEqual(
            defaultPerformerBody(7, { hair: "varied" }),
        );
    });

    it.each([
        ["up", UP_STYLES],
        ["down", DOWN_STYLES],
    ] as const)(
        "%s: changes long hair, keeps short hair, and only the style",
        (choice, styles) => {
            const seen = new Set<string>();
            for (const { id, frame, tone } of everyone) {
                const own = hairFor(id, frame, tone);
                const worn = chosenHair(choice, id, frame, tone);
                expect({ ...worn, style: own.style }).toEqual(own);
                if (
                    SHORT_STYLES.includes(own.style) ||
                    styles.includes(own.style)
                )
                    expect(worn.style).toBe(own.style);
                else expect(styles).toContain(worn.style);
                seen.add(worn.style);
            }
            for (const style of styles) expect(seen).toContain(style);
        },
    );

    it("puts one style on everyone, in their own color", () => {
        for (const { id, frame, tone } of everyone)
            expect(chosenHair("braid", id, frame, tone)).toEqual({
                ...hairFor(id, frame, tone),
                style: "braid",
            });
    });

    it("swings when down, and not when up or short", () => {
        const swings = (style: (typeof HAIR_STYLES)[number]) =>
            hairShape(style, "high").strands.length > 0;
        expect(DOWN_STYLES.every(swings)).toBe(true);
        expect([...UP_STYLES, ...SHORT_STYLES].some(swings)).toBe(false);
    });

    it("reads a stored choice, and varied for anything else", () => {
        for (const choice of ["up", "down", ...HAIR_STYLES])
            expect(hairChoiceOf(choice)).toBe(choice);
        for (const other of [undefined, null, "", "mohawk", 3, "varied"])
            expect(hairChoiceOf(other)).toBe("varied");
    });

    it("groups the sections", () => {
        expect(hairGroupOf("Rifle")).toBe("guard");
        expect(hairGroupOf("Marimba")).toBe("frontEnsemble");
        for (const s of ["Trumpet", "Snare", "Drum Major", "Other", ""])
            expect(hairGroupOf(s)).toBe("band");
    });
});
