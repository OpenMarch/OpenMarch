// cspell:ignore Colorguard Colourguard Clar
import { describe, expect, it } from "vitest";
import type {
    DrillInstrument,
    DrillPerformerChange,
    DrillShow,
} from "@openmarch/drill-interop";
import {
    asksStart,
    castGroups,
    castIsSettled,
    performerNames,
    resolveCast,
    sectionFor,
} from "../castMapping";
import { pageNumberingOf } from "../importDrill";

type Held = DrillInstrument | "nothing" | undefined;

const CARRY: Partial<Record<string, "flag" | "rifle" | "sabre" | "battery">> = {
    flag: "flag",
    rifle: "rifle",
    sabre: "sabre",
    snare: "battery",
    tenors: "battery",
    "bass drum": "battery",
};

const holds = (
    performerId: string,
    held: Exclude<Held, undefined>,
    count = 0,
): DrillPerformerChange =>
    held === "nothing"
        ? {
              kind: "equipment",
              performerId,
              count,
              carry: "none",
              source: "1:1",
          }
        : {
              kind: "equipment",
              performerId,
              count,
              carry: CARRY[held] ?? "winds",
              instrument: held,
              source: held,
          };

/** A show whose labels hold, at the start, what `cast` says: `{ G: ["flag", "nothing"] }` */
const show = (
    cast: Record<string, Held[]>,
    more: {
        sections?: Record<string, string>;
        later?: DrillPerformerChange[];
    } = {},
): DrillShow => {
    const everyone = Object.entries(cast).flatMap(([prefix, held]) =>
        held.map((h, i) => ({ prefix, held: h, order: i + 1 })),
    );
    return {
        performers: everyone.map(({ prefix, order }) => ({
            id: `${prefix}${order}`,
            label: `${prefix}${order}`,
            drill_prefix: prefix,
            drill_order: order,
            section: more.sections?.[`${prefix}${order}`],
        })),
        changes: [
            ...everyone.flatMap(({ prefix, order, held }) =>
                held ? [holds(`${prefix}${order}`, held)] : [],
            ),
            ...(more.later ?? []),
        ],
        props: [],
        supplemental: [],
        sets: [],
    } as unknown as DrillShow;
};

const group = (s: DrillShow, key: string) =>
    castGroups(s).find((g) => g.key === key)!;

describe("castGroups", () => {
    it("labels a group from its lowest number to its highest, whatever the file's order", () => {
        const s = show({ G: ["flag", "flag", "flag"] });
        const [one, two, three] = s.performers;
        expect(
            group({ ...s, performers: [two!, three!, one!] }, "G").labels,
        ).toEqual(["G1", "G3"]);
    });

    it("takes a G as the Color Guard when the file gives the guard nothing and names each performer", () => {
        const s = show(
            { G: ["nothing", "nothing"], T: ["trumpet"] },
            { sections: { G1: "Pat Example", G2: "Sam Vanguard" } },
        );
        expect(group(s, "G")).toMatchObject({
            suggested: "Color Guard",
            confidence: "sure",
            emptyHanded: true,
            labels: ["G1", "G2"],
        });
        expect(asksStart(group(s, "G"), undefined)).toBe(true);
        expect(castIsSettled(castGroups(s), {})).toBe(false);
        expect(castIsSettled(castGroups(s), { G: { start: "flag" } })).toBe(
            true,
        );
    });

    it("keeps one guard section for flags, rifles and sabres, and asks nothing", () => {
        const s = show({ G: ["flag", "rifle", "sabre", "nothing"] });
        expect(group(s, "G")).toMatchObject({
            suggested: "Color Guard",
            confidence: "sure",
        });
        expect(castIsSettled(castGroups(s), {})).toBe(true);
    });

    it("doesn't ask what a guard starts with when it picks something up later", () => {
        const s = show(
            { CG: ["nothing"] },
            { later: [holds("CG1", "flag", 16)] },
        );
        expect(asksStart(group(s, "CG"), undefined)).toBe(false);
    });

    it("trusts the equipment for a label that could stand for several things", () => {
        const s = show({ X: ["tuba", "tuba"], Z: ["tenors"] });
        expect(group(s, "X")).toMatchObject({
            suggested: "Tuba",
            confidence: "sure",
        });
        expect(group(s, "Z").suggested).toBe("Tenors");
    });

    it("asks to check when the label and the equipment disagree, or the label is a guess", () => {
        const s = show({ BS: ["trumpet"], TB: ["baritone"], P: [undefined] });
        expect(group(s, "BS")).toMatchObject({
            suggested: "Bari Sax",
            confidence: "check",
        });
        expect(group(s, "TB")).toMatchObject({
            suggested: "Baritone",
            confidence: "check",
        });
        expect(group(s, "P")).toMatchObject({
            suggested: "Piccolo",
            confidence: "check",
        });
    });

    it("needs a pick when nothing says", () => {
        const s = show({ FRONT: ["nothing"] });
        expect(group(s, "FRONT")).toMatchObject({
            suggested: null,
            confidence: "ask",
        });
        expect(castIsSettled(castGroups(s), {})).toBe(false);
        expect(
            castIsSettled(castGroups(s), { FRONT: { section: "Other" } }),
        ).toBe(true);
    });

    it("ignores an instrument the file leaves everyone holding", () => {
        const s = show({
            F: ["snare"],
            T: ["snare"],
            C: ["snare"],
            G: ["snare"],
            S: ["snare"],
            X: ["snare"],
        });
        const { sectionOf, changes } = resolveCast(s);
        expect([...sectionOf.values()]).toEqual([
            "Flute",
            "Trumpet",
            "Clarinet",
            "Color Guard",
            "Snare",
            "Other",
        ]);
        expect(group(s, "X").confidence).toBe("ask");
        // Nobody but the snare and the unknown keeps the drum
        expect(changes!.map((c) => c.performerId)).toEqual(["S1"]);
    });

    it("sections bare numbers by what each one holds", () => {
        const s = show({ "-": ["trumpet", "tuba", "trumpet"] });
        expect(group(s, "-")).toMatchObject({
            suggested: null,
            varied: ["Trumpet", "Tuba"],
            confidence: "check",
        });
        expect([...resolveCast(s).sectionOf.values()]).toEqual([
            "Trumpet",
            "Tuba",
            "Trumpet",
        ]);
    });
});

