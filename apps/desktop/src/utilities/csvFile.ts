import { decodeText } from "./decodeText";

/**
 * A chosen file's text, whichever encoding it was saved in (`decodeText`).
 * `File.arrayBuffer()` is missing in some environments (jsdom), so read through FileReader.
 */
export const readTextFile = (file: File) =>
    new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(decodeText(reader.result as ArrayBuffer));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });

/** Downloads `text` as a CSV file named `fileName` */
export function downloadCsv(fileName: string, text: string) {
    const url = URL.createObjectURL(
        new Blob([text], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
}

const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);

/** A column heading as it is matched: lowercase, with "_" for spaces and hyphens */
export const normalizeCsvHeader = (value: string) =>
    value
        .trim()
        .toLowerCase()
        .replace(BOM, "")
        .replace(/[\s-]+/g, "_");

export interface CsvRecord {
    /** 1-based line number in the file where the row starts */
    line: number;
    cells: string[];
    /**
     * A cell that starts with a quote doesn't end with one, so the row's cells, and any rows it ran
     * into, can't be told apart
     */
    badQuotes?: true;
    /** With `badQuotes`: the row took in lines after its own, which may be rows of their own */
    runsOn?: true;
}

/** Commas, or the semicolons or tabs some spreadsheets write instead, whichever the header has */
function csvDelimiter(src: string): string {
    const header = /^\s*(.*)/.exec(src)?.[1] ?? "";
    const count = (delimiter: string) => header.split(delimiter).length;
    return [",", ";", "\t"].reduce((best, d) =>
        count(d) > count(best) ? d : best,
    );
}

/**
 * Parses CSV text (RFC 4180: quoted fields, doubled quotes, newlines inside quotes, CRLF or LF).
 * Fully blank lines are skipped. A quote inside an unquoted cell (`6" step`) is an ordinary character.
 */
export function parseCsv(text: string): CsvRecord[] {
    const records: CsvRecord[] = [];
    let cells: string[] = [];
    let cell = "";
    let quotes: "none" | "open" | "closed" = "none";
    let badQuotes = false;
    let line = 1;
    let recordLine = 1;
    let recordStart = 0;
    const endCell = () => {
        cells.push(cell);
        cell = "";
        quotes = "none";
    };
    const endRecord = (end: number) => {
        if (quotes === "open") badQuotes = true;
        endCell();
        if (badQuotes || cells.some((c) => c.trim() !== "")) {
            const runsOn =
                badQuotes &&
                /[\r\n]/.test(src.slice(recordStart, end).trimEnd());
            records.push({
                line: recordLine,
                cells,
                ...(badQuotes && { badQuotes }),
                ...(runsOn && { runsOn }),
            });
        }
        cells = [];
        badQuotes = false;
    };
    const src = text.replace(BOM, "");
    const delimiter = csvDelimiter(src);
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (quotes === "open") {
            if (ch === '"' && src[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (ch === '"') quotes = "closed";
            else {
                if (ch === "\n") line++;
                cell += ch;
            }
        } else if (ch === delimiter) endCell();
        else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && src[i + 1] === "\n") i++;
            endRecord(i);
            line++;
            recordLine = line;
            recordStart = i + 1;
        } else if (quotes === "closed") {
            // Only spaces may follow a closing quote
            if (ch.trim() !== "") badQuotes = true;
        } else if (ch === '"' && cell.trim() === "") {
            quotes = "open";
            cell = "";
        } else cell += ch;
    }
    if (cell !== "" || quotes !== "none" || cells.length > 0)
        endRecord(src.length);
    return records;
}
