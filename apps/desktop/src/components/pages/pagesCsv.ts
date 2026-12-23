import type { PageToAppend } from "@/db-functions/appendPages";
import {
    normalizeCsvHeader,
    parseCsv,
} from "@/components/marcher/csv/marcherCsv";

/**
 * Importing a page layout from a CSV file (#251): one page per row, in row order. `counts` is
 * required; `subset` and `notes` are optional, and other columns are ignored.
 */
export const PAGES_CSV_COLUMNS = ["counts", "subset", "notes"] as const;

/** The most counts one page can have, as for pages an agent adds (`commands/pages.ts`) */
export const MAX_COUNTS_PER_PAGE = 256;

export type PagesCsvErrorCode =
    | "missingCounts"
    | "invalidCounts"
    | "tooManyCounts"
    | "unknownSubset";

export interface PagesCsvRow {
    /** 1-based line number in the file, counting the header */
    line: number;
    page?: PageToAppend;
    /** What is wrong with the row, and the offending cell */
    error?: { code: PagesCsvErrorCode; value: string };
}

export interface PagesCsvPlan {
    rows: PagesCsvRow[];
    /** Header names the import doesn't use */
    ignoredColumns: string[];
    /** Required columns that are missing from the header */
    missingColumns: string[];
}

const SUBSET_VALUES = new Map([
    ["", false],
    ["true", true],
    ["yes", true],
    ["1", true],
    ["false", false],
    ["no", false],
    ["0", false],
]);

function countsError(value: string): PagesCsvErrorCode | undefined {
    if (value === "") return "missingCounts";
    if (!/^\d+$/.test(value) || Number(value) < 1) return "invalidCounts";
    if (Number(value) > MAX_COUNTS_PER_PAGE) return "tooManyCounts";
    return undefined;
}

/** Turns CSV text into the pages to add, or a per-row error. Nothing is written. */
export function planPagesCsv(text: string): PagesCsvPlan {
    const plan: PagesCsvPlan = {
        rows: [],
        ignoredColumns: [],
        missingColumns: [],
    };
    const [head, ...records] = parseCsv(text);
    if (!head) return plan;

    const header = head.cells.map(normalizeCsvHeader);
    plan.ignoredColumns = head.cells
        .filter((_, i) => !PAGES_CSV_COLUMNS.some((c) => c === header[i]))
        .map((h) => h.trim())
        .filter(Boolean);
    if (!header.includes("counts")) {
        plan.missingColumns.push("counts");
        return plan;
    }

    plan.rows = records.map(({ line, cells }) => {
        const col = (name: (typeof PAGES_CSV_COLUMNS)[number]) =>
            (cells[header.indexOf(name)] ?? "").trim();
        const counts = col("counts");
        const code = countsError(counts);
        if (code) return { line, error: { code, value: counts } };
        const subset = SUBSET_VALUES.get(col("subset").toLowerCase());
        if (subset === undefined)
            return {
                line,
                error: { code: "unknownSubset", value: col("subset") },
            };
        return {
            line,
            page: {
                counts: Number(counts),
                subset,
                notes: col("notes") || null,
            },
        };
    });
    return plan;
}

/** The example file offered for download */
export const EXAMPLE_PAGES_CSV =
    [
        "counts,subset,notes",
        "16,no,Opening set",
        "16,no,",
        "8,yes,Halfway to the next set",
        "12,no,",
    ].join("\n") + "\n";