describe("castGroups when the clues mislead", () => {
    it("doesn't let the file's default instrument override the section text", () => {
        const s = show(
            { F: ["snare"], C: ["snare"], T: ["snare"], G: ["snare"] },
            {
                sections: { F1: "Flute", C1: "Clarinet", T1: "Trumpet" },
            },
        );
        const { sectionOf } = resolveCast(s);
        expect(["F1", "C1", "T1"].map((id) => sectionOf.get(id))).toEqual([
            "Flute",
            "Clarinet",
            "Trumpet",
        ]);
        // A guard holding only that default has no equipment of its own, so it's asked about
        expect(asksStart(group(s, "G"), undefined)).toBe(true);
    });

    it("takes keeping each performer's own section as an answer", () => {
        const s = show(
            { "-": [undefined, undefined, undefined] },
            { sections: { "-1": "Trumpet", "-2": "Tuba", "-3": "Oboe" } },
        );
        const g = group(s, "-");
        expect(g.confidence).toBe("ask");
        expect(g.varied.length).toBeGreaterThan(1);
        expect(castIsSettled([g], {})).toBe(false);
        const picks = { "-": { eachOwn: true } };
        expect(castIsSettled([g], picks)).toBe(true);
        expect(
            ["-1", "-2", "-3"].map((id) =>
                resolveCast(s, picks).sectionOf.get(id),
            ),
        ).toEqual(["Trumpet", "Tuba", "Other"]);
    });

    it("asks to check a cast of flags whose labels look like horns", () => {
        const s = show({
            A: ["flag", "flag"],
            B: ["flag", "flag"],
            C: ["flag", "flag"],
        });
        for (const key of ["A", "B", "C"])
            expect(group(s, key)).toMatchObject({
                confidence: "check",
                holds: ["flag"],
            });
    });

    it("keeps a guard its text names together, whatever each one holds", () => {
        const s = show(
            { G: ["flag", "rifle", "sabre"] },
            { sections: { G1: "Guard", G2: "Guard", G3: "Guard" } },
        );
        expect(group(s, "G")).toMatchObject({
            suggested: "Color Guard",
            confidence: "sure",
        });
    });

    it("doesn't ask about added performers whose own text says, when their label doesn't", () => {
        const s = show(
            { X: [undefined, undefined] },
            { sections: { X2: "Trumpet" } },
        );
        const [added] = castGroups(s, new Set(["X2"]));
        expect(added).toMatchObject({
            suggested: "Trumpet",
            confidence: "sure",
        });
        expect(castIsSettled([added!], {})).toBe(true);
    });

    it("groups only the performers asked for, weighing everyone", () => {
        const s = show({ X: ["tuba", "tuba", undefined], T: ["trumpet"] });
        const groups = castGroups(s, new Set(["X3"]));
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({
            key: "X",
            performerIds: ["X3"],
            labels: ["X3", "X3"],
            suggested: "Tuba",
            holds: [],
        });
    });
});

