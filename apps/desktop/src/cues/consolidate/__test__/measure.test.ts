// @vitest-environment node
/**
 * Measurements, not checks: what each consolidation rule earns on the seeded shows, and how long
 * the work takes. Left out of the normal run; to see the tables:
 *
 *     CONSOLIDATE_MEASURE=1 pnpm exec vitest run src/cues/consolidate/__test__/measure.test.ts
 */
import { describe, it } from "vitest";
import type { CueType } from "@openmarch/core";
import {
    bandShowData,
    denseShowData,
} from "../../../../e2e/browser/bandSeed.mjs";
import { bigShowData } from "../../../../e2e/browser/bigShowSeed.mjs";
import {
    ALL_RULES,
    createConsolidator,
    type ConsolidateRules,
    type Description,
    type KindHistory,
    type RowInput,
} from "../index";

import { KINDS, seedShow, type SeedShow } from "./seedShows";

const NO_RULES: ConsolidateRules = {
    allBut: false,
    ripple: false,
    canon: false,
    repeat: false,
    parts: false,
};
const RULES = Object.keys(ALL_RULES) as (keyof ConsolidateRules)[];

const median = (times: number[]) =>
    [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

function timed(run: () => void, runs = 9): number {
    const times: number[] = [];
    for (let i = 0; i < runs; i++) {
        const start = performance.now();
        run();
        times.push(performance.now() - start);
    }
    return median(times);
}

/** How many descriptions the rows draw: what is held (but the quiet default), and the moves. */
function drawn(
    show: SeedShow,
    rows: readonly RowInput[],
    history: KindHistory,
    rules: ConsolidateRules,
) {
    let held = 0;
    let moves = 0;
    const kinds = new Map<string, number>();
    const count = (d: Description) =>
        kinds.set(d.kind, (kinds.get(d.kind) ?? 0) + 1);
    const options = { rules };
    for (const made of createConsolidator().rows(
        rows,
        history,
        show.roster,
        options,
    )) {
        for (const d of made.held) {
            if (d.kind === "all" && d.group.what.isDefault) continue;
            held++;
            count(d);
        }
        moves += made.moves.length;
        made.moves.forEach(count);
    }
    return { held, moves, total: held + moves, kinds };
}

const pad = (text: string | number, width: number) =>
    String(text).padStart(width);

function measure(name: string, show: SeedShow, lines: string[]) {
    const compiled = show.compile();
    lines.push(
        "",
        `## ${name}: ${show.everyone.length} people, ${show.data.counts} counts, ${show.cues.length} cues`,
    );
    for (const [label, rows] of [
        ["section rows", show.sectionRows],
        ["all rows (band, families, sections, saved groups)", show.rows],
    ] as const) {
        lines.push(
            "",
            `${label} (${rows.length})`,
            `${pad("kind", 10)}${pad("cues", 7)}${pad("events", 8)}${pad("none", 7)}${RULES.map(
                (rule) => pad(`-${rule}`, 9),
            ).join("")}${pad("all on", 8)}  held+moves, by rule`,
        );
        for (const type of KINDS) {
            const history = show.history(type, compiled);
            const cues = show.cues.filter((cue) => cue.type === type).length;
            if (cues === 0) continue;
            let events = 0;
            for (const row of show.sectionRows)
                for (const id of row.people) {
                    const own = history.get(id);
                    if (!own) continue;
                    events += own.held.length - 1 + own.moves.length;
                }
            const none = drawn(show, rows, history, NO_RULES);
            const all = drawn(show, rows, history, ALL_RULES);
            const without = RULES.map((rule) =>
                drawn(show, rows, history, { ...ALL_RULES, [rule]: false }),
            );
            lines.push(
                `${pad(type, 10)}${pad(cues, 7)}${pad(events, 8)}${pad(none.total, 7)}${without
                    .map((w) => pad(w.total, 9))
                    .join(
                        "",
                    )}${pad(all.total, 8)}  ${all.held}+${all.moves}  ${[
                    ...all.kinds,
                ]
                    .sort((a, b) => b[1] - a[1])
                    .map(([kind, n]) => `${kind} ${n}`)
                    .join(", ")}`,
            );
        }
    }
}

function timings(name: string, show: SeedShow, lines: string[]) {
    const compiled = show.compile();
    lines.push("", `## ${name}: timings, median of 9 (ms)`);
    lines.push(
        `${pad("kind", 10)}${pad("history", 9)}${pad("sections", 10)}${pad("all rows", 10)}${pad("one edit", 10)}${pad("rows redone", 13)}`,
    );
    const edited = pickEdit(show);
    for (const type of KINDS as readonly CueType[]) {
        if (!show.cues.some((cue) => cue.type === type)) continue;
        const history = show.history(type, compiled);
        const historyMs = timed(() => show.history(type, compiled));
        const sectionsMs = timed(() => {
            createConsolidator().rows(show.sectionRows, history, show.roster);
        });
        const allMs = timed(() => {
            createConsolidator().rows(show.rows, history, show.roster);
        });
        // One person leaves one cue: only the rows they are in are worked out again
        const { cueId, person } = edited.get(type)!;
        const cut = show.cues.map((cue) =>
            cue.id === cueId
                ? {
                      ...cue,
                      marcherIds: cue.marcherIds.filter((id) => id !== person),
                  }
                : cue,
        );
        const after = show.history(type, show.compile(cut), history);
        let redone = 0;
        const editOnly: number[] = [];
        for (let i = 0; i < 9; i++) {
            const consolidator = createConsolidator();
            consolidator.rows(show.rows, history, show.roster);
            const start = performance.now();
            consolidator.rows(show.rows, after, show.roster);
            editOnly.push(performance.now() - start);
            redone = consolidator.recomputed;
        }
        lines.push(
            `${pad(type, 10)}${pad(historyMs.toFixed(1), 9)}${pad(sectionsMs.toFixed(1), 10)}${pad(allMs.toFixed(1), 10)}${pad(median(editOnly).toFixed(1), 10)}${pad(`${redone} of ${show.rows.length}`, 13)}`,
        );
    }
}

/** For each kind, the cue in the middle of the show's and the first person it is for. */
function pickEdit(
    show: SeedShow,
): Map<string, { cueId: number; person: number }> {
    const picked = new Map<string, { cueId: number; person: number }>();
    for (const type of KINDS) {
        const cues = show.cues.filter((cue) => cue.type === type);
        const cue = cues[Math.floor(cues.length / 2)];
        if (cue)
            picked.set(type, { cueId: cue.id, person: cue.marcherIds[0]! });
    }
    return picked;
}

describe.skipIf(!process.env.CONSOLIDATE_MEASURE)("measurements", () => {
    it("prints what each rule earns and how long it takes", () => {
        const shows = [
            ["band", seedShow(bandShowData())],
            ["worst case (dense)", seedShow(denseShowData())],
            ["big show", seedShow(bigShowData())],
        ] as const;
        const lines: string[] = [];
        for (const [name, show] of shows) measure(name, show, lines);
        for (const [name, show] of shows) timings(name, show, lines);
        process.stdout.write(`${lines.join("\n")}\n`);
    });
});
