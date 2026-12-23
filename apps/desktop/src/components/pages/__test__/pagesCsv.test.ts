import { describe, expect, it } from "vitest";
import {
    EXAMPLE_PAGES_CSV,
    MAX_COUNTS_PER_PAGE,
    planPagesCsv,
} from "../pagesCsv";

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
});
