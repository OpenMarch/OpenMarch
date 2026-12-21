// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileCues, type CompileInput, type CueInput } from "@openmarch/core";
import { carryForSection, guardCarry } from "@/view3d/core/instruments/catalog";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import { performerLook } from "../performerChannel";

/** Marcher 1 of `section`, carrying `base`, over the show's Position and Equipment cues. */
const lookOf = (
    section: string,
    cues: Omit<CueInput, "id" | "marcherIds">[],
    base = carryForSection(section),
    sections: CompileInput["sections"] = [],
) => {
    const compiled = compileCues({
        beats: Array.from({ length: 24 }, (_, i) => ({
            id: 100 + i,
            duration: 0.5,
        })),
        marchers: [{ id: 1, section, carries: sectionCueCarry(section) }],
        cues: cues.map((c, i) => ({ ...c, id: i + 1, marcherIds: [1] })),
        sections,
    });
    return performerLook(compiled, 1, base, { secondsPerCount: () => 0.5 });
};
const position = (count: number, value: string, extra = {}) => ({
    type: "position",
    beatId: 100 + count,
    value: `builtin:${value}`,
    ...extra,
});

describe("performerLook: guard positions and moves", () => {
    it("holds a guard position as a look of its own", () => {
        const look = lookOf("Rifle", [
            position(4, "rifle.vertical", { transition: 2 }),
        ]);
        expect(look.looks.map((l) => l.hold)).toEqual(["up", "rifle.vertical"]);
        expect(look.events).toEqual([
            { from: 0, to: 0, look: 0, fromLook: null },
            { from: 3, to: 4, look: 1, fromLook: 0 },
            { from: 4, to: 4, look: 1, fromLook: null },
        ]);
    });

    it("adds no look for a toss from the default: right flat, where it is caught, is the rifle's own look", () => {
        const look = lookOf("Rifle", [
            position(8, "rifle.toss", { length: 2 }),
        ]);
        expect(look.looks.map((l) => l.hold)).toEqual(["up"]);
        // the toss is in the poses, for the 3D View
        expect(look.poses.filter((e) => e.work)).toHaveLength(1);
        expect(look.events).toEqual([
            { from: 0, to: 0, look: 0, fromLook: null },
            { from: 6.5, to: 10, look: 0, fromLook: null },
            { from: 10, to: 10, look: 0, fromLook: null },
        ]);
    });

    it("shows the position the performer was in during a toss, with nothing to fade from", () => {
        const look = lookOf("Rifle", [
            position(4, "rifle.vertical", { transition: 2 }),
            position(8, "rifle.toss", { length: 2 }),
        ]);
        expect(look.looks.map((l) => l.hold)).toEqual(["up", "rifle.vertical"]);
        expect(look.events.filter((e) => e.from === 6.5)).toEqual([
            { from: 6.5, to: 10, look: 1, fromLook: null },
        ]);
    });

    it("shows right flat on the 2D look from the catch", () => {
        // vertical from 4 to the show's end, and a toss released on 8 and caught on 10
        const look = lookOf("Rifle", [
            position(4, "rifle.vertical", { transition: 2 }),
            position(8, "rifle.toss", { length: 2, settings: { turns: 2 } }),
        ]);
        const holdAt = (c: number) => {
            const e = [...look.events].reverse().find((e) => e.from <= c)!;
            return look.looks[e.look].hold;
        };
        expect(holdAt(7)).toBe("rifle.vertical");
        expect(holdAt(9.99)).toBe("rifle.vertical");
        // caught: right flat, the rifle's "up", and it stays: vertical does not come back
        expect(holdAt(10)).toBe("up");
        expect(holdAt(11)).toBe("up");
        expect(holdAt(23)).toBe("up");
        expect(look.events[look.events.length - 1]).toEqual({
            from: 10,
            to: 10,
            look: 0,
            fromLook: null,
        });
        // no look of its own: the two the show already had
        expect(look.looks).toHaveLength(2);
    });

    it("shows the next position from the click it takes effect, by its own transition", () => {
        const look = lookOf("Rifle", [
            position(5, "rifle.toss", { length: 2 }),
            position(9, "rifle.vertical", { transition: 2 }),
        ]);
        expect(look.looks.map((l) => l.hold)).toEqual(["up", "rifle.vertical"]);
        expect(look.events).toEqual([
            { from: 0, to: 0, look: 0, fromLook: null },
            { from: 3.5, to: 7, look: 0, fromLook: null },
            { from: 7, to: 7, look: 0, fromLook: null },
            { from: 8, to: 9, look: 1, fromLook: 0 },
            { from: 9, to: 9, look: 1, fromLook: null },
        ]);
    });

    it("shows a position cued on the catch count from the catch, changing over the snap after it", () => {
        const look = lookOf("Rifle", [
            position(5, "rifle.toss", { length: 2 }),
            position(7, "rifle.vertical"),
        ]);
        expect(look.looks.map((l) => l.hold)).toEqual(["up", "rifle.vertical"]);
        expect(look.events).toEqual([
            { from: 0, to: 0, look: 0, fromLook: null },
            { from: 3.5, to: 7, look: 0, fromLook: null },
            { from: 7, to: 7.4, look: 1, fromLook: 0 },
            { from: 7.4, to: 7.4, look: 1, fromLook: null },
        ]);
    });

    it("plays no flag move for a swing flag that carries no Equipment cue", () => {
        // the show's guard carries swing flags: their usual equipment
        const sections = [
            {
                name: "Color Guard",
                equipment: {
                    id: "builtin:equipment.swingFlag",
                    name: "Swing flag",
                    label: "Swing",
                    holds: "flag" as const,
                },
            },
        ];
        const base = guardCarry("swingFlag");
        const still = lookOf("Color Guard", [], base, sections);
        const spun = lookOf(
            "Color Guard",
            [position(5, "flag.dropSpin", { length: 2 })],
            base,
            sections,
        );
        expect(spun.dresses).toHaveLength(1);
        expect(spun.poses.some((e) => e.work)).toBe(false);
        expect(spun.looks).toEqual(still.looks);
        expect(spun.events.every((e) => e.look === 0)).toBe(true);
    });
});
