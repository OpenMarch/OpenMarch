// @vitest-environment node
import { describe, expect, it } from "vitest";
import { boxShape } from "../../box/boxShape";
import type { BoxParams } from "../../box/boxGeometry";
import {
    DEFAULT_ODD_GAP,
    filesDistribution,
    spreadDistribution,
} from "../../distribute/distribution";
import { lineSpots, type LineParams } from "../../line/lineGeometry";
import type { XY } from "../../types";
import { boxCutAt, boxCutEnds, boxPieces, type BoxCut } from "../boxSplit";
import { boxesAt, type PlacedBox, type PlacedRecipe } from "../placedBox";
import {
    markNear,
    scissorsAt,
    splitCheck,
    splitMarks,
    splitPlacement,
    type SplitAt,
} from "../splitShape";

/**
 * Split here on a box (#1337): a cut between two files or two ranks makes two boxes, each with the
 * box's fill and settings, nobody moving; offered only where both pieces lay out on the spots
 * their marchers stand on.
 */

const CTX = { stepPx: 10, snapPoint: (p: XY) => p };

const grid = (over: Partial<BoxParams> = {}): BoxParams => ({
    center: { x: 100, y: 100 },
    rotation: 0,
    files: 4,
    across: 20,
    deep: 20,
    distribution: filesDistribution(4),
    ...over,
});

/** A placed box of `params` with `n` marchers on its spots, ids from 1 */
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

/** Every member of `box` where it stood, in a piece whose own spot it's on */
function expectNobodyMoved(
    box: PlacedBox<BoxParams>,
    cut: BoxCut,
): readonly BoxParams[] {
    const split = splitPlacement(box, cut);
    expect(split).not.toBeNull();
    const pieces = [split!.first, ...split!.alongside];
    const was = new Map(box.recipe.members.map((m) => [m.marcherId, m]));
    const seen = new Set<number>();
    for (const piece of pieces) {
        const params = piece.recipe.params as BoxParams & { spots: number };
        // Loose marchers have no spots, only where they stand
        const spots =
            piece.recipe.kind === "ungrouped"
                ? null
                : piece.recipe.kind === "line"
                  ? lineSpots(
                        piece.recipe.params as unknown as LineParams,
                        params.spots,
                    )
                  : boxShape.generate(params, params.spots, CTX);
        for (const m of piece.members) {
            seen.add(m.marcherId);
            const before = was.get(m.marcherId)!;
            expect(m.x).toBeCloseTo(before.x, 6);
            expect(m.y).toBeCloseTo(before.y, 6);
            if (!spots) continue;
            expect(spots[m.slot]!.x).toBeCloseTo(before.x, 6);
            expect(spots[m.slot]!.y).toBeCloseTo(before.y, 6);
        }
    }
    expect(seen.size).toBe(box.recipe.members.length);
    return pieces.map((p) => p.recipe.params as BoxParams);
}

