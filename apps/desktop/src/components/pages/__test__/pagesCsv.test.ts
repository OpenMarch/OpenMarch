import { describe, expect, it } from "vitest";
import { EXAMPLE_PAGES_CSV, pagesToAppend, planPagesCsv } from "../pagesCsv";
import { MAX_COUNTS_PER_PAGE } from "@/db-functions/appendPages";

const errorsOf = (text: string) =>
    planPagesCsv(text).rows.map((r) => r.error ?? null);

describe("planPagesCsv", () => {
    it("reads counts, subset and notes in row order", () => {
        const plan = planPagesCsv(
            'counts,subset,notes\r\n16,no,"Opener, part 1"\r\n8,yes,\r\n12,,Ballad\r\n',
        );
        expect(plan.missingColumns).toEqual([]);
        expect(plan.rows).toEqual([
            {
                line: 2,
                page: { counts: 16, subset: false, notes: "Opener, part 1" },
            },
            { line: 3, page: { counts: 8, subset: true, notes: null } },
            { line: 4, page: { counts: 12, subset: false, notes: "Ballad" } },
        ]);
    });

    it("needs only counts, in any case and place, and ignores other columns", () => {
        const plan = planPagesCsv("Set, Counts \nA,16\nB,8\n");
        expect(plan.rows.map((r) => r.page?.counts)).toEqual([16, 8]);
        expect(plan.ignoredColumns).toEqual(["Set"]);
    });

    it("accepts true/false, yes/no and 1/0 in any case", () => {
        const plan = planPagesCsv(
            "counts,subset\n8,TRUE\n8,Yes\n8,1\n8,False\n8,NO\n8,0\n",
        );
        expect(plan.rows.map((r) => r.page?.subset)).toEqual([
            true,
            true,
            true,
            false,
            false,
            false,
        ]);
    });

    it("says what is wrong with each bad row, by its line in the file", () => {
        expect(
            errorsOf(
                `counts,subset\n,yes\n0,\n-4,\n7.5,\neight,\n0x10,\n${MAX_COUNTS_PER_PAGE},\n${MAX_COUNTS_PER_PAGE + 1},\n8,maybe\n`,
            ),
        ).toEqual([
            { code: "missingCounts", value: "" },
            { code: "invalidCounts", value: "0" },
            { code: "invalidCounts", value: "-4" },
            { code: "invalidCounts", value: "7.5" },
            { code: "invalidCounts", value: "eight" },
            { code: "invalidCounts", value: "0x10" },
            null,
            { code: "tooManyCounts", value: String(MAX_COUNTS_PER_PAGE + 1) },
            { code: "unknownSubset", value: "maybe" },
        ]);
        expect(planPagesCsv("counts\n\n8\n\n0\n").rows[1]?.line).toBe(5);
    });

    it("names the missing counts column, and reads an empty file as no rows", () => {
        expect(planPagesCsv("subset\nyes\n")).toMatchObject({
            rows: [],
            missingColumns: ["counts"],
        });
        expect(planPagesCsv("")).toMatchObject({
            rows: [],
            missingColumns: [],
        });
    });

    it("the example file imports with no errors", () => {
        const plan = planPagesCsv(EXAMPLE_PAGES_CSV);
        expect(plan.rows.length).toBeGreaterThan(2);
        expect(plan.rows.every((r) => r.page)).toBe(true);
        expect(plan.ignoredColumns).toEqual([]);
    });

    it("stops at a row it can't tell apart, instead of dropping what is in it", () => {
        expect(
            errorsOf(
                'counts,subset,notes\n8,no,Halfway, then hold\n8,no,6" step\n8,no,"Opener\n16,no,\n',
            ),
        ).toEqual([
            { code: "extraCells", value: "then hold" },
            null,
            { code: "badQuotes", value: "" },
        ]);
    });

    it("stops at text in a column with no heading, instead of dropping it", () => {
        const plan = planPagesCsv(
            "counts,subset,notes,\n8,no,Halfway, then hold\n16,no,Closer,\n",
        );
        expect(plan.rows.map((r) => r.error ?? r.page)).toEqual([
            { code: "extraCells", value: "then hold" },
            { counts: 16, subset: false, notes: "Closer" },
        ]);
        expect(errorsOf(",counts\nA,8\n,8\n")).toEqual([
            { code: "extraCells", value: "A" },
            null,
        ]);
    });

    it("stops at a header with a quote out of place, which can hold rows after it", () => {
        expect(planPagesCsv('counts,"notes\n8,"Ada"\n16,b\n').rows).toEqual([
            { line: 1, error: { code: "badQuotes", value: "" } },
        ]);
    });

    it("refuses a header with a column twice", () => {
        expect(planPagesCsv("counts,notes,Count\n8,,16\n")).toMatchObject({
            rows: [],
            duplicateColumns: ["counts"],
        });
    });

    it("reads the other ways spreadsheets write the same thing", () => {
        const plan = planPagesCsv("Count;Subset;Note\n8.0;Y;a\n4;n;b, c\n");
        expect(plan.rows.map((r) => r.page)).toEqual([
            { counts: 8, subset: true, notes: "a" },
            { counts: 4, subset: false, notes: "b, c" },
        ]);
    });

    it("stores notes as the text in the file, with its line breaks", () => {
        const plan = planPagesCsv(
            'counts,notes\n8,"Move <slowly> & hold\nthen turn"\n8,\n',
        );
        expect(plan.rows[0]?.page?.notes).toBe(
            "Move <slowly> & hold\nthen turn",
        );
        expect(pagesToAppend(plan).map((p) => p.notes)).toEqual([
            "<p>Move &lt;slowly&gt; &amp; hold<br>then turn</p>",
            null,
        ]);
    });
});
