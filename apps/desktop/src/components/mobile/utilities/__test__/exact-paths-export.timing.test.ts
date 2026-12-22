// @vitest-environment node
/**
 * How long the exact-path export takes on a show of curves (#1585). Opt-in, since it runs for a
 * minute or so; the numbers are printed:
 *
 *     EXPORT_TIMING=1 pnpm --dir apps/desktop exec vitest run src/components/mobile/utilities/__test__/exact-paths-export.timing.test.ts
 *
 * `EXPORT_TIMING_PERFORMERS` and `EXPORT_TIMING_MOVES` change the show's size (150 and 64),
 * and `EXPORT_TIMING_ONLY` runs the cases whose name holds that text. The show is built as a
 * snapshot, with no database: every move is 8 counts, and each performer walks it on its own
 * lane as a straight line, a drawn smooth curve (three cubics), a drawn path of two arcs, or a
 * recorded take (a stored exact path of about 55 keys).
 */
import { it } from "vitest";
import {
    EXACT_DEFAULT_TOLERANCE,
    createExactPathConverter,
    createResolver,
    type TimelineSnapshot,
    type XY,
} from "@openmarch/core";
import { exactPathFromSamples } from "@/pathways/recordedPath";
import { exportExactPaths, type StepAxes } from "../exact-paths-export";

const AXES: StepAxes = {
    centerXPixels: 960,
    fieldHeightSteps: 85.33,
    pixelsPerStep: 12,
};
const PERFORMERS = Number(process.env.EXPORT_TIMING_PERFORMERS ?? 150);
const MOVES = Number(process.env.EXPORT_TIMING_MOVES ?? 64);
const COUNTS = 8;
const TICKS = COUNTS * 480;
type Kind = "straight" | "smooth" | "arcs" | "take";

const home = (i: number): XY => [
    300 + (i % 15) * 24,
    300 + Math.floor(i / 15) * 24,
];
const offset = (k: number): XY =>
    k === 0 ? [0, 0] : [140 * Math.sin(k * 1.3), 90 * Math.cos(k * 1.7)];