describe("resolveCast", () => {
    it("gives picks only to the performers they're for", () => {
        const s = show({ G: ["nothing", "nothing"] });
        const { sectionOf, changes } = resolveCast(
            s,
            { G: { section: "Color Guard", start: "flag" } },
            new Set(["G2"]),
        );
        expect(sectionOf.get("G1")).toBe("Color Guard");
        // G1 isn't given a flag, nor told to hold nothing
        expect(changes).toEqual([
            expect.objectContaining({ performerId: "G2", carry: "flag" }),
        ]);
    });

    it("starts an unequipped guard with what was picked, in place of the file's nothing", () => {
        const s = show({ G: ["nothing", "nothing"] });
        const { changes } = resolveCast(s, { G: { start: "rifle" } });
        expect(changes).toEqual(
            ["G1", "G2"].map((performerId) =>
                expect.objectContaining({
                    performerId,
                    count: 0,
                    carry: "rifle",
                }),
            ),
        );
    });

    it("takes the file's default flag out of everyone's hands, and starts the guard with what was picked", () => {
        const s = show({
            T: ["flag"],
            M: ["flag"],
            B: ["flag"],
            G: ["flag"],
        });
        const { changes } = resolveCast(s, { G: { start: "rifle" } });
        expect(
            changes!.map(
                (c) => c.kind === "equipment" && [c.performerId, c.carry],
            ),
        ).toEqual([["G1", "rifle"]]);
    });

    it("keeps a nothing the file means: others in the group hold something", () => {
        const s = show({ G: ["flag", "nothing"] });
        expect(resolveCast(s).changes).toEqual(s.changes);
    });

    it("gives a whole label the section picked for it", () => {
        const s = show({ TB: ["baritone", "baritone"] });
        const { sectionOf } = resolveCast(s, { TB: { section: "Trombone" } });
        expect([...sectionOf.values()]).toEqual(["Trombone", "Trombone"]);
    });
});

describe("sectionFor", () => {
    it("reads guard as a word, not inside a person's name", () => {
        expect(sectionFor("Guard")).toBe("Color Guard");
        expect(sectionFor("guard 2")).toBe("Color Guard");
        expect(sectionFor("Sam Vanguard")).toBe("Other");
        for (const text of ["Guard1", "Guard_Flag", "AuxGuard"])
            expect(sectionFor(text)).toBe("Color Guard");
    });
});

describe("sectionFor, one word", () => {
    it("reads Colorguard and Winterguard as the guard", () => {
        for (const text of ["Colorguard", "Colourguard", "winterguard"])
            expect(sectionFor(text)).toBe("Color Guard");
        expect(sectionFor("Vanguard")).toBe("Other");
    });
});

describe("performerNames", () => {
    const named = (...sections: (string | undefined)[]) => {
        const performers = sections.map((section, i) => ({
            id: `${i}`,
            section,
        }));
        const names = performerNames({ performers } as unknown as DrillShow);
        return performers.map((p) => names.get(p.id));
    };

    it("takes text that isn't a section or a role for the performer's name", () => {
        expect(named("Ada Example", " Bo  de Sample", "Cy", undefined)).toEqual(
            ["Ada Example", "Bo de Sample", "Cy", undefined],
        );
    });

    it("leaves instruments, roles and numbered parts alone", () => {
        expect(
            named("Trumpet", "Guard", "Lead Horn", "Front Ensemble", "Part 2"),
        ).toEqual([undefined, undefined, undefined, undefined, undefined]);
    });

    it("takes no instrument without a section for a name", () => {
        expect(
            named("Oboe", "Oboe", "Bassoon", "Contras", "Flugelhorns"),
        ).toEqual([undefined, undefined, undefined, undefined, undefined]);
    });

    it("takes no shortened instrument for a name, but keeps Mel and Cy", () => {
        expect(named("Pic", "BSax", "Tpt", "Clar", "Cym", "Mel", "Cy")).toEqual(
            [
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                "Mel",
                "Cy",
            ],
        );
    });

    it("never reads a name from the instrument when the file keeps names apart", () => {
        const show = {
            namesKeptApart: true,
            performers: [{ id: "1", section: "Theremin" }],
        } as unknown as DrillShow;
        expect(performerNames(show).size).toBe(0);
    });

    it("keeps a name with an instrument in it, and two people who share one", () => {
        expect(named("Dee Horn", "Al Example", "Al Example")).toEqual([
            "Dee Horn",
            "Al Example",
            "Al Example",
        ]);
    });

    it("takes a text a group shares for the group's", () => {
        expect(named("Shimmer", "Shimmer", "Shimmer")).toEqual([
            undefined,
            undefined,
            undefined,
        ]);
    });

    it("uses the name a file keeps apart", () => {
        const show = {
            performers: [{ id: "1", section: "Trumpet", name: "Ada Example" }],
        } as unknown as DrillShow;
        expect(performerNames(show).get("1")).toBe("Ada Example");
    });
});

describe("pageNumberingOf", () => {
    const at = (firstSetNumber: number | undefined, name: string) =>
        pageNumberingOf({
            firstSetNumber,
            sets: [{ name }],
        } as unknown as DrillShow).pageNumberOffset;

    it("starts where the file does, set 0 or set 1, named or not", () => {
        expect(at(1, "")).toBe(1);
        expect(at(0, "")).toBe(0);
        expect(at(13, "")).toBe(13);
        expect(at(1, "0")).toBe(1);
    });

    it("falls back on the first set's name when the file has no number", () => {
        expect(at(undefined, "53")).toBe(53);
        expect(at(undefined, "")).toBe(0);
    });

    it("keeps the first set's letter", () => {
        expect(
            pageNumberingOf({
                firstSetNumber: 43,
                firstSetLetter: "A",
                sets: [{ name: "" }],
            } as unknown as DrillShow),
        ).toEqual({ pageNumberOffset: 43, firstPageLetter: "A" });
    });
});
