// @vitest-environment node
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { boxShape } from "../../box/boxShape";
import type { BoxParams } from "../../box/boxGeometry";
import {
    DEFAULT_ODD_GAP,
    GAP_SIDES,
    LAYOUT_FAMILIES,
    type Distribution,
    type LayoutFamily,
} from "../../distribute/distribution";
import { resolveLayout } from "../../distribute/layouts";
import { lineSpots, type LineParams } from "../../line/lineGeometry";
import type { XY } from "../../types";
import {
    boxCutEnds,
    boxPieces,
    boxSpotsOf,
    distinct,
    type BoxCut,
} from "../boxSplit";
import { boxesAt, type PlacedBox, type PlacedRecipe } from "../placedBox";
import { splitPlacement } from "../splitShape";

/**
 * Every box the box tool makes, cut every way (#1337): each cut a box offers keeps everyone where
 * they stand, each piece a shape that lays itself out on them, and a box offers the same cuts
 * turned and flipped as square. `SPLIT_SWEEP_OUT=<file>` writes what was offered, for a picture.
 */

const CTX = { stepPx: 10, snapPoint: (p: XY) => p };

function placed(params: BoxParams, n: number): PlacedBox<BoxParams> {
    const spots = boxShape.generate(params, n, CTX);
    const recipe: PlacedRecipe = {
        id: 1,
        timelineId: 3,
        kind: "block",
        kindVersion: 1,
        params: { ...params, spots: n },
        orderMode: "nearest",
        reverse: false,
        members: spots.map((s, slot) => ({
            marcherId: slot + 1,
            slot,
            x: s.x,
            y: s.y,
        })),
    };
    const at = new Map(recipe.members.map((m) => [m.marcherId, m]));
    const [box] = boxesAt({
        recipes: [recipe],
        endBeatOf: () => 0,
        beat: 0,
        positionOf: (id) => at.get(id),
    });
    return box as PlacedBox<BoxParams>;
}

interface Sample {
    readonly name: string;
    readonly lines: readonly number[] | null;
    readonly byFile: boolean;
    readonly n: number;
    readonly spots: readonly XY[];
    readonly cuts: readonly {
        readonly way: "x" | "y";
        readonly at: number;
        readonly ok: boolean;
        readonly pieces?: readonly string[];
    }[];
}

/** What a piece is, for the picture: "Short back 3 (end, flipped)", "Line 4 points", "loose" */
function pieceName(recipe: { kind: string; params: unknown }): string {
    if (recipe.kind === "line")
        return `Line, ${(recipe.params as LineParams).points.length} points`;
    if (recipe.kind !== "block") return "loose";
    const p = recipe.params as BoxParams & { spots: number };
    const d = p.distribution;
    if (d?.mode !== "files") return d?.mode ?? "?";
    const { lines } = resolveLayout(d.layout, p.spots);
    const extra = [
        d.layout.shortAlign,
        d.stagger[0] !== 0 && `stagger ${d.stagger[0]}/${d.stagger[1]}`,
        p.flipX && "flipped ↔",
        p.flipY && "flipped ↕",
    ].filter(Boolean);
    return `${d.layout.family} ${lines.join("/")}${extra.length ? ` (${extra.join(", ")})` : ""}`;
}

/** Every cut between neighboring files and ranks, in the box's own axes */
function everyCut(box: PlacedBox<BoxParams>): BoxCut[] {
    const { local } = boxSpotsOf(box);
    const cuts: BoxCut[] = [];
    for (const way of ["x", "y"] as const) {
        const v = distinct(local.map((d) => (way === "x" ? d.x : d.y)));
        for (let i = 1; i < v.length; i++)
            cuts.push({ kind: "box", way, at: (v[i - 1]! + v[i]!) / 2 });
    }
    return cuts;
}

/** Splits `box` along `cut` and checks nobody moved; the pieces' names */
function expectNobodyMoved(box: PlacedBox<BoxParams>, cut: BoxCut): string[] {
    const split = splitPlacement(box, cut);
    expect(split, JSON.stringify(cut)).not.toBeNull();
    const pieces = [split!.first, ...split!.alongside];
    const was = new Map(box.recipe.members.map((m) => [m.marcherId, m]));
    let seen = 0;
    // The furthest anyone moved, checked once: an `expect` for each of the millions of spots
    // took a third of the sweep
    let moved = 0;
    for (const piece of pieces) {
        const params = piece.recipe.params as BoxParams & { spots: number };
        const spots =
            piece.recipe.kind === "line"
                ? lineSpots(params as unknown as LineParams, params.spots)
                : piece.recipe.kind === "block"
                  ? boxShape.generate(params, params.spots, CTX)
                  : null;
        for (const m of piece.members) {
            seen++;
            const before = was.get(m.marcherId)!;
            moved = Math.max(moved, Math.hypot(m.x - before.x, m.y - before.y));
            if (spots) {
                const s = spots[m.slot]!;
                moved = Math.max(
                    moved,
                    Math.hypot(s.x - before.x, s.y - before.y),
                );
            }
        }
    }
    expect(moved, JSON.stringify(cut)).toBeLessThan(1e-6);
    expect(seen).toBe(box.recipe.members.length);
    return pieces.map((p) => pieceName(p.recipe));
}

