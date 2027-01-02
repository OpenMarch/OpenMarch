import {
    MAX_COUNTS_PER_PAGE,
    type PageToAppend,
} from "@/db-functions/appendPages";
import { normalizeCsvHeader, parseCsv } from "@/utilities/csvFile";
import { plainTextToNotesHtml } from "@/utilities/notesText";

/**
 * Importing a page layout from a CSV file (#251): one page per row, in row order. `counts` is
 * required; `subset` and `notes` are optional, and other columns are ignored.
 */
export const PAGES_CSV_COLUMNS = ["counts", "subset", "notes"] as const;

export type PagesCsvErrorCode =
    | "missingCounts"
    | "invalidCounts"
    | "tooManyCounts"
    | "unknownSubset"
    | "extraCells"
    | "badQuotes";

export interface PagesCsvRow {
    /** 1-based line number in the file, counting the header */
    line: number;
    /** The page to add, its notes as the plain text in the file */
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
    /** Columns the import uses that the header has more than once */
    duplicateColumns: string[];
}

const SUBSET_VALUES = new Map([
    ["", false],
    ["true", true],
    ["yes", true],
    ["y", true],
    ["1", true],
    ["false", false],
    ["no", false],
    ["n", false],
    ["0", false],
]);

function countsError(value: string): PagesCsvErrorCode | undefined {
    if (value === "") return "missingCounts";
    if (!/^\d+(\.0+)?$/.test(value) || Number(value) < 1)
        return "invalidCounts";
    if (Number(value) > MAX_COUNTS_PER_PAGE) return "tooManyCounts";
    return undefined;
}

const canonicalHeader = (raw: string) => {
    const name = normalizeCsvHeader(raw);
    if (name === "count") return "counts";
    return name === "note" ? "notes" : name;
};

/** Turns CSV text into the pages to add, or a per-row error. Nothing is written. */
export function planPagesCsv(text: string): PagesCsvPlan {
    const plan: PagesCsvPlan = {
        rows: [],
        ignoredColumns: [],
        missingColumns: [],
        duplicateColumns: [],
    };
    const [head, ...records] = parseCsv(text);
    if (!head) return plan;

    // The header may have taken in the rows after it
    if (head.badQuotes) {
        plan.rows = [
            { line: head.line, error: { code: "badQuotes", value: "" } },
        ];
        return plan;
    }

    const header = head.cells.map(canonicalHeader);
    plan.ignoredColumns = head.cells
        .filter((_, i) => !PAGES_CSV_COLUMNS.some((c) => c === header[i]))
        .map((h) => h.trim())
        .filter(Boolean);
    if (!header.includes("counts")) {
        plan.missingColumns.push("counts");
        return plan;
    }
    plan.duplicateColumns = PAGES_CSV_COLUMNS.filter(
        (c) => header.indexOf(c) !== header.lastIndexOf(c),
    );
    if (plan.duplicateColumns.length > 0) return plan;

    plan.rows = records.map(({ line, cells, badQuotes }) => {
        if (badQuotes) return { line, error: { code: "badQuotes", value: "" } };
        // Text under no heading, as when a note with a comma in it has no quotes around it
        const extra = cells.find((c, i) => !header[i] && c.trim() !== "");
        if (extra !== undefined)
            return { line, error: { code: "extraCells", value: extra.trim() } };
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

/** The pages as the show stores them: page notes are HTML, and the file's are plain text */
export const pagesToAppend = (plan: PagesCsvPlan): PageToAppend[] =>
    plan.rows.flatMap(({ page }) =>
        page
            ? [
                  {
                      ...page,
                      notes: page.notes && plainTextToNotesHtml(page.notes),
                  },
              ]
            : [],
    );

/** The example file offered for download */
export const EXAMPLE_PAGES_CSV =
    [
        "counts,subset,notes",
        "16,no,Opening set",
        "16,no,",
        "8,yes,Halfway to the next set",
        "12,no,",
    ].join("\n") + "\n";
