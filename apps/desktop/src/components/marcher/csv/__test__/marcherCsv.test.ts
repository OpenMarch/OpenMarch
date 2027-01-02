// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    exampleMarcherCsv,
    planMarcherCsv,
    sectionPrefixTable,
    splitDrillNumber,
} from "../marcherCsv";

const ok = (plan: ReturnType<typeof planMarcherCsv>) =>
    plan.rows.map((r) => r.marcher);
const errors = (plan: ReturnType<typeof planMarcherCsv>) =>
    plan.rows.map((r) => r.error?.code);

describe("splitDrillNumber", () => {
    it("splits prefix and number", () => {
        expect(splitDrillNumber("B12")).toEqual({ prefix: "B", order: 12 });
        expect(splitDrillNumber("bc 03")).toEqual({ prefix: "bc", order: 3 });
        expect(splitDrillNumber("12")).toBeUndefined();
        expect(splitDrillNumber("B0")).toBeUndefined();
        expect(splitDrillNumber("B")).toBeUndefined();
    });
});

describe("planMarcherCsv by section", () => {
    it("numbers automatically per prefix, after existing marchers", () => {
        const plan = planMarcherCsv(
            "section,name\nFlute,Ada\nflute,\nTrumpet,Lou\n",
            "section",
            [{ drill_prefix: "F", drill_order: 1 }],
        );
        expect(ok(plan)).toMatchObject([
            {
                section: "Flute",
                drill_prefix: "F",
                drill_order: 2,
                name: "Ada",
            },
            { drill_order: 3, name: null },
            { section: "Trumpet", drill_order: 1 },
        ]);
    });

    it("accepts a unique prefix in place of the name, and optional columns", () => {
        const plan = planMarcherCsv(
            "Section,Year,Notes\nF,12,lead\n",
            "section",
            [],
        );
        expect(ok(plan)).toMatchObject([
            { section: "Flute", year: "12", notes: "lead" },
        ]);
    });

    it("reports unknown and missing sections per row and keeps the rest", () => {
        const plan = planMarcherCsv(
            'section\nKazoo\n" "\nFlute\n',
            "section",
            [],
        );
        expect(errors(plan)).toEqual(["unknownSection", undefined]);
        expect(ok(plan)[1]?.section).toBe("Flute");
    });

    it("reports a missing section column", () => {
        const plan = planMarcherCsv("name\nAda\n", "section", []);
        expect(plan.missingColumns).toEqual(["section"]);
        expect(plan.rows).toEqual([]);
    });

    it("treats a file with no records as empty", () => {
        for (const mode of ["section", "drillNumber"] as const) {
            for (const text of ["", "\n", " \n,\n"]) {
                const plan = planMarcherCsv(text, mode, []);
                expect(plan.missingColumns).toEqual([]);
                expect(plan.rows).toEqual([]);
            }
        }
    });

    it("lists unused columns", () => {
        const plan = planMarcherCsv(
            "section,drill_number,height\nFlute,F1,5\n",
            "section",
            [],
        );
        expect(plan.ignoredColumns).toEqual(["drill_number", "height"]);
    });
});

