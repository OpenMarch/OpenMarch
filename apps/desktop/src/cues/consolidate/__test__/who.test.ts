// @vitest-environment node
import { describe, expect, it } from "vitest";
import { whoName } from "../../whoName";
import { createWhoNamer, type Who } from "../index";
import { ids, roster } from "./fixtures";

/**
 * Trumpets 1–12, Mellophones 13–20, Tubas 21–24, Flutes 25–30, Clarinets 31–36, Snares 37–40,
 * Color Guard 41–60. "Soloists" is T1 and M1; "Rifles" is G13–G20.
 */
const TAGS = [
    { id: 1, name: "Soloists", ids: [1, 13] },
    { id: 2, name: "Rifles", ids: ids(53, 60) },
];
const ROSTER = roster(
    [
        ["Trumpet", "T", 12],
        ["Mellophone", "M", 8],
        ["Tuba", "U", 4],
        ["Flute", "F", 6],
        ["Clarinet", "C", 6],
        ["Snare", "S", 4],
        ["Color Guard", "G", 20],
    ],
    TAGS,
);
const BAND = ids(1, 60);
const TRUMPETS = ids(1, 12);
const BRASS = ids(1, 24);
const GUARD = ids(41, 60);

const band = createWhoNamer(ROSTER, BAND);
const trumpets = createWhoNamer(ROSTER, TRUMPETS);
const guard = createWhoNamer(ROSTER, GUARD);

describe("who, said naturally", () => {
    it("says everyone in the row first, whatever else they are", () => {
        expect(band(BAND)).toMatchObject({ kind: "everyone", count: 60 });
        // The trumpets are everyone in their own row, and a section in the band's
        expect(trumpets(TRUMPETS).kind).toBe("everyone");
        expect(band(TRUMPETS)).toMatchObject({
            kind: "sections",
            families: [],
            sections: ["Trumpet"],
        });
    });

    it("says whole sections, and a whole family as the family", () => {
        expect(band(BRASS)).toMatchObject({
            kind: "sections",
            families: ["Brass"],
            sections: [],
        });
        expect(band([...BRASS, ...ids(25, 30)])).toMatchObject({
            families: ["Brass"],
            sections: ["Flute"],
        });
        expect(band([...ids(13, 20), ...ids(21, 24)])).toMatchObject({
            kind: "sections",
            families: [],
            sections: ["Mellophone", "Tuba"],
        });
        // A family with one section in the show is just that section
        expect(band(ids(37, 40))).toMatchObject({
            families: [],
            sections: ["Snare"],
        });
        // Brass, woodwinds and the snares: three names
        expect(band(ids(1, 40))).toMatchObject({
            kind: "sections",
            families: ["Brass", "Woodwind"],
            sections: ["Snare"],
        });
    });

    it("says a saved group by its name when the people are exactly its members", () => {
        expect(band([1, 13])).toMatchObject({ kind: "tag", name: "Soloists" });
        expect(guard(ids(53, 60))).toMatchObject({ kind: "tag", id: 2 });
        // One more or one fewer is not the group
        expect(guard(ids(53, 59)).kind).not.toBe("tag");
    });

    it("says all but a few, of the row or of one section", () => {
        const most = guard(GUARD.filter((id) => id !== 43 && id !== 49));
        expect(most).toMatchObject({
            kind: "allBut",
            of: { kind: "everyone" },
            except: {
                kind: "ranges",
                ranges: [
                    { prefix: "G", from: 3, to: 3 },
                    { prefix: "G", from: 9, to: 9 },
                ],
            },
        });
        // In the band's row, the trumpets but one
        expect(band(ids(2, 12))).toMatchObject({
            kind: "allBut",
            of: { kind: "sections", sections: ["Trumpet"] },
            except: { kind: "ranges", count: 1 },
        });
        // The band but a whole section
        expect(band(BAND.filter((id) => id < 21 || id > 24))).toMatchObject({
            kind: "allBut",
            of: { kind: "everyone" },
            except: { kind: "sections", sections: ["Tuba"] },
        });
        // Too many are missing for "a few"
        expect(guard(ids(41, 52)).kind).toBe("ranges");
    });

    it("says the odds or the evens of a section", () => {
        expect(band(TRUMPETS.filter((id) => id % 2 === 1))).toMatchObject({
            kind: "alternate",
            parity: "odd",
            section: "Trumpet",
            count: 6,
        });
        expect(guard(GUARD.filter((id) => (id - 40) % 2 === 0))).toMatchObject({
            kind: "alternate",
            parity: "even",
            section: "Color Guard",
        });
        // Every odd one but one is not "the odds"
        expect(band([1, 3, 5, 7, 9]).kind).not.toBe("alternate");
    });

    it("says runs of drill numbers, up to three, and one person as a run of one", () => {
        expect(guard(ids(41, 52))).toMatchObject({
            kind: "ranges",
            ranges: [{ prefix: "G", from: 1, to: 12, count: 12 }],
        });
        expect(band([1, 2, 3, 7, 8, 14])).toMatchObject({
            kind: "ranges",
            ranges: [
                { prefix: "M", from: 2, to: 2, count: 1 },
                { prefix: "T", from: 1, to: 3, count: 3 },
                { prefix: "T", from: 7, to: 8, count: 2 },
            ],
        });
        expect(band([5])).toMatchObject({
            kind: "ranges",
            ranges: [{ prefix: "T", from: 5, to: 5, count: 1 }],
        });
    });

    it("says a count when nothing shorter is true, with the people beside it", () => {
        const scattered = [1, 3, 6, 8, 15, 22, 41];
        expect(band(scattered)).toEqual({
            kind: "count",
            ids: scattered,
            count: 7,
        });
    });

    it("agrees with the app's namer on a whole section and on a saved group", () => {
        const words = { performers: (count: number) => `${count} performers` };
        const said = (who: Who) =>
            who.kind === "sections"
                ? [...who.families, ...who.sections].join(", ")
                : who.kind === "tag"
                  ? who.name
                  : null;
        for (const people of [TRUMPETS, ids(21, 24), [1, 13], ids(53, 60)]) {
            const app = whoName({
                ids: people,
                marchers: ROSTER.marchers,
                tags: TAGS,
                words,
            });
            expect(said(band(people))).toBe(app.name);
        }
    });

    it("gives the same object for the same people asked twice", () => {
        expect(band([4, 5, 6])).toBe(band([4, 5, 6]));
    });
});