const files = (
    family: LayoutFamily,
    width: number,
    byFile: boolean,
): Distribution => ({
    mode: "files",
    layout: { family, files: width, byFile },
    stagger: [0, 1],
});

const base = (distribution: Distribution, width: number): BoxParams => ({
    center: { x: 0, y: 0 },
    rotation: 0,
    files: width,
    across: 20,
    deep: 18,
    distribution,
});

/** Every Files box the tool lays out as asked: each family, width and count it makes exactly */
function filesBoxes() {
    const out: {
        name: string;
        params: BoxParams;
        n: number;
        lines: number[];
    }[] = [];
    for (const family of LAYOUT_FAMILIES)
        for (const byFile of [false, true])
            for (let width = 2; width <= 7; width++)
                for (let n = 3; n <= 40; n++) {
                    const d = files(family, width, byFile);
                    if (d.mode !== "files") continue;
                    const r = resolveLayout(d.layout, n);
                    if (
                        r.fellBack ||
                        r.layout.family !== family ||
                        r.layout.files !== width
                    )
                        continue;
                    if (r.lines.length < 2 || r.lines.length > 6) continue;
                    out.push({
                        name: `${family}${byFile ? " turned" : ""}`,
                        params: base(d, width),
                        n,
                        lines: r.lines as number[],
                    });
                    // A Short back box with its short row at either side too
                    if (family === "shortBack" && r.lines[0] !== r.lines[1])
                        for (const shortAlign of ["start", "end"] as const)
                            out.push({
                                name: `shortBack ${shortAlign}${byFile ? " turned" : ""}`,
                                params: base(
                                    {
                                        ...d,
                                        layout: { ...d.layout, shortAlign },
                                    },
                                    width,
                                ),
                                n,
                                lines: r.lines as number[],
                            });
                }
    return out;
}

function outlineBoxes() {
    const out: { name: string; params: BoxParams; n: number }[] = [];
    for (let width = 3; width <= 7; width++)
        for (let n = 8; n <= 26; n++)
            for (const side of GAP_SIDES)
                for (const style of ["gap", "spread"] as const)
                    out.push({
                        name: "outline",
                        params: base(
                            {
                                mode: "outline",
                                oddGap: { ...DEFAULT_ODD_GAP, side, style },
                            },
                            width,
                        ),
                        n,
                    });
    return out;
}

const TURNS: Partial<BoxParams>[] = [
    { rotation: 0.6 },
    { rotation: -2.1, flipX: true },
    { rotation: 1.2, flipY: true },
    { rotation: 3, flipX: true, flipY: true },
];

describe("every box the tool makes, cut every way", () => {
    const samples: Sample[] = [];
    const tally = new Map<
        string,
        { boxes: number; offered: number; refused: number }
    >();

    it("keeps everyone where they stand wherever a cut is offered, the same cuts turned and flipped", () => {
        const boxes = [
            ...filesBoxes(),
            ...outlineBoxes().map((b) => ({ ...b, lines: null })),
        ];
        for (const { name, params, n, lines } of boxes) {
            const box = placed(params, n);
            const cuts = everyCut(box);
            const results = cuts.map((cut) => {
                const pieces = boxPieces(box, cut);
                if (!pieces) return { way: cut.way, at: cut.at, ok: false };
                return {
                    way: cut.way,
                    at: cut.at,
                    ok: true,
                    pieces: expectNobodyMoved(box, cut),
                };
            });
            const offered = results.filter((r) => r.ok);
            // The marks are at both ends of exactly the offered cuts
            expect(boxCutEnds(box, 2)).toHaveLength(2 * offered.length);
            for (const turn of TURNS) {
                const turned = placed({ ...params, ...turn }, n);
                const ok = everyCut(turned).filter((cut) => {
                    if (!boxPieces(turned, cut)) return false;
                    expectNobodyMoved(turned, cut);
                    return true;
                });
                expect(ok.length, `${name} ${n} ${JSON.stringify(turn)}`).toBe(
                    offered.length,
                );
            }
            const t = tally.get(name) ?? { boxes: 0, offered: 0, refused: 0 };
            tally.set(name, {
                boxes: t.boxes + 1,
                offered: t.offered + offered.length,
                refused: t.refused + results.length - offered.length,
            });
            samples.push({
                name,
                lines,
                byFile: name.includes("turned"),
                n,
                spots: boxSpotsOf(box).local,
                cuts: results,
            });
        }
        const out = process.env.SPLIT_SWEEP_OUT;
        if (out)
            writeFileSync(
                out,
                JSON.stringify({ tally: Object.fromEntries(tally), samples }),
            );
        expect(samples.length).toBeGreaterThan(300);
    }, 600_000);
});