describe("planMarcherCsv by drill number", () => {
    it("uses the number as given and derives the section from the prefix", () => {
        const plan = planMarcherCsv(
            "drill_number,name\nF7,Ada\nBC2,\n",
            "drillNumber",
            [],
        );
        expect(ok(plan)).toMatchObject([
            {
                section: "Flute",
                drill_prefix: "F",
                drill_order: 7,
                name: "Ada",
            },
            { section: "Bass Clarinet", drill_prefix: "BC", drill_order: 2 },
        ]);
    });

    it("maps C to Clarinet and CY to Cymbals", () => {
        const plan = planMarcherCsv(
            "drill_number\nC1\nCY2\n",
            "drillNumber",
            [],
        );
        expect(ok(plan)).toMatchObject([
            { section: "Clarinet", drill_prefix: "C" },
            { section: "Cymbals", drill_prefix: "CY" },
        ]);
    });

    it("honours an explicit section over the prefix", () => {
        const plan = planMarcherCsv(
            "drill_number,section\nC1,Cymbals\n",
            "drillNumber",
            [],
        );
        expect(ok(plan)[0]).toMatchObject({
            section: "Cymbals",
            drill_prefix: "C",
        });
    });

    it("rejects unknown prefixes, bad numbers and duplicates", () => {
        const plan = planMarcherCsv(
            "drill_number\nZZ1\nF\nF1\nF1\nT3\n",
            "drillNumber",
            [{ drill_prefix: "T", drill_order: 3 }],
        );
        expect(errors(plan)).toEqual([
            "unknownPrefix",
            "invalidDrillNumber",
            undefined,
            "duplicateInFile",
            "duplicateInShow",
        ]);
    });

    it("reads a section's prefix in any case as the same drill number", () => {
        const plan = planMarcherCsv(
            "drill_number\nf7\nF7\nF8\n",
            "drillNumber",
            [{ drill_prefix: "F", drill_order: 8 }],
        );
        expect(errors(plan)).toEqual([
            undefined,
            "duplicateInFile",
            "duplicateInShow",
        ]);
        expect(ok(plan)[0]?.drill_prefix).toBe("F");
    });

    it("keeps a prefix no section uses as it was typed, as the Add form does", () => {
        const file = "drill_number,section\nAb1,Flute\n";
        expect(ok(planMarcherCsv(file, "drillNumber", []))).toMatchObject([
            { section: "Flute", drill_prefix: "Ab", drill_order: 1 },
        ]);
        // Ab1, added with the form, is already in the show
        expect(
            errors(
                planMarcherCsv(file, "drillNumber", [
                    { drill_prefix: "Ab", drill_order: 1 },
                ]),
            ),
        ).toEqual(["duplicateInShow"]);
    });

    it("tells Ab1 and AB1 apart, as the Add form and the database do", () => {
        const plan = planMarcherCsv(
            "drill_number,section\nAb1,Flute\nAB1,Flute\nAb1,Flute\nAB2,Flute\n",
            "drillNumber",
            [{ drill_prefix: "Ab", drill_order: 2 }],
        );
        expect(errors(plan)).toEqual([
            undefined,
            undefined,
            "duplicateInFile",
            undefined,
        ]);
        expect(ok(plan).map((m) => m?.drill_prefix)).toEqual([
            "Ab",
            "AB",
            undefined,
            "AB",
        ]);
    });

    it("gives a section's prefix in small letters its capitals, with or without a section column", () => {
        for (const file of [
            "drill_number\nb1\nbc1\n",
            "drill_number,section\nb1,Baritone\nbc1,Bass Clarinet\n",
        ])
            expect(ok(planMarcherCsv(file, "drillNumber", []))).toMatchObject([
                { section: "Baritone", drill_prefix: "B" },
                { section: "Bass Clarinet", drill_prefix: "BC" },
            ]);
    });

    it("accepts header aliases", () => {
        const plan = planMarcherCsv(
            "Drill Number,Instrument\nF1,Flute\n",
            "drillNumber",
            [],
        );
        expect(ok(plan)).toHaveLength(1);
    });
});

describe("examples and reference", () => {
    it("both example files import cleanly", () => {
        for (const mode of ["section", "drillNumber"] as const) {
            const plan = planMarcherCsv(exampleMarcherCsv(mode), mode, []);
            expect(plan.missingColumns).toEqual([]);
            expect(errors(plan).filter(Boolean)).toEqual([]);
            expect(plan.rows.length).toBeGreaterThan(0);
        }
    });

    it("gives every section its own prefix", () => {
        const prefixes = sectionPrefixTable().map((s) => s.prefix);
        expect(new Set(prefixes).size).toBe(prefixes.length);
    });
});

describe("planMarcherCsv with a quote out of place", () => {
    const rowsOf = (text: string) =>
        planMarcherCsv(text, "section", []).rows.map((r) => [
            r.line,
            r.error?.code ?? r.marcher?.name,
        ]);

    it.each([
        ["to the end of the file", 'Flute,Ada\nFlute,"Lou\nTrumpet,Jo\n', 3],
        ["to the next quote", 'Flute,"Lou\nTrumpet,"Jo"\nTuba,Al\n', 2],
        ["to a quote that starts a row", 'Flute,"Lou\n"Tuba",Al\n', 2],
    ])(
        "imports nothing when a cell that isn't closed takes in the rows after it, %s",
        (_name, rows, line) => {
            expect(rowsOf(`section,name\n${rows}`)).toEqual([
                [line, "badQuotesRunOn"],
            ]);
        },
    );

    it("imports nothing when the header takes in rows", () => {
        expect(rowsOf('section,"name\nFlute,"Ada"\nTuba,Al\n')).toEqual([
            [1, "badQuotesRunOn"],
        ]);
    });

    it("leaves out only the row when its quote takes in no other", () => {
        expect(rowsOf('section,name\nFlute,"Lou" B\nTuba,Al\n')).toEqual([
            [2, "badQuotes"],
            [3, "Al"],
        ]);
        expect(rowsOf('section,name\nTuba,Al\nFlute,"Lou\n\n')).toEqual([
            [2, "Al"],
            [3, "badQuotes"],
        ]);
    });
});