describe("a box split between two files or ranks", () => {
    // 4 × 3 around (100, 100), 20 apart: files at 70, 90, 110, 130; ranks at 80, 100, 120
    const box = placed(grid(), 12);

    it("between files: two boxes the full depth, nobody moving", () => {
        const [a, b] = expectNobodyMoved(box, { kind: "box", way: "x", at: 0 });
        expect(a).toMatchObject({ files: 2, across: 20, deep: 20 });
        expect(a!.center).toEqual({ x: 80, y: 100 });
        expect(b!.center).toEqual({ x: 120, y: 100 });
        expect(a!.distribution).toMatchObject({
            mode: "files",
            layout: { files: 2 },
        });
    });

    it("between ranks: two boxes the full width", () => {
        const [a, b] = expectNobodyMoved(box, {
            kind: "box",
            way: "y",
            at: 10,
        });
        expect(a).toMatchObject({ files: 4 });
        expect(a!.center.y).toBeCloseTo(90);
        expect(b!.center.y).toBeCloseTo(120);
    });

    it("a single file cut off goes loose: a box of one spot is no box", () => {
        const one = placed(grid({ files: 2 }), 2);
        const split = splitPlacement(one, { kind: "box", way: "x", at: 0 })!;
        expect(split.first.recipe.kind).toBe("ungrouped");
        expect(split.alongside[0]!.recipe.kind).toBe("ungrouped");
    });

    it("works the same on a turned, flipped box", () => {
        const turned = placed(grid({ rotation: 0.6, flipX: true }), 12);
        const [a] = expectNobodyMoved(turned, {
            kind: "box",
            way: "x",
            at: 0,
        });
        expect(a).toMatchObject({ files: 2, rotation: 0.6, flipX: true });
    });

    it("splits a short back rank off, and down through it with the pieces' short ranks at a side", () => {
        // 4 across, 10: two full ranks and two at the back, centered
        const short = placed(grid(), 10);
        expectNobodyMoved(short, { kind: "box", way: "y", at: -10 });
        // Down the middle, each piece's back marcher stands at the side of the cut
        const [a, b] = expectNobodyMoved(short, {
            kind: "box",
            way: "x",
            at: 0,
        });
        expect(a!.distribution).toMatchObject({
            layout: { family: "shortBack", files: 2, shortAlign: "end" },
        });
        expect(b!.distribution).toMatchObject({
            layout: { family: "shortBack", files: 2, shortAlign: "start" },
        });
    });

    it("down past a short back rank a half step in, where no box lays it: that piece goes loose, nobody moving", () => {
        // 4 across, 9: the back marcher stands between the middle two files
        const odd = placed(grid(), 9);
        const pieces = boxPieces(odd, { kind: "box", way: "x", at: -5 })!;
        expect(pieces[0].params).not.toBeNull();
        expect(pieces[1]).toMatchObject({
            params: null,
            loose: true,
            spots: 5,
        });
        const split = splitPlacement(odd, { kind: "box", way: "x", at: -5 })!;
        expect(split.alongside[0]!.recipe.kind).toBe("ungrouped");
        expect(split.alongside[0]!.members).toHaveLength(5);
        expectNobodyMoved(odd, { kind: "box", way: "x", at: -5 });
    });

    it("forgets what the whole box remembered across mode switches", () => {
        const remembering = placed(grid({ modes: { any: 1 } }), 12);
        const [a] = expectNobodyMoved(remembering, {
            kind: "box",
            way: "x",
            at: 0,
        });
        expect(a).not.toHaveProperty("modes");
    });
});