function show(kindOf: (k: number, i: number) => Kind): TimelineSnapshot {
    const host: TimelineSnapshot = {
        marchers: [],
        shapes: {},
        transitions: {},
        assignments: [],
        routes: {},
        lanes: {},
    };
    for (let i = 0; i < PERFORMERS; i++)
        host.marchers.push({ id: i + 1, home: home(i) });
    let rid = 0;
    let aid = 0;
    for (let k = 1; k <= MOVES; k++) {
        const start = (k - 1) * COUNTS;
        const end = k * COUNTS;
        const [ox, oy] = offset(k);
        const [px, py] = offset(k - 1);
        const points: XY[] = [];
        for (let i = 0; i < PERFORMERS; i++) {
            const h = home(i);
            const A: XY = [h[0] + px, h[1] + py];
            const B: XY = [h[0] + ox, h[1] + oy];
            points.push(B);
            host.assignments.push({
                id: ++aid,
                marcher: i + 1,
                transition: k,
                slot: i,
                start,
                end,
                layer: 0,
            });
            const kind = kindOf(k, i);
            if (kind === "straight") continue;
            const d: XY = [B[0] - A[0], B[1] - A[1]];
            const len = Math.hypot(d[0], d[1]);
            const n: XY = [-d[1] / len, d[0] / len];
            const at = (f: number, side: number): XY => [
                A[0] + d[0] * f + n[0] * side,
                A[1] + d[1] * f + n[1] * side,
            ];
            rid++;
            if (kind === "smooth")
                host.routes![rid] = {
                    geometry: {
                        v: 1,
                        from: A,
                        to: B,
                        points: [
                            { id: "a", at: at(1 / 3, 30), tension: 1 },
                            { id: "b", at: at(2 / 3, -30), tension: 1 },
                        ],
                    },
                };
            else if (kind === "arcs")
                host.routes![rid] = {
                    geometry: {
                        v: 1,
                        from: A,
                        to: B,
                        points: [{ id: "a", at: at(0.5, 20), bulge: 0.2 }],
                        toBulge: -0.2,
                    },
                };
            else {
                // a take as Record mode stores it: a sample every 7 ticks, a hold, then a wiggle
                const samples = [];
                for (let tick = 0; tick <= TICKS; tick += 7) {
                    const f = tick / TICKS;
                    const g = f < 0.15 ? 0 : (f - 0.15) / 0.85;
                    const [x, y] = at(g, 25 * Math.sin(g * Math.PI * 3));
                    samples.push({ tick, x, y });
                }
                samples.push({ tick: TICKS, x: B[0], y: B[1] });
                host.routes![rid] = {
                    geometry: { v: 1, from: A, to: B, points: [] },
                    exact: exactPathFromSamples(
                        samples,
                        TICKS,
                        EXACT_DEFAULT_TOLERANCE,
                    )!,
                };
            }
            host.lanes![rid] = {
                transition: k,
                slot: i,
                route: rid,
                offset: null,
            };
        }
        host.transitions[k] = {
            id: k,
            start,
            end,
            dest: null,
            points,
            slots: PERFORMERS,
            style: "direct",
            order: "inherit",
            params: null,
        };
    }
    return host;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const RUNS = 5;

async function time(name: string, kindOf: (k: number, i: number) => Kind) {
    const only = process.env.EXPORT_TIMING_ONLY;
    if (only && !name.includes(only)) return;
    const host = show(kindOf);
    const ids = host.marchers.map((m) => m.id);
    const wall: number[] = [];
    const convert: number[] = [];
    let entries = 0;
    let keys = 0;
    let bytes = 0;
    for (let run = 0; run <= RUNS; run++) {
        // a fresh resolver each run, as each export builds its own
        const resolver = createResolver(structuredClone(host));
        const t0 = performance.now();
        const out = await exportExactPaths({ host, resolver }, ids, AXES);
        const t1 = performance.now();
        // the conversion alone, without the export's yields to the event loop
        const resolver2 = createResolver(structuredClone(host));
        const t2 = performance.now();
        const converter = createExactPathConverter(host, resolver2, {
            tolerance: EXACT_DEFAULT_TOLERANCE,
        });
        let n = 0;
        for (const id of ids) n += [...converter.movesOf(id)].length;
        const t3 = performance.now();
        if (run === 0) continue; // warm-up
        wall.push(t1 - t0);
        convert.push(t3 - t2);
        entries = out.length;
        keys = out.reduce((s, e) => s + e.path.keys.length, 0);
        bytes = JSON.stringify(out).length;
        if (n !== entries) throw new Error(`${n} moves, ${entries} entries`);
    }
    // the test setup quiets the console
    process.stdout.write(
        `${name}: ${entries} paths, ${(keys / entries).toFixed(1)} keys each, ` +
            `${(bytes / 1e6).toFixed(2)} MB JSON; export ${median(wall).toFixed(0)} ms ` +
            `(min ${Math.min(...wall).toFixed(0)}, max ${Math.max(...wall).toFixed(0)}), ` +
            `converting alone ${median(convert).toFixed(0)} ms (min ${Math.min(...convert).toFixed(0)}), ` +
            `${((median(convert) / entries) * 1000).toFixed(0)} µs a path\n`,
    );
}

it.skipIf(!process.env.EXPORT_TIMING)(
    "times the export",
    async () => {
        // the test setup quiets the console
        process.stdout.write(
            `${PERFORMERS} performers, ${MOVES} moves of ${COUNTS} counts, median of ${RUNS} runs after a warm-up\n`,
        );
        await time("all straight", () => "straight");
        await time("all drawn smooth curves", () => "smooth");
        await time("all two-arc paths", () => "arcs");
        await time("all recorded takes", () => "take");
        await time(
            "mixed (40% smooth, 20% takes, 20% arcs, 20% straight)",
            (k, i) => {
                const r = (k * 7 + i * 3) % 10;
                return r < 4
                    ? "smooth"
                    : r < 6
                      ? "take"
                      : r < 8
                        ? "arcs"
                        : "straight";
            },
        );
    },
    1_200_000,
);
