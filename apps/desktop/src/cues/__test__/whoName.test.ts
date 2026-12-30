// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { LabelMarcher } from "../cueLabel";
import { whoName, type WhoTag } from "../whoName";

const marcher = (
    id: number,
    section: string,
    prefix: string,
    order: number,
): LabelMarcher => ({
    id,
    section,
    drill_prefix: prefix,
    drill_order: order,
});
const MARCHERS = [
    ...[1, 2, 3, 4].map((id) => marcher(id, "Trumpet", "T", id)),
    ...[5, 6].map((id) => marcher(id, "Mellophone", "M", id - 4)),
    ...[7, 8, 9, 10].map((id) => marcher(id, "Color Guard", "G", id - 6)),
];
const TAGS: WhoTag[] = [
    { id: 1, name: "Brass", ids: [1, 2, 3, 4, 5, 6] },
    { id: 2, name: "Soloists", ids: [1, 5, 7, 9] },
    { id: 3, name: "High brass", ids: [1, 2, 3, 4] },
];
const words = { performers: (count: number) => `${count} performers` };
const name = (ids: number[], label?: string | null) =>
    whoName({ ids, marchers: MARCHERS, tags: TAGS, words, label });

describe("whoName", () => {
    it("names one whole section by the section, before a saved group with the same members", () => {
        expect(name([1, 2, 3, 4])).toEqual({
            name: "Trumpet",
            count: 4,
            counted: false,
        });
    });

    it("names exactly a saved group's members by the group", () => {
        expect(name([6, 5, 4, 3, 2, 1]).name).toBe("Brass");
        expect(name([1, 5, 7, 9])).toEqual({
            name: "Soloists",
            count: 4,
            counted: false,
        });
    });

    it("uses a cue's label when no section or group names them", () => {
        expect(name([1, 2, 7, 8], "Rifles").name).toBe("Rifles");
        // A group still names them first
        expect(name([1, 5, 7, 9], "Rifles").name).toBe("Soloists");
    });

    it("falls back to whole sections, which take their number beside them", () => {
        expect(name([5, 6, 7, 8, 9, 10])).toEqual({
            name: "Mellophone, Color Guard",
            count: 6,
            counted: false,
        });
    });

    it("falls back to drill numbers or a count, which say how many already", () => {
        expect(name([7, 8, 9])).toEqual({
            name: "G1–G3",
            count: 3,
            counted: true,
        });
        expect(name([1, 6, 9])).toEqual({
            name: "G3, M2, T1",
            count: 3,
            counted: true,
        });
        expect(name([1, 2, 6, 9])).toEqual({
            name: "4 performers",
            count: 4,
            counted: true,
        });
    });

    it("takes a label that only repeats their drill numbers or count as those, with no number beside it", () => {
        expect(name([7, 8, 9], "G1–G3").counted).toBe(true);
        expect(name([1, 2, 6, 9], "4 performers").counted).toBe(true);
        // A label that says something else is a name, and takes the number
        expect(name([7, 8, 9], "Rifles")).toEqual({
            name: "Rifles",
            count: 3,
            counted: false,
        });
    });

    it("counts each performer once", () => {
        expect(name([1, 1, 2, 3, 4]).count).toBe(4);
    });
});