describe("a Stagger box split between files", () => {
    // 5/4/5 around (100, 100), 20 apart: long ranks at x 60…140, the short one at 70…130
    const stagger = (over: Partial<BoxParams> = {}) =>
        grid({
            files: 5,
            distribution: {
                mode: "files",
                layout: { family: "stagger", files: 5, byFile: false },
                stagger: [0, 1],
            },
            ...over,
        });
    const box = placed(stagger(), 14);
    const xsOf = (b: PlacedBox<BoxParams>) =>
        [
            ...new Set(
                boxShape.generate(b.params, b.spots, CTX).map((s) => s.x),
            ),
        ].sort((a, b) => a - b);

    it("lays out as the 5/4/5 it is", () => {
        expect(xsOf(box)).toEqual([60, 70, 80, 90, 100, 110, 120, 130, 140]);
    });

    it("between a long rank's marcher and the short rank's next to it: a Stagger box and a Full one with a ½ stagger", () => {
        // Between 80 (long) and 90 (short): 2/1/2 left, 3/3/3 offset right
        const [a, b] = expectNobodyMoved(box, {
            kind: "box",
            way: "x",
            at: -15,
        });
        expect(a!.distribution).toMatchObject({
            layout: { family: "stagger", files: 2 },
        });
        expect(b!.distribution).toMatchObject({
            layout: { family: "full", files: 3 },
        });
        expect(
            (b!.distribution as { stagger: readonly number[] }).stagger[1],
        ).toBe(2);
        // And the other way round past the middle
        const [c, d] = expectNobodyMoved(box, {
            kind: "box",
            way: "x",
            at: 15,
        });
        expect(c!.distribution).toMatchObject({ layout: { family: "full" } });
        expect(d!.distribution).toMatchObject({
            layout: { family: "stagger", files: 2 },
        });
    });

    it("ends in (4/5/4) too, and a Full box with a ½ stagger cuts into a Stagger one", () => {
        const endsIn = placed(stagger(), 13);
        // (the outer cuts leave the middle rank's end marcher loose)
        const boxed = boxCutEnds(endsIn, 2).filter((e) =>
            boxPieces(endsIn, e.cut)!.every((p) => p.params),
        );
        expect(boxed.length).toBeGreaterThan(0);
        for (const e of boxed) expectNobodyMoved(endsIn, e.cut);
        const half = placed(
            grid({
                files: 3,
                distribution: {
                    mode: "files",
                    layout: { family: "full", files: 3, byFile: false },
                    stagger: [1, 2],
                },
            }),
            9,
        );
        const families = boxCutEnds(half, 2)
            .filter((e) => boxPieces(half, e.cut)!.every((p) => p.params))
            .flatMap((e) =>
                expectNobodyMoved(half, e.cut).map(
                    (p) =>
                        (p.distribution as { layout: { family: string } })
                            .layout.family,
                ),
            );
        expect(families).toContain("stagger");
    });

    it("works turned and flipped", () => {
        const turned = placed(stagger({ rotation: 0.6, flipX: true }), 14);
        expectNobodyMoved(turned, { kind: "box", way: "x", at: -15 });
    });

    it("marks every cut, the outer ones leaving a lone file with a hole in it loose, and the rank cuts, which leave a Short back", () => {
        const ends = boxCutEnds(box, 2);
        expect(
            ends.filter((e) => e.cut.way === "x").map((e) => e.cut.at),
        ).toEqual([
            -35, -35, -25, -25, -15, -15, -5, -5, 5, 5, 15, 15, 25, 25, 35, 35,
        ]);
        expect(
            boxPieces(box, { kind: "box", way: "x", at: -35 })![0],
        ).toMatchObject({
            loose: true,
            spots: 2,
        });
        expect(
            ends.filter((e) => e.cut.way === "y").map((e) => e.cut.at),
        ).toEqual([-10, -10, 10, 10]);
        const [a, b] = expectNobodyMoved(box, {
            kind: "box",
            way: "y",
            at: -10,
        });
        expect(a!.distribution).toMatchObject({
            layout: { family: "shortBack", files: 5 },
        });
        expect(b!.distribution).toMatchObject({
            layout: { family: "shortBack", files: 5 },
        });
    });
});

