/** Turns what `RECORD_USE_TO` wrote (e2e/browser/recordUse.mts) into which scenarios use each source file */
import * as fs from "node:fs";
import { SourceMap } from "node:module";
import * as path from "node:path";
import type { RecordedUse } from "../../e2e/browser/recordUse.mjs";

/** Which scenarios use each source file: scenarioUse.json */
export interface ScenarioUse {
    /** Every scenario recorded */
    readonly scenarios: readonly string[];
    /** By source file, those that use it (`scenarioUse`) */
    readonly files: Readonly<Record<string, readonly string[]>>;
}

/** Where in the source a function of a built script starts: "src/ripple/rippleBox.ts:64" */
export type Where = (script: string, offset: number) => string | null;

/** `Where` for the scripts built into `dist` from the app at `desktop`, with their source maps */
export function builtFrom(dist: string, desktop: string): Where {
    const scripts = new Map<
        string,
        { map: SourceMap; lines: number[]; folder: string } | null
    >();
    const load = (script: string) => {
        const file = path.join(dist, script);
        if (!fs.existsSync(`${file}.map`)) return null;
        const lines = [0];
        const text = fs.readFileSync(file, "utf8");
        for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
            lines.push(i + 1);
        return {
            map: new SourceMap(
                JSON.parse(fs.readFileSync(`${file}.map`, "utf8")),
            ),
            lines,
            folder: path.dirname(file),
        };
    };
    return (script, offset) => {
        if (!scripts.has(script)) scripts.set(script, load(script));
        const built = scripts.get(script);
        if (!built) return null;
        let [low, high] = [0, built.lines.length - 1];
        while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (built.lines[mid]! <= offset) low = mid;
            else high = mid - 1;
        }
        const entry = built.map.findEntry(low, offset - built.lines[low]!);
        if (!("originalSource" in entry) || !entry.originalSource) return null;
        const source = path
            .relative(desktop, path.resolve(built.folder, entry.originalSource))
            .split(path.sep)
            .join("/");
        return /^(src|electron)\//.test(source)
            ? `${source}:${entry.originalLine + 1}`
            : null;
    };
}

/** The scenarios each function ran in, by where it starts */
export function functionsUsed(
    recordings: Iterable<RecordedUse>,
    where: Where,
): Map<string, Set<string>> {
    // The same places come up in every recording
    const places = new Map<string, string | null>();
    const used = new Map<string, Set<string>>();
    for (const { scenario, ran } of recordings)
        for (const [script, offsets] of Object.entries(ran))
            for (const offset of offsets) {
                const key = `${script}:${offset}`;
                if (!places.has(key)) places.set(key, where(script, offset));
                const place = places.get(key);
                if (!place) continue;
                const scenarios = used.get(place) ?? new Set();
                used.set(place, scenarios.add(scenario));
            }
    return used;
}

/** Shares of the scenarios: code that fewer than `FEW` use says best which to run */
const FEW = 0.2;
/** Code that more than this use is what every show goes through, and says nothing */
const MOST = 0.5;

/**
 * Which scenarios use each file: those that use what few use of it, or, when all of it is
 * used by more, those that use its least used function. A file that most scenarios go through keeps
 * an empty list: those run with every change check it (`ALWAYS`).
 */
export function scenarioUse(
    used: ReadonlyMap<string, ReadonlySet<string>>,
): ScenarioUse {
    const scenarios = [...new Set([...used.values()].flatMap((s) => [...s]))];
    const ran = scenarios.length;
    const functions = new Map<string, ReadonlySet<string>[]>();
    for (const [place, names] of used) {
        const file = place.slice(0, place.lastIndexOf(":"));
        functions.set(file, [...(functions.get(file) ?? []), names]);
    }
    const files = [...functions].map(([file, uses]) => {
        const few = uses.filter((names) => names.size <= ran * FEW);
        const [least] = uses.sort((a, b) => a.size - b.size);
        if (few.length === 0 && least!.size <= ran * MOST) few.push(least!);
        const names = new Set(few.flatMap((of) => [...of]));
        return [file, [...names].sort()] as const;
    });
    files.sort(([a], [b]) => (a < b ? -1 : 1));
    return { scenarios: scenarios.sort(), files: Object.fromEntries(files) };
}

/** `use` as scenarioUse.json has it: a line for each file, so that two recordings compare */
export function written({ scenarios, files }: ScenarioUse): string {
    const lines = Object.entries(files).map(
        ([file, names]) => `${JSON.stringify(file)}: ${JSON.stringify(names)}`,
    );
    return `{\n"scenarios": ${JSON.stringify(scenarios)},\n"files": {\n${lines.join(",\n")}\n}\n}\n`;
}