describe("an Outline box split", () => {
    const outline = (over: Partial<BoxParams> = {}, n = 16) =>
        placed(
            grid({
                files: 5,
                distribution: { mode: "outline", oddGap: DEFAULT_ODD_GAP },
                ...over,
            }),
            n,
        );

    it("between files: a straight Line down one side and a Line round the other three", () => {
        // 5 × 5 round its edge, 20 apart: files at 60…140
        const box = outline();
        const split = splitPlacement(box, { kind: "box", way: "x", at: -30 })!;
        expect(split.first.recipe.kind).toBe("line");
        expect(split.alongside[0]!.recipe.kind).toBe("line");
        const [a, b] = expectNobodyMoved(box, {
            kind: "box",
            way: "x",
            at: -30,
        }) as unknown as LineParams[];
        expect(a!.points).toHaveLength(2);
        // The far side's run turns at its two corners
        expect(b!.points).toHaveLength(4);
    });

    it("between ranks, through the middle: two Lines, each turning twice", () => {
        const box = outline();
        const [a, b] = expectNobodyMoved(box, {
            kind: "box",
            way: "y",
            at: 10,
        }) as unknown as LineParams[];
        expect(a!.points).toHaveLength(4);
        expect(b!.points).toHaveLength(4);
    });

    it("keeps each side's own interval, and the odd gap", () => {
        const wide = outline({ across: 22, deep: 18 });
        for (const at of [-33, -11, 11, 33])
            expectNobodyMoved(wide, { kind: "box", way: "x", at });
        for (const at of [-27, -9, 9, 27])
            expectNobodyMoved(wide, { kind: "box", way: "y", at });
        // 15: the back's three gaps a third wider
        const odd = outline({}, 15);
        for (const end of boxCutEnds(odd, 2)) expectNobodyMoved(odd, end.cut);
        expect(boxCutEnds(odd, 2).length).toBeGreaterThan(8);
    });

    it("works turned and flipped", () => {
        const turned = outline({ rotation: 0.6, flipX: true });
        for (const end of boxCutEnds(turned, 2))
            expectNobodyMoved(turned, end.cut);
    });
});

describe("where a box is cut", () => {
    const box = placed(grid(), 12);
    const reach = 4;

    it("over the gap between two marchers of a rank: between their files, across the box", () => {
        const found = boxCutAt(box, { x: 100, y: 101 }, reach, true)!;
        expect(found.cut).toEqual({ kind: "box", way: "x", at: 0 });
        expect(found.gap).toMatchObject({
            from: { x: 90, y: 100 },
            to: { x: 110, y: 100 },
        });
        // The mark runs front to back, its scissors' end up the screen
        expect(found.mark.to).toEqual({ x: 100, y: 80 });
        expect(found.mark.from.y).toBeGreaterThan(120);
    });

    it("over the gap between two marchers of a file: between their ranks, side to side", () => {
        const found = boxCutAt(box, { x: 71, y: 90 }, reach, true)!;
        expect(found.cut).toEqual({ kind: "box", way: "y", at: -10 });
        // Its scissors' end is the left one
        expect(found.mark.to).toEqual({ x: 70, y: 90 });
    });

    it("nothing on a marcher, in the middle of four, or off the box", () => {
        expect(boxCutAt(box, { x: 91, y: 100 }, reach, true)).toBeNull();
        expect(boxCutAt(box, { x: 100, y: 90 }, reach, true)).toBeNull();
        expect(boxCutAt(box, { x: 200, y: 100 }, reach, true)).toBeNull();
    });

    it("a menu opened between four marchers cuts the gap it's nearest", () => {
        // Nearer the rank below than the files either side: between those files
        expect(boxCutAt(box, { x: 100, y: 91 }, reach, false)!.cut.way).toBe(
            "x",
        );
        // Nearer the file to the left: between the ranks it runs through
        expect(boxCutAt(box, { x: 91, y: 95 }, reach, false)!.cut.way).toBe(
            "y",
        );
        // Not in the middle of four with the pointer
        expect(boxCutAt(box, { x: 100, y: 91 }, reach, true)).toBeNull();
    });

    it("shows the scissors past the back of the box, past the rotate knob on the middle cut, and refuses Spread", () => {
        const env = { stepPx: 10, hitRadius: reach };
        const side = scissorsAt(box, { x: 80, y: 100.5 }, env);
        expect(side?.check.cut).toEqual({ kind: "box", way: "x", at: -20 });
        expect(side?.at).toEqual({ x: 80, y: 80 - 2 * reach });
        // The knob stands 3.6 reaches above a box's back rank, up the middle
        const middle = scissorsAt(box, { x: 100, y: 100 }, env);
        expect(middle?.check.cut).toEqual({ kind: "box", way: "x", at: 0 });
        expect(middle?.at.x).toBeCloseTo(100);
        expect(middle?.at.y).toBeCloseTo(80 - 3.6 * reach - 2 * reach);
        const spread = placed(
            grid({
                distribution: spreadDistribution(1, 12),
            }),
            12,
        );
        const check = splitCheck(spread, { x: 100, y: 100 }, reach);
        expect(check).toMatchObject({ ok: false });
        const ok = splitCheck(box, { x: 100, y: 100 }, reach) as SplitAt;
        expect(ok.ok).toBe(true);
    });
});

describe("marks off a box's edges, where it can be split", () => {
    const box = placed(grid(), 12);
    const reach = 4;
    const env = { stepPx: 10, hitRadius: reach };
    const marks = splitMarks(box, env);

    it("one at each end of every cut: front and back between files, left and right between ranks", () => {
        // 3 cuts between files and 2 between ranks, each with two ends
        expect(marks).toHaveLength(10);
        const files = marks.filter(
            (m) => m.check.cut.kind === "box" && m.check.cut.way === "x",
        );
        // Two reaches past the back and front ranks; the middle one at the back past the knob,
        // which stands 3.6 reaches above a box's back rank
        const ys = files.map((m) => m.at.y).sort((a, b) => a - b);
        const want = [80 - 3.6 * reach - 2 * reach, 72, 72, 128, 128, 128];
        ys.forEach((y, i) => expect(y).toBeCloseTo(want[i]!));
        const left = marks.find(
            (m) =>
                m.check.cut.kind === "box" &&
                m.check.cut.way === "y" &&
                m.out.x < 0,
        )!;
        expect(left.at.x).toBeCloseTo(70 - 2 * reach);
        expect(left.sides?.map((s) => s.count)).toEqual([4, 8]);
    });

    it("a mark for every cut, a piece no box fits going loose", () => {
        // 4 across, 9: down either side of the back marcher, that side goes loose
        const odd = placed(grid(), 9);
        const loose = splitMarks(odd, env).filter(
            (m) =>
                m.check.cut.kind === "box" &&
                m.check.cut.way === "x" &&
                Math.abs(m.check.cut.at) === 5,
        );
        expect(loose).toHaveLength(4);
        for (const m of loose)
            expect(m.sides!.some((side) => side.loose)).toBe(true);
        // The count is the marchers who go loose, not the empty spots
        const holey = placed(grid(), 9);
        const members = holey.recipe.members.filter((m) => m.slot !== 4);
        const withHole = { ...holey, recipe: { ...holey.recipe, members } };
        const side = splitMarks(withHole, env)
            .find(
                (m) =>
                    m.check.cut.kind === "box" &&
                    m.check.cut.way === "x" &&
                    m.check.cut.at === 5,
            )!
            .sides!.find((s) => s.loose)!;
        expect(side.count).toBeLessThanOrEqual(5);
    });

    it("the nearest shows, from outside the box only, and is the button up close", () => {
        // Above the back rank, over the cut between the first two files
        const coming = markNear(marks, { x: 80, y: 62 }, reach)!;
        expect(coming.mark.at).toEqual({ x: 80, y: 72 });
        expect(coming.near).toBeGreaterThan(0);
        expect(coming.near).toBeLessThan(1);
        expect(markNear(marks, { x: 81, y: 73 }, reach)!.near).toBe(1);
        // Inside the box, nothing, though a mark is near
        expect(markNear(marks, { x: 80, y: 82 }, reach)).toBeNull();
        // Far off, nothing
        expect(markNear(marks, { x: 80, y: 40 }, reach)).toBeNull();
    });

    it("on a box in Outline, at both ends of every cut", () => {
        // 4 × 4 round its edge: 3 cuts each way
        const outline = placed(
            grid({
                distribution: { mode: "outline", oddGap: DEFAULT_ODD_GAP },
            }),
            12,
        );
        expect(splitMarks(outline, env)).toHaveLength(12);
    });
});
